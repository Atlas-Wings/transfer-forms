// Owner-approved brand lockup v3 (design/form-header/lockup-v3), as on the booking form: the brand tile (initials on
// an accent tile: the transfer settings carry no brand logo), the brand name, a fading hairline, then "by {provider}"
// + the verified rosette. The provider's logo (the workspace logo, /api/public/workspace) is a round seal on the
// tile's corner: hover (desktop), tap (phone) or keyboard focus opens "Operated by …". When the brand IS the provider,
// its logo is the tile, with no "by" line, rosette or seal. A long name is cut with … (full name in its title).
import { useEffect, useRef, useState } from 'react';
import { T } from '../../config/copy';
import type { Provider } from '../../lib/provider';

function Rosette({ className = 'lk-vb' }: { className?: string }) {
	return (
		<svg className={className} viewBox="0 0 24 24" aria-hidden>
			<polygon points="12,1.4 14.33,3.31 17.3,2.82 18.36,5.64 21.18,6.7 20.69,9.67 22.6,12 20.69,14.33 21.18,17.3 18.36,18.36 17.3,21.18 14.33,20.69 12,22.6 9.67,20.69 6.7,21.18 5.64,18.36 2.82,17.3 3.31,14.33 1.4,12 3.31,9.67 2.82,6.7 5.64,5.64 6.7,2.82 9.67,3.31" fill="var(--accent)" stroke="var(--accent)" strokeWidth="2.2" strokeLinejoin="round" />
			<path d="M7.6 12.3l3 3 5.8-6.2" fill="none" stroke="#fff" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" />
		</svg>
	);
}

export function Lockup({ brand, provider }: { brand: string; provider: Provider | null }) {
	const [open, setOpen] = useState(false);
	const wrap = useRef<HTMLSpanElement>(null);
	useEffect(() => {
		if (!open) return;
		const out = (e: Event) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
		const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
		document.addEventListener('pointerdown', out);
		document.addEventListener('keydown', k);
		return () => { document.removeEventListener('pointerdown', out); document.removeEventListener('keydown', k); };
	}, [open]);
	const self = !!provider && provider.name.trim().toLowerCase() === brand.trim().toLowerCase();
	const by = provider && !self ? provider : null;
	const initials = brand.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase() || 'AW';
	return (
		<span className={`brand lk${by ? '' : ' solo'}${open ? ' open' : ''}`} ref={wrap}>
			<span className="lk-tile">
				{self && provider.logoUrl ? <span className="logo lk-lion"><img src={provider.logoUrl} alt="" /></span> : <span className="logo">{initials}</span>}
				{by?.logoUrl && (
					<button type="button" className="lk-seal" aria-label={T.operatedBy(by.name)} aria-expanded={open} aria-describedby="lk-tip" onClick={() => setOpen((o) => !o)}>
						<img src={by.logoUrl} alt="" />
					</button>
				)}
			</span>
			<span className="two">
				<b className="lk-n" title={brand}>{brand}</b>
				{by && <><span className="lk-hr" aria-hidden /><small className="lk-by">{T.by} <b>{by.name}</b><span className="lk-vbw" title={T.verified}><Rosette /></span></small></>}
			</span>
			{by?.logoUrl && (
				<span className="lk-tip" id="lk-tip" role="tooltip">
					<span className="lk-tip-h"><img src={by.logoUrl} alt="" />{T.operatedBy(by.name)}<Rosette className="lk-tip-vb" /></span>
					<span className="lk-tip-t">{T.operatorText(by.name)}</span>
				</span>
			)}
		</span>
	);
}
