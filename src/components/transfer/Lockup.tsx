// Owner-approved brand lockup v3 (design/form-header/lockup-v3), as on the booking form: the brand tile (owner, 30 Dec:
// the brand's logo from GET /api/public/brands/{id}/logo, round, as the booking form; 404 = the initials on an accent
// tile), the brand name, a fading hairline, then "by {provider}"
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
			<path d="M7.6 12.3l3 3 5.8-6.2" fill="none" stroke="var(--on-accent)" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" />
		</svg>
	);
}

const API = (import.meta.env.PUBLIC_BACKOFFICE_API_URL ?? '').replace(/\/$/, '');
const LOGO_KEY = 'aw-logo:';
/** The brand's logo address: the form-off body's, else the public logo of the link's brand (dev: ?mock_logo=1 = a
 *  sample, ?mock_logo=0 = none). */
function logoSrc(brandId: string | null, given: string | null | undefined): string | null {
	if (given) return given;
	if (import.meta.env.DEV && import.meta.env.PUBLIC_USE_MOCK === 'true') return new URLSearchParams(location.search).get('mock_logo') === '1' ? "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Ccircle cx='32' cy='32' r='32' fill='%237a1f3d'/%3E%3Cpath d='M14 40c6-14 12-20 18-20s12 6 18 20' fill='none' stroke='%23f4d35e' stroke-width='5' stroke-linecap='round'/%3E%3Ccircle cx='32' cy='22' r='5' fill='%23f4d35e'/%3E%3C/svg%3E" : null;
	return brandId ? `${API}/api/public/brands/${encodeURIComponent(brandId)}/logo` : null;
}

export function Lockup({ brand, provider, brandId = null, logoUrl = null }: { brand: string; provider: Provider | null; brandId?: string | null; logoUrl?: string | null }) {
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
	// Owner, 30 Dec: no flash of the initials when a logo exists. This browser remembers per brand whether it has one:
	// a known logo (or not known yet) shows a quiet round tile until the image arrives; a known "no logo" shows the
	// initials at once; a failed image (404) shows them and is remembered.
	const src = typeof location === 'undefined' ? null : logoSrc(brandId, logoUrl);
	const memo = brandId ? `${LOGO_KEY}${brandId}` : null;
	const [img, setImg] = useState<'try' | 'ok' | 'no'>(() => { try { return memo && localStorage.getItem(memo) === '0' && !logoUrl ? 'no' : 'try'; } catch { return 'try'; } });
	useEffect(() => { setImg((x) => (x === 'no' && src && logoUrl ? 'try' : x)); }, [src, logoUrl]);
	const remember = (v: '0' | '1') => { try { if (memo) localStorage.setItem(memo, v); } catch { /* storage blocked */ } };
	const brandTile = src && img !== 'no'
		? <span className={`logo lk-logo${img === 'ok' ? ' has-img' : ''}`}><img src={src} alt="" referrerPolicy="no-referrer" onLoad={() => { setImg('ok'); remember('1'); }} onError={() => { setImg('no'); remember('0'); }} /></span>
		: <span className="logo">{initials}</span>;
	return (
		<span className={`brand lk${by ? '' : ' solo'}${open ? ' open' : ''}`} ref={wrap}>
			<span className="lk-tile">
				{self && provider.logoUrl ? <span className="logo lk-lion"><img src={provider.logoUrl} alt="" /></span> : brandTile}
				{by?.logoUrl && (
					<button type="button" className="lk-seal" aria-label={T.operatedBy(by.name)} aria-expanded={open} aria-describedby="lk-tip" onClick={() => setOpen((o) => !o)}>
						<img src={by.logoUrl} alt="" />
					</button>
				)}
			</span>
			<span className="two">
				<b className="lk-n" title={brand}>{brand}</b>
				{by && <><span className="lk-hr" aria-hidden /><small className="lk-by">{T.by} <b title={by.name}>{by.name}</b><span className="lk-vbw" title={T.verified}><Rosette /></span></small></>}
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
