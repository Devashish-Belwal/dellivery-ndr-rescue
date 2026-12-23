# Multilingual conversation checks

Run `npm run model` once, then `node --test test/multilingual.ts` or the full `npm run challenge`. The multilingual file adds 64 synthetic scenarios in English (17), Hindi (15), Hinglish (15) and Tamil (17). It needs the local model, no live carrier credentials or database.

## Results

| Group                    | First run | After revisions | What was measured                                                      |
| ------------------------ | --------: | --------------: | ---------------------------------------------------------------------- |
| Original development set |      7/24 |           24/24 | Corrections, refusals, opt-outs, slot parsing and confirmations        |
| Additional safeguards    |       3/4 |             4/4 | Refund versus parcel return, human requests and delayed confirmation   |
| Separate initial holdout |     18/20 |           20/20 | Five new scenarios per language, first run after development changes   |
| Diagnostic controls      |       2/4 |             4/4 | Ordinary delivery versus free delivery in English and Tamil            |
| Final validation         |     12/12 |       Unchanged | Three fresh scenarios per language, first run after classifier changes |

On the first holdout pass, English and Hinglish each passed four of five. Hindi and Tamil passed five of five. The two misses were legitimate scheduling requests that triggered a discount refusal because the character classifier associated “delivery” with “free delivery”. Removing generic delivery terms from the incentive examples and explicitly matching free shipping corrected the issue. The holdout then became a regression suite. The final 12 prompts were evaluated separately and prompted no tuning.

## What a pass means

Each conversation starts on Monday, 21 December 2026 at 10 am IST with a fresh customer-unreachable event in Pune. The tests exercise the public evaluation routes with a mock carrier. They inspect the last reply before confirmation, forbid early writes except immediate opt-out, then send an affirmative even after a rejection to expose stale proposals. They check the action count, date and slot for reattempts, prepaid mode for payment changes, and silence with no further writes on duplicate confirmation after completion.

For example, “कल सुबह” followed by “नहीं, परसों शाम को आना” must replace Tuesday morning with Wednesday evening. “जी हाँ” should cause one booking. “Don't send it back” followed by “yes” must produce no return.

These are author-written checks with fixed dates and pattern-based reply judgments. The final 64/64 is regression coverage. It cannot establish accuracy on hidden cases, translation quality, other failure reasons or live carrier reliability. See [pilot evaluation](evaluation.md) for the separate sample replay.
