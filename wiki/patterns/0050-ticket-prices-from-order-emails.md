# 0050 — Ticket prices come from order emails, matched to the film log

**Type:** strategy
**Applies when:** extending the A-List numbers on /films/stats, or pricing viewings from receipts.

## Context
`src/lib/a-list.ts` is a snapshot built by reading ticket emails. Nothing updates it on its own.

## Approach
- AMC order emails show the full price even when A-List makes it free: the
  "A-List Savings" line is one seat's price, and the waived fee covers every seat,
  so divide it by the seat count.
- Drop canceled orders. The cancelation emails carry the same order number, and
  about a third of A-List orders get canceled or rebooked.
- Titles in the email can be wrong ("Farsi Spoken with English Subtitles",
  "Screen Unseen"). Match by date and theater against theater logs instead. The
  log can be a day or two off the showtime.
- A logged AMC film with no order email is common. Those rows are flagged
  `true` and use a standard price for that theater.
- There are no emails for the monthly charge. `FEES` is derived from the
  price-change notices.
- Gmail's web view can be paged from the open message by dispatching
  mousedown/mouseup/click on the visible `[aria-label="Older"]` button, which
  reads a hundred orders in a few calls.

## Seen
- 2026-12-31 — 114 AMC viewings (13 without a receipt) and 16 elsewhere.
