# Rescuing failed deliveries

**The decision.** Test whether a customer can correct a failed delivery before the courier’s next run. Give the Gurugram desk control of exceptions and measure which shipments ultimately arrive.

## Where time is lost

About 18% of cash-on-delivery shipments fail on the first attempt. Fatima’s 40-person desk calls from a spreadsheet, reaches roughly 35% of customers and often misses the return cutoff. Each return to origin (RTO) costs the brand ₹150–200 in freight. Ritu owns the outcome and cost. Karan owns the transport management system (TMS) that tells couriers what to do next.

## What the pilot should handle

The pilot pack contains 2,000 distinct cash-on-delivery shipments with non-delivery reports (NDRs). Of these, 985 are first attempts and 1,015 are second attempts. The file excludes successful deliveries, so it cannot establish the overall failure rate.

| Reported reason    | Events | What the customer can do                                                                             |
| ------------------ | -----: | ---------------------------------------------------------------------------------------------------- |
| Unreachable        |    757 | Choose a day and slot for another attempt.                                                           |
| Address issue      |    462 | Supply a house number, landmark and serviceable PIN. Confirm the full address, including the city.   |
| New date requested |    270 | Choose today through three days ahead in IST, excluding Sundays. Pick morning, afternoon or evening. |
| Refused            |    266 | Clarify an unrecognized order. Confirm return if the customer insists.                               |
| Cash unavailable   |    245 | Choose a later attempt or switch to prepaid. The TMS sends the payment link.                         |

## Who acts next

Poll the paginated feed because webhooks can miss events. Start a private chat in English, Hindi, Hinglish or Tamil. Read back the proposed change and require confirmation before writing. The desk can see the transcript, take over and return control. After silence, the pilot sends one reminder at 30 minutes and hands off at 90 minutes from chat creation.

**Scope.** The prototype posts to web chat. Delivering private links through a live channel still needs integration. Payment collection, refunds, discounts, free delivery, courier routing and delivery guarantees are outside scope.

---

# Measuring the four-week pilot

**Start small.** Select pilot brands and compare with similar shipments handled by the desk. Match by brand, region, failure reason and attempt number. Agree on a common follow-up window and the 31% baseline denominator with Ritu before launch.

## Scorecard

| Measure           |           Target | How to count                                                                                                                                                                |
| ----------------- | ---------------: | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Timely outreach   |             100% | Eligible new NDRs with first outreach within 30 minutes of the failed attempt, divided by all eligible new NDRs. Count late arrivals as misses. Report opt-outs separately. |
| Return rate       |        Below 24% | Distinct returned shipments divided by completed shipments in the agreed cohort. Show open cases separately. Compare with 31% only on the same basis.                       |
| Reattempt success |        Above 70% | Successful deliveries divided by completed reattempts. Report pending reattempts separately.                                                                                |
| Median resolution |    Under 2 hours | Time from failed attempt to verified disposition. Report the age of unresolved cases alongside the median.                                                                  |
| Cost per rescue   | Review above ₹10 | Divide channel, model, hosting and desk spend, including failed contacts, by distinct shipments delivered after intervention. Leave undefined at zero rescues.              |

The dashboard measures chat activity and TMS interventions. Receipts, final deliveries and spend need independent records. Compare the reduction in returns against the manual cohort before assigning freight savings.

## Week-one review

- **Fatima** reviews late arrivals, unanswered cases, handoff age and incorrect interpretations by language and reason. Track messages posted, delivered and answered separately.
- **Karan** checks failed PIN lookups, retries and conflicting bookings. Reconcile uncertain writes before another attempt. Pause affected automation on any duplicate or wrong booking.
- **Ritu** reviews costs and opt-outs daily. STOP takes priority over a pending booking. Suppress further outreach and escalate any breach. Keep contact details out of third-party AI logs.

**Inputs.** Dellivery pilot pack v1.1, client brief, kickoff call and aggregate NDR counts. Targets are client goals. Timer settings and cohort design are pilot decisions.
