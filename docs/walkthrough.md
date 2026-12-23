# Rescue | 20-minute client walkthrough

**Audience** — Ritu owns returns and cost, Fatima leads the desk, and Karan owns the transport management system (TMS). Show each of them one decision they can verify. The live actions below change shared sandbox records.

## Before sharing your screen

- Sign in to the [delivery desk](https://rescue.dabelwal.online/) privately with the judge password. Allow pop-ups. Keep credentials, terminal history, raw records and private chat URLs off screen.
- Find an **Address issue** in Bengaluru and a separate **Unreachable** shipment. Pick untouched conversations with **Active** or **Human** status. Save the two shipment references privately. For each demo clear the status filter, find the reference again, and click **Resume assistant** if a human owns it.
- Open [booking tests](../test/booking.test.ts), [architecture](../ARCHITECTURE.md) and [language results](multilingual.md). Rehearse the offline command below from the repository root after installing dependencies. Keep its output ready.

## 00–03 | Put the desk problem first

> “For every hundred first attempts on cash-on-delivery shipments, about 18 fail. The current desk reaches roughly 35% of affected customers. A return costs the brand ₹150–200. I’ll show how the desk can correct an address before the next courier run and what happens if the carrier loses a response.”

Clear filters and show the 2,000-event queue. Point to **Failed attempt**, **Language** and **Next action**. The first screen renders 50 rows, while search covers the cohort. Polling compensates for missed webhooks. The pilot opens a web chat. It does not send WhatsApp, SMS or outbound calls.

## 03–08 | Correct one address in Hindi

Open the Bengaluru case, click **Open customer chat** and choose **हिंदी**. Use fictional data. Send one row at a time.

| Customer message                                                      | Pause and show                                                                                                                                                  |
| --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Flat 302, Shanti Apartments, Sector 21, near SBI ATM, pincode 56003` | The assistant asks for six digits. A five-digit PIN fails locally.                                                                                              |
| `999999`                                                              | A six-digit PIN goes to the carrier serviceability check. Expect another prompt if unserved.                                                                    |
| `पिन ५६००३८`                                                          | The Hindi readback should show Flat 302, SBI ATM, Bengaluru and 560038. The desk should say **Confirm address**.                                                |
| `जी हाँ`                                                               | Send only if every field matches. Return to the desk, click **Refresh**, then look for **Recorded address** or **Reconciled address** under **Timeline · IST**. |

For independent evidence, have the authorized presenter run this read-only command privately before and after the address correction. Replace the placeholder with the shipment reference and use the same sandbox tenant as the desk.

```sh
node --env-file=.env scripts/verify-shipment.mjs <AWB>
```

Show only the resulting event counts. Look for one additional address update. Counts cannot establish field accuracy. If the event is unrecognized, the read fails or the desk says **Verifying**, report the uncertainty and move on without sending another confirmation.

## 08–12 | Recover from a lost booking response

Say explicitly that the following is a reproducible fault simulation. Run it locally.

```sh
node --test --test-name-pattern="concurrent confirmations|conflicting carrier|STOP cancels|Tamil correction" test/booking.test.ts test/api.test.ts
```

Show the four passing checks. Open the concurrent confirmations test and point to the assertions for one distinct key and one success reply.

1. Sixteen simultaneous confirmations reach the same shipment. The service serializes them and saves a pending operation with a unique ID before the first write.
2. A rate limit, a server error and a lost response force retries. Each attempt carries the same idempotency key. The carrier must honor that key for deduplication.
3. A matching carrier record closes the pending action. A conflicting booking goes to human review. A separate [restart test](../test/recovery.ts) exercises PostgreSQL persistence.

**Time check** — At minute 12, move to the second shipment even if the carrier is still unavailable.

## 12–15 | Hand control to Fatima

On the **Unreachable** case, open customer chat and choose **தமிழ்**. Send `நாளை காலை` (tomorrow morning). If tomorrow is Sunday, expect a rejection and request `நாளை மறுநாள் மாலை` (day after tomorrow, evening). Read the date in IST. Leave the proposal unconfirmed.

Click **Take over chat**. Send another message from the customer tab. Show that the assistant stays silent. Use **Desk reply** to send the approved review template and show the translated reply. Click **Resume assistant** when finished.

Point to the offline STOP check. Withdrawal cancels the proposal, records opt-out and suppresses later replies. Use a disposable case for a live STOP demonstration because it changes future access. The local language model cannot book a shipment. In the initial holdout, two ordinary delivery requests triggered an incentive refusal. Show how the [follow-up tests](multilingual.md) separated free shipping from scheduling.

## 15–17 | Handle a wrong reschedule

**Ritu asks** — “The customer agreed to Thursday. The courier has Friday. What do you do?”

> “I’ll assign an incident owner now and avoid another booking until we compare the customer’s confirmation, the IST readback and the courier timeline. Fatima will coordinate a correction with the customer and Karan will check the courier run. Within 30 minutes I’ll report how many similar bookings we found and when you’ll hear from us next.”

- Take over an open chat. A closed or verifying case needs carrier-side investigation. The desk cannot undo a committed booking.
- Check for an incorrect date, a stale confirmation or a second booking. Reusing a key prevents duplicate effects but cannot correct a wrong date.
- Pause the affected flow operationally, review other bookings using the same language and date rule, and add a regression case before resuming. There is no fleet-wide pause button in this pilot.

## 17–20 | Make the week-one decision

Open **Costs**. The calculator uses the entire pilot, even when filters are active. For a hypothetical example, if at least one intervention exists, enter ₹12 spend and one verified delivered rescue. Show **Review costs**. Clear the inputs. In a real review use finance and carrier reports for the same period and include unsuccessful contacts.

Propose one pilot brand and a comparable desk-handled group. During week one, review this scorecard daily, split by language and failure reason.

| Measure                                                                            | Decision                                                                                                                   |
| ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Eligible failures with outreach within 30 minutes ÷ eligible failures              | Target every eligible case. Separate late feed arrivals, posted chats, actual replies and suppressed contacts.             |
| Wrong dates, duplicate bookings, suppression violations and oldest unassigned case | Investigate every incident. Halt the affected automation on duplicates or suppression breaches.                            |
| Median failed-attempt-to-verified-disposition time and open-case ages              | Aim below two hours. The dashboard timer starts at chat creation, so reconcile with carrier timestamps.                    |
| All pilot costs ÷ distinct delivered rescues                                       | Above ₹10, break out channel, labour, infrastructure and model costs. With zero deliveries report the cost as unavailable. |

At week four compare mature cohorts. Target returns below 24% from a 31% baseline using an agreed completed-shipment denominator, and deliveries above 70% of completed reattempts. Report open shipments separately. The desk’s **Rescue rate** counts interventions across the filtered queue. Only carrier outcomes can establish delivery success.

> “Can we agree on the pilot brand, who owns exceptions each day, and who will supply the matched delivery and cost reports?”

## If the judge interrupts

- **Was the order paid?** A carrier payment-link event with PREPAID_PENDING means the link was sent. Settlement requires separate evidence. In a fresh sandbox we verified one link after an English confirmation and zero changes after a Tamil refusal.
- **Why poll?** Missing webhooks can strand cases. The feed uses a maximum of 22 requests per minute within the 30-per-key budget to leave capacity for foreground work.
- **What if no one replies?** One reminder at 30 minutes, then human ownership at 90 minutes from chat creation. Show the [timer checks](evaluation.md).
- **What if the live desk is down?** State which dependency failed. Show the offline tests and [discovery goals](discovery.md). Keep simulated results separate from live verification. If time is short, preserve the confirmation, one-key recovery and incident response.

Sign out and close every customer tab. Desk logout does not revoke previously issued customer passes.
