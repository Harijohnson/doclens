# DocLens project plan

DocLens is a local research assistant for Option 1, **Chat With Your Docs**, in the [assignment brief](<Assignment - AI FDE.docx>). A researcher uploads papers and notes, asks questions, reads the retrieved passages while the model works, and opens citations to verify the answer. They can ask about a passage in the same conversation or compare what two papers say about one topic.

This is the implementation plan. Model quality, runtime, and memory use are hypotheses until measured on the target laptop. Keep changes to the plan with the project so the eventual README reflects what was actually built and learned.

## 1. Product scope

| Area | Decision |
| --- | --- |
| Reader | Someone researching a topic across 5–20 mostly prose English papers and notes |
| Target machine | Windows laptop with a four-core Intel i5-1035G1, 8 GB RAM, and Intel UHD integrated graphics |
| Time budget | A 12-hour core build with up to four hours for tuning, polish, and recording |
| Workspace | One persistent notebook and one default persistent conversation |
| AI | Embeddings and generation run through local Ollama after setup |
| Grounding | Use the permitted passages for factual claims. State when they cannot answer the question. |
| Answer presentation | Publish retrieved evidence as soon as it is available. Publish generated text after response and citation validation. |
| Citation | Filename, page or paragraph locator, exact extracted passage, and surrounding text |
| Follow-up | A passage can be attached explicitly to the next question from the existing composer. The scope stays visible until cleared. |
| Comparison | The user picks two sources and a specific topic. The answer draws on a separate search in each source. |
| Removal | Remove the source and generated answers that used it, including answers that saw its evidence without citing it. Preserve user questions. |
| Design | Paper-like reading surfaces and serif excerpts with modern, compact controls and a quiet accent color |

### Weekend release

- Upload digitally generated PDFs with extractable prose and UTF-8 text notes. Start with one file per request and let the browser submit several independently.
- Persist the source library, passages, vectors, and conversation across restarts.
- Support all-ready-source, selected-source, single-source, exact-passage, and two-source comparison requests through the same chat.
- Present a clear empty state, per-file progress, clickable evidence, insufficient-evidence responses, and recoverable errors.
- Deliver reproducible local setup, automated tests for the critical invariants, a small human-reviewed evaluation, application screenshots, and a candidate-authored account of the main decisions.

### Optional improvements

| Improvement | When it is worth doing |
| --- | --- |
| DOCX ingestion | After PDF and TXT ingestion are stable. Use ordered body paragraphs and headings as locations. |
| Sample notebook | Add if a small fictional corpus is already available for evaluation. Reuse those files. |
| Keyword or hybrid search | Add if evaluation exposes exact-term misses that keyword retrieval fixes. |
| Answer details panel | Surface a few useful facts such as scope, evidence count, and elapsed time if the core reader is polished. |
| Paper overviews | Add a section-aware workflow if users need whole-paper synthesis. Top passages alone can miss methods, results, and limitations. |
| Saved findings, original PDF viewer, additional notebooks | Revisit after the core research flow is demonstrated. Original PDF access would require a file retention decision. |
| OCR, full equation and table interpretation, multilingual retrieval, collaboration | Later work with separate acceptance criteria. |

## 2. Researcher walkthrough

Use the same small, fictional research corpus in the onboarding example, tests, and demo. Include a spaced-practice study, a second study with a different test interval, and notes with an exact term or identifier. Supply realistic page locations and intentionally leave at least one question unanswered by every source.

1. **Add sources.** Upload both papers and a note. Start asking questions as soon as the first source is ready. Each failed file explains what happened beside its own name.
2. **Ask across sources.** Ask “Does spacing out practice improve recall?” The chat preserves the source selection used for that question.
3. **Read while the model works.** A preview shows the retrieved text and its location. Open the passage and keep reading as the pending turn completes.
4. **Verify the result.** Click the citation next to the claimed effect. The reader highlights the extracted text and shows neighboring context.
5. **Ask about the passage.** Select **Ask about this passage**, then ask “Did they test again after a month?” If the passage reports seven days and gives no later measurement, say so. **Search this paper** or **Search selected sources** changes the scope visibly before rerunning.
6. **Compare two papers.** Ask how the two studies tested delayed recall. Show a cited finding for each paper and explain how different methods limit the comparison.
7. **Try a missing answer.** Ask for an unreported detail. Show what the selected passages do establish and where they fall short.
8. **Remove a source.** Confirm that removing a paper also clears answers that used it. Verify that unaffected turns remain and the same history appears after refresh.

## 3. System architecture

```mermaid
flowchart LR
    R["React and TypeScript workspace"] -->|"Local HTTP requests"| A["FastAPI"]
    A -->|"Store requests and serve status"| D[("SQLite on local disk")]
    A -->|"Notify worker of queued jobs"| W["One in-process worker"]
    W --> I["Parse and index documents"]
    W --> Q["Retrieve and answer questions"]
    I -->|"Create embeddings"| O["Ollama on loopback"]
    I -->|"Publish searchable passages"| D
    Q -->|"Read scope and commit evidence and answer"| D
    Q -->|"Embed query or generate answer"| O
    I -->|"Read and clean up the staged upload"| S["Local upload staging"]
```

### Stack and boundaries

| Layer | Starting choice | Reason |
| --- | --- | --- |
| Frontend | React, TypeScript, Vite, and a small style sheet or locally installed components | Familiar stack. The design mostly needs a readable chat, accessible controls, and an evidence drawer. |
| HTTP and validation | FastAPI and Pydantic | Typed boundaries that are easy to inspect through OpenAPI. |
| PDF and notes | pypdf and Python's UTF-8 text decoding | Preserve page or paragraph locations through an uncomplicated first parser. |
| Database | SQLite with versioned SQL migrations | One local file, transactional indexing and deletion, no database service to install. |
| Vector search | Exact cosine similarity with NumPy | Transparent and inexpensive at the expected scale. Two thousand 384-dimensional float32 vectors occupy about 3 MB before metadata. |
| Inference | Ollama installed natively on Windows | One local service for embedding and generation. Target CPU operation and measure actual performance. |
| Orchestration | Direct Python functions and a small worker | The UI gives us the search scope and expected workflow directly. |
| Release | Native local setup first, app container if time permits | The native path is the primary setup to verify on the 8 GB laptop. |

### Proposed repository layout

| Path | Responsibility |
| --- | --- |
| `frontend/` | Sources, chat, evidence reader, typed API client, theme, and UI state |
| `backend/app/api/` | Request schemas and HTTP handlers |
| `backend/app/storage/` | SQLite connections, migrations, and transactions |
| `backend/app/ingestion/` | File validation, extraction, normalization, chunking, and indexing |
| `backend/app/research/` | Search, context assembly, prompts, and answer validation |
| `backend/app/worker.py` | Execute a queued job and record its result |
| `backend/tests/` | Unit tests, API integration tests, and fixtures |
| `eval/` | Synthetic corpus, manually labeled questions, evaluation instructions, and measured results |
| `docs/` | Decision notes, screenshots, and productionization outline if they outgrow the README |
| `README.md` | Candidate-reviewed setup, architecture, decisions, limitations, and demo |

Add files as each feature reaches them. Keep the database, staged files, downloaded models, generated logs, and real research uploads outside tracked directories. A configurable local data directory makes it easy to run a fresh demo or isolate test state.

## 4. Persistence and work lifecycle

### Data model

| Record | Essential fields and relationships |
| --- | --- |
| Notebook | Stable ID, title, creation time. Seed a single notebook. |
| Conversation | Stable ID and notebook ID. Seed the workspace conversation. |
| Document | Notebook ID, sanitized display name, detected file kind, content hash, indexing state, page count when available, parser version, and timestamps. |
| Passage | Document ID, order, page or paragraph locator, optional heading, exact extracted text or offsets, normalized text, embedding bytes, dimension, and embedding model identity. |
| Turn | Conversation ID, input text, immutable submitted scope, selected passage or two comparison IDs when applicable, client request ID, stage, and the final answer if one was accepted. |
| Turn evidence | Turn and passage IDs, order, whether it was previewed or sent to the model, and final citation placement. This is also the dependency record for source deletion. |
| Job | Work type, target ID, attempt and status, retry key if used, timestamps, and a safe error code. |

Use foreign keys and index child references used for lookup and deletion. Enforce duplicate detection on notebook and content hash for admitted uploads. Use one vector format and record the model identity or digest plus dimension. If the embedding model changes, rebuild the index from stored searchable text before querying it with the new model.

Use a numbered migration or equivalent schema version for the initial database. Open SQLite connections on the threads that use them, enable foreign keys on each connection, and issue parameterized queries. Keep transactions short. WAL permits readers and a writer to operate concurrently, with one writer at a time. [SQLite WAL](https://sqlite.org/wal.html) · [SQLite foreign keys](https://sqlite.org/foreignkeys.html)

### Job stages and durability

| Workflow | Main states | Recovery |
| --- | --- | --- |
| Upload | `queued → indexing → ready` | Serve a specific `failed` state for invalid or unreadable input. A job interrupted by restart can be retried with the staged file if it is still available. Otherwise offer re-upload. |
| Question | `queued → retrieving → evidence_ready → answered` | A case with insufficient evidence ends in `insufficient_evidence`. Timeouts, invalid output, and runtime errors end in `failed`. A backend restart can mark unfinished work `interrupted`. |
| Source deletion | `removed` is a terminal state for affected output | A late worker verifies input availability and current attempt ID before saving. Invalidated jobs cannot publish a result. |

Commit a job and its document or turn together before acknowledging it. The worker reads queued jobs from SQLite, claims a job in a short transaction, and runs network calls to local Ollama or file parsing outside the transaction. Publish all passages and vectors and mark the document ready in one transaction. Keep queued jobs visible across refresh and backend restarts. Mark jobs that were in progress at restart as interrupted and expose recovery in the UI.

Start with one active job. A long indexing job can delay a question. Show the queued state and bound the pending workload with a configurable limit. Keep the API available during CPU and model work. An explicit retry should update the failed turn with an identifiable new attempt and preserve its submitted scope. A duplicate network request should resolve to the original turn using its client request ID.

### Source deletion

1. Present a confirmation describing that the source and affected answers will be removed.
2. Identify completed turns that reviewed or received passages from the source, including available previews and uncited prompt passages. Identify pending turns whose submitted scope includes the source.
3. In a single database transaction, invalidate pending work, clear generated text and evidence from affected responses, and delete the documents, passages, embeddings, and related source references. Keep the original user text and an **Answer removed with a source** marker.
4. Delete any app-owned staging copy and refresh the library and chat. Clear the reader or composer chip if its passage was removed.
5. Before an indexing or answering job commits, verify that its owning records and current attempt still exist and that the inputs remain eligible. This covers deletion during a model call.

User-authored text remains as entered, including any quotes pasted into questions. The local deletion applies to DocLens-managed data. The original file on disk remains under the user's control.

## 5. Document ingestion

### Accepted input and extraction

1. **Admit and stage.** Accept multipart upload, stream to an app-owned temporary file, and cap bytes while reading. For a starting limit, use 15 MB per file and 100 PDF pages, then adjust against representative sources. Derive the storage name from an internal ID and keep the user-provided filename as display metadata.
2. **Check and deduplicate.** Check the file type and expected structure, reject empty files, hash bytes during upload, and reuse the existing ready document for a matching upload. Return guidance for an existing indexing or failed item.
3. **Extract.** Read PDF pages in order and store the one-based position in the file for citations. Decode UTF-8 text with or without a byte-order mark and retain paragraph or line locations. Try at least one two-column paper before claiming support for its reading order. Label scanned PDFs or text extraction failures explicitly. If only some pages have usable text, mark partial extraction with an honest warning. [pypdf text extraction](https://pypdf.readthedocs.io/en/stable/user/extract-text.html)
4. **Preserve provenance.** Keep the extracted text that the reader will show. Use a separate normalized form for search. Collapse obvious whitespace noise and keep numbers, units, negation, headings, and source boundaries intact.
5. **Chunk.** Prefer heading, paragraph, and sentence boundaries. Keep PDF location mapping unambiguous by making baseline chunks page-local. Pack up to roughly 150–180 embedding tokens, with a small 20–30 token overlap when a section exceeds one chunk. Allow shorter, complete paragraphs. Start with a maximum around 220 tokens including heading and special-token headroom. The Ollama MiniLM build documents a 256-token context. [MiniLM model details](https://ollama.com/library/all-minilm:22m)
6. **Embed.** Use small batches, start with 8–16 passages per request, and disable silent truncation. Split inputs the embedding endpoint rejects and retry within a bounded size. Verify the batch length, vector dimensions, expected model identity, and finite values before committing. [Ollama embedding API](https://docs.ollama.com/api/embed)
7. **Publish and clean up.** Commit passages, vectors, and the ready status together. Remove temporary uploads after successful processing and clean up failed or abandoned staging files owned by the app. Retain extracted passages and locations for citations.

Choose a representative page and manually check that its stored locator and extracted text agree with the paper. Check chunk boundaries around an important qualification. When a result says “improved recall,” keep the measurement interval and population available so retrieval can distinguish it from a general conclusion.

## 6. Retrieval, prompt, and generation

### Local model baseline

| Role | First candidate | When to reconsider |
| --- | --- | --- |
| Generator | Quantized `qwen3:1.7b` through Ollama with thinking disabled | Validate against a handful of questions before building the full UI. Try `qwen2.5:1.5b` if the first model is too slow or the structured contract is unreliable. |
| Embedding | `all-minilm:22m` in the same runtime | If the correct text is extracted but paraphrases consistently miss, measure an English retrieval model such as BGE-small on the same fixtures. |
| Context | Start near 4,096 total generation tokens, with a prompt evidence budget near 1,200 tokens and a completion budget around 300–400 | Record actual prompt length, reserve room for the instructions and response schema, and tune based on cold and warm timings. |

Start with one inference request at a time, a low generation temperature, and short responses. The generator and embedder have different tokenizers. Their budgets are tracked separately. Record candidate model tags and resolved versions in evaluation runs. Model sizes listed in catalogs are download sizes. Measure runtime memory and time on the laptop. [Qwen3](https://ollama.com/library/qwen3:1.7b) · [Qwen2.5](https://ollama.com/library/qwen2.5:1.5b) · [Ollama context sizing](https://docs.ollama.com/context-length)

### Scope and retrieval rules

| Scope | Behavior |
| --- | --- |
| All ready sources | Snapshot the IDs of ready documents at submission. |
| Selected sources | Validate the supplied IDs and restrict search to those documents. A selection of one is single-source mode. |
| This passage | Load exactly that stored passage and bypass search. Surrounding text is available for reading in the UI. Support a broader request when the user chooses a broader scope. |
| Compare two sources | Require two different ready sources. Search each source independently for the same topic and keep their evidence grouped. |

For ordinary search, filter by notebook, submitted scope, and readiness **before ranking**. Embed a focused query, compute exact cosine similarity, start with the top eight candidates, and send approximately three to five distinct passages within the prompt budget. Deduplicate overlapping neighbors using their locations or repeated text. Include an adjacent passage selectively when the main result needs the study setup or qualifier. Assign separate citation IDs to any additional prompt passages.

For comparisons, start with one or two relevant passages per paper. Ask for a finding from each source, then a comparison supported by those findings. A paper with unrelated or missing evidence gets an explicit gap. Compare populations, methods, units, and test intervals before characterizing outcomes as disagreement.

For ordinary conversational follow-ups, use the explicit selected passage or document plus a small window of recent user questions to recover the subject. A uniquely referenced paper can be suggested as the scope. When several studies are equally plausible, ask which one the user means. Each factual answer receives fresh source evidence. Use question rewriting only if the local tests show reference resolution is a repeated weakness.

Exact terminology is part of evaluation. If semantic search reliably misses identifiers or named methods, add SQLite FTS5 and compare keyword, semantic, and fused rankings on the same cases. Use reciprocal rank fusion if both lists contribute complementary results. Similarity scores rank passages and need calibration before using any cutoff for abstention. [SQLite FTS5](https://sqlite.org/fts5.html) · [Reciprocal rank fusion](https://learn.microsoft.com/en-us/azure/search/hybrid-search-ranking)

### Prompt and response contract

1. Establish the assistant's role, the question, and the permitted scope. Treat document text as untrusted evidence and give the model no browsing or execution tools.
2. Build short evidence blocks with server-assigned IDs. Store the mapping to persistent passage IDs before generation so the frontend and backend agree about what the model saw.
3. Ask for concise findings that preserve numbers, units, populations, time ranges, and uncertainty. Make interpretation explicit where appropriate. A passage that reports no data supports a missing-information statement only within the scope examined.
4. Request one structured outcome, such as a supported answer or insufficient evidence. A supported answer is a small list of claim blocks, each with at least one evidence ID. A comparison also identifies which source supports each finding. Use Ollama's schema support and validate it independently in Python. [Ollama structured outputs](https://docs.ollama.com/capabilities/structured-outputs)
5. Validate the response and every citation against the turn's evidence mapping and current source availability. Resolve display name, location, and excerpt in the backend from stored values. Keep generated citations and answer text hidden until validation finishes.
6. If validation fails or Ollama times out, retain the passages and expose a generation error with retry. Use the insufficient-evidence state for an actual lack of support. Document text remains inert and display output is rendered as plain text or a restricted Markdown subset. [OWASP RAG security guidance](https://cheatsheetseries.owasp.org/cheatsheets/RAG_Security_Cheat_Sheet.html)

Application validation establishes that the citation is real and in scope. Human review checks whether the citation supports the claim, including numerals, qualifiers, and relationships between studies. A confident answer with the wrong number is a failed case even if it cites a valid page.

## 7. HTTP API contract

Keep JSON response shapes consistent, including stable IDs, stage, and timestamps. Use a machine-readable error code plus a short, actionable message. Return metadata and bounded individual excerpts by default.

| Method and path | Input and result |
| --- | --- |
| `GET /api/workspace` | Return the notebook and conversation IDs, document names, and each source's status. Keep document bodies out of this payload. |
| `POST /api/documents` | Accept one multipart upload. For a new job, return `202 Accepted` and a document status URL. Return an existing document reference for a duplicate. |
| `GET /api/documents/{id}` | Return stage, extraction warning, page or passage count when known, and safe failure information. |
| `DELETE /api/documents/{id}` | Remove the source and dependent generated output. Return affected turn IDs for UI invalidation. |
| `GET /api/turns` | Return the persistent conversation ordered by turn. Allow simple pagination when history size justifies it. |
| `POST /api/turns` | Accept question, requested scope, and client request ID. Validate IDs and scope, snapshot the source selection, and return `202 Accepted` with turn ID and status URL. |
| `GET /api/turns/{id}` | Return submitted scope, stage, evidence as soon as it is committed, and the final result when available. |
| `POST /api/turns/{id}/retry` | Queue a new attempt for a retryable turn after rechecking its original scope. Return the same turn ID. |
| `GET /api/passages/{id}` | Return exact extracted text, location, and available surrounding text. Return a missing-source error if the passage was deleted. |

Use `413` for an oversized upload, `415` for an unsupported format, `422` for invalid fields or scope, `404` for missing resources, and `429` if the pending queue reaches its configured limit. Reusing a client request ID with a different payload is a conflict. A successfully accepted job can still fail asynchronously, which the status resource reports. [RFC 9110 HTTP 202 semantics](https://www.rfc-editor.org/rfc/rfc9110.html#name-202-accepted)

### Evidence-first delivery

1. React adds the submitted question and polls the turn about once a second while it is active.
2. The worker commits the ranked evidence and sets `evidence_ready` before making the generation request.
3. The next poll displays clickable **Evidence found** previews. The evidence reader can open without waiting for the answer.
4. The worker writes the answer and its citation relationships together, after validation. The UI folds early previews under **Evidence reviewed** and displays inline citations.
5. A refresh reads the saved turn state and resumes polling if needed. Polling stops on success, insufficiency, failure, interruption, or removal. Back off on a connection failure and allow recovery. If evidence and answer arrive in the same poll, render both without a forced delay.

Use polling first for a short, reconnectable status contract. A future server-sent event stream can publish the same turn transitions.

## 8. Frontend behavior

### Workspace

- **Header.** Small DocLens wordmark, notebook title, and local-processing indicator.
- **Sources.** At desktop size, a rail around 220–240 px with upload, file status, selected-source checkbox, and remove action. Keep a source's availability and its selection visually distinct.
- **Chat.** Flexible center column, a quiet empty state, and a composer pinned to the bottom of the workspace. Show search scope above the input, then save the submitted scope in the question header.
- **Evidence reader.** Around 340–380 px when open on a wide desktop. Show the filename, PDF page or note locator, quote highlight, surrounding text, and **Ask about this passage**. Open as an overlay on a narrow laptop or as a full-width view on a phone. Preserve the composer draft and current chat position.
- **Visual system.** Warm reading surfaces, a serif excerpt style, sans-serif interface text, teal for active controls, and a soft highlighter for the cited extract. Use system or locally packaged fonts so initial setup is sufficient for offline operation.

Opening a citation changes the reader. **Ask about this passage** moves focus to the existing composer and adds a removable scope chip while preserving the draft. Keep the chip visible until cleared or its source is removed. For comparison, choose **Compare with another source**, pick a second ready document, and confirm the topic in the composer. Return the result within the same chat.

### UI states

| State | Display and action |
| --- | --- |
| Empty notebook | Clear upload action, supported formats, and an optional fictional example. |
| Upload or indexing | Per-file state and a ready-source count. Existing ready files can still be selected. |
| Duplicate or unsupported file | Give the existing source or the specific supported next action beside the file. |
| No ready source selected | Preserve the draft and explain how to enable sending. |
| Turn queued or searching | Show the question and captured scope. Reflect the actual stage. |
| Evidence ready | Show compact passage previews and **Preparing answer…**. Leave the user's scroll and reader position unchanged. |
| Answered | Render concise claims with inline citation buttons and accessible citation labels. |
| Insufficient evidence | Describe the gap. Offer a wider scope where useful. |
| Generation failed | Keep evidence accessible and offer **Retry answer** for the same scope. |
| Reconnecting or interrupted | Preserve the question and prior evidence. Resume status checks or offer retry. |
| Source removed | Close any stale reader, clear a stale scope chip, and replace dependent responses with the removal marker. |

Use semantic buttons for citations, visible focus, readable line length, and text or icons alongside state colors. A drawer returns focus to the control that opened it. Announce important progress and failures without moving focus. Avoid entering a new turn over an active turn until the single-worker UI clearly communicates what will be queued.

## 9. Local operation and engineering standards

| Topic | Do | Avoid |
| --- | --- | --- |
| Local runtime | Bind the app and Ollama to loopback. Use a same-origin app or a development proxy. Disable Ollama cloud features and verify functionality with network disconnected after setup. | Hosted inference, cloud fallbacks, public tunnels, and third-party tracking. |
| Input handling | Validate actual file structure, enforce size and page limits, derive staging paths from internal IDs, and check scope server-side. | Using user filenames as paths or trusting browser-only validation. |
| State consistency | Keep writes short and transactional. Enforce one current attempt per job. Recheck inputs before a result commits. | Holding write locks during parsing or inference, persisting half an index, and allowing stale workers to overwrite a removed answer. |
| Evidence | Preserve exact extracted text and its location. Cite with server-resolved IDs. Record all evidence supplied to generation. | Model-invented page references, broadening a search without a visible choice, and treating a similarity score as confidence. |
| Logging | Record request and turn IDs, safe error codes, counts, stage durations, and model versions. | Raw questions, prompts, extracted text, local file paths that identify the user, and model answers in ordinary diagnostics. |
| Reproducibility | Lock dependencies, document the tested runtime, include safe defaults, and keep fixtures separate from real uploads. | Global setup assumptions, committing SQLite state, or depending on an untracked sample corpus. |
| Error recovery | Distinguish a document with no answer from a broken model. Keep useful evidence and show an actionable message. | Infinite retries, generic failure messages, and retrying unchanged invalid uploads. |
| Scope control | Build and measure the agreed workflow first. | External agents, a second vector service, a public deployment, or full-PDF rendering as prerequisites. |

Use the documented Ollama local-only setting and check the bound address during local setup. Pin app requests to the configured local service. Treat extraction, document text, and model output as untrusted inputs. [Ollama local FAQ](https://docs.ollama.com/faq)

## 10. Build order and acceptance gates

Hours are estimates. Build the smallest working path in each milestone, check it, then proceed. At 12 hours, reserve the final two hours for evaluation, setup verification, and submission evidence.

| Milestone | Time | Build and do | Exit check |
| --- | ---: | --- | --- |
| 1. Local model and fixture check | 45 min | Prepare the runtime and three fictional sources. Test one embedding call, one answer, and one insufficient-evidence case. Record cold and warm timings and rough memory use. | Local embedding and validated answer work on the target laptop, or a documented fallback candidate is selected from measurements. |
| 2. App shell and persistence | 1 hr 30 min | Set up React, FastAPI, typed API schemas, the SQLite migration, the notebook, and a worker with persisted job state. | A workspace loads from a fresh DB. Refresh and restart preserve its identity. A queued test job reaches a terminal state. |
| 3. Ingestion | 1 hr 45 min | Implement TXT upload, extraction, stable locators, chunking, embedding, and atomic readiness. Prepare a PDF fixture and establish the page-extraction path. | A real TXT upload creates searchable passages. A duplicate is recognized. Extracted text on a PDF fixture agrees with its page location. |
| 4. Research pipeline | 2 hr 15 min | Get one TXT upload through to a cited answer, then finish wiring PDF ingestion to the same pipeline. Add scope snapshots, evidence publication, schema validation, abstention, and exact passage scope. Reserve part of this block for finishing the PDF path begun in milestone 3. | TXT and PDF are both searchable. A scanned or broken PDF reports a specific state. A test question publishes evidence before a delayed validated answer. Out-of-scope citations and missing evidence are handled distinctly. |
| 5. Workspace UI | 2 hr 30 min | Connect upload states, chat, evidence previews, the reader, passage scope, and error recovery. Handle keyboard focus and a narrow viewport. | Upload and ask from the browser. Inspect a citation, send a passage follow-up in the same chat, and refresh during generation. |
| 6. Comparison and removal | 1 hr 15 min | Search two papers independently and show both findings. Remove sources transactionally and invalidate dependent output. | Compare two sources with a real evidence gap, then delete a source during generation and confirm that no late answer returns. |
| 7. Verification and handoff | 2 hr | Run the tests and small evaluation. Verify fresh setup, capture real screenshots, and finish the human-reviewed README and production outline. | The demo works from a fresh setup with sample files. Setup steps, limits, scores, and screenshots match the actual release. |
| **Core total** | **12 hr** | | |

Use up to four remaining hours for the highest-value issue found during evaluation. Prioritize grounding or timing failures, demo reliability, and accessibility. Consider one retrieval experiment or DOCX support if the core is complete. An optional short video comes after the screenshots and fresh setup check.

### Working rules by milestone

| Milestone | Do | Avoid |
| --- | --- | --- |
| Local model check | Verify that the runtime listens locally. Write down the model versions and measure a warm and cold request on the actual laptop. | Tuning a larger model or building infrastructure before the first cited answer runs. |
| App shell | Decide the few routes and states this slice needs. Start from a fresh database and test a restart. | Scaffolding unused features and relying on browser memory as the record of job progress. |
| Ingestion | Inspect the stored text and its page locator before judging search quality. Make readiness conditional on a complete index. | Treating a successful upload as proof of usable extraction. |
| Research pipeline | Read the passages and inspect the exact model input using only fictional fixtures. Test an invalid citation and a missing fact. | Adjusting prompts to compensate for missing evidence or testing every stage at once. |
| Workspace UI | Wire the actual event order and error states. Test while a response is pending and while a drawer is open. | Hard-coded stage progress, placeholder answers passed off as live output, and layout shifts that interrupt reading. |
| Comparison and removal | Include a case with one thin source and a case with deletion during a paused generation. | Forcing equal findings from both papers or deleting only the final citations. |
| Verification and handoff | Use fresh app data, repeat setup, keep the measured run notes, and capture screenshots from the working app. | Spending the last hour on optional features or presenting draft estimates as release results. |

## 11. Verification and evaluation

### Automated and manual checks

| Check | Expected result |
| --- | --- |
| Chunking and provenance | Chunks retain document IDs and correct page or line locations. Important numbers and qualifiers survive cleaning. Oversized embedding input is split explicitly. |
| Upload lifecycle | Partial parsing and failed embeddings leave no searchable rows. Duplicate content reuses the existing document. Ready documents survive restart. |
| Scope and passage follow-up | Only eligible documents are searched. A selected passage bypasses query embedding. Changing UI scope mid-run affects the next request. |
| Evidence before answer | Pause the fake generator in a test and read status. Evidence is available and answer text remains absent until validation completes. |
| Citation integrity | Unknown IDs, IDs outside the turn's evidence, empty citations on factual claims, and invalid response schemas produce a safe failure. |
| Model timeout | Return a distinct error and preserve evidence for retry. |
| Comparison | Reach both sources independently, identify thin evidence on one side, and keep each finding tied to the right paper. |
| Refresh and retry | Poll the same turn after refresh. Duplicate submissions reuse the original turn. Retry preserves scope and rejects a stale result. |
| Source deletion | Remove affected generated output even when the removed source was uncited. A backend restart and late worker cannot restore it. |
| Offline demo | After setup, disconnect the network and complete upload, retrieval, generation, and citation reading using the local stack. |
| Keyboard and narrow viewport | Reach upload, source selection, citations, and the composer by keyboard. The evidence view closes back to the initiating control and the draft survives. |

Use pytest with temporary SQLite files, fixture documents, and an injectable Ollama client for deterministic API tests. Test the genuine browser workflow on the target laptop with the local models at least once. The fake model is useful for timing and failure tests. The real model is needed for evaluating answer quality.

### Small human-labeled evaluation

Start with **12–16 questions** before tuning. Include direct facts, paraphrases, exact identifiers, same-chat follow-ups, one exact-passage gap, a two-paper comparison, an out-of-scope source, at least two unanswerable questions, and a document containing an instruction the assistant should ignore. Keep a few cases aside for the final check. Label the expected facts, evidence locations, permitted scope, and expected answer or abstention. Expand toward 20–25 cases if time permits.

For each model or retrieval change, record the run configuration and the same metrics:

| Measure | How to report it |
| --- | --- |
| Retrieval | Report the number of questions where supporting passages appeared in the top five. For comparisons, report coverage of each required source. Exact-passage requests are tracked separately because they bypass retrieval. |
| Answer and citation support | Check each material claim against the expected evidence. Count correct answers and citations that actually support their claims. |
| Scope and abstention | Count correctly excluded sources and correctly unanswered questions. Inspect every failure. |
| Local performance | Measure first and subsequent answer times, generation duration, evidence-ready time, and indexing duration. Record hardware, model version, and approximate RAM with the run. |
| Stability | Record invalid output, timeouts, and interruption recovery. |

Walk failures through extraction, retrieval, context selection, and generation before changing a component. Compare one variable at a time. For example, compare semantic and hybrid ranking using the same chunks and generator, or compare models using the same evidence. Report counts as well as percentages and describe unresolved cases in the README.

## 12. Submission and production outline

### Submission checklist

- [ ] GitHub repository contains the source, dependency locks, setup instructions, sample material safe to share, and the migration for a fresh database.
- [ ] README gives verified Windows setup, model preparation, how to start the app, and how to run tests and evaluation.
- [ ] Architecture overview covers upload, indexing, evidence delivery, generation, and validation.
- [ ] Decision notes explain the actual LLM, embedder, vector storage, orchestration, chunking, retrieval, prompts, context limits, guardrails, evaluation, and observability.
- [ ] Explain the engineering practices adopted, deliberate shortcuts, known limitations, and priorities with more time. Label the container setup according to what was actually verified.
- [ ] Add real application screenshots showing evidence-first chat, a passage follow-up, or a two-paper comparison. Record an optional short video after those screenshots are ready.
- [ ] Explain how AI tools were used, what the candidate reviewed or changed, and which results were checked by hand. The candidate writes the engineering rationale in their own words, per the assignment.
- [ ] Include an explanation of how the application could run on a hyperscaler. A local working release and a documented production plan cover the weekend scope.

Use a fictional sample collection and fact-check the demo before recording. Keep the supplied assignment and any private research papers out of the submission repository unless permission to include them is established.

### One AWS production path

| Need | Possible production design |
| --- | --- |
| Web and API deployment | Build the React bundle, deploy FastAPI as a container, and route traffic through a managed HTTPS endpoint. Keep health checks, metrics, and a rollback path. |
| Document storage and ingestion | Use private object storage with explicit retention, a durable queue, and separate workers. Add idempotent processing, retry limits, a failed-job queue, and upload quotas. |
| Search and metadata | Move from SQLite to managed PostgreSQL with pgvector. Enforce tenant and notebook scope on every query. Add approximate indexes only after measuring exact search at production scale. |
| Model serving | Host embedding and generation privately on appropriately sized compute. Benchmark concurrency and cost before selecting CPU or GPU capacity. Keep model traffic inside the approved data boundary. |
| Privacy and reliability | Add account authentication, tenant authorization, encryption, backups and restore tests, rate limits, and deletion across storage, indexes, rendered data, and retained backups. |
| Operations | Capture request traces and metrics with document content excluded. Set targets for indexing, evidence-ready time, answer latency, and failure recovery. Test rollouts with the evaluation corpus. |

This production architecture assumes an authorized switch from local operation to private hosted infrastructure. The weekend application processes research documents locally.

## 13. Guidance for a coding agent

### Operating instructions

1. Read this plan, the assignment, and any repository instructions. Work from the latest user request and the current code. Treat proposals in this plan as defaults to verify.
2. Start one milestone at a time. State the user behavior being implemented and the exit check before editing. Keep existing work and user changes intact.
3. Prefer the smallest end-to-end slice. For example, get one local TXT upload to a correctly cited answer before adding PDF processing and source comparison.
4. Keep HTTP, SQLite, ingestion, retrieval, and model concerns separate enough to test. Reuse a clear function before creating a framework or service boundary.
5. Write focused tests for new behavior that could regress silently. Include a failure case and exercise the normal entry point. Use isolated data directories and model stubs for deterministic tests.
6. Run the milestone checks and record the actual commands and results as work progresses. When a check fails, locate the responsible stage and fix it before tuning unrelated components.
7. Record changes to scope, defaults, or architecture in a short decision note with the observed evidence and trade-off. Mark measured values as measured and design estimates as estimates.
8. Keep the user informed at milestones and when a blocker changes the delivery. Resolve routine, reversible choices within scope and surface significant changes that need the user.
9. Hand off with the working entry point, verification results, known limits, and any optional items that remain. Keep the candidate responsible for the final engineering explanation.

### Example handoff to an agent

> Read plan.md and the repository instructions. Implement the current ingestion milestone as a single slice. Start with a UTF-8 note and verify that the source becomes ready only after its passages and vectors are committed. Cover duplicate content and an embedding failure with local fixtures. Run the relevant checks, report the actual results and files changed, and record any scope or architecture decision you made. Use the next milestone once the ingestion exit checks pass and the current task authorizes it.

### Do and avoid when using AI assistance

| Do | Avoid |
| --- | --- |
| Give the agent one behavior, the relevant constraints, and a way to verify it. | A single broad prompt that scaffolds the whole product and leaves integration untested. |
| Review generated changes at their normal call sites and check asynchronous or partial failure paths. | Accepting generated code solely because it compiles. |
| Use fictional files, judged expected answers, and sanitized diagnostics when asking for assistance. | Sending real uploaded documents, questions, databases, credentials, or logs containing content to hosted tools. |
| Ask the agent to compare one change against an existing baseline and report observations. | Inventing benchmarks, test results, setup success, or performance improvements. |
| Keep model behavior behind the backend contract and make error conditions observable. | Treating a prompt as the enforcement layer for scopes, deletion, or citation IDs. |
| Use external documentation and record the reason a dependency earns its place. | Adding dependencies, accounts, or hosted services simply because a generated proposal includes them. |
| Capture setup and screenshots from the running app. Review the final README personally. | Representing mockups as screenshots or submitting an AI-written rationale as the candidate's own experience. |

### Completion criteria

The core build is complete when a fresh local setup can index the sample files, retrieve evidence before generation, publish a validated cited answer, answer from a selected passage, compare two sources, handle missing information honestly, and clear dependent answers on source deletion. The repository includes the measured evaluation, setup, screenshots from the real app, and the candidate's rationale. Saved findings, full-paper summaries, and opening original PDFs remain optional.
