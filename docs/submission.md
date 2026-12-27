# Dellivery NDR Rescue

## Three-line summary

Rescue gives customers a private chat in English, Hindi, Hinglish or Tamil after a failed delivery.<br>
Customers can confirm a new slot, correct an address, switch to prepaid or request a return. The desk can take over open chats.<br>
The pilot covers 2,000 sandbox shipments and checks the transport system after uncertain writes to avoid duplicate bookings.

[Live desk](https://rescue.dabelwal.online/) · [Repository](https://github.com/Devashish-Belwal/dellivery-ndr-rescue) · [Demo steps](../README.md#demo) · [20-minute walkthrough](walkthrough.md)

Select **Continue as Judge** on either dashboard. Open customer chat from the desk. Use fictional details because this is a shared sandbox. A confirmed action changes the sandbox record.

## Where to verify each criterion

| Criterion            | Available points | Evidence and expected behavior                                                                                                                                                                |
| -------------------- | ---------------: | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Discovery            |               10 | [Two-page pilot brief](discovery.pdf) and [text version](discovery.md). Check the workflow, five reasons, decision owners, exclusions and four-week targets.                                  |
| TMS integration      |               15 | [Client](../src/tms.ts) and [feed tests](../test/feed.test.ts). Follow pagination, overlap handling, the per-key budget and retries.                                                          |
| Conversational agent |               20 | [Pilot replay](evaluation.md), [multilingual evaluation](multilingual.md) and [fresh evaluation](final-evaluation.md). Try a correction before confirmation. Only the new slot should remain. |
| Write-back           |               15 | [Booking tests](../test/booking.test.ts) and [restart tests](../test/recovery.ts). Inspect the operation key reuse and recovery checks after a lost response.                                 |
| Operations desk      |               15 | [Live desk](https://rescue.dabelwal.online/) and [queue test](../test/queue.test.ts). Filter the cohort, inspect a timeline, take over a chat and open Costs.                                 |
| Safety               |               10 | [Policy checks](../test/api.test.ts), [access boundaries](../test/boundary.test.ts) and [customer passes](../test/chat.test.ts). Check opt-out, refusal of incentives and isolation.          |
| Engineering          |               15 | [Setup](../README.md#setup), [architecture](../ARCHITECTURE.md), [CI](../.github/workflows/check.yml) and [operations](operations.md). Reproduce the checks and inspect limitations.          |
| Live bonus           |               30 | Try a Hindi or Tamil reply and a live PIN lookup. These paths share one bonus allocation.                                                                                                     |

## Two quick live checks

1. **Native script.** Open an unreachable shipment. If it belongs to the desk, select **Resume assistant**. In customer chat choose Hindi and send “कल सुबह”, or Tamil and send “நாளை காலை”. Check the reply and proposed date. If tomorrow is Sunday, expect a request for a valid alternative.
2. **PIN serviceability.** On an open Bengaluru address case, enter “Flat 302, Shanti Apartments, Sector 21, near SBI ATM, pincode 56003”. The assistant should ask for a six-digit PIN. Try 999999, then 560038. Check the serviceability response and full readback before confirming. Sandbox serviceability may change.

## How to interpret the evidence

The [verification commands](../README.md#verification) identify which tests need the private pilot pack, local model or PostgreSQL. Replays simulate the carrier. Live confirmations use the sandbox. A recorded intervention still needs delivery evidence before it can count toward the client’s four-week success targets.
