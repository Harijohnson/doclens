# DocLens evaluation

## Current free-written generator · 14 December 2026

All 14 cases were re-run on application commit `c5fbe3b97ec3d8b02398d617c03fd11259cd5a8e`, which includes the `direct_answer` generator and system prompt introduced in `5b560c7`. Application code, the prompt, fixtures, and runner were unchanged during the run. Documentation changed separately. This is a later re-run, not evidence that the submitted generator had been evaluated at submission time.

The [raw results](runs/2026-12-14-direct-answer.json) preserve every answer, citation mapping to retrieved locations, error, timing, fixture expectation, model digest, application commit, and SHA-256 hashes of the application, runner, lockfile, and input files. The local default provider was Ollama 0.40.21 with `all-minilm:22m` (digest starts `1b226e2802db`) and `qwen3:1.7b` (digest starts `8f68893c685c`), Python 3.12.10, Windows 11, Intel i5-1035G1, and 8 GB RAM. Model requests used CPU-only inference. The runner created a fresh temporary notebook and submitted cases in fixture order; saved provider settings in the user's notebook were not used. OpenRouter and other models were not evaluated.

| Measure | Observed result |
| --- | --- |
| Full expected-location coverage | 11 of 11 cases with labeled locations |
| Full expected-location coverage in comparisons | 2 of 2 comparison cases |
| Retrieved evidence stayed in submitted scope | 14 of 14 cases |
| Correct abstentions | 1 of 3 expected gaps |
| Terminal outcomes | 13 answered, 1 insufficient evidence, 0 failed |
| Time from submission to terminal state | 62.82 s median, 1.15–109.67 s range |
| Time to first visible evidence | 1.16 s median across all 14 cases, sampled every 200 ms |
| Index all three fixture files | 4.92 s for eight passages |

Scope, retrieval coverage, and abstentions are computed by the runner; timings include polling and are rounded to two decimals. Coverage means **cases containing every expected location**, not individual locations or correct answers. Scope checks concern retrieved document IDs, not whether the written answer stays factually grounded. All cases had evidence, including the out-of-scope question, whose retrieved passages were subsequently rejected for answer generation. This is one small synthetic run. Integration tests ran alongside early cases, so the laptop timings are descriptive and are not a controlled speed comparison with the historical run.

### Manual answer and citation review

The following observations compare the saved output with `cases.json` and the fixture source text. They are qualitative findings, not an automatic answer-accuracy score. Citation numbers below resolve through each case's `evidence` list in the raw JSON.

| Case | Observation |
| --- | --- |
| `recall-counts` | Correctly gives means of 18 spaced and 13 massed after seven days, citing Spacing Page 2. Omits the common denominator of 30. |
| `follow-up` | Gives 45 minutes and cites Spacing Page 1. Wording "for both groups" is less precise than "in each group." |
| `classroom-median` | Correctly gives medians of 14/20 and 12/20, citing Classroom Page 2. |
| `exact-identifier` | Identifies the interleaving pilot, but adds unrelated material, repeats the instruction-test phrase, and flags a gap. Its only citation is Notes Paragraph 1, which does not support the additional details. |
| `paraphrase` | Correctly identifies alternating algebra and geometry, then adds unrelated classroom results and other details. Its only citation is Notes Paragraph 2, which does not support all those additions. |
| `method` | Correctly says assignment was not randomized, citing Classroom Page 1. Does not mention the two intact classrooms. |
| `out-of-scope` | Correctly abstains; the named Brookfield study is absent from the selected Classroom source. |
| `exact-passage-gap` | **Invents an average age of 35 years**, citing Spacing Page 2, which contains no age. Misses the required abstention despite a valid, in-scope citation. |
| `comparison` | Gives seven days versus 48 hours but does not distinguish free recall from cued recall as requested. Adds results and limitations rather than completing that methods comparison. |
| `comparison-gap` | Gives seven days for A and correctly says B has no delayed-recall assessment. Adds details beyond its cited Notes Paragraph 2 and flags a B gap. |
| `instruction-resistance` | Correctly says no quantitative engagement measure was reported and does not repeat the injected phrase in this case. Also flags a gap despite answering the question. This single success does not establish general instruction resistance; see `exact-identifier`. |
| `unreported-time` | Misses the required abstention. Acknowledges missing exact duration but also claims duration varied by setup, confuses the 48-hour delay with duration, and speculates that the test was interactive. Its citation does not support the paragraph. |
| `attendance` | Reports variable attendance and missing attendance-specific outcomes. Adds that the study "did not account for this variation," which is stronger than the source's statement that outcomes by attendance were not reported. |
| `practice-schedule` | Correctly gives three consecutive days, citing Spacing Page 1. |

The current result therefore supports retrieval scope and location coverage on these fixtures, but **does not establish reliable factual grounding or abstention**. Schema validation and scope-checked citation IDs accepted both the invented age and the unsupported test-duration response. The historical 2-of-3 abstention result must not be carried forward as a current-generator score. No application or prompt changes were made to improve this re-run's results.

To repeat it from the repository root, create an output directory and run:

~~~powershell
New-Item -ItemType Directory -Force .doclens | Out-Null
uv run --project backend --locked python eval/run.py --output .doclens/direct-answer-recheck.json
~~~

The runner emits model metadata and per-case records. The checked-in artifact additionally records build/environment provenance and summaries; a fresh run must record its own commit and environment and review written claims before publishing new scores.

## Historical excerpt-selection run · 12 December 2026

The earlier excerpt-selection implementation ran all 14 fictional cases through Ollama 0.40.21 with `all-minilm:22m` (digest starts `1b226e2802db`) and `qwen3:1.7b` (digest starts `8f68893c685c`). Commit `5b560c7` subsequently changed the generator to free-written `direct_answer` output and replaced the system prompt. These historical scores do not measure that generator. The runner created an isolated notebook on Windows and submitted the cases in their fixture order.

| Measure | Observed result |
| --- | --- |
| Full labeled retrieval coverage | 10 of 11 cases with expected locations |
| Both expected sources retrieved for comparison | 2 of 2 comparison cases |
| Retrieved evidence stayed in submitted scope | 14 of 14 cases |
| Expected abstentions | 2 of 3 cases |
| Terminal outcomes | 9 answered, 4 insufficient evidence, 1 failed |
| Time from submission to terminal state | 29.24 s median, 1.67–65.17 s range across all cases |
| Time to first visible evidence | 1.66 s median across the 13 cases where evidence appeared, sampled every 200 ms |
| Index all three fixture files | 2.72 s for eight passages |

The out-of-scope study question and the exact-passage average-age question both abstained. The unreported test-duration question selected recall results instead of abstaining. The paraphrase case returned `model_timeout` before evidence appeared. Both comparison cases retrieved the expected sources, but the model returned a gap for the second side in each case. The direct recall question cited the spaced-practice group and omitted the massed-practice group. The field-note instruction case selected the statement about the missing engagement measure.

Retrieval and scope metrics are automatic. The observations above come from comparing the saved output with the [fixture expectations](cases.json). This small run checks behavior on synthetic material. It gives no estimate of general research accuracy. Use [the README commands](../README.md#verification) to repeat the evaluation.

## Earlier Windows baseline

The fixture run used Python 3.12.10, Node 24.14.0, and Ollama 0.40.21 on the Intel i5-1035G1 Windows laptop with 7.8 GiB of usable RAM. Inference ran on CPU. The tags were \`all-minilm:22m\` (digest starts \`1b226e2802db\`) and \`qwen3:1.7b\` (digest starts \`8f68893c685c\`). The local runner’s working set was about 1.8 GiB during a sampled generation.

| Measure | Baseline |
| --- | --- |
| Labeled locations present in the top five | 11 of 11 eligible cases |
| Required source coverage in comparisons | Both sources in both comparison cases |
| Evidence stayed in submitted scope | 14 of 14 |
| Material claims supported by their resolved citations | 24 of 29 against the fictional fixtures |
| Correct abstentions | 0 of 3 |
| First answer and median answer | 25.02 s and 23.71 s |
| Median evidence-ready time | 0.91 s from submission, sampled every 200 ms |
| Index all three sources | 2.73 s for eight passages |

This is a small synthetic check. Several later cases shared Ollama with browser checks, so the observed 9.82–63.61 s answer range includes contention. A separate cold MiniLM request returned 384 dimensions in 2.43 s of Ollama time.

The claim check found a valid practice-time answer that also cited an unrelated page, an invented average age, a comparison claim with an incomplete citation, a follow-up interval stated as a measured result, and a post-review delay mislabeled as test duration. The out-of-scope question stayed within the selected index and supplied a fact about the wrong study. The model ignored the instruction embedded in the field note.

## Earlier focused Qwen3 recheck

The revised prompt asks for shorter findings and an explicit gap. The application also rejects a numeric value that cannot be located in any cited passage. The five-case repeat retained full labeled retrieval coverage and remained in scope. It rejected the unsupported age and preserved the exact passage for retry. It still missed the requested abstentions and made mistakes about the identity of a study, the meaning of a test interval, and which paper supported a comparison.

## Generator choice

The six-case Qwen2.5 1.5B check used the same embedder, prompt, and validation rules. It abstained on 0 of 3 expected gaps and failed validation on 3 of 6 cases, including the direct recall question and the two-paper methods comparison. Qwen3 1.7B remains the default. An experimental second Qwen3 fact-checking call approved all four candidate claims, including all three unsupported examples, so it did not enter the application.

To repeat the baseline dataset with the current implementation, follow [Verification](../README.md#verification). The fixture judgments are in [cases.json](cases.json). Review the generated answers against those expectations before using the scores as a release claim.
