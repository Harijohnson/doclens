import sqlite3
from contextlib import contextmanager
from pathlib import Path

from app.errors import RETRYABLE_INDEX

NOTEBOOK = "notebook"
CONVERSATION = "conversation"


class Store:
    def __init__(self, data_dir: Path):
        self.path = data_dir / "workspace.sqlite3"
        self.staging = data_dir / "staging"

    @contextmanager
    def connect(self, *, write: bool = False):
        connection = sqlite3.connect(self.path, isolation_level=None)
        connection.row_factory = sqlite3.Row
        try:
            connection.execute("PRAGMA foreign_keys = ON")
            connection.execute("BEGIN IMMEDIATE" if write else "BEGIN")
            yield connection
            connection.commit()
        except BaseException:
            connection.rollback()
            raise
        finally:
            connection.close()

    def initialize(self):
        self.staging.mkdir(parents=True, exist_ok=True)
        connection = sqlite3.connect(self.path, isolation_level=None)
        try:
            connection.execute("PRAGMA journal_mode = WAL")
            version = connection.execute("PRAGMA user_version").fetchone()[0]
            if version == 0:
                migration = Path(__file__).with_name("001_initial.sql")
                connection.executescript(migration.read_text(encoding="utf-8"))
            elif version != 1:
                raise RuntimeError("This workspace requires a different DocLens schema version.")
        finally:
            connection.close()

    def recover(self):
        with self.connect(write=True) as db:
            db.execute("""
                UPDATE documents SET status = 'interrupted', error = 'interrupted'
                WHERE status = 'indexing'
            """)
            db.execute("""
                UPDATE turns SET status = 'interrupted', error = 'interrupted'
                WHERE status IN ('retrieving', 'evidence_ready')
            """)
            db.execute("""
                UPDATE jobs SET status = 'interrupted', error = 'interrupted',
                    finished_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                WHERE status = 'running'
            """)
            staged = {
                row["id"] for row in db.execute("SELECT id, status, error FROM documents")
                if row["status"] == "queued" or row["error"] in RETRYABLE_INDEX
            }
        for path in self.staging.glob("*.upload"):
            if path.stem not in staged:
                path.unlink(missing_ok=True)

    def staged_file(self, document_id: str) -> Path:
        return self.staging / f"{document_id}.upload"
