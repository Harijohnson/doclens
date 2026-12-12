# DocLens security policy

## Report a vulnerability

Use **Report a vulnerability** under the repository’s **Security and quality** tab when private vulnerability reporting is available. Otherwise, open an issue asking the maintainer for a private reporting channel and keep technical details out of the public issue. [GitHub guidance on private reporting](https://docs.github.com/en/code-security/how-tos/report-and-fix-vulnerabilities/report-privately)

Include the affected commit, operating system, relevant model tags, expected and observed behavior, and the impact. Reproduce the issue with fictional files where possible. Share sanitized logs through the private channel. Keep real source documents, questions, credentials, embedding data, and workspace databases out of public reports.

## Deployment boundary

The supported deployment is one notebook on a trusted machine, with FastAPI and Ollama listening on loopback. Use the loopback commands in [the README](README.md#quick-start-on-windows). The app assumes that anyone who can reach its local API may access and modify the notebook. Shared or remote deployment requires authentication, authorization, and a separate data protection design. [Hosted design outline](docs/wiki/Architecture.md#possible-hosted-deployment)

| Area | Current behavior |
| --- | --- |
| Local API | FastAPI checks the Host header against the application allowlist. For writes, it rejects cross-site browser requests and any supplied Origin that differs from the request origin. These checks are designed for local browser access. |
| Local inference | The client uses `127.0.0.1` on the configured port and ignores environment proxies. It requires explicit model tags and rejects tags containing `cloud`. Start Ollama with `OLLAMA_NO_CLOUD=1` as shown in the README. Model downloads and dependency installation are separate setup steps. |
| Uploads | A file can be PDF or UTF-8 TXT and is capped at 15 MiB. The server checks the PDF header, rejects empty input, uses generated IDs for staging paths, and limits PDF pages and indexed passages. PDF parsing runs in the backend process under the same OS account. |
| Retrieved text | The pipeline treats document text as evidence and gives the answer model no browsing or execution tools. The browser renders source text as text. The backend validates selected excerpt IDs and comparison sides before resolving citations. The model can still choose irrelevant or incomplete excerpts. |
| Storage | SQLite stores document names, extracted passages, embeddings, chat questions, answers, citations, and jobs. DocLens keeps uploaded originals in the workspace's `staging/` folder for PDF page links and original TXT context. The local original-file endpoint returns ready uploads with `Cache-Control: no-store`. Browser session storage holds drafts and the selected chat. File protection depends on the operating system and storage configuration. |
| Logs | Normal application diagnostics record operational metadata such as job identifiers, model identities, timings, and error categories. Review logs before sharing, especially when using development or debug tooling. |

## Removal and retention

Removing a source deletes its database rows, extracted passages, vectors, and the app-owned upload copy. DocLens invalidates affected work and clears dependent answers and evidence while keeping the user's questions, including any pasted text. The original file outside DocLens, existing exports, copies, and backups remain under your control. SQLite, filesystem, and backup history can retain earlier bytes. For collection-specific retention requirements, account for the workspace directory, browser storage, logs, and backup copies.
