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
- Some A-List bookings never get an email. AMC's order history (`/my-amc/history`,
  signed in) has them all back to 2024, with the monthly charges and full prices
  per order. Start there next time. A film in neither wasn't booked on A-List.
- The baseline is a free Stubs member, not list price. Matinee prices are already
  in the order; half price on Tuesdays and Wednesdays (from 2025-07-08) is not,
  because an A-List order never shows it. It comes off the evening base price only,
  and goes by the showtime's weekday, not the log date.
- Gmail's web view can be paged from the open message by dispatching
  mousedown/mouseup/click on the visible `[aria-label="Older"]` button, which
  reads a hundred orders in a few calls.

## Seen
- 2026-12-31 — 114 AMC viewings (13 without a receipt) and 16 elsewhere.
- 2026-12-31 — order history replaced 11 estimates and confirmed the fees; two films with no booking were dropped, leaving 112.
