import assert from 'node:assert/strict';
import { aListStats } from '../src/lib/a-list.ts';

const all = aListStats('all');

const y25 = aListStats(2025);

const y26 = aListStats(2026);

// 5 × $24.95 + 14 × $27.99 + 6 × $29.99, one charge a month from Dec 2024.
assert.equal(all.months, 25);

assert.equal(all.paid, 696.55);

assert.equal(y25.paid, 323.72);

assert.equal(y26.paid, 347.88);

// The years add up to all time; only December 2024's charge falls outside them.
assert.equal(y25.films + y26.films, all.films);

assert.ok(Math.abs(y25.without + y26.without - all.without) < 0.01);

assert.ok(Math.abs(all.without - all.paid - all.saved) < 0.01);

// Full price less the Tuesday and Wednesday discount a free member gets.
assert.equal(all.films, 112);

assert.equal(all.without, 2344.01);

assert.equal(aListStats(2023), null);

console.log('a-list: ok', all, y25, y26);
