import assert from 'node:assert/strict';
import { aListStats, parseTicketPrice } from '../src/lib/a-list.ts';

const viewings = [
	{ watched_date: '2025-05-06', ticket_price: 13.68, a_list: true },
	{ watched_date: '2026-02-17', ticket_price: 12.43, a_list: true },
	{ watched_date: '2026-10-13', ticket_price: 18, a_list: false },
	{ watched_date: null, ticket_price: 10, a_list: true },
];

const at = (scope, today = '2026-12-31') => aListStats(scope, viewings, today);

// 5 × $24.95 + 14 × $27.99 + 6 × $29.99, one charge a month from Dec 2024.
assert.equal(at('all').paid, 696.55);

assert.equal(at(2025).paid, 323.72);

assert.equal(at(2026).paid, 347.88);

// The next charge counts on the 26th, not before.
assert.equal(at('all', '2027-01-25').paid, 696.55);

assert.equal(at('all', '2027-01-26').paid, 726.54);

// Undated entries count toward all time only; other theaters stay out of the comparison.
assert.equal(at('all').films, 3);

assert.equal(at('all').without, 36.11);

assert.equal(at('all').elsewhere, 18);

assert.equal(at(2026).without, 12.43);

assert.equal(at(2023), null);

assert.equal(parseTicketPrice('18.50'), 18.5);

assert.equal(parseTicketPrice('0'), 0);

assert.equal(parseTicketPrice(' '), null);

for (const bad of ['abc', '-1', '1000', 'Infinity']) assert.equal(parseTicketPrice(bad), undefined);

console.log('a-list: ok');
