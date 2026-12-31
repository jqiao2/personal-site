-- What a theater viewing cost, on the diary entry itself, editable in the entry form.
--
-- ticket_price is one seat plus the online fee. For an A-List viewing nothing was
-- paid at the door, so it holds what a free AMC Stubs member would have paid:
-- matinee prices, and half price on Tuesdays and Wednesdays. /films/stats adds
-- those up against the membership fees. Null means no price is known.
alter table public.logs
	add column if not exists ticket_price numeric(6, 2) check (ticket_price >= 0),
	add column if not exists a_list boolean not null default false;

comment on column public.logs.ticket_price is
	'One seat plus online fee, USD. For A-List viewings, what a free Stubs member would have paid.';

comment on column public.logs.a_list is 'The ticket was covered by an AMC A-List membership.';

-- Both are public, and logs is read through column grants (0089).
grant select (ticket_price, a_list) on public.logs to anon, authenticated;

-- Backfill from ticket emails and AMC's order history (wiki/patterns/0050). The
-- watch date guards against an id meaning a different entry in another database.
update public.logs l
set ticket_price = v.price, a_list = v.a_list
from (values
	(130, date '2025-01-07', 15.68, true), -- Nosferatu
	(132, date '2025-01-14', 15.68, true), -- Babygirl
	(133, date '2025-01-15', 20.68, true), -- The Brutalist
	(134, date '2025-01-16', 19.68, true), -- The Room Next Door
	(135, date '2025-01-19', 18.68, true), -- Los Frikis
	(137, date '2025-01-21', 15.68, true), -- One of Them Days
	(138, date '2025-01-22', 19.68, true), -- A Complete Unknown
	(139, date '2025-01-24', 20.68, true), -- September 5
	(142, date '2025-01-27', 9.19, true), -- Dune: Part Two
	(143, date '2025-01-28', 20.68, true), -- Presence
	(144, date '2025-01-31', 25.68, true), -- Companion
	(145, date '2025-02-01', 19.68, true), -- Detective Chinatown 1900
	(146, date '2025-02-03', 18.68, true), -- The Seed of the Sacred Fig
	(152, date '2025-02-09', 22.18, true), -- Parasite
	(154, date '2025-02-10', 20.68, true), -- Bring Them Down
	(162, date '2025-02-16', 14.58, true), -- Ne Zha 2
	(165, date '2025-02-17', 10.19, true), -- My Dead Friend Zoe
	(167, date '2025-02-18', 13.68, true), -- Armand
	(170, date '2025-02-21', 22.68, true), -- Captain America: Brave New World
	(175, date '2025-02-24', 10.19, true), -- Last Breath
	(184, date '2025-03-06', 20.68, true), -- I'm Still Here
	(185, date '2025-03-07', 26.68, true), -- Mickey 17
	(192, date '2025-03-16', 16.08, true), -- Black Bag
	(195, date '2025-04-03', 20.68, true), -- The Woman in the Yard
	(199, date '2025-04-10', 26.68, true), -- The Amateur
	(200, date '2025-04-17', 23.68, true), -- Sinners
	(205, date '2025-04-24', 26.68, true), -- The Accountant²
	(210, date '2025-05-06', 13.68, true), -- Bonjour Tristesse
	(217, date '2025-05-21', 28.68, true), -- Final Destination Bloodlines
	(222, date '2025-05-28', 20.68, true), -- Friendship
	(226, date '2025-06-02', 22.68, true), -- Mission: Impossible - The Final Reckoning
	(232, date '2025-06-09', 20.68, true), -- The Phoenician Scheme
	(253, date '2025-07-05', 22.68, true), -- Materialists
	(260, date '2025-07-15', 19.43, true), -- Superman
	(262, date '2025-07-17', 22.68, true), -- F1
	(263, date '2025-07-19', 20.68, true), -- Eddington
	(264, date '2025-07-21', 20.68, true), -- 28 Years Later
	(272, date '2025-08-05', 11.43, true), -- The Naked Gun
	(275, date '2025-08-07', 20.68, true), -- Weapons
	(277, date '2025-08-09', 20.68, true), -- Together
	(281, date '2025-08-17', 16.98, true), -- Dead to Rights
	(285, date '2025-08-21', 20.68, true), -- Honey Don't!
	(288, date '2025-08-28', 26.68, true), -- The Roses
	(290, date '2025-08-31', 26.68, true), -- Caught Stealing
	(303, date '2025-09-22', 16.98, true), -- The Long Walk
	(307, date '2025-10-01', 26.00, false), -- One Battle After Another
	(311, date '2025-10-09', 23.68, true), -- If I Had Legs I'd Kick You
	(312, date '2025-10-15', 22.19, true), -- After the Hunt
	(313, date '2025-10-16', 33.18, true), -- TRON: Ares
	(315, date '2025-10-22', 19.43, true), -- Black Phone 2
	(316, date '2025-10-26', 23.68, true), -- Bugonia
	(317, date '2025-11-01', 31.18, true), -- Sinners
	(320, date '2025-11-04', 25.19, false), -- Frankenstein
	(321, date '2025-11-10', 23.68, true), -- Sentimental Value
	(322, date '2025-11-13', 22.68, true), -- Now You See Me: Now You Don't
	(323, date '2025-11-16', 25.58, true), -- Hamnet
	(324, date '2025-11-18', 21.43, true), -- The Running Man
	(325, date '2025-11-19', 19.95, false), -- Train Dreams
	(332, date '2025-12-01', 24.68, true), -- Wicked: For Good
	(333, date '2025-12-03', 12.43, true), -- The Thing with Feathers
	(334, date '2025-12-04', 22.68, true), -- Eternity
	(336, date '2025-12-08', 29.68, true), -- No Other Choice
	(339, date '2025-12-22', 29.18, true), -- Avatar: Fire and Ash
	(340, date '2025-12-24', 11.43, true), -- The Secret Agent
	(344, date '2025-12-30', 11.43, true), -- Marty Supreme
	(347, date '2026-01-07', 24.43, true), -- Avatar: Fire and Ash
	(348, date '2026-01-08', 23.68, true), -- The Testament of Ann Lee
	(360, date '2026-01-20', 19.43, true), -- 28 Years Later: The Bone Temple
	(367, date '2026-01-24', 19.95, false), -- Resurrection
	(373, date '2026-01-26', 23.68, true), -- Arco
	(375, date '2026-01-27', 14.43, true), -- Zootopia 2
	(387, date '2026-02-06', 19.95, false), -- Sirāt
	(398, date '2026-02-09', 23.68, true), -- Pillion
	(409, date '2026-02-12', 22.68, true), -- Good Luck, Have Fun, Don't Die
	(416, date '2026-02-17', 12.43, true), -- Nirvanna the Band the Show the Movie
	(419, date '2026-02-19', 16.19, false), -- The Alabama Solution
	(433, date '2026-03-04', 12.73, true), -- How to Make a Killing
	(437, date '2026-03-08', 14.00, false), -- Cutting Through Rocks
	(439, date '2026-03-11', 20.73, true), -- The Bride!
	(440, date '2026-03-12', 22.98, true), -- Slanted
	(442, date '2026-03-15', 23.38, true), -- Hoppers
	(450, date '2026-03-23', 22.98, true), -- Tow
	(452, date '2026-03-25', 22.43, true), -- Project Hail Mary
	(458, date '2026-04-01', 21.73, true), -- The Super Mario Galaxy Movie
	(462, date '2026-04-06', 22.98, true), -- The Drama
	(465, date '2026-04-22', 13.23, true), -- Mother Mary
	(471, date '2026-05-04', 24.98, true), -- The Devil Wears Prada 2
	(473, date '2026-05-07', 20.00, false), -- In the Mood for Love
	(474, date '2026-05-11', 22.98, true), -- The Sheep Detectives
	(476, date '2026-05-19', 12.73, true), -- Obsession
	(479, date '2026-05-23', 19.00, false), -- Dog Day Afternoon
	(481, date '2026-05-25', 18.88, true), -- I Love Boosters
	(482, date '2026-06-04', 22.98, true), -- Backrooms
	(487, date '2026-06-16', 22.73, true), -- Disclosure Day
	(502, date '2026-07-07', 21.73, true), -- Minions & Monsters
	(506, date '2026-07-10', 23.18, true), -- The Invite
	(517, date '2026-07-27', 12.94, true), -- One Night Only
	(524, date '2026-08-04', 12.93, true), -- I Want Your Sex
	(528, date '2026-08-06', 24.18, true), -- Tony
	(533, date '2026-08-17', 29.98, true), -- La La Land
	(534, date '2026-08-18', 12.93, true), -- Teenage Sex and Death at Camp Miasma
	(536, date '2026-08-19', 12.93, true), -- The End of Oak Street
	(543, date '2026-08-25', 17.00, false), -- Crash
	(552, date '2026-09-10', 23.18, true), -- The Uprising
	(560, date '2026-09-21', 33.48, true), -- Resident Evil
	(565, date '2026-09-29', 23.18, true), -- Primetime
	(569, date '2026-10-01', 25.69, false), -- Your Mother Your Mother Your Mother
	(570, date '2026-10-02', 0.00, false), -- Niu Lai
	(572, date '2026-10-06', 21.23, true), -- Verity
	(574, date '2026-10-11', 19.88, true), -- Digger
	(575, date '2026-10-12', 23.18, true), -- The Social Reckoning
	(576, date '2026-10-13', 18.00, false), -- Yi Yi
	(577, date '2026-10-14', 19.00, false), -- NAZA
	(578, date '2026-10-16', 23.18, true), -- Fjord
	(579, date '2026-10-19', 21.00, false), -- The Devils
	(580, date '2026-10-25', 19.88, true), -- You Can See Everything
	(581, date '2026-10-26', 24.18, true), -- The Only Living Pickpocket in New York
	(582, date '2026-10-27', 12.93, true), -- Wildwood
	(584, date '2026-11-02', 23.18, true), -- Fatherland
	(585, date '2026-11-03', 15.93, true), -- LA BOLA NEGRA
	(587, date '2026-11-05', 25.18, true), -- Club Kid
	(588, date '2026-11-08', 28.18, true), -- Godzilla Minus Zero
	(590, date '2026-11-09', 24.18, true), -- Wild Horse Nine
	(593, date '2026-11-16', 24.18, true), -- Ramayana: Rise of a Legend
	(597, date '2026-11-22', 30.58, true), -- The Hunger Games: Sunrise on the Reaping
	(601, date '2026-12-10', 25.18, true), -- The Debut
	(603, date '2026-12-15', 21.00, false), -- All of a Sudden
	(605, date '2026-12-25', 22.18, true) -- Werwulf
) as v (id, watched_date, price, a_list)
where l.id = v.id and l.watched_date = v.watched_date;
