BEGIN IMMEDIATE;

CREATE TABLE notebook (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE TABLE conversation (
    id TEXT PRIMARY KEY,
    notebook_id TEXT NOT NULL REFERENCES notebook(id)
);
CREATE TABLE documents (
    id TEXT PRIMARY KEY,
    notebook_id TEXT NOT NULL REFERENCES notebook(id),
    name TEXT NOT NULL,
    kind TEXT NOT NULL,
    content_hash TEXT NOT NULL,
    status TEXT NOT NULL,
    page_count INTEGER,
    passage_count INTEGER,
    warning TEXT,
    error TEXT,
    parser_version TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (notebook_id, content_hash)
);
CREATE TABLE passages (
    id TEXT PRIMARY KEY,
    document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    ordinal INTEGER NOT NULL,
    locator TEXT NOT NULL,
    exact_text TEXT NOT NULL,
    searchable_text TEXT NOT NULL,
    embedding BLOB NOT NULL,
    dimension INTEGER NOT NULL,
    embedding_model TEXT NOT NULL,
    UNIQUE (document_id, ordinal)
);
CREATE TABLE turns (
    id TEXT PRIMARY KEY,
    conversation_id TEXT NOT NULL REFERENCES conversation(id),
    question TEXT NOT NULL,
    scope_mode TEXT NOT NULL,
    passage_id TEXT REFERENCES passages(id) ON DELETE SET NULL,
    request_id TEXT NOT NULL UNIQUE,
    request_hash TEXT NOT NULL,
    status TEXT NOT NULL,
    answer_json TEXT,
    error TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX turns_by_conversation ON turns(conversation_id);
CREATE INDEX turns_by_passage ON turns(passage_id);
CREATE TABLE turn_sources (
    turn_id TEXT NOT NULL REFERENCES turns(id) ON DELETE CASCADE,
    document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    ordinal INTEGER NOT NULL,
    PRIMARY KEY (turn_id, document_id)
);
CREATE INDEX turn_sources_by_document ON turn_sources(document_id);
CREATE TABLE evidence (
    turn_id TEXT NOT NULL REFERENCES turns(id) ON DELETE CASCADE,
    passage_id TEXT NOT NULL REFERENCES passages(id) ON DELETE CASCADE,
    ordinal INTEGER NOT NULL,
    PRIMARY KEY (turn_id, ordinal),
    UNIQUE (turn_id, passage_id)
);
CREATE INDEX evidence_by_passage ON evidence(passage_id);
CREATE TABLE jobs (
    id INTEGER PRIMARY KEY,
    kind TEXT NOT NULL,
    document_id TEXT REFERENCES documents(id) ON DELETE CASCADE,
    turn_id TEXT REFERENCES turns(id) ON DELETE CASCADE,
    status TEXT NOT NULL,
    queued_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    started_at TEXT,
    finished_at TEXT,
    error TEXT,
    CHECK ((kind = 'index' AND document_id IS NOT NULL AND turn_id IS NULL)
        OR (kind = 'answer' AND turn_id IS NOT NULL AND document_id IS NULL))
);
CREATE INDEX jobs_by_status ON jobs(status, id);
CREATE INDEX jobs_by_document ON jobs(document_id);
CREATE INDEX jobs_by_turn ON jobs(turn_id);
CREATE UNIQUE INDEX active_document_job ON jobs(document_id) WHERE status IN ('queued', 'running') AND document_id IS NOT NULL;
CREATE UNIQUE INDEX active_turn_job ON jobs(turn_id) WHERE status IN ('queued', 'running') AND turn_id IS NOT NULL;

INSERT INTO notebook (id, title) VALUES ('notebook', 'Research notebook');
INSERT INTO conversation VALUES ('conversation', 'notebook');
PRAGMA user_version = 1;
COMMIT;
