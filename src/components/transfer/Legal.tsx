// Owner, 26 Dec: the agreement line under the Pay / Send button. "Terms and Conditions" and "Privacy Policy" open the
// brand's Legal pages (lib/legal.ts) in a modal over the form, so the trip stays as it is. A page that is missing or
// off: its name stays, without a link.
import { Fragment, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { calmTitle, cleanLegalHtml, footerPages, getLegalList, getLegalPage, legalKind, pickLegal, type LegalRef } from '../../lib/legal';
import { Ic } from './Icon';
import { T } from '../../config/copy';

// Owner, 30 Dec (step-3-same): the booking form's words: always "By sending"; the end of step 3 adds the request
// sentence when nothing is paid now (request), the receipt never.
export function LegalLine({ brandName, brandId, request }: { brandName: string; brandId: string | null; request?: boolean }) {
	const [pages, setPages] = useState<ReturnType<typeof pickLegal> | null>(null);
	const [open, setOpen] = useState<LegalRef | null>(null);
	useEffect(() => { let live = true; void getLegalList(brandId).then((l) => { if (live) setPages(pickLegal(l)); }); return () => { live = false; }; }, [brandId]);
	const link = (ref: LegalRef | null | undefined, text: string) => (ref ? <button type="button" className="legal-l" onClick={() => setOpen(ref)}>{text}</button> : <span>{text}</span>);
	return (
		<small className="legal">
			{T.agreePre}{link(pages?.terms, T.terms)}{T.agreeMid}{link(pages?.privacy, T.privacy)}{T.agreePost(brandName)}{request && T.agreeRequest}
			{open && <LegalModal page={open} brandId={brandId} onClose={() => setOpen(null)} />}
		</small>
	);
}

/** Owner, 30 Dec: the page footer's legal links, as the booking form's: every published page of the brand (nothing
 *  hard-coded): Terms, Privacy, Cancellation, Legal Notice by their short names, then the others by their own title (never
 *  in capitals). No list (empty or failed): nothing, so the footer is the © line alone. */
export function FooterLegal({ brandId }: { brandId: string | null }) {
	const [pages, setPages] = useState<ReturnType<typeof footerPages>>([]);
	const [open, setOpen] = useState<LegalRef | null>(null);
	useEffect(() => { let live = true; void getLegalList(brandId).then((l) => { if (live) setPages(footerPages(l)); }); return () => { live = false; }; }, [brandId]);
	return (
		<>
			{pages.map(({ ref, kind }) => (
				<Fragment key={ref.slug}> <span aria-hidden>·</span> <span className="foot-l"><button type="button" className="legal-l" onClick={() => setOpen(ref)}>{kind ? T.legalNames[kind] : calmTitle(ref.title)}</button></span></Fragment>
			))}
			{open && <LegalModal page={open} brandId={brandId} onClose={() => setOpen(null)} />}
		</>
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
	// Owner, 30 Dec (booking 751e89a): the same name as the footer (the short name of a known page, else its own title,
	// never in capitals).
	const kind = legalKind(page);
	const title = kind ? T.legalNames[kind] : calmTitle(typeof doc === 'object' ? doc.title : page.title);
	return createPortal(
		<>
			<div className="legal-scrim" onClick={onClose} />
			<div className="legal-m" role="dialog" aria-modal="true" aria-label={title} ref={box} tabIndex={-1}>
				<div className="legal-mh"><h3>{title}</h3><button type="button" className="x" onClick={onClose} aria-label={T.close}><Ic n="CloseCircle" size={20} /></button></div>
				<div className="legal-mb">
					{doc === 'loading' ? <p className="legal-wait"><span className="spin sm" aria-hidden />{T.loadingDots}</p>
						: doc === 'failed' ? <p className="legal-wait">{T.legalFail}</p>
							: <div className="legal-doc" dangerouslySetInnerHTML={{ __html: doc.html }} />}
				</div>
			</div>
		</>,
		document.body,
	);
}
