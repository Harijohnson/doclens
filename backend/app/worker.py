import logging
from threading import Event, Thread
from time import perf_counter
from uuid import uuid4

import numpy as np
import pypdf

from app.errors import RETRYABLE_INDEX, Problem
from app.ingestion.extract import MAX_CHUNKS, chunks, embed_passages, extract, normalize
from app.research.pipeline import generate, rank
from app.storage.workspace import source_rows

log = logging.getLogger("uvicorn.error.doclens.worker")


class Worker:
    def __init__(self, store, model):
        self.store = store
        self.model = model
        self.stop_event = Event()
        self.wake = Event()
        self.thread = Thread(target=self.run, name="doclens-worker", daemon=True)

    def start(self):
        self.thread.start()

    def stop(self):
        self.stop_event.set()
        self.wake.set()
        self.thread.join(2)

    def claim(self):
        with self.store.connect(write=True) as db:
            job = db.execute("SELECT * FROM jobs WHERE status = 'queued' ORDER BY id LIMIT 1").fetchone()
            if not job:
                return None
            db.execute("""
                UPDATE jobs SET status = 'running', started_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                WHERE id = ?
            """, (job["id"],))
            if job["kind"] == "index":
                db.execute("UPDATE documents SET status = 'indexing' WHERE id = ?", (job["document_id"],))
            else:
                has_evidence = db.execute("SELECT 1 FROM evidence WHERE turn_id = ?", (job["turn_id"],)).fetchone()
                db.execute("UPDATE turns SET status = ? WHERE id = ?",
                           ("evidence_ready" if has_evidence else "retrieving", job["turn_id"]))
            return job

    def current(self, db, job):
        if self.stop_event.is_set():
            return False
        return db.execute("SELECT 1 FROM jobs WHERE id = ? AND status = 'running'", (job["id"],)).fetchone()

    def finish(self, db, job, status, error=None):
        db.execute("""
            UPDATE jobs SET status = ?, error = ?, finished_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
            WHERE id = ?
        """, (status, error, job["id"]))

    def run(self):
        while not self.stop_event.is_set():
            self.wake.clear()
            job = self.claim()
            if not job:
                self.wake.wait(1)
                continue
            self.execute(job)

    def execute(self, job):
        started = perf_counter()
        code = None
        try:
            if job["kind"] == "index":
                self.index(job)
            else:
                self.answer(job)
        except Problem as error:
            code = error.code
        except Exception as error:
            # Parser and model exception messages can include private document text.
            log.error("job=%s exception_type=%s", job["id"], type(error).__name__)
            code = "internal_error"
        if code:
            with self.store.connect(write=True) as db:
                if self.current(db, job):
                    if job["kind"] == "index":
                        db.execute("UPDATE documents SET status = 'failed', error = ? WHERE id = ?",
                                   (code, job["document_id"]))
                    else:
                        db.execute("UPDATE turns SET status = 'failed', error = ? WHERE id = ?",
                                   (code, job["turn_id"]))
                    self.finish(db, job, "failed", code)
        if job["kind"] == "index":
            with self.store.connect() as db:
                row = db.execute("SELECT status, error FROM documents WHERE id = ?", (job["document_id"],)).fetchone()
            if not row or row["status"] == "ready" or (
                row["status"] == "failed" and row["error"] not in RETRYABLE_INDEX
            ):
                self.store.staged_file(job["document_id"]).unlink(missing_ok=True)
        log.info("job=%s kind=%s target=%s ms=%s error=%s", job["id"], job["kind"],
                 job["document_id"] or job["turn_id"], round((perf_counter() - started) * 1000), code)

    def index(self, job):
        document_id = job["document_id"]
        with self.store.connect() as db:
            document = db.execute("SELECT kind FROM documents WHERE id = ?", (document_id,)).fetchone()
        if not document:
            return
        path = self.store.staged_file(document_id)
        try:
            sections, pages, warning = extract(path, document["kind"])
        except FileNotFoundError:
            raise Problem("missing_upload") from None
        identity = self.model.embedding_identity()
        pieces = []
        for section in sections:
            pieces.extend(chunks(section))
            if len(pieces) > MAX_CHUNKS:
                raise Problem("too_large")
        records = []
        dimension = None
        for start in range(0, len(pieces), 8):
            with self.store.connect() as db:
                if not self.current(db, job):
                    return
            for section, vector in embed_passages(self.model, pieces[start:start + 8]):
                vector = np.asarray(vector, dtype="<f4")
                if dimension is None:
                    dimension = len(vector)
                if (vector.ndim != 1 or not dimension or len(vector) != dimension
                        or not np.isfinite(vector).all() or not np.any(vector)):
                    raise Problem("invalid_embedding")
                records.append((uuid4().hex, document_id, len(records), section.locator, section.text,
                                normalize(section.text), vector.tobytes(), dimension, identity))
                if len(records) > MAX_CHUNKS:
                    raise Problem("too_large")
        if self.model.embedding_identity() != identity:
            raise Problem("invalid_embedding")
        with self.store.connect(write=True) as db:
            if not self.current(db, job):
                return
            db.executemany("INSERT INTO passages VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)", records)
            parser = f"pypdf/{pypdf.__version__}" if document["kind"] == "pdf" else "utf8/1"
            db.execute("""
                UPDATE documents SET status = 'ready', page_count = ?, passage_count = ?, warning = ?, parser_version = ?
                WHERE id = ?
            """, (pages, len(records), warning, parser, document_id))
            self.finish(db, job, "finished")
        log.info("document=%s passages=%s embedder=%s", document_id, len(records), identity)

    def answer(self, job):
        turn_id = job["turn_id"]
        with self.store.connect() as db:
            if not self.current(db, job):
                return
            turn = db.execute("SELECT * FROM turns WHERE id = ?", (turn_id,)).fetchone()
            sources = source_rows(db, turn_id)
            ids = [source["id"] for source in sources]
            if not ids or any(source["status"] != "ready" for source in sources):
                raise Problem("invalid_scope")
            previous = [row[0] for row in db.execute("""
                SELECT DISTINCT earlier.question, earlier.rowid FROM turns earlier
                JOIN turn_sources scope ON scope.turn_id = earlier.id
                JOIN turn_sources current ON current.document_id = scope.document_id
                WHERE current.turn_id = ? AND earlier.rowid < (SELECT rowid FROM turns WHERE id = ?)
                    AND earlier.status IN ('answered', 'insufficient_evidence')
                    AND earlier.conversation_id = (SELECT conversation_id FROM turns WHERE id = ?)
                ORDER BY earlier.rowid DESC LIMIT 2
            """, (turn_id, turn_id, turn_id))][::-1]
            evidence = db.execute("""
                SELECT p.* FROM evidence e JOIN passages p ON p.id = e.passage_id
                WHERE e.turn_id = ? ORDER BY e.ordinal
            """, (turn_id,)).fetchall()
            candidates = []
            if not evidence:
                if turn["scope_mode"] == "passage":
                    candidates = db.execute(
                        "SELECT * FROM passages WHERE id = ? AND document_id = ?", (turn["passage_id"], ids[0])
                    ).fetchall()
                else:
                    placeholders = ",".join("?" for _ in ids)
                    candidates = db.execute(f"""
                        SELECT * FROM passages WHERE document_id IN ({placeholders}) ORDER BY document_id, ordinal
                    """, ids).fetchall()
        if not evidence:
            started = perf_counter()
            evidence = rank(self.model, turn["question"], previous, candidates, ids, turn["scope_mode"])
            with self.store.connect(write=True) as db:
                if not self.current(db, job):
                    return
                db.executemany("INSERT INTO evidence VALUES (?, ?, ?)", [
                    (turn_id, row["id"], index) for index, row in enumerate(evidence, 1)
                ])
                db.execute("UPDATE turns SET status = 'evidence_ready' WHERE id = ?", (turn_id,))
            log.info("turn=%s evidence_count=%s evidence_ms=%s", turn_id, len(evidence),
                     round((perf_counter() - started) * 1000))
        answer = generate(self.model, turn, previous, sources, evidence)
        with self.store.connect(write=True) as db:
            if self.current(db, job):
                db.execute("UPDATE turns SET status = ?, answer_json = ?, error = NULL WHERE id = ?",
                           (answer.outcome, answer.model_dump_json(), turn_id))
                self.finish(db, job, "finished")
