// What AMC A-List cost against what a free Stubs Insider member would have paid for
// the same films, for /films/stats. Ticket prices live on the diary entries
// (logs.ticket_price, logs.a_list); the membership price is kept here.

/** A priced theater viewing, as stored on its log. */
export interface PricedViewing {
	watched_date: string | null;
	/** One seat plus online fee. For A-List, what a free member would have paid. */
	ticket_price: number;
	a_list: boolean;
}

// The monthly charge and the month each price started. The membership bills on the
// 26th, from sign-up on 2024-12-26. Checked against AMC's order history through
// December 2026.
// ponytail: assumes the membership is still running; add an end date on canceling,
// and a row here when the price changes.
const FEES = [
	{ from: '2024-12', price: 24.95 },
	{ from: '2025-05', price: 27.99 },
	{ from: '2026-07', price: 29.99 },
];

const BILLING_DAY = 26;

/** One charge per month billed up to `today` ("YYYY-MM-DD"). */
function charges(today: string) {
	const out: { year: number; price: number }[] = [];

	for (let i = 11; ; i++) {
		const year = 2024 + Math.floor(i / 12);
		const month = `${year}-${String((i % 12) + 1).padStart(2, '0')}`;

		if (`${month}-${BILLING_DAY}` > today) return out;

		const price = FEES.filter((f) => f.from <= month).at(-1)?.price ?? 0;
		out.push({ year, price });
	}
}

const sum = (ns: number[]) => Math.round(ns.reduce((a, n) => a + n, 0) * 100) / 100;

/** A-List totals for a calendar year or all time; null when there were no A-List viewings. */
export function aListStats(scope: number | 'all', viewings: PricedViewing[], today: string) {
	const scoped = viewings.filter((v) => scope === 'all' || v.watched_date?.startsWith(String(scope)));
	const covered = scoped.filter((v) => v.a_list);

	if (covered.length === 0) return null;

	const elsewhere = scoped.filter((v) => !v.a_list);
	const paid = sum(charges(today).filter((c) => scope === 'all' || c.year === scope).map((c) => c.price));
	const without = sum(covered.map((v) => v.ticket_price));

	return {
		paid,
		without,
		saved: sum([without, -paid]),
		films: covered.length,
		elsewhere: sum(elsewhere.map((v) => v.ticket_price)),
		elsewhereFilms: elsewhere.length,
	};
}

/** A typed ticket price: blank is null (no price), undefined means it's invalid. */
export function parseTicketPrice(text: string): number | null | undefined {
	if (text.trim() === '') return null;

	const cents = Math.round(Number(text) * 100);

	return cents >= 0 && cents < 100_000 ? cents / 100 : undefined;
}
