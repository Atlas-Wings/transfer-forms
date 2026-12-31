// Batch 16: the spot hold, one line in a soft rose box, left-aligned (owner, 24 Dec), above the receipt
// (desktop), just above the Pay bar and above the receipt in the "View details" sheet (phone):
// "⏱ Holding your spot for 14:57 minutes ⓘ". The (i) opens "How the hold works" (a small light popover, owner 23 Dec; was dark like the back
// office's calendar legend). States: making the hold, the countdown (red under 2 minutes), "New hold started" (after a
// change), "Your time ran out" (Hold again), not enough spots / full, too many holds, a failed hold (Try again).
import { useEffect, useId, useRef, useState, type CSSProperties } from 'react';
import { T } from '../../config/copy';
import { Ic, type IconName } from './Icon';
import { mmss, type HoldState } from './useHold';

export function HoldBar({ state, left, minutes, onAgain, className = '', up = false }: {
	state: HoldState; left: number; minutes: number; onAgain: () => void; className?: string;
	/** The popover opens upward (the line above the phone's Pay bar). */
	up?: boolean;
}) {
	if (state.s === 'off') return null;
	const m = state.s === 'active' || state.s === 'expired' ? state.minutes : minutes;
	if (state.s === 'expired' || state.s === 'failed' || state.s === 'invalid') {
		const exp = state.s === 'expired';
		return (
			<p className={`hold hold-x ${className}`} role="alert">
				<span className="hold-i" aria-hidden><Ic n="Timer1" v="Bold" size={15} /></span>
				<span className="hold-t"><b>{exp ? T.holdExpiredT : T.holdFailedT}.</b> {exp ? T.holdExpiredP : T.holdFailedP}{' '}
					<button type="button" className="hold-again" onClick={onAgain}>{exp ? T.holdAgain : T.tryAgain}</button></span>
			</p>
		);
	}
	if (state.s === 'notEnough' || state.s === 'full' || state.s === 'tooMany') {
		const t = state.s === 'tooMany' ? T.holdTooManyT : state.s === 'full' || state.left === 0 ? T.holdFullT : T.holdNotEnoughT(state.left);
		const p = state.s === 'tooMany' ? T.holdTooManyP : T.holdNotEnoughP;
		return (
			<p className={`hold hold-x ${className}`} role="alert">
				<span className="hold-i" aria-hidden><Ic n="Danger" v="Bold" size={15} /></span>
				<span className="hold-t"><b>{t}.</b> {p}</span>
			</p>
		);
	}
	const fresh = state.s === 'active' && state.fresh;
	const low = state.s === 'active' && left <= 120;
	return (
		<p className={`hold${fresh ? ' hold-new' : ''}${low ? ' hold-low' : ''} ${className}`} role="status" aria-live={fresh || state.s === 'holding' ? 'polite' : 'off'}>
			<span className="hold-i" aria-hidden><Ic n="Timer1" v="Bold" size={15} /></span>
			{/* Owner, 31 Dec (both forms, Forms' markup): ONE row in every state. The words may step down / cut with "…"
			    (TransferApp's fit); the clock and the (i) never shrink. "minutes" and "your spot is held for" stay for
			    screen readers only, so the whole sentence is still heard. */}
			<span className="hold-t">
				{state.s === 'holding' ? <><span className="hold-l" title={T.holdMaking}>{T.holdMaking}</span><HoldInfo minutes={m} up={up} /></>
					: fresh ? <><span className="hold-l" title={`${T.holdNewT} ${mmss(left)}`}><b>{T.holdNewT}</b><span className="sr-only"> {T.holdNewS}</span></span> <b className="num">{mmss(left)}</b><span className="sr-only"> {T.holdTail}</span><HoldInfo minutes={m} up={up} /></>
					: <><span className="hold-l" title={`${T.holdLead} ${mmss(left)} ${T.holdTail}`}>{T.holdLead}</span> <b className="num">{mmss(left)}</b><span className="sr-only"> {T.holdTail}</span><HoldInfo minutes={m} up={up} /></>}
			</span>
		</p>
	);
}

const ROWS: IconName[] = ['Timer1', 'Refresh2', 'Card', 'Unlock'];

/** The (i): hover (mouse) or tap / click opens "How the hold works"; Escape, a click outside or leaving closes it. */
function HoldInfo({ minutes, up }: { minutes: number; up: boolean }) {
	const [open, setOpen] = useState(false);
	const box = useRef<HTMLSpanElement>(null);
	const id = useId();
	const hover = useRef<ReturnType<typeof setTimeout> | null>(null);
	useEffect(() => {
		if (!open) return;
		const down = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
		const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
		document.addEventListener('pointerdown', down);
		document.addEventListener('keydown', key);
		return () => { document.removeEventListener('pointerdown', down); document.removeEventListener('keydown', key); };
	}, [open]);
	const mouse = (e: React.PointerEvent) => e.pointerType === 'mouse';
	const later = (v: boolean, ms: number) => { if (hover.current) clearTimeout(hover.current); hover.current = setTimeout(() => setOpen(v), ms); };
	return (
		<span className="hold-info" ref={box} onPointerEnter={(e) => mouse(e) && later(true, 120)} onPointerLeave={(e) => mouse(e) && later(false, 150)}>
			<button type="button" className="hold-btn" aria-label={T.holdHowT} aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)}>
				{/* Owner, 22 Dec: an "i" (Iconsax's InfoCircle draws a "!"). */}
				<svg width="16" height="16" className="ic" style={{ '--ic': 16 } as CSSProperties} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden>
					<circle cx="12" cy="12" r="9.25" /><path d="M12 11v5.5" strokeWidth="1.9" /><circle cx="12" cy="7.9" r=".6" fill="currentColor" strokeWidth="1.2" />
				</svg>
			</button>
			{open && (
				<span className={`hold-pop${up ? ' up' : ''}`} id={id} role="dialog" aria-label={T.holdHowT}>
					<b className="hold-pop-h">{T.holdHowT}</b>
					{T.holdHow(minutes).map((line, i) => (
						<span key={line} className="hold-row"><i aria-hidden><Ic n={ROWS[i]} size={15} /></i><span>{line}</span></span>
					))}
				</span>
			)}
		</span>
	);
}
