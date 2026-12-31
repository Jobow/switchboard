# Routing

Chat and API clients send `route` as `auto`, `ollama`, `unsloth`, or `cloud`.

Forced routes skip the scorer and go to the chosen backend. If every local slot is busy and cloud is configured, a local or Auto turn that chose a local backend overflows to cloud immediately.

## Auto score

Auto scores the last user message in [`src/switchboard/policy.py`](../src/switchboard/policy.py). The local model is not asked how confident it is.

Defaults from [`config/switchboard.toml`](../config/switchboard.toml) `[policy]`:

| Signal | Default points |
| --- | --- |
| Length over half of `max_local_chars` (600) | +2 |
| Length over `max_local_chars` (1200) | +4 |
| Code fence (` ``` `) | +4 |
| Cue words (`step by step`, `prove`, `compare`, `analyze`, `implement`) | +2 each, capped at +4 |
| Chat history | +1 when the thread has more than 2 messages; more than 4 messages still adds +1 with default `history_weight` |
| Attachments | +2, or +4 if the prompt is also over 400 characters or contains a code fence |
| **Code** profile with a fence or a prompt over 600 characters | +2 |

If the total is **at least** `cloud_score_threshold` (**4** by default), Auto chooses cloud. Below 4, Auto stays on `local_backend` (Ollama by default).

One cue word alone stays local. Two cue words together, a code fence, or a long prompt can escalate on their own. A short hard line with no cue words, no code fence, and no attachment scores 0 and stays local.

Golden cases in [`evals/golden_routes.jsonl`](../evals/golden_routes.jsonl) lock examples: “What is 2+2?” stays local; “Compare these two sorting methods and analyze tradeoffs.” and a fenced code block go to cloud.

## Explain payload

Replies include score, threshold, and reasons. Empty Auto reasons render as `no score signals` with `score 0 < 4`. Admins can change the live score bar and `local_first` on `/admin/routing`.

## Overrides and fallback

- `local_first = true` keeps Auto on the local backend and skips the score.
- If the score says cloud but the cloud key is missing, the request stays local and Route records that cloud was skipped.
- If the chosen side fails, Switchboard can try the other side, unless the wall-clock route deadline is already spent.
- On streaming, if local produces no first token within `local_ttft_seconds` (35), and cloud is configured, the same question falls back to cloud.
- Fallback is local failure or a slow first token. A fast but weak local answer stays local. **Force cloud** retries that question on cloud (`force_cloud` requires `route` `cloud`).

Leave `SWITCHBOARD_CLOUD_API_KEY` empty to keep Auto local-only.

## Slots

This host sets `local_inflight = 4`, `cloud_inflight = 4`, and `auto_overflow_when_busy = true`. Allowed inflight range is 1–16. Keep local slots equal to host `OLLAMA_NUM_PARALLEL`.

A free local slot starts immediately. Overflow does not wait on `auto_overflow_wait_seconds`; that field is stored and unused.

When overflow is off or cloud is not configured, a busy local pool waits for a local slot until the route deadline.

## Context packing

`[context]` packs recent turns, a thread summary, and retrieved attachment chunks into `max_input_tokens_local` (4096) or `max_input_tokens_cloud` (24000). Pull `nomic-embed-text` so retrieval can rank chunks. If embeddings fail, packing continues with unranked chunks. Chat **Context** shows what was used.
