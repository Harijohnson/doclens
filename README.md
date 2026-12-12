# DocLens

DocLens is a local research notebook for asking questions about PDFs and text notes. You can open matching passages while an answer is running. The link icons in the finished answer open Evidence and highlight the quoted text. From there, jump to the cited page of the original PDF or read the quote in its original TXT paragraph inside DocLens.

- Upload documents with the paperclip in the composer, the upload button in the sidebar, or drag and drop into **Documents**.
- Search all ready sources, a selection, one cited passage, or two sources in comparison mode.
- Keep separate chats in one shared source library. Chat titles come from the first question, and follow-up context stays in its own chat.
- Run the browser, application, database, and models on one computer.

[User guide](docs/wiki/Home.md) · [Architecture and API](docs/wiki/Architecture.md) · [Operations and troubleshooting](docs/wiki/Operations.md) · [Security](SECURITY.md) · [Evaluation results](eval/RESULTS.md)

## Results from the evaluated build

Measured on the target Windows laptop (four-core i5-1035G1, 8 GB RAM, CPU-only inference, Ollama 0.40.21) using the repeatable runner over 14 labeled questions on the fictional sample corpus.

| Measure | Result |
| --- | --- |
| Evidence stayed within the submitted scope | **14 of 14** cases |
| Expected sources retrieved | **10 of 11** labeled locations; **2 of 2** comparison cases reached both sources |
| Correct abstentions (up from 0 of 3 in the baseline) | **2 of 3** |
| Time from question to first visible evidence | **1.66 s median** |
| Time to a terminal answer | 29.24 s median (1.67–65.17 s range) |
| Index all three sample sources | 2.72 s |

![DocLens evaluation results chart](docs/screenshots/eval-results.svg)

DocLens publishes retrieved passages as clickable evidence before the answer is generated, so reviewers see *where* the answer will come from in about 1.7 seconds. The full per-case results, failure notes, and earlier baselines are in [eval/RESULTS.md](eval/RESULTS.md); the fixture expectations are in [eval/cases.json](eval/cases.json). This is a small synthetic check, not a claim about general accuracy.

## Quick start on Windows

Install Python 3.12, [uv](https://docs.astral.sh/uv/getting-started/installation/), Node.js 24, and [Ollama for Windows](https://ollama.com/download/windows). If Ollama Desktop is already running, quit it from the system tray before starting the server with these settings.

In one PowerShell window, start Ollama on loopback.

~~~powershell
$env:OLLAMA_HOST = "127.0.0.1:11434"
$env:OLLAMA_NO_CLOUD = "1"
$env:OLLAMA_NUM_PARALLEL = "1"
$env:OLLAMA_MAX_LOADED_MODELS = "1"
ollama serve
~~~

In a second PowerShell window, run these commands from the repository root. The model downloads and dependency installs need network access.

~~~powershell
ollama pull all-minilm:22m
ollama pull qwen3:1.7b
uv sync --project backend --locked
npm.cmd --prefix frontend ci
npm.cmd --prefix frontend run build
uv run --project backend --locked uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8765 --no-access-log
~~~

1. Open [DocLens](http://127.0.0.1:8765/) and wait for **Local models ready** in the sidebar.
2. Select **Try example documents** in **Documents** to load two fictional studies and a note.
3. Ask “How many word pairs did each group recall after seven days?” Open a link in the answer and choose **Ask about this passage** for a follow-up, or choose **Compare documents** from a document’s action menu.

On mobile, tap **DocLens** to open Chat history and Documents. DocLens creates `.doclens/workspace.sqlite3` and stores local copies of uploaded files under `.doclens/staging/`. See [configuration and recovery](docs/wiki/Operations.md) for a separate notebook, an alternate Ollama port, or frontend development.

## Answer provider settings

Open **Settings** in the sidebar. Ollama is the default. To use a cloud answer model, select **OpenRouter**, enter your API key, choose a model or type its ID, and save. The app remembers each provider's model and stores the key in the local workspace SQLite database in plaintext. Treat copies and backups of that database as credentials.

With OpenRouter selected, answer generation sends the question, prior questions used for context, source names, and retrieved excerpts to OpenRouter. Keep Ollama running with the embedding model for document indexing and search. You can switch providers without re-indexing documents.

## Architecture

The diagram shows the processes and storage used in the local release. The arrows describe the control and data flow within one computer.

```mermaid
flowchart TB
    Browser["Browser · React and TypeScript<br/>Chat history, documents, composer, evidence"]

    subgraph App["DocLens process"]
        API["FastAPI · 127.0.0.1:8765<br/>Serve app, validate input, return workspace state"]
        Worker["Single background worker<br/>Claim persisted jobs"]
        Index["Index source<br/>Extract and chunk PDF pages or TXT paragraphs"]
        Retrieve["Retrieve evidence<br/>Search saved scope or use one exact passage"]
        Answer["Build cited answer<br/>Validate excerpt IDs and resolve citations"]
        API -.->|"Wake worker"| Worker
        Worker -->|"Index job"| Index
        Worker -->|"Answer job"| Retrieve
        Retrieve -->|"After evidence is saved"| Answer
    end

    subgraph Data["Local workspace"]
        Staging[("Uploaded originals")]
        Database[("SQLite in WAL mode<br/>Sources, passages, vectors, chats, turns, evidence, jobs")]
    end

    subgraph Runtime["Local Ollama runtime"]
        Embed["all-minilm:22m<br/>Document and query embeddings"]
        Generate["qwen3:1.7b<br/>Select excerpt IDs and flag missing evidence"]
    end

    Browser <-->|"Uploads, questions, polls and citations"| API
    API -->|"Stage upload"| Staging
    API <-->|"Save request and job · read state"| Database
    Worker <-->|"Claim queued jobs"| Database
    Index -->|"Read staged file"| Staging
    Index <-->|"Passage embeddings"| Embed
    Index -->|"Publish passages and vectors"| Database
    Retrieve <-->|"Read saved scope · publish previews"| Database
    Retrieve <-->|"Query embedding"| Embed
    Answer <-->|"Excerpts and selected IDs"| Generate
    Answer -->|"Store answer, gap, or failure"| Database
```

### How it works

1. **Upload and queue.** FastAPI checks file type and size, hashes the upload, and stages it under a generated ID. An identical file reuses the existing source. A new source and its indexing job are committed together in SQLite.
2. **Index with locations.** The worker extracts text by PDF page or UTF-8 text paragraph. It retains extracted text for the reader and normalizes a separate copy for retrieval. Ollama embeds the passages with MiniLM. DocLens commits the passages and normalized float32 vectors before marking the source ready.
3. **Save the question and scope.** FastAPI records the question, chat ID, and permitted ready sources with the answer job. The same request ID can safely recover an interrupted network submission when its payload matches. Later changes to source selection affect future questions.
4. **Publish evidence first.** The worker searches only the recorded source IDs and uses exact cosine similarity. It keeps up to five distinct passages for ordinary search or up to two per source for a comparison. A passage-scoped question uses the selected passage directly. The worker stores evidence before calling the answer model, so links to matching passages can appear while the model runs.
5. **Assemble and cite.** DocLens gives Qwen3 excerpts keyed by ID and asks it to select IDs or flag a gap. The backend verifies the IDs and the comparison sides. The Evidence panel highlights the cited text. PDF citations provide a direct link to the physical page in the saved upload. TXT citations show the original paragraph around the quote.
6. **Keep state across refreshes.** FastAPI serves saved workspace state from SQLite. A generation failure leaves the retrieved evidence available for retry. Source removal clears affected answers, evidence, and DocLens's local upload copy. The user's questions and original file stay where they were.

The [architecture wiki](docs/wiki/Architecture.md) expands on the API, the answer sequence, job recovery, and what a hosted deployment would require.

## Approach and decisions

The table records what is implemented and where. The reasons behind these choices, and the trade-offs, are covered in [plan.md section 3](plan.md#3-system-architecture) and in the [engineering rationale](#engineering-rationale).

| Area | Choice in this repo | Where |
| --- | --- | --- |
| LLM | `qwen3:1.7b` through local Ollama for excerpt selection and answer writing. Optional cloud answer model through OpenRouter; the embedding model stays local. | `backend/app/research/providers.py`, [Answer provider settings](#answer-provider-settings) |
| Embedding model | `all-minilm:22m` (384-dimensional float32) through local Ollama, embedded in batches of eight. | `backend/app/research/providers.py`, `backend/app/ingestion/extract.py` |
| Vector storage | Passages and their vectors live in SQLite; retrieval is exact cosine similarity with NumPy — no separate vector database. | `backend/app/storage/db.py`, `backend/app/research/pipeline.py` |
| Chunking | Chunks stay inside a PDF page or a TXT paragraph, up to 540 characters with overlap, split on sentence or whitespace boundaries, each keeping its one-based page/paragraph locator. | `backend/app/ingestion/extract.py`, [`plan.md` section 5](plan.md#5-document-ingestion) |
| Retrieval | Top five passages for ordinary or selected-source search, two per source in comparison mode, a single exact passage for passage follow-ups (no query embedding). Retrieval never leaves the scope saved with the question. | `backend/app/research/pipeline.py` |
| Orchestration | FastAPI and Pydantic boundaries; one background worker claims persisted SQLite jobs; evidence is committed before generation starts. | `backend/app/main.py`, `backend/app/worker.py` |
| Prompt and context | The system prompt treats source text as untrusted data, requires excerpt IDs keyed to provided evidence, and flags missing evidence; output follows a strict JSON contract that the backend re-validates. | `backend/app/research/pipeline.py` |
| Guardrails | Server-side scope snapshots, citation IDs resolved against the saved evidence, strict response schema validation, embedding-model compatibility check, loopback-only origin checks, and transactional source deletion that clears dependent answers. | `backend/app/main.py`, `backend/app/research/pipeline.py`, [SECURITY.md](SECURITY.md) |
| Quality | 17 pytest tests for the critical invariants and a 14-case labeled evaluation with measured results. | `backend/tests/test_workspace.py`, `eval/`, [measured results](eval/RESULTS.md) |
| Observability | Request and turn IDs, safe error codes, counts, stage durations, and model versions in logs; question text, prompts, and extracted text are excluded from diagnostics. | [`plan.md` section 9](plan.md#9-local-operation-and-engineering-standards) |

## Productionizing on a hyperscaler

The weekend release runs entirely on one laptop. `plan.md` section 12 records a concrete path to a managed deployment (AWS used as the example): build and deploy the React bundle with FastAPI behind a managed HTTPS endpoint; move document storage to private object storage with a durable queue and separate workers; move search metadata from SQLite to managed PostgreSQL with pgvector; host embedding and generation privately on appropriately sized compute; and add authentication, tenant authorization, encryption, backups, rate limits, and deletion across every store. It assumes an authorized switch from local-only operation to private hosted infrastructure. See [the production outline in plan.md](plan.md#12-submission-and-production-outline).

## Verification

~~~powershell
uv run --project backend --locked pytest backend
npm.cmd --prefix frontend run lint
npm.cmd --prefix frontend run build
uv run --project backend --locked python eval/run.py --output .doclens/evaluation.json
~~~

The evaluation needs a ready Ollama server and an existing output directory. It creates an isolated notebook, runs 14 labeled questions, and writes retrieved locations, scope checks, abstention results, and timings. Add `--case recall-counts` to run a smaller check. See [measured results and limitations](eval/RESULTS.md) and [fixture expectations](eval/cases.json).

## Screenshots from a live run

These screenshots were captured in Chrome against the local DocLens backend and Ollama. The [GovInfo pocket edition](https://www.govinfo.gov/content/pkg/CDOC-116sdoc3/pdf/CDOC-116sdoc3.pdf) was uploaded as a PDF, and the [Project Gutenberg Declaration of Independence](https://www.gutenberg.org/cache/epub/1/pg1.txt) was uploaded as plain text.

| Screenshot | What it shows |
| --- | --- |
| [Passages while the answer runs](docs/screenshots/evidence-first.png) | Real matches for a question about how often the U.S. House of Representatives is elected. The review links are available while Ollama prepares the answer. |
| [Linked PDF excerpt](docs/screenshots/citation-reader.png) | The Evidence panel highlights the two-year election interval and links directly to Page 7 of the original PDF. |
| [Original TXT on mobile](docs/screenshots/mobile-passage-scope.png) | Evidence displays Paragraph 25 of the Declaration from the TXT upload and highlights the sentence cited in the answer. |

### UI captures

| Screenshot | What it shows |
| --- | --- |
| ![Chat on desktop](docs/screenshots/chat_pc_screen.png) | The chat view in a desktop browser. |
| ![Evidence view on desktop](docs/screenshots/proof_pc_screen.png) | The evidence (“proof”) view in a desktop browser. |
| ![Chat on mobile](docs/screenshots/chat_mobile_screen.png) | The chat view at a mobile viewport. |

## Limits

- One notebook per workspace with multiple chats and up to 40 shared sources. Each file can be up to 15 MiB. Indexing accepts up to 100 PDF pages and 4,000 passages per source.
- Use an OCR export for scanned PDFs. Reading order, tables, equations, and diagrams may lose meaning during text extraction.
- To restore original-file access for an older document, upload the same file again. Its index, citations, and existing answers are reused.
- Changing the embedding model tag or digest requires removing and re-uploading incompatible sources for ordinary retrieval.
- Citations confirm where text came from. Relevance and completeness still need review against the original source.
- The local app assumes a trusted machine and a loopback-only deployment. [Security and data handling](SECURITY.md) covers what it stores, what deletion removes, and how to report a vulnerability.

## Engineering rationale


### 1. Key technical decisions

DocLens is a local, single-machine application, so I deliberately kept the stack simple: React with Vite for the front end, FastAPI for the API, and SQLite for persistence. I made the answer model configurable — a local model through Ollama by default, with a cloud model through OpenRouter as an option — so the product works fully offline but can still use a hosted model when the user prefers one.

Instead of building a thin wrapper around an LLM, I started from how the application would actually be used: by students and anyone who works with documents, a group already comfortable with AI chat platforms. That drove two product decisions — a fully responsive interface that works as well on a phone as on a laptop, and a familiar chat-based look and feel so there is no learning curve. The trade-off I accepted is scope: everything runs on one computer, so the release has a single local database and no multi-user features.

### 2. Engineering standards

I treated the repository as a shared, long-lived artifact: anyone who picks it up — a teammate or an AI agent — should be able to see what was planned and how each part was built. That meant planning the architecture before writing code, carrying the design forward in `plan.md`, and watching for tech debt as features grew.

The standards that made it into the release are: typed FastAPI and Pydantic boundaries between frontend and backend, transactional jobs and source deletion, server-side validation of scope and citations, locked dependencies, and deterministic tests with isolated data and model stubs. I deliberately deferred authentication and a verified container deployment — the release binds to loopback on a trusted machine, so they add operational cost without protecting anything in this deployment.

### 3. AI-assisted development

I built most of the code with AI coding assistants — Codex and bis-code — but used them as careful pair programmers rather than autonomous builders. Before a line of code, I planned the product in detail and studied an existing product (Google NotebookLM) to understand the workflow and what users expect; only then did I choose the stack and decide which features matter.

My working rules: give an agent one behaviour at a time with the constraints, the plan, and a way to verify each slice; never let it scaffold the whole product in a single prompt; and review and refine everything that comes back. These rules, including explicit do's and don'ts, are recorded for future contributors in [`plan.md` section 13](plan.md#13-guidance-for-a-coding-agent).

### 4. Evaluation and what it changed

I judged the product the way a user would rather than the way a demo would: a quality product you can actually experience, not a wrapper that works only on paper. That pushed me to design the UI and UX deliberately and to evaluate real answers instead of just happy paths.

The measured run in [`eval/RESULTS.md`](eval/RESULTS.md) shows retrieval stayed inside the submitted scope in all 14 cases and both comparison cases reached both sources, while correct abstentions improved from 0 of 3 in the earlier baseline to 2 of 3 in the current run. _[Add one or two sentences of your own: which failure case taught you the most and what you changed because of it — for example the invented average age, the missed abstentions, or the out-of-scope study answer.]_

### 5. With more time

In priority order: multilingual support, so documents and questions in other languages work as well as English; vision, so DocLens can understand images and explain them instead of skipping them; and, longer term, fine-tuning a model on this retrieval-and-citation task to improve answer quality and grounding.
