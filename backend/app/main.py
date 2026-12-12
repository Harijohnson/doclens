import os
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated
from urllib.parse import quote

from fastapi import FastAPI, File, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from starlette.middleware.trustedhost import TrustedHostMiddleware

from app.api.schemas import Ask, Identifier
from app.errors import Problem, error_detail
from app.ingestion.extract import MAX_BYTES, text_paragraphs
from app import settings
from app.research.providers import WorkspaceModels
from app.storage.db import CONVERSATION, NOTEBOOK, Store
from app.storage.workspace import (
    admit, document_view, get_row, remove, retry_document, retry_turn, submit, turn_view,
)
from app.worker import Worker

ROOT = Path(__file__).resolve().parents[2]


def original_passage(store, document, passage):
    prefix = "Page " if document["kind"] == "pdf" else "Paragraph "
    try:
        number = int(passage["locator"].removeprefix(prefix))
    except ValueError:
        return None
    if number < 1:
        return None
    if document["kind"] == "pdf":
        if store.staged_file(document["id"]).is_file():
            return {"kind": "pdf", "page": number}
        return None

    try:
        text = store.read_upload(document["id"]).decode("utf-8-sig")
    except (OSError, UnicodeDecodeError):
        return None
    paragraphs = text_paragraphs(text)
    if number > len(paragraphs):
        return None
    paragraph = paragraphs[number - 1]
    chunk = passage["exact_text"]
    start = paragraph.find(chunk)
    if start == -1:
        return None
    end = start + len(chunk)
    low = max(0, start - 800)
    high = min(len(paragraph), end + 800)
    return {
        "kind": "txt", "before": paragraph[low:start], "after": paragraph[end:high],
        "truncated_before": low > 0, "truncated_after": high < len(paragraph),
    }


def create_app(data_dir=None, model=None):
    store = Store(Path(data_dir or os.getenv("DOCLENS_DATA_DIR", ROOT / ".doclens")))
    limit = max(1, int(os.getenv("DOCLENS_QUEUE_LIMIT", "16")))

    @asynccontextmanager
    async def lifespan(app):
        store.initialize()
        store.recover()
        app.state.model = model if model is not None else WorkspaceModels(store)
        worker = Worker(store, app.state.model)
        app.state.worker = worker
        worker.start()
        try:
            yield
        finally:
            worker.stop()
            if model is None:
                app.state.model.close()

    app = FastAPI(title="DocLens", lifespan=lifespan)
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1", "testserver"])

    @app.middleware("http")
    async def validate_local_request(request: Request, call_next):
        if request.url.path.startswith("/api/") and request.method not in {"GET", "HEAD", "OPTIONS"}:
            origin = request.headers.get("origin")
            expected = f"{request.url.scheme}://{request.headers['host']}"
            if request.headers.get("sec-fetch-site") == "cross-site" or (origin and origin != expected):
                return JSONResponse({"error": error_detail("invalid_request")}, status_code=403)
            if request.url.path == "/api/documents":
                length = request.headers.get("content-length")
                if length is None or not length.isdecimal():
                    return JSONResponse({"error": error_detail("invalid_request")}, status_code=411)
                if int(length) > MAX_BYTES + 65536:
                    return JSONResponse({"error": error_detail("too_large")}, status_code=413)
        return await call_next(request)

    @app.exception_handler(Problem)
    def known_error(_request, error):
        return JSONResponse({"error": error_detail(error.code)}, status_code=error.status)

    @app.exception_handler(RequestValidationError)
    def invalid_input(_request, _error):
        return JSONResponse({"error": error_detail("invalid_request")}, status_code=422)

    def accepted_turn(turn):
        app.state.worker.wake.set()
        return {**turn, "status_url": f"/api/turns/{turn['id']}"}

    @app.get("/api/workspace")
    def get_workspace(conversation_id: Identifier | None = None):
        with store.connect() as db:
            notebook = get_row(db, "notebook", NOTEBOOK, "missing_source")
            sources = db.execute("SELECT * FROM documents WHERE notebook_id = ? ORDER BY rowid", (NOTEBOOK,))
            conversations = db.execute("""
                SELECT c.id, (
                    SELECT substr(question, 1, 120) FROM turns
                    WHERE conversation_id = c.id ORDER BY rowid LIMIT 1
                ) AS title
                FROM conversation c WHERE c.notebook_id = ? ORDER BY c.rowid DESC
            """, (NOTEBOOK,)).fetchall()
            result = {
                "notebook": dict(notebook), "conversation_id": CONVERSATION,
                "documents": [document_view(doc) for doc in sources],
                "conversations": [dict(item) for item in conversations],
            }
            if conversation_id is not None:
                active_id = conversation_id if any(item["id"] == conversation_id for item in conversations) else CONVERSATION
                result.update(conversation_id=active_id, turns=chat_turns(db, active_id))
            return result

    @app.put("/api/conversations/{conversation_id}")
    def create_conversation(conversation_id: Identifier):
        with store.connect(write=True) as db:
            db.execute("INSERT INTO conversation (id, notebook_id) VALUES (?, ?) ON CONFLICT (id) DO NOTHING",
                       (conversation_id, NOTEBOOK))
        return {"id": conversation_id}

    def default_model():
        return getattr(app.state.model, "answer_model", "qwen3:1.7b")

    @app.get("/api/settings")
    def get_settings():
        with store.connect() as db:
            return settings.public(settings.load(db, default_model()))

    @app.put("/api/settings")
    def save_settings(update: settings.SettingsUpdate):
        return settings.save(store, default_model(), update, app.state.model.verify_key)

    @app.get("/api/settings/models")
    def list_models(provider: settings.Provider):
        return {"models": app.state.model.available_models(provider)}

    @app.get("/api/runtime")
    def runtime():
        return app.state.model.status()

    @app.post("/api/documents", status_code=202)
    def upload(file: Annotated[UploadFile, File()]):
        document, duplicate, restored = admit(store, file.file, file.filename or "", limit)
        app.state.worker.wake.set()
        return JSONResponse(
            {"document": document, "duplicate": duplicate, "restored": restored,
             "status_url": f"/api/documents/{document['id']}"},
            status_code=200 if duplicate else 202,
        )

    @app.post("/api/samples", status_code=202)
    def load_samples():
        documents = []
        try:
            for path in sorted((ROOT / "eval" / "sources").iterdir()):
                if path.suffix in {".txt", ".pdf"}:
                    with path.open("rb") as handle:
                        documents.append(admit(store, handle, path.name, limit)[0])
        finally:
            app.state.worker.wake.set()
        return {"documents": documents}

    @app.get("/api/documents/{document_id}")
    def get_document(document_id: str):
        with store.connect() as db:
            return document_view(get_row(db, "documents", document_id, "missing_source"))

    @app.get("/api/documents/{document_id}/original")
    def get_original(document_id: Identifier):
        with store.connect() as db:
            document = get_row(db, "documents", document_id, "missing_source")
        if document["status"] != "ready":
            raise Problem("missing_original", 404)
        try:
            content = store.read_upload(document_id)
        except OSError:
            raise Problem("missing_original", 404) from None
        return Response(
            content=content,
            media_type="application/pdf" if document["kind"] == "pdf" else "text/plain",
            headers={
                "Content-Disposition": "inline; filename*=UTF-8''" + quote(document["name"], safe=""),
                "Cache-Control": "no-store",
                "X-Content-Type-Options": "nosniff",
            },
        )

    @app.post("/api/documents/{document_id}/retry", status_code=202)
    def retry_source(document_id: str):
        document = retry_document(store, document_id, limit)
        app.state.worker.wake.set()
        return document

    @app.delete("/api/documents/{document_id}")
    def delete_source(document_id: str):
        return {"affected_turn_ids": remove(store, document_id)}

    def chat_turns(db, conversation_id):
        rows = db.execute("SELECT * FROM turns WHERE conversation_id = ? ORDER BY rowid", (conversation_id,))
        return [turn_view(db, row) for row in rows]

    @app.get("/api/turns")
    def history(conversation_id: Identifier = CONVERSATION):
        with store.connect() as db:
            get_row(db, "conversation", conversation_id, "missing_conversation")
            return {"turns": chat_turns(db, conversation_id)}

    @app.post("/api/turns", status_code=202)
    def ask(request: Ask):
        return accepted_turn(submit(store, request, limit))

    @app.get("/api/turns/{turn_id}")
    def get_turn(turn_id: str):
        with store.connect() as db:
            return turn_view(db, get_row(db, "turns", turn_id, "missing_turn"))

    @app.post("/api/turns/{turn_id}/retry", status_code=202)
    def retry_answer(turn_id: str):
        return accepted_turn(retry_turn(store, turn_id, limit))

    @app.get("/api/passages/{passage_id}")
    def passage_reader(passage_id: str):
        with store.connect() as db:
            passage = get_row(db, "passages", passage_id, "missing_source")
            document = get_row(db, "documents", passage["document_id"], "missing_source")
            neighbors = {
                item["ordinal"]: {"text": item["exact_text"], "locator": item["locator"]}
                for item in db.execute("""
                    SELECT ordinal, locator, exact_text FROM passages
                    WHERE document_id = ? AND ordinal IN (?, ?)
                """, (document["id"], passage["ordinal"] - 1, passage["ordinal"] + 1))
            }
        return {
            "id": passage_id, "document_id": document["id"], "name": document["name"],
            "locator": passage["locator"], "text": passage["exact_text"],
            "before": neighbors.get(passage["ordinal"] - 1), "after": neighbors.get(passage["ordinal"] + 1),
            "original": original_passage(store, document, passage),
        }

    dist = ROOT / "frontend" / "dist"
    if (dist / "index.html").is_file():
        app.mount("/assets", StaticFiles(directory=dist / "assets"), name="assets")

        @app.get("/settings", include_in_schema=False)
        @app.get("/", include_in_schema=False)
        def frontend():
            return FileResponse(dist / "index.html")

    return app


app = create_app()
