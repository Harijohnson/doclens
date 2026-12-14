# Operations and troubleshooting

[Windows quick start](../../README.md#quick-start-on-windows) · [User guide](Home.md) · [Architecture](Architecture.md) · [Security](../../SECURITY.md)

## Configuration

Set application variables in the PowerShell window that starts FastAPI. Set Ollama server variables in the window that starts Ollama.

| Application variable | Default | Purpose |
| --- | --- | --- |
| `DOCLENS_DATA_DIR` | `.doclens` under the repository root | Holds `workspace.sqlite3` and the original uploads in `staging/`. Use another directory to start a separate workspace. |
| `DOCLENS_OLLAMA_PORT` | `11434` | Port for the Ollama client at `127.0.0.1`. Match a custom `OLLAMA_HOST` port if you set one. |
| `DOCLENS_EMBEDDING_MODEL` | `all-minilm:22m` | Model tag recorded with indexed vectors. Re-upload affected documents after a tag or digest change. |
| `DOCLENS_ANSWER_MODEL` | `qwen3:1.7b` | Default local model tag for writing answers with excerpt citations. Model tags must be explicit and local. |
| `DOCLENS_QUEUE_LIMIT` | `16` | Maximum queued jobs, shared by uploads and questions. The worker runs one job at a time. |

Use one backend process per data directory. To change a model or data directory, stop the backend before restarting with the new settings. When moving a workspace, stop its backend and copy the whole directory so the database, SQLite sidecars if present, and pending uploads stay together. Backup copies require the same protection as the live data.

## Frontend development

Keep FastAPI running on `127.0.0.1:8765` and run Vite in another window.

~~~powershell
npm.cmd --prefix frontend run dev
~~~

Open the local Vite address. Vite proxies `/api` to FastAPI on port 8765. To test the build served directly by FastAPI, run `npm.cmd --prefix frontend run build` and open [the app](http://127.0.0.1:8765/).

## Recover a failed job

| Symptom | Check and action |
| --- | --- |
| **Ollama offline** | Start Ollama on loopback and check the port in both shells. |
| **Models needed** | Pull the model tags configured for DocLens. If you have multiple Ollama installations, check that the server and CLI use the same model store. |
| Scan or unreadable PDF | Upload an OCR export with extractable text. If only some pages can be parsed, DocLens reports the number of pages that produced text. |
| Embedding model changed | Remove and re-upload affected sources to rebuild their vectors with the current tag and digest. Review the removal confirmation before proceeding. |
| Question failed with evidence visible | Read the retrieved passages, then use **Retry answer** if the runtime is ready. The retry uses the saved scope and can reuse already committed evidence. |
| Original unavailable in Evidence | Upload the same file again and reopen the passage. DocLens matches the file by content and reuses existing citations. |
| Indexing was interrupted | Use **Retry indexing** if the app kept the uploaded file. If the file is unavailable, remove the failed document and re-upload it. |
| Turn stays queued | Another job can be using the single worker. Check the active indexing and answer states and wait for the earlier job to finish. |

On restart, the application marks work that was in progress as interrupted and can still claim jobs that were queued. A late job cannot commit output after the source or its job is invalidated. Read [the security policy](../../SECURITY.md#removal-and-retention) before treating removal as a retention control.

## Verification workflow

Use [the README commands](../../README.md#verification) for the API tests, lint, build, and fixture evaluation. For behavior changes, use an isolated data directory and check upload, source scope, chat switching, evidence before answer completion, citation focus return, and source removal. For layout changes, check the sidebar and evidence reader at desktop and phone widths. Use only fictional documents for tests and screenshots intended for sharing.
