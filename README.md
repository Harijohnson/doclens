# DocLens

DocLens is a local research notebook. Upload a text-based PDF or UTF-8 note and ask a question to find cited excerpts. Open a citation to read the original extracted text and its neighbors. You can ask about that exact passage or compare two sources in the same conversation.

## Run on Windows

Install Python 3.12, [uv](https://docs.astral.sh/uv/getting-started/installation/), Node.js 24, and [Ollama for Windows](https://ollama.com/download/windows).

Start Ollama in its own PowerShell window. If the desktop app is already running, quit it from the system tray first so these settings apply to the server.

~~~powershell
$env:OLLAMA_HOST = "127.0.0.1:11434"
$env:OLLAMA_NO_CLOUD = "1"
$env:OLLAMA_NUM_PARALLEL = "1"
$env:OLLAMA_MAX_LOADED_MODELS = "1"
ollama serve
~~~

From a second PowerShell window at the project root, pull the models and build the app.

~~~powershell
ollama pull all-minilm:22m
ollama pull qwen3:1.7b
uv sync --project backend --locked
npm.cmd --prefix frontend ci
npm.cmd --prefix frontend run build
uv run --project backend --locked uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8765 --no-access-log
~~~

Open [DocLens](http://127.0.0.1:8765/). The header reports when both local models are ready. **Try sample sources** loads two fictional learning studies and a note. Ask “How many word pairs did each group recall after seven days?” Open a citation and choose **Ask about this passage** to follow up. To compare, use a source’s actions menu or the composer’s scope menu.

The app creates \`.doclens/workspace.sqlite3\` and a staging folder on first launch. Set \`DOCLENS_DATA_DIR\` to an unused local directory for a fresh notebook. \`DOCLENS_OLLAMA_PORT\` can point to a different port on the same machine. Run one DocLens backend process per directory. For frontend development, run the same backend plus \`npm.cmd --prefix frontend run dev\` and open the Vite URL it prints. Vite proxies API calls to loopback port 8765.

## How it works

1. The React and shadcn/ui workspace sends uploads and questions to FastAPI. SQLite records an upload or submitted source scope and its job in the same transaction.
2. A single worker extracts PDFs page by page and TXT files paragraph by paragraph. It chunks within each locator, embeds normalized text with MiniLM, and commits the vectors and searchable passages together. The reader uses the separate extracted-text field.
3. Retrieval filters to the saved scope, then ranks normalized float32 vectors by exact cosine similarity. Comparison ranks each source independently. Exact-passage mode uses the chosen passage directly. Up to five distinct passages are committed for preview before generation.
4. Ollama selects excerpt IDs from the retrieved passages and indicates when the answer is incomplete. FastAPI copies the selected text and its citations from the indexed passages, checks the source of each comparison excerpt, and adds an evidence-gap message where needed.
5. The browser polls while work is active. A model failure preserves the published evidence for retry. Source removal clears dependent generated text and evidence in the same transaction, including passages that the answer did not cite.

The worker uses short SQLite WAL transactions and keeps parsing and inference outside them. Ollama calls go only to the configured loopback port. The browser uses bundled fonts. App diagnostics record model identifiers, job IDs, stage timing, and failure codes.

## Verification

~~~powershell
uv run --project backend --locked pytest backend
npm.cmd --prefix frontend run lint
npm.cmd --prefix frontend run build
uv run --project backend --locked python eval/run.py --output .doclens/evaluation.json
~~~

Run the evaluation after creating the local data folder or choose an existing local output directory. The runner creates its own temporary notebook. It reports retrieval coverage, scope, abstention, and timings for the 14 cases in [the evaluation set](eval/cases.json). Use \`--case\` to repeat a case by ID. See [measured results](eval/RESULTS.md) for the Windows checks and remaining model errors.

The browser checks covered upload, refresh during generation, keyboard navigation, citation focus return, passage scope at 390 px, comparison, and source removal. The browser completed the flow with non-loopback requests blocked. Screenshots from that run show [evidence during generation](docs/screenshots/evidence-first.png), [the citation reader](docs/screenshots/citation-reader.png), and [a passage-scoped draft on mobile](docs/screenshots/mobile-passage-scope.png).

## Limits

- One local notebook and conversation, up to 40 sources, 15 MiB per file, 100 PDF pages, and 4,000 passages per source.
- Scans require an OCR export. Complex PDF reading order, diagrams, equations, and tables can lose meaning in plain-text extraction.
- Files are indexed with the embedder’s tag and digest. If that model changes, remove and re-upload the affected sources before searching them.
- Deletion clears app-managed records and staging copies. It leaves the original file in place and does not provide forensic erasure of SQLite, filesystem, or backup history.
- Search and excerpt selection depend on the local models. A quoted passage can be beside the point, and source text can itself be inaccurate or incomplete.

## Production outline

On AWS, serve the React build and API behind a managed HTTPS endpoint. Write originals to private S3 storage with explicit retention and use a durable SQS queue for idempotent ingestion workers. Move notebook metadata and vectors to RDS PostgreSQL with pgvector. Add authenticated tenant scoping to every query and privately serve both models on benchmarked compute. Set upload and inference quotas, measure indexing and evidence-ready latency, and test deletion across object storage, indexes, and backups. Use the fixture evaluation in rollout gates. This repository targets native local operation.
