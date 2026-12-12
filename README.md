# DocLens

DocLens is a local research notebook for asking questions about PDFs and text notes. It shows the retrieved passages while an answer is still running. Each citation opens the extracted passage and its surrounding context, so you can check the result against the source.

- Upload documents with the paperclip in the composer, the **Add sources** button in the sidebar, or drag and drop into **Sources**.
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
2. Select **Try sample sources** in **Sources** to load two fictional studies and a note.
3. Ask “How many word pairs did each group recall after seven days?” Open a citation and choose **Ask about this passage** for a follow-up, or choose **Compare sources** from a document’s action menu.

On mobile, tap **DocLens** to open Chats and Sources. DocLens creates `.doclens/workspace.sqlite3` and a staging directory on first launch. See [configuration and recovery](docs/wiki/Operations.md) for a separate notebook, an alternate Ollama port, or frontend development.

## Architecture

The diagram shows the processes and storage used in the local release. The arrows describe the control and data flow within one computer.

```mermaid
flowchart TB
    Browser["Browser · React and TypeScript<br/>Chats, Sources, composer, evidence reader"]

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
        Staging[("Staged upload files")]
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
4. **Publish evidence first.** The worker searches only the recorded source IDs and uses exact cosine similarity. It keeps up to five distinct passages for ordinary search or up to two per source for a comparison. A passage-scoped question uses the selected passage directly. The worker stores evidence before calling the answer model, so previews can appear while the model runs.
5. **Assemble and cite.** DocLens gives Qwen3 numbered excerpts and asks it to select IDs or flag a gap. The backend verifies the schema, the IDs, and comparison-side ownership. It copies the selected text and citation locations from the retrieved data. Opening a citation shows the extracted passage and its neighboring chunks.
6. **Keep state across refreshes.** The browser polls SQLite-backed workspace snapshots through FastAPI. A generation failure leaves the retrieved evidence available for retry. Source removal clears affected answers and evidence, while the original questions stay in their chats. The original file remains on disk.

The [architecture wiki](docs/wiki/Architecture.md) expands on the API, the answer sequence, job recovery, and what a hosted deployment would require.

## Verification

~~~powershell
uv run --project backend --locked pytest backend
npm.cmd --prefix frontend run lint
npm.cmd --prefix frontend run build
uv run --project backend --locked python eval/run.py --output .doclens/evaluation.json
~~~

The evaluation needs a ready Ollama server and an existing output directory. It creates an isolated notebook, runs 14 labeled questions, and writes retrieved locations, scope checks, abstention results, and timings. Add `--case recall-counts` to run a smaller check. See [measured results and limitations](eval/RESULTS.md) and [fixture expectations](eval/cases.json).

Earlier browser captures show [evidence during generation](docs/screenshots/evidence-first.png), [the citation reader](docs/screenshots/citation-reader.png), and [a passage-scoped draft on mobile](docs/screenshots/mobile-passage-scope.png).

## Limits

- One notebook per workspace with multiple chats and up to 40 shared sources. Each file can be up to 15 MiB. Indexing accepts up to 100 PDF pages and 4,000 passages per source.
- Use an OCR export for scanned PDFs. Reading order, tables, equations, and diagrams may lose meaning during text extraction.
- Changing the embedding model tag or digest requires removing and re-uploading incompatible sources for ordinary retrieval.
- Citations confirm where text came from. Relevance and completeness still need review against the original source.
- The local app assumes a trusted machine and a loopback-only deployment. [Security and data handling](SECURITY.md) covers what it stores, what deletion removes, and how to report a vulnerability.
