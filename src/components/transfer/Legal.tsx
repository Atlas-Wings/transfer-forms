// Owner, 26 Dec: the agreement line under the Pay / Send button. "Terms and Conditions" and "Privacy Policy" open the
// brand's Legal pages (lib/legal.ts) in a modal over the form, so the trip stays as it is. A page that is missing or
// off: its name stays, without a link.
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cleanLegalHtml, getLegalList, getLegalPage, pickLegal, type LegalRef } from '../../lib/legal';
import { Ic } from './Icon';

export function LegalLine({ brandName, brandId, paying }: { brandName: string; brandId: string | null; paying: boolean }) {
	const [pages, setPages] = useState<ReturnType<typeof pickLegal> | null>(null);
	const [open, setOpen] = useState<LegalRef | null>(null);
	useEffect(() => { let live = true; void getLegalList(brandId).then((l) => { if (live) setPages(pickLegal(l)); }); return () => { live = false; }; }, [brandId]);
	const link = (ref: LegalRef | null | undefined, text: string) => (ref ? <button type="button" className="legal-l" onClick={() => setOpen(ref)}>{text}</button> : <span>{text}</span>);
	return (
		<small className="legal">
			By {paying ? 'paying' : 'sending'}, you agree to the {link(pages?.terms, 'Terms and Conditions')} and the {link(pages?.privacy, 'Privacy Policy')} of {brandName}.
			{open && <LegalModal page={open} brandId={brandId} onClose={() => setOpen(null)} />}
		</small>
	);
}

function LegalModal({ page, brandId, onClose }: { page: LegalRef; brandId: string | null; onClose: () => void }) {
	const [doc, setDoc] = useState<{ title: string; html: string } | 'loading' | 'failed'>('loading');
	const box = useRef<HTMLDivElement>(null);
	useEffect(() => {
		let live = true;
		void getLegalPage(page.slug, brandId).then((p) => { if (live) setDoc(p ? { title: p.title || page.title, html: cleanLegalHtml(p.html) } : 'failed'); });
		const back = document.activeElement as HTMLElement | null;
		box.current?.focus();
		const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
		document.addEventListener('keydown', k);
		const html = document.documentElement, before = html.style.overflow;
		html.style.overflow = 'hidden';
		return () => { live = false; document.removeEventListener('keydown', k); html.style.overflow = before; back?.focus?.({ preventScroll: true }); };
	}, [page.slug]); // eslint-disable-line react-hooks/exhaustive-deps
	const title = typeof doc === 'object' ? doc.title : page.title;
	return createPortal(
		<>
			<div className="legal-scrim" onClick={onClose} />
			<div className="legal-m" role="dialog" aria-modal="true" aria-label={title} ref={box} tabIndex={-1}>
				<div className="legal-mh"><h3>{title}</h3><button type="button" className="x" onClick={onClose} aria-label="Close"><Ic n="CloseCircle" size={20} /></button></div>
				<div className="legal-mb">
					{doc === 'loading' ? <p className="legal-wait"><span className="spin sm" aria-hidden />Loading…</p>
						: doc === 'failed' ? <p className="legal-wait">This page could not be loaded. Try again in a moment.</p>
							: <div className="legal-doc" dangerouslySetInnerHTML={{ __html: doc.html }} />}
				</div>
			</div>
		</>,
		document.body,
	);
}
