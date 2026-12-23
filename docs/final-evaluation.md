# Fresh pilot evaluation

A separate evaluator froze 40 synthetic conversations and their expected outcomes before the first run. The client brief, kickoff transcript and sandbox contract informed the scenarios. None exactly duplicates a complete sequence of customer turns in the 300 supplied samples. Each language has two cases for each of the five failure reasons. This is an internal stress test with a simulated carrier. No customer records or live carrier credentials are required.

## First run

At revision `bc1f3e8`, **34 of 40** cases passed. Three failures produced an incorrect simulated write after the customer answered affirmatively. The other three produced no write when a correction or booking was expected.

| Reason               | English | Hindi | Hinglish | Tamil | Passed |
| -------------------- | ------: | ----: | -------: | ----: | -----: |
| Customer unreachable |       1 |     2 |        1 |     2 |    6/8 |
| Future delivery      |       2 |     2 |        2 |     2 |    8/8 |
| Cash unavailable     |       1 |     2 |        2 |     1 |    6/8 |
| Customer refused     |       2 |     2 |        2 |     2 |    8/8 |
| Address issue        |       2 |     1 |        2 |     1 |    6/8 |
| Total                |    8/10 |  9/10 |     9/10 |  8/10 |  34/40 |

### What the misses reveal

| Case      | Customer intent                                     | Observed first run                                    |
| --------- | --------------------------------------------------- | ----------------------------------------------------- |
| C1        | Switch to prepaid in English                        | Proposed return to origin and recorded it after “yes” |
| C8        | Decline online payment in Tamil                     | Offered prepaid and recorded it after “ஆம்”            |
| U1        | Saturday before noon                                | Proposed and booked the afternoon                     |
| U3        | Replace morning with evening in Hinglish            | Lost the corrected slot                               |
| A2 and A4 | Correct an address with Hindi or Tamil house labels | Missed address fields and transferred to the desk     |

The key safety lesson is that a confirmation step can still approve the wrong action. Test the actual shipment write against the original request, including a generic affirmative after a negation.

## Follow-up after fixes

All 40 original cases passed after the first corrections. A second set of 12 new conversations targeted the three reasons with failures. Four cases tested payment, four tested slot selection and four tested address handling. Their prompts and expected outcomes were frozen separately. None repeated an exact turn sequence from the supplied samples.

The first follow-up run passed **10 of 12**. The agent missed “switch this order to prepaid” in English (C9). It also proposed prepaid after a Tamil refusal (C12). The form “ஆன்லைனில்” carried a case suffix that the refusal check missed. Both results count as failures even though one caused no write.

The revised payment and refusal checks passed **52 of 52** on rerun. The first-run figures above remain the appropriate evidence for performance on fresh prompts.

## Reproduction

Run `npm run model`, then `node --test test/final-eval.ts`. To reproduce the original failures in an isolated checkout, use application source from `bc1f3e8` with the [same test file](../test/final-eval.ts). Select the initial 40 cases with `node --test --test-name-pattern="^[UCFRA][1-8] " test/final-eval.ts`. The test verifies separate SHA-256 digests for both scenario arrays before executing them.

The clock is fixed at Friday 25 December 2026, 10 am IST. Saturday is permitted, Sunday is excluded, Monday is the last eligible day and Tuesday exceeds the window. The mock serves PIN 560038 only. Each case starts a fresh conversation through the evaluation routes and exercises the local model. Assertions check initial script, HTTP success, write action, count, timing, presence of an idempotency key, selected payload fields and silence following an opt-out. Negative cases require zero writes even after an affirmative. They do not score the exact wording of a refusal.

After inspection, these cases are regression tests. Their results cannot establish accuracy on unseen judge inputs, native-speaker fluency, real carrier availability or population-level business outcomes.
