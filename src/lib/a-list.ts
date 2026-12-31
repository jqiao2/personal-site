// What AMC A-List cost against what a free Stubs Insider member would have paid for
// the same films, for /films/stats. Read from ticket emails and AMC's order
// history, so it's a snapshot, not live.
// ponytail: static data through Dec 2026; add rows here (or a price column on
// logs) to extend it.

/** [watch date, film, price of one seat + online fee, Insider discount that day] */
type Ticket = [date: string, film: string, price: number, discount?: number];

// Monthly charges from sign-up on 2024-12-26, checked against AMC's order history.
const FEES = [
	{ from: '2024-12', months: 5, price: 24.95 },
	{ from: '2025-05', months: 14, price: 27.99 },
	{ from: '2026-07', months: 6, price: 29.99 },
];

// Logged AMC viewings booked on A-List. AMC shows the full price and the waived fee
// even when A-List made it free, and matinees are already 20% off in that price.
// The discount is the one any free member gets, by showtime rather than log date:
// half the theater's evening base price on Tuesdays and Wednesdays from 2025-07-08
// (premium surcharges and fees still apply), and $5 on Tuesdays before that. The $5
// is from press coverage. After the Hunt was a flat-price event, so it gets none.
// Left out: The Fantastic 4 and The Odyssey, which have no A-List booking.
const AMC: Ticket[] = [
	['2025-01-07', 'Nosferatu', 20.68, 5.00],
	['2025-01-14', 'Babygirl', 20.68, 5.00],
	['2025-01-15', 'The Brutalist', 20.68],
	['2025-01-16', 'The Room Next Door', 19.68],
	['2025-01-19', 'Los Frikis', 18.68],
	['2025-01-21', 'One of Them Days', 20.68, 5.00],
	['2025-01-22', 'A Complete Unknown', 19.68],
	['2025-01-24', 'September 5', 20.68],
	['2025-01-27', 'Dune: Part Two', 9.19],
	['2025-01-28', 'Presence', 25.68, 5.00],
	['2025-01-31', 'Companion', 25.68],
	['2025-02-01', 'Detective Chinatown 1900', 19.68],
	['2025-02-03', 'The Seed of the Sacred Fig', 18.68],
	['2025-02-09', 'Parasite', 22.18],
	['2025-02-10', 'Bring Them Down', 20.68],
	['2025-02-16', 'Ne Zha 2', 14.58],
	['2025-02-17', 'My Dead Friend Zoe', 10.19],
	['2025-02-18', 'Armand', 18.68, 5.00],
	['2025-02-21', 'Captain America: Brave New World', 22.68],
	['2025-02-24', 'Last Breath', 10.19],
	['2025-03-06', "I'm Still Here", 20.68],
	['2025-03-07', 'Mickey 17', 26.68],
	['2025-03-16', 'Black Bag', 16.08],
	['2025-04-03', 'The Woman in the Yard', 20.68],
	['2025-04-10', 'The Amateur', 26.68],
	['2025-04-17', 'Sinners', 23.68],
	['2025-04-24', 'The Accountant²', 26.68],
	['2025-05-06', 'Bonjour Tristesse', 18.68, 5.00],
	['2025-05-21', 'Final Destination Bloodlines', 28.68],
	['2025-05-28', 'Friendship', 20.68],
	['2025-06-02', 'Mission: Impossible - The Final Reckoning', 22.68],
	['2025-06-09', 'The Phoenician Scheme', 20.68],
	['2025-07-05', 'Materialists', 22.68],
	['2025-07-15', 'Superman', 28.68, 9.25],
	['2025-07-17', 'F1', 22.68],
	['2025-07-19', 'Eddington', 20.68],
	['2025-07-21', '28 Years Later', 20.68],
	['2025-08-05', 'The Naked Gun', 20.68, 9.25],
	['2025-08-07', 'Weapons', 20.68],
	['2025-08-09', 'Together', 20.68],
	['2025-08-17', 'Dead to Rights', 16.98],
	['2025-08-21', "Honey Don't!", 20.68],
	['2025-08-28', 'The Roses', 26.68],
	['2025-08-31', 'Caught Stealing', 26.68],
	['2025-09-22', 'The Long Walk', 16.98],
	['2025-10-09', "If I Had Legs I'd Kick You", 23.68],
	['2025-10-15', 'After the Hunt', 22.19],
	['2025-10-16', 'TRON: Ares', 33.18],
	['2025-10-22', 'Black Phone 2', 29.68, 10.25],
	['2025-10-26', 'Bugonia', 23.68],
	['2025-11-01', 'Sinners', 31.18],
	['2025-11-10', 'Sentimental Value', 23.68],
	['2025-11-13', "Now You See Me: Now You Don't", 22.68],
	['2025-11-16', 'Hamnet', 25.58],
	['2025-11-18', 'The Running Man', 31.68, 10.25],
	['2025-12-01', 'Wicked: For Good', 24.68],
	['2025-12-03', 'The Thing with Feathers', 22.68, 10.25],
	['2025-12-04', 'Eternity', 22.68],
	['2025-12-08', 'No Other Choice', 29.68],
	['2025-12-22', 'Avatar: Fire and Ash', 29.18],
	['2025-12-24', 'The Secret Agent', 20.68, 9.25],
	['2025-12-30', 'Marty Supreme', 20.68, 9.25],
	['2026-01-07', 'Avatar: Fire and Ash', 35.18, 10.75],
	['2026-01-08', 'The Testament of Ann Lee', 23.68],
	['2026-01-20', '28 Years Later: The Bone Temple', 29.68, 10.25],
	['2026-01-26', 'Arco', 23.68],
	['2026-01-27', 'Zootopia 2', 24.68, 10.25],
	['2026-02-09', 'Pillion', 23.68],
	['2026-02-12', "Good Luck, Have Fun, Don't Die", 22.68],
	['2026-02-17', 'Nirvanna the Band the Show the Movie', 22.68, 10.25],
	['2026-03-04', 'How to Make a Killing', 22.98, 10.25],
	['2026-03-11', 'The Bride!', 31.48, 10.75],
	['2026-03-12', 'Slanted', 22.98],
	['2026-03-15', 'Hoppers', 23.38],
	['2026-03-23', 'Tow', 22.98],
	['2026-03-25', 'Project Hail Mary', 33.18, 10.75],
	['2026-04-01', 'The Super Mario Galaxy Movie', 31.98, 10.25],
	['2026-04-06', 'The Drama', 22.98],
	['2026-04-22', 'Mother Mary', 23.98, 10.75],
	['2026-05-04', 'The Devil Wears Prada 2', 24.98],
	['2026-05-11', 'The Sheep Detectives', 22.98],
	['2026-05-19', 'Obsession', 22.98, 10.25],
	['2026-05-25', 'I Love Boosters', 18.88],
	['2026-06-04', 'Backrooms', 22.98],
	['2026-06-16', 'Disclosure Day', 33.48, 10.75],
	['2026-07-07', 'Minions & Monsters', 31.98, 10.25],
	['2026-07-10', 'The Invite', 23.18],
	['2026-07-27', 'One Night Only', 12.94],
	['2026-08-04', 'I Want Your Sex', 23.18, 10.25],
	['2026-08-06', 'Tony', 24.18],
	['2026-08-17', 'La La Land', 29.98],
	['2026-08-18', 'Teenage Sex and Death at Camp Miasma', 23.18, 10.25],
	['2026-08-19', 'The End of Oak Street', 23.18, 10.25],
	['2026-09-10', 'The Uprising', 23.18],
	['2026-09-21', 'Resident Evil', 33.48],
	['2026-09-29', 'Primetime', 23.18],
	['2026-10-06', 'Verity', 31.48, 10.25],
	['2026-10-11', 'Digger', 19.88],
	['2026-10-12', 'The Social Reckoning', 23.18],
	['2026-10-16', 'Fjord', 23.18],
	['2026-10-25', 'You Can See Everything', 19.88],
	['2026-10-26', 'The Only Living Pickpocket in New York', 24.18],
	['2026-10-27', 'Wildwood', 23.18, 10.25],
	['2026-11-02', 'Fatherland', 23.18],
	['2026-11-03', 'LA BOLA NEGRA', 26.18, 10.25],
	['2026-11-05', 'Club Kid', 25.18],
	['2026-11-08', 'Godzilla Minus Zero', 28.18],
	['2026-11-09', 'Wild Horse Nine', 24.18],
	['2026-11-16', 'Ramayana: Rise of a Legend', 24.18],
	['2026-11-22', 'The Hunger Games: Sunrise on the Reaping', 30.58],
	['2026-12-10', 'The Debut', 25.18],
	['2026-12-25', 'Werwulf', 22.18],
];

// Logged viewings anywhere else, paid out of pocket. Left out for want of a
// price: Spider-Man (Alamo Drafthouse) and Time and Water (Central Park).
// Resurrection has no receipt and uses IFC Center's usual price.
const ELSEWHERE: Ticket[] = [
	['2025-10-01', 'One Battle After Another', 26],
	['2025-11-04', 'Frankenstein', 25.19],
	['2025-11-19', 'Train Dreams', 19.95],
	['2026-01-24', 'Resurrection', 19.95],
	['2026-02-06', 'Sirāt', 19.95],
	['2026-02-19', 'The Alabama Solution', 16.19],
	['2026-03-08', 'Cutting Through Rocks', 14],
	['2026-05-07', 'In the Mood for Love', 20],
	['2026-05-23', 'Dog Day Afternoon', 19],
	['2026-08-25', 'Crash', 17],
	['2026-10-01', 'Your Mother Your Mother Your Mother', 25.69],
	['2026-10-02', 'Niu Lai', 0],
	['2026-10-13', 'Yi Yi', 18],
	['2026-10-14', 'NAZA', 19],
	['2026-10-19', 'The Devils', 21],
	['2026-12-15', 'All of a Sudden', 21],
];

/** One [year, price] per monthly charge. */
const CHARGES = FEES.flatMap(({ from, months, price }) => {
	const [year, month] = from.split('-').map(Number);

	return Array.from({ length: months }, (_, i) => ({ year: year + Math.floor((month - 1 + i) / 12), price }));
});

const sum = (ns: number[]) => Math.round(ns.reduce((a, n) => a + n, 0) * 100) / 100;

/** A-List totals for a calendar year or all time; null when there were no AMC viewings. */
export function aListStats(scope: number | 'all') {
	const inScope = ([date]: Ticket) => scope === 'all' || date.startsWith(String(scope));
	const amc = AMC.filter(inScope);

	if (amc.length === 0) return null;

	const elsewhere = ELSEWHERE.filter(inScope);
	const charges = CHARGES.filter((c) => scope === 'all' || c.year === scope);
	const paid = sum(charges.map((c) => c.price));
	const without = sum(amc.map(([, , price, discount = 0]) => price - discount));

	return {
		months: charges.length,
		paid,
		without,
		saved: sum([without, -paid]),
		films: amc.length,
		elsewhere: sum(elsewhere.map((t) => t[2])),
		elsewhereFilms: elsewhere.length,
	};
}
