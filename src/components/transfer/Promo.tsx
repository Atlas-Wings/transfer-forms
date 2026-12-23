// Batch 17 (design/batch-17/promo-codes f30; contract promo-codes-contract.md): the promo code in the transfer
// summary, as on the booking form. "Have a promo code?" → the field and Apply (Cancel closes it); why a code doesn't
// work under it; applied: "Promo SUMMER10 −10%  ×   −€2.50". Before the car is chosen it is taken off the "From" price.
import { useEffect, useState } from 'react';
import type { Promo, PromoError } from '../../lib/types';
import { Ic } from './Icon';

/** What the promo takes off a total (percent of it, or a fixed amount; never below €0). Like the server: the whole
 *  total (the car + extras). */
export function promoOff(total: number, p: Promo | null | undefined): number {
	if (!p || !(total > 0)) return 0;
	// The server's discount while the total is the one it was checked with.
	if (p.discount != null && p.forTotal != null && Math.abs(p.forTotal - total) < 0.005) return Math.min(total, p.discount);
	// Else like the server: percent of the total, half-up to cents; a fixed amount, at most the total.
	const off = p.type === 'percent' ? Math.round(total * Math.min(100, Math.max(0, p.value)) + 1e-6) / 100 : Math.round(Math.max(0, p.value) * 100) / 100;
	return Math.min(total, off);
}
export const afterPromo = (total: number, p: Promo | null | undefined): number => Math.round((total - promoOff(total, p)) * 100) / 100;

const promoDate = (iso: string) => { const d = new Date(`${iso.slice(0, 10)}T12:00:00`); return Number.isNaN(+d) ? iso : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); };

/** The error under the field: the text before and after the code (shown in bold). */
function errText(e: PromoError, money: (n: number) => string, total: number | null): [string, string] {
	switch (e.reason) {
		case 'not_started': return ['', e.from ? ` starts on ${promoDate(e.from)}.` : " isn't active yet."];
		case 'too_many': return ['Too many tries. Wait a few minutes, then try ', ' again.'];
		case 'expired': return ['', e.until ? ` ended on ${promoDate(e.until)}.` : ' has ended.'];
		case 'not_for_this_trip': return ['', ` is not for this trip.${e.appliesTo ? ` It works on ${e.appliesTo} only.` : ''}`];
		case 'minimum_not_reached': return ['', e.min ? ` needs a total of ${money(e.min)} or more.${total !== null ? ` Your total is ${money(total)}.` : ''}` : ' needs a higher total.'];
		case 'already_used': return ['', ` was already used${e.email ? ` with ${e.email}` : ''}. It works once per email.`];
		case 'used_up': return ['', ' has been used up.'];
		case 'failed': return ['We could not check ', '. Check your connection and try again.'];
		default: return ["We don't know the code ", '. Check the spelling.'];
	}
}

export function PromoBox({ promo, err, onApply, onRemove, money, total, off, note, disabled }: {
	promo: Promo | null; err: PromoError | null; onApply: (code: string) => Promise<PromoError | null>; onRemove: () => void;
	money: (n: number) => string;
	/** The total the code is checked against (for "Your total is …"). */
	total: number | null;
	/** What it takes off now (null: shown as the code's own −10% / −€5, before the car is chosen). */
	off: number | null;
	/** Under the applied line (before the car: "Taken off every car in the next step."). */
	note?: string;
	disabled?: boolean;
}) {
	const [open, setOpen] = useState(!!err);
	const [code, setCode] = useState(err?.code ?? '');
	const [busy, setBusy] = useState(false);
	const [shown, setShown] = useState<PromoError | null>(err);
	useEffect(() => { setShown(err); if (err) { setOpen(true); setCode(err.code); } }, [err]);
	if (promo) {
		const tag = promo.type === 'percent' ? `−${promo.value}%` : `−${money(promo.value)}`;
		return (
			<div className="pc">
				<div className="pc-ln">
					<span className="pc-tag"><Ic n="TicketDiscount" size={15} />Promo <b>{promo.code}</b> <small>{tag}</small>
						<button type="button" className="pc-x" aria-label="Remove the promo code" title="Remove the promo code" disabled={disabled} onClick={onRemove}>×</button></span>
					<span className="num pc-amt">{off !== null ? `−${money(off)}` : tag}</span>
				</div>
				{note && <small className="pc-n">{note}</small>}
			</div>
		);
	}
	const apply = async () => {
		const c = code.trim().toUpperCase();
		if (!c || busy) return;
		setBusy(true);
		const e = await onApply(c);
		setBusy(false);
		setShown(e);
		if (!e) { setOpen(false); setCode(''); }
	};
	if (!open) return <div className="pc"><button type="button" className="pc-link" disabled={disabled} onClick={() => setOpen(true)}><Ic n="TicketDiscount" size={15} />Have a promo code?</button></div>;
	const [pre, post] = shown ? errText(shown, money, total) : ['', ''];
	return (
		<div className="pc">
			<div className="pc-l"><label htmlFor="tf-pc">Promo code</label><button type="button" className="lnk" onClick={() => { setOpen(false); setShown(null); setCode(''); }}>Cancel</button></div>
			<div className="pc-row">
				<input id="tf-pc" className={`pc-in${shown ? ' err' : ''}`} value={code} autoFocus={!shown} autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={20} placeholder="e.g. SUMMER10"
					aria-invalid={!!shown || undefined} aria-describedby={shown ? 'tf-pc-err' : undefined} disabled={disabled || busy}
					onChange={(e) => { setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, '')); setShown(null); }} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void apply(); } }} />
				<button type="button" className="pc-apply" disabled={disabled || busy || !code.trim()} onClick={() => void apply()}>{busy ? <span className="spin sm" aria-hidden /> : 'Apply'}</button>
			</div>
			{shown && <p className="pc-err" id="tf-pc-err" role="alert"><Ic n="Danger" size={14.5} /><span>{pre}<b>{shown.code}</b>{post}</span></p>}
		</div>
	);
}
