import hashlib
import json
from pathlib import Path
from uuid import uuid4

from app.errors import RETRYABLE_INDEX, Problem, error_detail
from app.ingestion.extract import MAX_BYTES
from app.storage.db import CONVERSATION, NOTEBOOK

ACTIVE_TURNS = ("queued", "retrieving", "evidence_ready")
MAX_DOCUMENTS = 40


def get_row(db, table, record_id, error):
    row = db.execute(f"SELECT * FROM {table} WHERE id = ?", (record_id,)).fetchone()
    if not row:
        raise Problem(error, 404)
    return row


def document_view(row):
    fields = ("id", "name", "kind", "status", "created_at", "page_count", "passage_count", "warning")
    return {
        **{field: row[field] for field in fields},
        "error": error_detail(row["error"]),
        "retryable": row["error"] in RETRYABLE_INDEX,
    }


def source_rows(db, turn_id):
    return db.execute("""
        SELECT d.id, d.name, d.status FROM turn_sources s
        JOIN documents d ON d.id = s.document_id
        WHERE s.turn_id = ? ORDER BY s.ordinal
    """, (turn_id,)).fetchall()


def turn_view(db, row):
    sources = source_rows(db, row["id"])
    evidence = db.execute("""
        SELECT e.ordinal AS id, p.id AS passage_id, p.document_id, d.name, p.locator,
            substr(p.searchable_text, 1, 235) AS preview,
            length(p.searchable_text) > 235 AS truncated
        FROM evidence e JOIN passages p ON p.id = e.passage_id
        JOIN documents d ON d.id = p.document_id
        WHERE e.turn_id = ? ORDER BY e.ordinal
    """, (row["id"],)).fetchall()
    return {
        "id": row["id"], "conversation_id": row["conversation_id"],
        "question": row["question"], "status": row["status"],
        "created_at": row["created_at"], "error": error_detail(row["error"]),
        "scope": {
            "mode": row["scope_mode"], "passage_id": row["passage_id"],
            "sources": [{"id": item["id"], "name": item["name"]} for item in sources],
        },
        "evidence": [{**dict(item), "truncated": bool(item["truncated"])} for item in evidence],
        "answer": json.loads(row["answer_json"]) if row["answer_json"] else None,
    }


def queue_slot(db, limit):
    count = db.execute("SELECT count(*) FROM jobs WHERE status = 'queued'").fetchone()[0]
    if count >= limit:
        raise Problem("queue_full", 429)


def admit(store, stream, filename, limit):
    name = filename.replace("\\", "/").rsplit("/", 1)[-1]
    name = "".join(char for char in name if char.isprintable()).strip()
    suffix = Path(name).suffix.lower()
    if suffix not in {".pdf", ".txt"}:
        raise Problem("unsupported", 415)
    name = name[:180 - len(suffix)] + suffix if len(name) > 180 else name
    document_id = uuid4().hex
    path = store.staged_file(document_id)
    digest = hashlib.sha256()
    size = 0
    prefix = bytearray()
    admitted = False
    try:
        with path.open("xb") as staging:
            while data := stream.read(64 * 1024):
                size += len(data)
                if size > MAX_BYTES:
                    raise Problem("too_large", 413)
                if len(prefix) < 1024:
                    prefix.extend(data[:1024 - len(prefix)])
                digest.update(data)
                staging.write(data)
        if not size:
            raise Problem("empty_file")
        if suffix == ".pdf" and b"%PDF-" not in prefix:
            raise Problem("invalid_pdf", 415)
        if suffix == ".txt" and prefix.startswith(b"%PDF-"):
            raise Problem("unsupported", 415)
        with store.connect(write=True) as db:
            existing = db.execute("""
                SELECT * FROM documents WHERE notebook_id = ? AND content_hash = ?
            """, (NOTEBOOK, digest.hexdigest())).fetchone()
            if existing:
                original = store.staged_file(existing["id"])
                restored = existing["status"] == "ready" and not original.is_file()
                if restored:
                    path.replace(original)
                return document_view(existing), True, restored
            if db.execute("SELECT count(*) FROM documents").fetchone()[0] >= MAX_DOCUMENTS:
                raise Problem("library_full", 422)
            queue_slot(db, limit)
            db.execute("""
                INSERT INTO documents (id, notebook_id, name, kind, content_hash, status)
                VALUES (?, ?, ?, ?, ?, 'queued')
            """, (document_id, NOTEBOOK, name, suffix[1:], digest.hexdigest()))
            db.execute("INSERT INTO jobs (kind, document_id, status) VALUES ('index', ?, 'queued')", (document_id,))
            result = document_view(get_row(db, "documents", document_id, "missing_source"))
        admitted = True
        return result, False, False
    finally:
        if not admitted:
            path.unlink(missing_ok=True)


def snapshot_scope(db, scope):
    ready = {r["id"] for r in db.execute(
        "SELECT id FROM documents WHERE notebook_id = ? AND status = 'ready' ORDER BY rowid", (NOTEBOOK,)
    )}
    if scope.mode == "all":
        ids = [r["id"] for r in db.execute(
            "SELECT id FROM documents WHERE notebook_id = ? AND status = 'ready' ORDER BY rowid", (NOTEBOOK,)
        )]
    elif scope.mode == "passage":
        passage = get_row(db, "passages", scope.passage_id, "missing_source")
        ids = [passage["document_id"]]
    else:
        ids = scope.document_ids
    if not ids or not set(ids) <= ready:
        raise Problem("invalid_scope")
    return ids


def submit(store, request, limit):
    conversation_id = request.conversation_id or CONVERSATION
    # Keep existing submission hashes valid for the original chat.
    exclude = {"conversation_id"} if conversation_id == CONVERSATION else None
    request_hash = hashlib.sha256(request.model_dump_json(exclude=exclude).encode()).hexdigest()
    with store.connect(write=True) as db:
        existing = db.execute("SELECT * FROM turns WHERE request_id = ?", (request.request_id,)).fetchone()
        if existing:
            if existing["request_hash"] != request_hash:
                raise Problem("request_conflict", 409)
            return turn_view(db, existing)
        get_row(db, "conversation", conversation_id, "missing_conversation")
        sources = snapshot_scope(db, request.scope)
        queue_slot(db, limit)
        turn_id = uuid4().hex
        db.execute("""
            INSERT INTO turns (id, conversation_id, question, scope_mode, passage_id, request_id, request_hash, status)
            VALUES (?, ?, ?, ?, ?, ?, ?, 'queued')
        """, (turn_id, conversation_id, request.question, request.scope.mode, request.scope.passage_id,
              request.request_id, request_hash))
        db.executemany("INSERT INTO turn_sources VALUES (?, ?, ?)",
                       [(turn_id, document, index) for index, document in enumerate(sources)])
        db.execute("INSERT INTO jobs (kind, turn_id, status) VALUES ('answer', ?, 'queued')", (turn_id,))
        return turn_view(db, get_row(db, "turns", turn_id, "missing_turn"))


def retry_turn(store, turn_id, limit):
    with store.connect(write=True) as db:
        turn = get_row(db, "turns", turn_id, "missing_turn")
        if turn["status"] in ACTIVE_TURNS:
            return turn_view(db, turn)
        if turn["status"] not in {"failed", "interrupted"}:
            raise Problem("not_retryable", 409)
        sources = source_rows(db, turn_id)
        if (not sources or any(source["status"] != "ready" for source in sources)
                or (turn["scope_mode"] == "compare" and len(sources) != 2)
                or (turn["scope_mode"] == "passage" and not turn["passage_id"])):
            raise Problem("invalid_scope")
        queue_slot(db, limit)
        db.execute("UPDATE turns SET status = 'queued', error = NULL WHERE id = ?", (turn_id,))
        db.execute("INSERT INTO jobs (kind, turn_id, status) VALUES ('answer', ?, 'queued')", (turn_id,))
        return turn_view(db, get_row(db, "turns", turn_id, "missing_turn"))


def retry_document(store, document_id, limit):
    with store.connect(write=True) as db:
        document = get_row(db, "documents", document_id, "missing_source")
        if document["status"] in {"queued", "indexing"}:
            return document_view(document)
        if document["error"] not in RETRYABLE_INDEX:
            raise Problem("not_retryable", 409)
        if not store.staged_file(document_id).exists():
            raise Problem("missing_upload", 409)
        queue_slot(db, limit)
        db.execute("UPDATE documents SET status = 'queued', error = NULL WHERE id = ?", (document_id,))
        db.execute("INSERT INTO jobs (kind, document_id, status) VALUES ('index', ?, 'queued')", (document_id,))
        return document_view(get_row(db, "documents", document_id, "missing_source"))


def remove(store, document_id):
    with store.connect(write=True) as db:
        get_row(db, "documents", document_id, "missing_source")
        affected = [row[0] for row in db.execute("""
            SELECT e.turn_id FROM evidence e JOIN passages p ON p.id = e.passage_id
            WHERE p.document_id = ?
            UNION
            SELECT s.turn_id FROM turn_sources s JOIN turns t ON t.id = s.turn_id
            WHERE s.document_id = ? AND t.status IN ('queued', 'retrieving', 'evidence_ready', 'failed', 'interrupted')
        """, (document_id, document_id))]
        for turn_id in affected:
            db.execute("""
                UPDATE jobs SET status = 'removed', finished_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                WHERE turn_id = ? AND status IN ('queued', 'running')
            """, (turn_id,))
            db.execute("UPDATE turns SET status = 'removed', answer_json = NULL, error = NULL WHERE id = ?", (turn_id,))
            db.execute("DELETE FROM evidence WHERE turn_id = ?", (turn_id,))
        db.execute("DELETE FROM documents WHERE id = ?", (document_id,))
    try:
        store.discard_upload(document_id)
    except PermissionError:
        # A running Windows parser can still have the removed document open.
        # Its job's finalizer unlinks after the handle has closed.
        pass
    return affected
