// Batch 16 (design/batch-16/spot-hold-contract.md): the spot hold on the last step. While `on`, the spots of `body`
// (option, date, time, tickets) are held for the setting's minutes; any change of them makes a new hold that frees the
// old one (replaceToken) and says so ("New hold started") for a few seconds. The countdown runs on the server's clock
// (serverNow gives the offset). At 0 the hold is checked once: still ACTIVE (the device clock was fast) → it goes on;
// else "Your time ran out" with "Hold again". Leaving the page frees the hold (sendBeacon), unless it became a booking.
import { useCallback, useEffect, useRef, useState } from 'react';
import { createHold, getHold, releaseHold } from '../../lib/api';
import type { HoldBody, HoldError } from '../../lib/types';

export type HoldState =
	| { s: 'off' }
	| { s: 'holding' }
	| { s: 'active'; token: string; endsAt: number; minutes: number; fresh: boolean; total?: number | null }
	| { s: 'expired'; minutes: number }
	| { s: 'notEnough'; left: number }
	| { s: 'full' }
	| { s: 'tooMany' }
	| { s: 'invalid'; reasons: Record<string, string> }
	| { s: 'failed' };

const FRESH_MS = 3200;
const isHoldError = (e: unknown): e is HoldError => typeof e === 'object' && e !== null && 'kind' in e;

/** resume (owner, 30 Dec: reload keeps the step): the hold saved with the trip. Same choices → that hold goes on with the
 *  server's end time (no new hold); converted = it became a booking whose card payment can still be retried (until).
 *  keepOnLeave: the trip is saved with this hold, so leaving (a reload) does not free it; the server ends it on time. */
export type HoldResume = { token: string; key: string; converted?: boolean; until?: number };
export function useHold({ on, brandId, body, minutes, keepFresh = false, resume = null, keepOnLeave }: { on: boolean; brandId: string; body: HoldBody | null; minutes: number; keepFresh?: boolean; resume?: HoldResume | null; keepOnLeave?: () => boolean }) {
	const [state, setState] = useState<HoldState>({ s: 'off' });
	const [now, setNow] = useState(() => Date.now());
	const token = useRef<string | null>(null);
	const heldKey = useRef<string | null>(null);
	const converted = useRef(false);
	const run = useRef(0);
	const key = on && body ? JSON.stringify(body) : null;
	const resumed = useRef(false);

	const hold = useCallback(async (b: HoldBody, k: string, fresh: boolean) => {
		const id = ++run.current;
		setState({ s: 'holding' });
		try {
			const h = await createHold(brandId, { ...b, ...(token.current ? { replaceToken: token.current } : {}) });
			if (id !== run.current) { releaseHold(h.token); return; } // a newer change won
			token.current = h.token;
			heldKey.current = k;
			// The end on the device clock: the server's expiresAt, moved by how far the device clock is from the server's.
			const offset = Date.parse(h.serverNow) - Date.now();
			setState({ s: 'active', token: h.token, endsAt: Date.parse(h.expiresAt) - offset, minutes: h.holdMinutes || minutes, fresh, total: h.total ?? null });
			setNow(Date.now());
		} catch (e) {
			if (id !== run.current) return;
			token.current = null;
			heldKey.current = k;
			const err = isHoldError(e) ? e : { kind: 'failed' as const };
			setState(err.kind === 'notEnough' ? { s: 'notEnough', left: err.seatsLeft } : err.kind === 'full' ? { s: 'full' } : err.kind === 'tooMany' ? { s: 'tooMany' } : err.kind === 'validation' ? { s: 'invalid', reasons: err.reasons as Record<string, string> } : { s: 'failed' });
		}
	}, [brandId, minutes]);

	// Hold on entering the last step; a new hold when the choices change (the first one is not "new").
	useEffect(() => {
		if (!key || !body || converted.current) return;
		if (key === heldKey.current && state.s !== 'off') return;
		if (!resumed.current && resume && resume.key === key) {
			resumed.current = true;
			heldKey.current = key;
			token.current = resume.token;
			if (resume.converted) { converted.current = true; setState({ s: 'active', token: resume.token, endsAt: resume.until ?? Date.now(), minutes, fresh: false }); setNow(Date.now()); return; }
			setState({ s: 'holding' });
			getHold(resume.token).then(
				(r) => {
					const end = Date.parse(r.expiresAt) - (Date.parse(r.serverNow) - Date.now());
					if (r.status === 'ACTIVE' && end > Date.now() + 1000) { setState({ s: 'active', token: resume.token, endsAt: end, minutes, fresh: false }); setNow(Date.now()); }
					else { token.current = null; setState({ s: 'expired', minutes }); }
				},
				() => { token.current = null; setState({ s: 'expired', minutes }); },
			);
			return;
		}
		resumed.current = true;
		// keepFresh (dev switch mock_ui=newhold, for screenshots): the first hold shows "New hold started" too, and stays.
		void hold(body, key, heldKey.current !== null || keepFresh);
	}, [key]); // eslint-disable-line react-hooks/exhaustive-deps

	// "New hold started" for a few seconds, then the normal countdown.
	const fresh = state.s === 'active' && state.fresh;
	useEffect(() => {
		if (!fresh || keepFresh) return;
		const t = setTimeout(() => setState((st) => (st.s === 'active' ? { ...st, fresh: false } : st)), FRESH_MS);
		return () => clearTimeout(t);
	}, [fresh, keepFresh]);

	// The countdown; at 0, one check with the server.
	const endsAt = state.s === 'active' ? state.endsAt : 0;
	useEffect(() => {
		if (!endsAt) return;
		let checked = false;
		const i = setInterval(() => {
			const t = Date.now();
			setNow(t);
			if (t < endsAt || checked) return;
			checked = true;
			const tok = token.current;
			if (!tok) return;
			getHold(tok).then(
				(r) => {
					const end = Date.parse(r.expiresAt) - (Date.parse(r.serverNow) - Date.now());
					if (r.status === 'ACTIVE' && end > Date.now() + 1000) { setState((st) => (st.s === 'active' ? { ...st, endsAt: end } : st)); return; }
					token.current = null;
					setState({ s: 'expired', minutes });
				},
				() => { token.current = null; setState({ s: 'expired', minutes }); },
			);
		}, 500);
		return () => clearInterval(i);
	}, [endsAt, minutes]);

	// Leaving the page frees the hold (not one that became a booking, nor one kept with the saved trip for a reload).
	const keepOnLeaveRef = useRef(keepOnLeave);
	keepOnLeaveRef.current = keepOnLeave;
	useEffect(() => {
		const leave = () => { if (token.current && !converted.current && !keepOnLeaveRef.current?.()) releaseHold(token.current); };
		window.addEventListener('pagehide', leave);
		return () => window.removeEventListener('pagehide', leave);
	}, []);

	/** "Hold again" (time ran out, or a failed hold): a new hold of the same choices. */
	const again = useCallback(() => { if (body && key) void hold(body, key, true); }, [body, key, hold]);
	/** The server said the hold ran out (409 hold_expired on the booking request): "Your time ran out". */
	const expire = useCallback(() => { run.current++; token.current = null; setState({ s: 'expired', minutes }); }, [minutes]);
	/** The booking was sent with this hold: it is the booking's now (never released here). */
	const done = useCallback(() => { converted.current = true; }, []);

	const left = state.s === 'active' ? Math.max(0, Math.ceil((state.endsAt - now) / 1000)) : 0;
	return { state, left, token: state.s === 'active' ? state.token : null, key: heldKey.current, converted: converted.current, again, done, expire };
}

/** "15:00" */
export const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
