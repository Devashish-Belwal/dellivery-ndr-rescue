# Conversation evaluation

## Results from the local pilot

| Suite                                      |                           Result | Interpretation                           |
| ------------------------------------------ | -------------------------------: | ---------------------------------------- |
| Supplied v1.1 conversations                |                        300 / 300 | All applicable automated checks passed   |
| Equal weight per distinct turn sequence    |           100% across 130 groups | Duplicate scripts have reduced influence |
| Additional multi-turn scenarios            |                          36 / 36 | Regression cases after development       |
| First run on 12 separately written prompts |   4 rules only, 6 model-assisted | Before reviewing misses                  |
| Same 12 after revisions                    | 10 rules only, 12 model-assisted | Now part of regression testing           |

The 12 first-turn prompts are a small convenience sample. They probe indirect requests and include corrections, mixed languages and negated payment. They cannot predict leaderboard or hidden-test accuracy. Initial misses included a lunchtime request, an indirect address change, declining online payment, a Hinglish correction, a Hindi payment request and a Tamil escalation. Revisions added parsing and policy checks. The model enabled two extra matches on the revised set.

## Reproduce

1. Run npm run model and set LOCAL_MODEL=true in .env. The downloader pins a revision of [multilingual MiniLM](https://huggingface.co/Xenova/paraphrase-multilingual-MiniLM-L12-v2) and checks all three file digests.
2. Put the original sample_conversations.jsonl in .local/pilot. Run npm run replay. The report at .local/replay.json contains scores by language and outcome, checks, group-balanced accuracy and failed IDs without transcripts.
3. Run npm run challenge, npm run probe, npm run check and npm run integration. Integration requires a migrated Neon database. The model comparison never executes a real shipment mutation.

The main replay uses the public grader interface and a mock carrier. It starts on Monday 21 December 2026 at 10 am IST. The four language groups passed 94 English, 88 Hinglish, 69 Hindi and 49 Tamil cases. Script checks distinguish native scripts and Latin characters. They cannot reliably distinguish English from Hinglish or establish natural phrasing.

The harness checks first replies, confirmation, address fields, slot readback, PIN validation, terminal silence, refusals of incentives, redirects and polite closure. For 21 silent cases a controlled clock checks the production timer logic at 29, 31, 65, 91 and 160 minutes. All 11 malformed PINs must be rejected before lookup. The mock treats valid-length PINs as served. A separate synthetic test rejects an unserved PIN.

The results describe automated criteria. Before a public release, repeat the exercise on fresh inputs with fluent reviewers, verify latency and quota behavior under load, and reconcile live shipment outcomes independently.
