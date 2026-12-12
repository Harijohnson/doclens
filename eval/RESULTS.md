# DocLens evaluation

## Current excerpt-selection run · 12 December 2026

The current implementation ran all 14 fictional cases through Ollama 0.40.21 with `all-minilm:22m` (digest starts `1b226e2802db`) and `qwen3:1.7b` (digest starts `8f68893c685c`). The runner created an isolated notebook on Windows and submitted the cases in their fixture order.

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
