// Owner decision, 31 Dec (design/today-2026-12-31/map-pins, V1): the map's points, labels and single drop pin.
// One family for both forms and both maps (Google and OpenStreetMap): no React, no library, so the booking form can
// copy this file as it is. The page gives a layer (a div over the map) and a way to turn a place into pixels; this
// file draws, in that layer:
// - two points: the V1 drop pin on each end of the road (owner, 31 Dec: pickup ink, drop-off accent, icon inside, the
//   tip on the road's end) + its label (white part: caption and name; coloured part: icon + time), joined by a stem;
// - one point: the accent drop pin + its label.
// A label takes, by itself, the first free side: first the side away from the road, then the others. A side is refused
// when the label would leave the map, cover the other label or point, or cover something to avoid (the map's own
// chips and buttons); it may cover the road only when no side is free of it. Everything scales with --u, corners
// follow --rk, the coloured part of the drop-off uses --on-accent (readable on a light accent). Arabic: the label
// mirrors by itself (dir), times stay left-to-right digits; the map and its marks never mirror.
// The layer and the labels let every click through (pointer-events: none): tapping the map to drop a pin still works.

export type MarkIcon = 'plane' | 'bed' | 'pin' | 'flag' | 'city';
export interface MarkPoint {
	lat: number;
	lng: number;
	/** 'pick' = the start (ink), 'drop' = the end (accent). */
	end: 'pick' | 'drop';
	caption: string;
	name: string;
	icon: MarkIcon;
	/** "14:30" or "~14:42"; null = the icon only. */
	time: string | null;
}
export interface MarkScene {
	points: MarkPoint[];
	/** The road [lat, lng] (empty or null = none). */
	road: [number, number][] | null;
	/** Place → pixels inside the layer. */
	toPx: (lat: number, lng: number) => { x: number; y: number };
	/** Boxes inside the layer the labels must not cover (the map's own chips, zoom buttons…), in layer pixels. */
	avoid?: Rect[];
}
type Rect = { x1: number; y1: number; x2: number; y2: number };

const ICONS: Record<MarkIcon, string> = {
	plane: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M21 15.6v-1.9l-8-5V3.7c0-.9-.7-1.7-1.5-1.7S10 2.8 10 3.7v5l-8 5v1.9l8-2.5v5.4l-2.3 1.7v1.4l3.8-1.1 3.8 1.1v-1.4L13 18.5v-5.4z"/></svg>',
	bed: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M3 6.5c.6 0 1 .4 1 1V13h16.5c.8 0 1.5.7 1.5 1.5v4c0 .6-.4 1-1 1s-1-.4-1-1V17H4v1.5c0 .6-.4 1-1 1s-1-.4-1-1v-11c0-.6.4-1 1-1z"/><path d="M7.5 7.2a2.4 2.4 0 1 1 0 4.8 2.4 2.4 0 0 1 0-4.8zM11 9c0-.6.4-1 1-1h6a3 3 0 0 1 3 3v1h-10z"/></svg>',
	pin: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2a7 7 0 0 0-7 7c0 4.9 5.5 11.2 6.2 12 .4.4 1.1.4 1.5 0C13.5 20.2 19 13.9 19 9a7 7 0 0 0-7-7zm0 9.6A2.6 2.6 0 1 1 12 6.4a2.6 2.6 0 0 1 0 5.2z"/></svg>',
	flag: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 2.5c.6 0 1 .4 1 1V4h10.2c.9 0 1.3 1 .8 1.6L15.6 8.5 18 11.4c.5.6.1 1.6-.8 1.6H7v7.5c0 .6-.4 1-1 1s-1-.4-1-1v-17c0-.6.4-1 1-1z"/></svg>',
	city: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M3 21V10.5c0-.6.4-1 1-1h4.5V5c0-.6.4-1 1-1h5c.6 0 1 .4 1 1v6.5H20c.6 0 1 .4 1 1V21z"/></svg>',
};
const DROP = (fill: string) => `<svg class="mk-d" viewBox="0 0 36 44" aria-hidden="true"><path d="M18 1.5C9 1.5 2 8.4 2 17c0 6.6 4.6 12.3 9.4 17.2 2.6 2.6 4.8 5 5.8 7.1.3.6 1.3.6 1.6 0 1-2.1 3.2-4.5 5.8-7.1C29.4 29.3 34 23.6 34 17c0-8.6-7-15.5-16-15.5z" fill="${fill}" stroke="#fff" stroke-width="2"/></svg>`;
const INK = '#111418';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
/** How much of the segment p→q lies inside the box r, in px (-1 = none; 0 = it only touches). Liang–Barsky clipping. */
function segIn(p: { x: number; y: number }, q: { x: number; y: number }, r: Rect): number {
	let t0 = 0, t1 = 1;
	const dx = q.x - p.x, dy = q.y - p.y;
	for (const [pp, qq] of [[-dx, p.x - r.x1], [dx, r.x2 - p.x], [-dy, p.y - r.y1], [dy, r.y2 - p.y]] as const) {
		if (pp === 0) { if (qq < 0) return -1; continue; }
		const t = qq / pp;
		if (pp < 0) { if (t > t1) return -1; if (t > t0) t0 = t; } else { if (t < t0) return -1; if (t < t1) t1 = t; }
	}
	return (t1 - t0) * Math.hypot(dx, dy);
}
const inter = (a: Rect, b: Rect) => !(a.x2 <= b.x1 || b.x2 <= a.x1 || a.y2 <= b.y1 || b.y2 <= a.y1);

/** The layer to put over the map container (above tiles and the road, below the map's own buttons). */
export function makeMarkLayer(container: HTMLElement): HTMLDivElement {
	const layer = document.createElement('div');
	layer.className = 'mk-layer';
	container.appendChild(layer);
	return layer;
}

/** Draws the scene again (call it on every move, zoom and resize of the map). */
export function drawMarks(layer: HTMLElement, scene: MarkScene): void {
	layer.textContent = '';
	const W = layer.clientWidth, H = layer.clientHeight;
	if (!W || !H || !scene.points.length) return;
	const one = scene.points.length === 1;
	const road = (scene.road ?? []).map(([lat, lng]) => scene.toPx(lat, lng));
	// How much road (px) a box hides: every segment, not only the points, clipped to the box (3 px wider). -1 = none.
	const roadIn = (r: Rect) => { const R = { x1: r.x1 - 3, y1: r.y1 - 3, x2: r.x2 + 3, y2: r.y2 + 3 }; let sum = -1; for (let k = 1; k < road.length; k++) { const l = segIn(road[k - 1], road[k], R); if (l >= 0) sum = Math.max(sum, 0) + l; } return sum; };
	const marks: Rect[] = [], placed: Rect[] = [...(scene.avoid ?? [])];
	// 1) the pins first, so the labels avoid them (owner, 31 Dec: the same drop pin on each end, its tip on the road's
	// end, its icon inside; pickup ink, drop-off accent; one place alone: the accent pin). The pickup is drawn first, so
	// the drop-off stays in front when the two are close. The pin's width gives the unit (36u).
	const qs = scene.points.map((p) => {
		const q = scene.toPx(p.lat, p.lng);
		const m = document.createElement('span');
		const ink = !one && p.end === 'pick';
		m.className = `mk-pin${ink ? ' pick' : ''}`;
		m.innerHTML = `${DROP(ink ? INK : 'var(--accent)')}<span class="mk-ic">${ICONS[p.icon]}</span>`;
		m.style.left = `${q.x}px`;
		m.style.top = `${q.y}px`;
		layer.appendChild(m);
		return q;
	});
	const first = layer.firstElementChild as HTMLElement;
	const u = first.offsetWidth / 36;
	const pinW = 36 * u, pinH = 44 * u, GAP = 9 * u, MARGIN = 10, BOTTOM = 14;
	scene.points.forEach((_p, i) => { const q = qs[i]; marks.push({ x1: q.x - pinW / 2, x2: q.x + pinW / 2, y1: q.y - pinH, y2: q.y }); });
	// 2) the labels.
	scene.points.forEach((p, i) => {
		const q = qs[i];
		const lb = document.createElement('div');
		lb.className = `mk-lb${p.end === 'drop' || one ? ' drop' : ''}`;
		lb.innerHTML = `<span class="mk-w"><small>${esc(p.caption)}</small><b>${esc(p.name)}</b></span><span class="mk-c${p.time ? '' : ' only'}">${ICONS[p.icon]}${p.time ? `<b>${esc(p.time)}</b>` : ''}</span>`;
		lb.style.visibility = 'hidden';
		layer.appendChild(lb);
		const w = lb.offsetWidth, h = lb.offsetHeight;
		// Where the road leaves this point (the first road point at least 70 px away): the label goes the other way first.
		let dx = 0, dy = 0;
		const n = road.length;
		for (let t = 1; t < n; t++) { const a = road[p.end === 'drop' ? n - 1 - t : t]; if (Math.hypot(a.x - q.x, a.y - q.y) >= 70) { dx = a.x - q.x; dy = a.y - q.y; break; } }
		const top = pinH, half = pinW / 2;
		const cand: Record<'left' | 'right' | 'above' | 'below', [number, number]> = {
			left: [q.x - half - GAP - w, q.y - h / 2 - top / 2],
			right: [q.x + half + GAP, q.y - h / 2 - top / 2],
			above: [q.x - w / 2, q.y - top - GAP - h],
			below: [q.x - w / 2, q.y + GAP + 2],
		};
		const horiz = dx > 0 ? (['left', 'right'] as const) : (['right', 'left'] as const);
		const vert = dy > 0 ? (['above', 'below'] as const) : (['below', 'above'] as const);
		const order = Math.abs(dx) >= Math.abs(dy) ? [...horiz, ...vert] : [...vert, ...horiz];
		let pick: [string, number, number] | null = null, soft: [string, number, number, number] | null = null;
		const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);
		// Each side has a few positions: above / below slide left and right along the pin (pilot, 31 Dec: the label only has
		// to stay next to its pin, centre first), left / right slide up and down near an edge.
		const slides = [0, -0.25, 0.25, -0.42, 0.42];
		outer: for (const s of order) {
			const [x0, y0] = cand[s];
			const tries: [number, number][] = s === 'above' || s === 'below'
				? slides.map((f) => [clamp(x0 + f * w, MARGIN, W - w - MARGIN), y0] as [number, number]).filter(([x]) => q.x >= x + 12 && q.x <= x + w - 12)
				: (() => { const y = clamp(y0, MARGIN, H - h - MARGIN - BOTTOM); return Math.abs(y - y0) > h / 2 - 4 ? [] : [[x0, y] as [number, number]]; })();
			for (const [x, y] of tries) {
				const r = { x1: x, y1: y, x2: x + w, y2: y + h };
				if (r.x1 < MARGIN || r.y1 < MARGIN || r.x2 > W - MARGIN || r.y2 > H - MARGIN - BOTTOM) continue;
				if (placed.some((b) => inter(b, r)) || marks.some((m) => inter(m, r))) continue; // never over a pin, its own included
				const hid = roadIn(r);
				if (hid >= 0) { if (!soft || hid < soft[3]) soft = [s, x, y, hid]; continue; } // keep the one that hides the LEAST road
				pick = [s, x, y];
				break outer;
			}
		}
		if (!pick && soft) pick = [soft[0], soft[1], soft[2]];
		if (!pick) { const s = order[0], [x, y] = cand[s]; pick = [s, Math.min(Math.max(x, MARGIN), W - w - MARGIN), Math.min(Math.max(y, MARGIN), H - h - MARGIN - BOTTOM)]; }
		const [s, x, y] = pick;
		lb.style.left = `${x}px`;
		lb.style.top = `${y}px`;
		lb.style.visibility = '';
		lb.dataset.side = s;
		placed.push({ x1: x, y1: y, x2: x + w, y2: y + h });
		// The stem from the point (or the pin's side / tip area) to the label.
		const st = document.createElement('span');
		st.className = 'mk-stem';
		const base = q.y - pinH / 2, gap = half;
		const set = (l: number, t: number, ww: number, hh: number) => { st.style.cssText = `left:${l}px;top:${t}px;width:${Math.max(0, ww)}px;height:${Math.max(0, hh)}px`; };
		if (s === 'left') set(x + w, base - 0.75, q.x - gap - (x + w), 1.5);
		else if (s === 'right') set(q.x + gap, base - 0.75, x - q.x - gap, 1.5);
		else if (s === 'above') set(q.x - 0.75, y + h, 1.5, q.y - pinH - (y + h));
		else set(q.x - 0.75, q.y + 2, 1.5, y - q.y - 2);
		layer.insertBefore(st, layer.firstChild);
	});
}
