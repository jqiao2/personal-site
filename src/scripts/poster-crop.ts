// The crop page's client: a grid of every poster, and an editor that pans and
// zooms one inside a 3:4 frame and saves it to /api/flight-poster/crops.
import {
	boundsOf,
	clampFrame,
	containFrame,
	containWidth,
	coverWidth,
	defaultFrame,
	frameHeight,
	fromCrop,
	MAX_ZOOM,
	toCrop,
	zoomAbout,
	zoomOf,
	type Bounds,
	type Crop,
	type Frame,
	type Rect,
} from '../lib/poster-frame';
import { ditherToInks } from './eink-preview';

interface Poster {
	id: string;
	source: string;
	title: string;
	city: string;
	iata: string | null;
	src: string;
	thumb: string;
	width: number;
	height: number;
	crop: Crop | null;
	trim: Rect | null;
	croppedAt: string | null;
}

const FILTERS = ['todo', 'done', 'all'] as const;

type Filter = (typeof FILTERS)[number];

const asFilter = (v: string | null | undefined): Filter | null => FILTERS.find((f) => f === v) ?? null;

const $ = <T extends Element>(root: Element, sel: string): T => {
	const el = root.querySelector<T>(sel);

	if (!el) throw new Error(`missing ${sel}`);

	return el;
};

/** Place an <img> of a w×h image so frame f fills a box `boxW` pixels wide. */
function place(img: HTMLImageElement, f: Frame, w: number, h: number, boxW: number) {
	const s = boxW / f.cw;

	img.style.width = `${w * s}px`;
	img.style.height = `${h * s}px`;
	img.style.left = `${-f.x * s}px`;
	img.style.top = `${-f.y * s}px`;
}

/** Hide everything outside `clip` (fractions of the image): the scan border. */
function clipTo(img: HTMLImageElement, clip: Rect | null) {
	img.style.clipPath = clip
		? `inset(${clip.y * 100}% ${(1 - clip.x - clip.w) * 100}% ${(1 - clip.y - clip.h) * 100}% ${clip.x * 100}%)`
		: '';
}

/** A saved crop's clip: the one it was saved with, else (crops from before trims) the poster's trim. */
const savedClip = (p: Poster): Rect | null => (p.crop && p.crop.clip !== undefined ? p.crop.clip : p.trim);

/** Where the frame may move: inside the scan border unless it's kept. */
const boundsFor = (p: Poster, clip: Rect | null): Bounds => boundsOf(clip, p.width, p.height);

/** The same placement in percentages, for the grid's thumbnails at any size. */
function placePercent(img: HTMLImageElement, f: Frame, w: number, h: number) {
	const fh = frameHeight(f.cw);

	img.style.width = `${(w / f.cw) * 100}%`;
	img.style.height = `${(h / fh) * 100}%`;
	img.style.left = `${(-f.x / f.cw) * 100}%`;
	img.style.top = `${(-f.y / fh) * 100}%`;
}

const label = (p: Poster) => p.city || p.title || p.id;

export function startCropEditor(root: HTMLElement, posters: Poster[]): void {
	const byId = new Map(posters.map((p) => [p.id, p]));
	const grid = $<HTMLUListElement>(root, '[data-grid]');
	const editor = $<HTMLElement>(root, '[data-editor]');
	const frameEl = $<HTMLElement>(root, '[data-frame]');
	const image = $<HTMLImageElement>(root, '[data-image]');
	const glass = $<HTMLCanvasElement>(root, '[data-glass]');
	const glassToggle = $<HTMLInputElement>(root, '[data-glass-toggle]');
	const borderToggle = $<HTMLInputElement>(root, '[data-border-toggle]');
	const zoom = $<HTMLInputElement>(root, '[data-zoom]');
	const zoomLabel = $<HTMLElement>(root, '[data-zoom-label]');
	const status = $<HTMLElement>(root, '[data-status]');
	const search = $<HTMLInputElement>(root, '[data-search]');
	const sourceSel = $<HTMLSelectElement>(root, '[data-source]');
	const empty = $<HTMLElement>(root, '[data-empty]');

	const params = new URLSearchParams(location.search);
	let filter: Filter = asFilter(params.get('show')) ?? 'todo';
	let current: Poster | null = null;
	let frame: Frame | null = null;
	let dirty = false;
	let saving = false;
	/** The order the grid had when the editor opened, so "next" doesn't skip after a save moves a card out of To do. */
	let order: Poster[] = [];

	// ---------------------------------------------------------------- grid

	const cards = new Map<string, HTMLLIElement>();

	function renderCard(p: Poster): HTMLLIElement {
		const li = cards.get(p.id) ?? document.createElement('li');

		li.replaceChildren();
		li.className = p.crop ? 'is-done' : 'is-todo';
		li.classList.toggle('is-open', current?.id === p.id);

		const btn = document.createElement('button');

		btn.type = 'button';
		btn.dataset.id = p.id;
		btn.title = p.title;

		const thumb = document.createElement('span');

		thumb.className = 'pc-thumb';

		const img = document.createElement('img');

		img.src = p.thumb;
		img.alt = '';
		img.loading = 'lazy';
		img.decoding = 'async';
		const clip = savedClip(p);
		const b = boundsFor(p, clip);

		placePercent(img, p.crop ? fromCrop(p.crop, p.width, p.height, b) : containFrame(b), p.width, p.height);
		clipTo(img, clip);
		thumb.append(img);

		const name = document.createElement('span');

		name.className = 'pc-name';
		name.textContent = label(p);

		if (p.crop) {
			const mark = document.createElement('span');

			mark.className = 'pc-done-mark';
			mark.textContent = '✓ ';
			name.prepend(mark);
		}

		const sub = document.createElement('span');

		sub.className = 'pc-sub';
		sub.textContent = [p.iata, p.source].filter(Boolean).join(' · ');

		btn.append(thumb, name, sub);
		li.append(btn);
		cards.set(p.id, li);

		return li;
	}

	function visible(): Poster[] {
		const q = search.value.trim().toLowerCase();
		const src = sourceSel.value;

		return posters.filter(
			(p) =>
				(filter === 'all' || (filter === 'done') === Boolean(p.crop)) &&
				(!src || p.source === src) &&
				(!q || `${p.city} ${p.iata ?? ''} ${p.title} ${p.id}`.toLowerCase().includes(q)),
		);
	}

	function renderGrid() {
		const list = visible();

		grid.replaceChildren(...list.map(renderCard));
		empty.hidden = list.length > 0;

		for (const b of root.querySelectorAll<HTMLButtonElement>('[data-filter]')) {
			b.setAttribute('aria-pressed', String(b.dataset.filter === filter));
		}

		renderProgress();
	}

	function renderProgress() {
		const done = posters.filter((p) => p.crop).length;

		$<HTMLElement>(root, '[data-progress]').textContent =
			`${done.toLocaleString()} of ${posters.length.toLocaleString()} framed`;
	}

	function syncUrl() {
		const u = new URL(location.href);

		u.searchParams.set('show', filter);

		if (current) u.searchParams.set('p', current.id);
		else u.searchParams.delete('p');

		history.replaceState(null, '', u);
	}

	// ---------------------------------------------------------------- editor

	/** The open poster's clip (its trim, or null with the border kept) and the frame's bounds. */
	let clip: Rect | null = null;
	let bounds: Bounds = { x: 0, y: 0, w: 1, h: 1 };

	const zoomRange = () => ({
		lo: Math.log(coverWidth(bounds) / containWidth(bounds)),
		hi: Math.log(MAX_ZOOM),
	});

	function draw() {
		if (!current || !frame) return;

		place(image, frame, current.width, current.height, frameEl.clientWidth);
		clipTo(image, clip);

		const z = zoomOf(frame, bounds);
		const { lo, hi } = zoomRange();

		zoom.value = String(hi === lo ? 0 : (Math.log(z) - lo) / (hi - lo));
		zoomLabel.textContent = z < 0.995 ? `${Math.round(z * 100)}% (padded white)` : `${z.toFixed(2)}×`;
	}

	function setStatus() {
		if (!current) return;

		const when = current.croppedAt ? new Date(current.croppedAt).toLocaleString() : null;

		status.textContent = saving
			? 'Saving…'
			: dirty
				? 'Unsaved changes'
				: when
					? `Saved ${when}`
					: 'Not saved yet: the whole poster, as the packer does by default';
	}

	function set(f: Frame) {
		if (!current) return;

		frame = clampFrame(f, bounds);
		dirty = true;
		draw();
		setStatus();
		scheduleGlass();
	}

	function open(p: Poster, keepOrder = false) {
		const prev = current;

		current = p;
		clip = savedClip(p);
		bounds = boundsFor(p, clip);
		frame = p.crop ? fromCrop(p.crop, p.width, p.height, bounds) : containFrame(bounds);
		dirty = false;
		const borderRow = borderToggle.closest<HTMLElement>('.pc-row');

		if (borderRow) borderRow.hidden = !p.trim;
		borderToggle.checked = Boolean(clip);

		if (!keepOrder) order = visible();

		editor.hidden = false;
		image.src = p.src;
		$<HTMLElement>(root, '[data-city]').textContent = `${label(p)}${p.iata ? ` · ${p.iata}` : ''}`;
		$<HTMLElement>(root, '[data-title]').textContent = `${p.title} (${p.source})`;

		if (prev) cards.get(prev.id)?.classList.remove('is-open');

		cards.get(p.id)?.classList.add('is-open');
		draw();
		setStatus();
		scheduleGlass();
		syncUrl();
	}

	function close() {
		if (current) cards.get(current.id)?.classList.remove('is-open');

		current = null;
		frame = null;
		editor.hidden = true;
		syncUrl();
		renderGrid();
	}

	function step(delta: number) {
		if (!current) return;

		const list = order.length ? order : visible();
		const i = list.findIndex((p) => p.id === current!.id);
		const next = list[i + delta];

		if (next) {
			open(next, true);
			editor.scrollIntoView({ block: 'nearest' });
		} else {
			status.textContent = delta > 0 ? 'That was the last one in this list.' : 'This is the first one.';
		}
	}

	async function save(thenNext: boolean) {
		if (!current || !frame || saving) return;

		const p = current;
		const crop: Crop = toCrop(frame, p.width, p.height);

		// Only a scan with a border records whether it was kept.
		if (p.trim) crop.clip = clip;

		saving = true;
		setStatus();

		try {
			const res = await fetch('/api/flight-poster/crops', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ id: p.id, crop }),
			});

			const out = await res.json().catch(() => ({}));

			if (!res.ok) throw new Error(out.error || `HTTP ${res.status}`);

			p.crop = crop;
			p.croppedAt = out.croppedAt;

			if (current === p) dirty = false;

			renderCard(p);
			renderProgress();
		} catch (e) {
			saving = false;
			status.textContent = `Not saved: ${e instanceof Error ? e.message : e}`;

			return;
		}

		saving = false;
		setStatus();

		if (thenNext) step(1);
	}

	async function clear() {
		if (!current || saving) return;

		const p = current;

		saving = true;
		setStatus();

		try {
			const res = await fetch('/api/flight-poster/crops', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ id: p.id, crop: null }),
			});

			if (!res.ok) throw new Error(`HTTP ${res.status}`);

			p.crop = null;
			p.croppedAt = null;
			renderCard(p);
			renderProgress();
		} catch (e) {
			saving = false;
			status.textContent = `Not cleared: ${e instanceof Error ? e.message : e}`;

			return;
		}

		saving = false;

		if (current === p) open(p, true);
	}

	// ---------------------------------------------------------------- e-ink preview

	let glassTimer = 0;

	function scheduleGlass() {
		clearTimeout(glassTimer);

		if (!glassToggle.checked || !current) return;

		glassTimer = window.setTimeout(renderGlass, 150);
	}

	const glassImages = new Map<string, Promise<HTMLImageElement>>();

	function corsImage(src: string): Promise<HTMLImageElement> {
		let pending = glassImages.get(src);

		if (!pending) {
			pending = new Promise((resolve, reject) => {
				const img = new Image();

				img.crossOrigin = 'anonymous';
				img.onload = () => resolve(img);
				img.onerror = () => reject(new Error('image blocked'));
				img.src = src;
			});
			glassImages.set(src, pending);
		}

		return pending;
	}

	async function renderGlass() {
		if (!current || !frame) return;

		const p = current;
		const f = frame;

		try {
			const img = await corsImage(p.src);

			if (current !== p) return;

			const ctx = glass.getContext('2d');

			if (!ctx) return;

			const s = glass.width / f.cw;

			ctx.fillStyle = '#fff';
			ctx.fillRect(0, 0, glass.width, glass.height);
			// Only the part inside the clip: the scan border reads as white padding, as packed.
			const c = clip ?? { x: 0, y: 0, w: 1, h: 1 };
			const kx = img.naturalWidth / p.width;
			const ky = img.naturalHeight / p.height;
			const sx = c.x * p.width;
			const sy = c.y * p.height;

			ctx.drawImage(
				img,
				sx * kx,
				sy * ky,
				c.w * p.width * kx,
				c.h * p.height * ky,
				(sx - f.x) * s,
				(sy - f.y) * s,
				c.w * p.width * s,
				c.h * p.height * s,
			);
			ditherToInks(glass);
		} catch {
			glassToggle.checked = false;
			glass.hidden = true;
			status.textContent = 'E-ink preview needs CORS on the image bucket.';
		}
	}

	borderToggle.addEventListener('change', () => {
		if (!current || !frame) return;

		clip = borderToggle.checked ? current.trim : null;
		bounds = boundsFor(current, clip);
		set(frame);
	});

	glassToggle.addEventListener('change', () => {
		glass.hidden = !glassToggle.checked;
		scheduleGlass();
	});

	// ---------------------------------------------------------------- pointer input

	const pointers = new Map<number, { x: number; y: number }>();
	let pinch: { dist: number; frame: Frame } | null = null;

	const local = (e: { clientX: number; clientY: number }) => {
		const r = frameEl.getBoundingClientRect();

		return { x: e.clientX - r.left, y: e.clientY - r.top };
	};

	frameEl.addEventListener('pointerdown', (e) => {
		if (!current) return;

		frameEl.setPointerCapture(e.pointerId);
		pointers.set(e.pointerId, local(e));
		frameEl.classList.add('is-dragging');

		if (pointers.size === 2 && frame) {
			const [a, b] = [...pointers.values()];

			pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y), frame };
		}
	});

	frameEl.addEventListener('pointermove', (e) => {
		const last = pointers.get(e.pointerId);

		if (!last || !current || !frame) return;

		const now = local(e);

		pointers.set(e.pointerId, now);

		const s = frameEl.clientWidth / frame.cw;

		if (pointers.size === 1) {
			set({ ...frame, x: frame.x - (now.x - last.x) / s, y: frame.y - (now.y - last.y) / s });
		} else if (pinch && pointers.size === 2) {
			const [a, b] = [...pointers.values()];
			const dist = Math.hypot(a.x - b.x, a.y - b.y);
			const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
			const ps = frameEl.clientWidth / pinch.frame.cw;

			set(
				zoomAbout(
					pinch.frame,
					(pinch.frame.cw * pinch.dist) / Math.max(dist, 1),
					pinch.frame.x + mid.x / ps,
					pinch.frame.y + mid.y / ps,
					bounds,
				),
			);
		}
	});

	const release = (e: PointerEvent) => {
		pointers.delete(e.pointerId);

		if (pointers.size < 2) pinch = null;

		if (pointers.size === 0) frameEl.classList.remove('is-dragging');
	};

	frameEl.addEventListener('pointerup', release);
	frameEl.addEventListener('pointercancel', release);

	frameEl.addEventListener(
		'wheel',
		(e) => {
			if (!current || !frame) return;

			e.preventDefault();

			const at = local(e);
			const s = frameEl.clientWidth / frame.cw;
			const k = Math.exp(Math.max(-1, Math.min(1, e.deltaY / (e.deltaMode === 1 ? 10 : 300))));

			set(zoomAbout(frame, frame.cw * k, frame.x + at.x / s, frame.y + at.y / s, bounds));
		},
		{ passive: false },
	);

	/** Zoom by factor k about the frame's center. */
	function zoomBy(k: number) {
		if (!current || !frame) return;

		const fh = frameHeight(frame.cw);

		set(zoomAbout(frame, frame.cw / k, frame.x + frame.cw / 2, frame.y + fh / 2, bounds));
	}

	zoom.addEventListener('input', () => {
		if (!current || !frame) return;

		const { lo, hi } = zoomRange(current);
		const z = Math.exp(lo + Number(zoom.value) * (hi - lo));

		zoomBy(z / zoomOf(frame, bounds));
	});

	// ---------------------------------------------------------------- buttons and keys

	root.addEventListener('click', (e) => {
		const t = e.target instanceof Element ? e.target.closest<HTMLElement>('button') : null;

		if (!t || !root.contains(t)) return;

		// Editor buttons give focus back, so Enter keeps meaning "save and next".
		if (!t.dataset.id && !t.dataset.filter) t.blur();

		if (t.dataset.id) {
			const p = byId.get(t.dataset.id);

			if (p) {
				open(p);
				editor.scrollIntoView({ block: 'nearest' });
			}
		} else if (asFilter(t.dataset.filter)) {
			filter = asFilter(t.dataset.filter) ?? filter;
			syncUrl();
			renderGrid();
		} else if (t.hasAttribute('data-save-next')) save(true);
		else if (t.hasAttribute('data-save')) save(false);
		else if (t.hasAttribute('data-prev')) step(-1);
		else if (t.hasAttribute('data-next')) step(1);
		else if (t.hasAttribute('data-fill') && current) set(defaultFrame(bounds));
		else if (t.hasAttribute('data-fit') && current) set(containFrame(bounds));
		else if (t.hasAttribute('data-clear')) clear();
		else if (t.hasAttribute('data-close')) close();
	});

	search.addEventListener('input', renderGrid);
	sourceSel.addEventListener('change', renderGrid);

	document.addEventListener('keydown', (e) => {
		if (!current || !frame || e.metaKey || e.ctrlKey || e.altKey) return;

		const t = e.target;

		if (t instanceof HTMLInputElement && t.type !== 'range') return;

		if (t instanceof HTMLSelectElement || t instanceof HTMLTextAreaElement) return;

		// A focused button already answers Enter with its own click.
		if (t instanceof HTMLButtonElement && e.key === 'Enter') return;

		const nudge = (e.shiftKey ? 0.1 : 0.02) * frame.cw;

		const keys = new Map<string, () => void>(Object.entries({
			ArrowLeft: () => set({ ...frame!, x: frame!.x - nudge }),
			ArrowRight: () => set({ ...frame!, x: frame!.x + nudge }),
			ArrowUp: () => set({ ...frame!, y: frame!.y - nudge }),
			ArrowDown: () => set({ ...frame!, y: frame!.y + nudge }),
			'+': () => zoomBy(1.1),
			'=': () => zoomBy(1.1),
			'-': () => zoomBy(1 / 1.1),
			_: () => zoomBy(1 / 1.1),
			Enter: () => save(true),
			'[': () => step(-1),
			']': () => step(1),
			f: () => set(defaultFrame(bounds)),
			w: () => set(containFrame(bounds)),
			Escape: close,
		}));

		const run = keys.get(e.key);

		if (run) {
			e.preventDefault();
			run();
		}
	});

	window.addEventListener('resize', draw);
	image.addEventListener('load', draw);

	window.addEventListener('beforeunload', (e) => {
		if (dirty) e.preventDefault();
	});

	renderGrid();

	const start = params.get('p');

	if (start && byId.has(start)) open(byId.get(start)!);
}
