# DocLens

DocLens is a local research notebook for asking questions about PDFs and text notes. You can open matching passages while an answer is running. The link icons in the finished answer open Evidence and highlight the quoted text. From there, jump to the cited page of the original PDF or read the quote in its original TXT paragraph inside DocLens.

- Upload documents with the paperclip in the composer, the upload button in the sidebar, or drag and drop into **Documents**.
- Search all ready sources, a selection, one cited passage, or two sources in comparison mode.
- Keep separate chats in one shared source library. Chat titles come from the first question, and follow-up context stays in its own chat.
- Run the browser, application, database, and models on one computer.

[User guide](docs/wiki/Home.md) · [Architecture and API](docs/wiki/Architecture.md) · [Operations and troubleshooting](docs/wiki/Operations.md) · [Security](SECURITY.md) · [Evaluation](eval/RESULTS.md)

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

## Limits

- One notebook per workspace with multiple chats and up to 40 shared sources. Each file can be up to 15 MiB. Indexing accepts up to 100 PDF pages and 4,000 passages per source.
- Use an OCR export for scanned PDFs. Reading order, tables, equations, and diagrams may lose meaning during text extraction.
- To restore original-file access for an older document, upload the same file again. Its index, citations, and existing answers are reused.
- Changing the embedding model tag or digest requires removing and re-uploading incompatible sources for ordinary retrieval.
- Citations confirm where text came from. Relevance and completeness still need review against the original source.
- The local app assumes a trusted machine and a loopback-only deployment. [Security and data handling](SECURITY.md) covers what it stores, what deletion removes, and how to report a vulnerability.
