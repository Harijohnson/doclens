# Architecture and API

[Main architecture diagram and explanation](../../README.md#architecture) · [User guide](Home.md) · [Operations](Operations.md) · [Security](../../SECURITY.md)

## Code map

| Location | Responsibility |
| --- | --- |
| [`frontend/src/App.tsx`](../../frontend/src/App.tsx) | Workspace UI, picker, scope selection, composer, and evidence reader. |
| [`frontend/src/lib/use-workspace.ts`](../../frontend/src/lib/use-workspace.ts) | Workspace polling, active chat, and browser updates after uploads and questions. |
| [`backend/app/main.py`](../../backend/app/main.py) | FastAPI routes, application startup, local request checks, and serving the built frontend. |
| [`backend/app/storage/`](../../backend/app/storage/) | SQLite schema, source admission, immutable submitted scope, persisted jobs, retries, and removal. |
| [`backend/app/worker.py`](../../backend/app/worker.py) | Claim and run one queued job at a time. Publish evidence and answers in separate transactions. |
| [`backend/app/ingestion/extract.py`](../../backend/app/ingestion/extract.py) | PDF and TXT extraction, one-based page and paragraph locations, overlapping chunks, and embedding fallback. |
| [`backend/app/research/`](../../backend/app/research/) | Model providers, retrieval ranking, free-written answer generation with excerpt IDs, and response validation. |
| [`eval/`](../../eval/) | Fictional sources, question expectations, and the repeatable evaluation runner. |

## How an answer reaches the browser

```mermaid
sequenceDiagram
    participant B as Browser
    participant A as FastAPI
    participant D as SQLite
    participant W as Worker
    participant O as Local Ollama

    B->>A: Submit question, chat ID, scope, and request ID
    A->>D: Validate ready source IDs and commit turn plus queued job
    A-->>B: Return 202, turn ID, and status URL
    W->>D: Claim job, read saved scope, eligible passages, and earlier questions
    opt Ordinary, selected-source, or comparison search
        W->>O: Embed the query with MiniLM
        O-->>W: Normalized query vector
    end
    W->>D: Publish selected passages and set evidence_ready
    B->>A: Poll the current workspace
    A->>D: Read documents, chat list, and active chat history
    A-->>B: Links to matching passages are available
    opt Candidate excerpts are present
        W->>O: Write an answer grounded in numbered excerpts
        O-->>W: Return answer text, excerpt IDs and missing-evidence flag
    end
    W->>D: Validate and store answer, gap, or failure
    B->>A: Poll for the terminal turn state
    A-->>B: Cited answer, evidence gap, or retryable failure
    B->>A: Open a citation
    A->>D: Read the cited chunk and adjacent chunks in the same document
    A-->>B: Extracted passage and original-page or paragraph context
```

A normal turn can use up to two earlier completed questions from the same chat that share a source with the current scope. For short references such as “they” or “again,” retrieval can append part of the latest matching question to the embedding input. The generator receives the matching earlier questions and the current retrieved excerpts. It can only cite IDs constructed for the current turn.

## How data is stored

| Record | What it represents |
| --- | --- |
| Notebook and conversation | One seeded notebook, its original chat, and any new chats. The browser displays a title derived from a chat’s first question. |
| Document | Source metadata, a SHA-256 content hash for deduplication, indexing status, and parser or extraction details. |
| Passage | An ordered chunk linked to one document. Exact extracted text, a normalized search string, a page or paragraph locator, and a tagged float32 vector are stored together. |
| Turn and turn sources | The user question and its chat, the submitted scope and eligible source IDs, the idempotency key, and the result or error. |
| Evidence | An ordered mapping from internal citation IDs to retrieved passages. The UI uses the mapping for review links while the turn runs and inline citation links in the answer. |
| Job | A queued or claimed indexing or answering job with its target, status, timings, and failure code. |

The worker indexes one PDF page or TXT paragraph at a time, splitting long sections into chunks near 540 characters with a short overlap. It uses small batches with Ollama’s embedding truncation disabled. Sections that exceed the model context are split further. Search checks the stored embedding identity before comparing vectors. The reader can display an exact passage without embedding a query.

For ordinary search, the ranker considers the top eight cosine matches, filters near-duplicates from the same document, and keeps up to five. Comparison applies this procedure independently to each of two sources and keeps up to two per source. If the model flags missing evidence for a side, the answer displays an evidence gap for that side. Invalid excerpt IDs or mismatched sides fail validation, leaving retrieved evidence available to inspect or use for a retry. Schema and citation checks do not verify the factual support of the free-written answer. The diagram shows the default local answer provider; OpenRouter can replace the answer-generation call while embeddings remain local.

## Local API

The [interactive API reference](http://127.0.0.1:8765/docs) is available while the backend runs.

| Method and path | Purpose |
| --- | --- |
| `GET /api/workspace?conversation_id={id}` | Read notebook metadata, shared sources, chat list, and turns for the requested chat. Omitting the query returns workspace metadata without turn history. |
| `PUT /api/conversations/{id}` | Create a chat by ID. Repeating the request with the same ID preserves the existing chat. |
| `GET /api/runtime` | Check if the configured local model tags are available. |
| `POST /api/documents`, `POST /api/samples` | Enqueue one multipart upload, or load the sample corpus. |
| `GET /api/documents/{id}`, `POST /api/documents/{id}/retry`, `DELETE /api/documents/{id}` | Read source state, retry indexing, or remove the source and invalidate dependent output. |
| `GET /api/documents/{id}/original` | Return the bytes of the ready upload. The PDF viewer uses a page fragment such as `#page=7`. |
| `GET /api/turns?conversation_id={id}`, `POST /api/turns` | Read a chat’s turns or submit a question. Submissions without a conversation ID use the original chat. |
| `GET /api/turns/{id}`, `POST /api/turns/{id}/retry` | Read or retry a single turn. |
| `GET /api/passages/{id}` | Read a cited chunk and its neighboring indexed chunks. When an original is available, return the physical PDF page or text around the cited chunk from its original TXT paragraph. |

## Possible hosted deployment

A future hosted edition would separate the web API, ingestion workers, and model serving. On AWS, one option is to serve the web application and API behind managed HTTPS, store original uploads in private S3 with explicit retention, and process queued uploads through SQS. Use PostgreSQL and pgvector for notebook records and embeddings. Deploy the model service privately and measure concurrency, latency, cost, and accuracy before choosing compute.

Before sharing a deployment, add account authentication, authorization per tenant and notebook, encryption, resource quotas, and tested deletion across originals, indexes, and backups. Keep inference traces free of document text by default. Rollout checks should cover fixture quality, queue recovery, database restore, and deletion.
