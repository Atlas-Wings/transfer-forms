// Owner, 26 Dec: the agreement line's "Terms and Conditions" and "Privacy Policy" open the brand's Legal pages
// (back office › Legal pages; design/legal-pages/api-contract.md):
//   GET /api/public/legal?brand=…        → [{title, slug, updatedAt}] (the brand's own page wins, else All brands)
//   GET /api/public/legal/{slug}?brand=… → {title, slug, html, updatedAt}
// The API has no "kind", so the two pages are picked by slug, then title. A page that is missing or off: no link.
import { USE_MOCK } from './api';

/** kind (live since Dec): TERMS | PRIVACY | CANCELLATION | LEGAL_NOTICE | another; left out on older answers. */
export type LegalRef = { title: string; slug: string; kind?: string | null };
export type LegalPage = { title: string; html: string };

const API = (import.meta.env.PUBLIC_BACKOFFICE_API_URL ?? '').replace(/\/$/, '');
const q = (brand: string | null) => (brand ? `?brand=${encodeURIComponent(brand)}` : '');

// Titles typed in capitals, as the live pages (owner, 30 Dec: the footer must not shout them); one page of another kind.
const MOCK_LIST: LegalRef[] = [{ title: 'CANCELLATION & REFUND POLICY', slug: 'cancellation-policy', kind: 'CANCELLATION' }, { title: 'LEGAL NOTICE', slug: 'legal-notice', kind: 'LEGAL_NOTICE' }, { title: 'PRIVACY & COOKIE POLICY', slug: 'privacy-policy', kind: 'PRIVACY' }, { title: 'TERMS & CONDITIONS', slug: 'terms-and-conditions', kind: 'TERMS' }, { title: 'COOKIE SETTINGS', slug: 'cookie-settings', kind: 'OTHER' }];
const mockPage = (slug: string): LegalPage | null => slug === 'terms-and-conditions'
	? { title: 'Terms and Conditions', html: '<h2>1. Your booking</h2><p>A booking is confirmed when you receive our email with your reference. Prices are per booking and include the taxes shown.</p><h2>2. Free cancellation</h2><p>You can cancel for free up to the time shown on your booking. After that, the deposit is kept.</p><ul><li>Changes depend on availability.</li><li>Pickup times are confirmed the day before.</li></ul><h2>3. Contact</h2><p>Questions? Write to <a href="mailto:hello@example.com">hello@example.com</a>.</p>' }
	: slug === 'privacy-policy'
		? { title: 'Privacy Policy', html: '<h2>What we collect</h2><p>Your name, email, phone and the details of your trip, only to organise your booking.</p><h2>Who sees it</h2><p>Our team and your driver or guide. We never sell your data.</p><h2>Your rights</h2><p>You can ask us to see, correct or delete your data at any time.</p>' }
		: slug === 'cancellation-policy' || slug === 'legal-notice' || slug === 'cookie-settings'
			? { title: MOCK_LIST.find((x) => x.slug === slug)!.title, html: '<p>This page is a stand-in for the back office text.</p>' }
			: null;

let listCache: Promise<LegalRef[]> | null = null;
/** The legal pages this brand sees ([] on any failure: then no links). */
export function getLegalList(brand: string | null): Promise<LegalRef[]> {
	if (USE_MOCK) return Promise.resolve(MOCK_LIST);
	listCache ??= fetch(`${API}/api/public/legal${q(brand)}`, { credentials: 'omit', headers: { Accept: 'application/json' } })
		.then((r) => (r.ok ? r.json() : []))
		.then((b: unknown) => (Array.isArray(b) ? b : []).map((x) => ({ title: String((x as LegalRef)?.title ?? '').slice(0, 120), slug: String((x as LegalRef)?.slug ?? ''), kind: typeof (x as LegalRef)?.kind === 'string' ? String((x as LegalRef).kind).toUpperCase() : null })).filter((x) => /^[a-z0-9-]{1,80}$/.test(x.slug)))
		.catch(() => { listCache = null; return []; });
	return listCache;
}
/** One page (null: missing, off or no answer). */
export async function getLegalPage(slug: string, brand: string | null): Promise<LegalPage | null> {
	if (USE_MOCK) return mockPage(slug);
	try {
		const r = await fetch(`${API}/api/public/legal/${encodeURIComponent(slug)}${q(brand)}`, { credentials: 'omit', headers: { Accept: 'application/json' } });
		if (!r.ok) return null;
		const b = (await r.json()) as { title?: unknown; html?: unknown };
		return typeof b?.html === 'string' ? { title: String(b.title ?? ''), html: b.html } : null;
	} catch {
		return null;
	}
}

/** The brand's terms and privacy pages, by slug, then title. */
export function pickLegal(list: LegalRef[]): { terms: LegalRef | null; privacy: LegalRef | null } {
	const find = (slugRe: RegExp, titleRe: RegExp) => list.find((x) => slugRe.test(x.slug)) ?? list.find((x) => titleRe.test(x.title)) ?? null;
	return {
		terms: find(/(^|-)(terms|conditions|cgv|cgu)(-|$)/, /terms|conditions|conditions g[ée]n[ée]rales/i),
		privacy: find(/(^|-)(privacy|confidentialite|confidentiality)(-|$)/, /privacy|confidentialit/i),
	};
}

/** The server already allow-lists the HTML; clean it again here the same way before showing it. */
const TAGS = new Set(['H1', 'H2', 'H3', 'P', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'HR', 'STRONG', 'EM', 'U', 'A', 'BR', 'S', 'CODE', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TH', 'TD', 'IMG']);
const DROP = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'IFRAME', 'OBJECT', 'EMBED', 'NOSCRIPT', 'SVG', 'MATH', 'FORM', 'INPUT', 'BUTTON', 'SELECT', 'TEXTAREA']);
export function cleanLegalHtml(html: string): string {
	const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html');
	const root = doc.body.firstElementChild!;
	// Deepest first (reverse document order), so a removed tag's children are already clean when it is unwrapped.
	for (const c of [...root.querySelectorAll('*')].reverse()) {
		const t = c.tagName.toUpperCase(); // SVG / MathML elements keep lower-case names
		if (DROP.has(t)) { c.remove(); continue; }
		if (!TAGS.has(t)) { c.replaceWith(...c.childNodes); continue; }
		for (const a of [...c.attributes]) {
			const keep = (t === 'A' && a.name === 'href' && /^(https?:|mailto:)/i.test(a.value.trim())) || (t === 'IMG' && ((a.name === 'src' && /^https:/i.test(a.value.trim())) || a.name === 'alt'));
			if (!keep) c.removeAttribute(a.name);
		}
		if (t === 'A') { c.setAttribute('target', '_blank'); c.setAttribute('rel', 'noopener noreferrer nofollow'); }
	}
	return root.innerHTML;
}

/** Owner, 30 Dec: the footer lists every published page: Terms, Privacy, Cancellation, Legal Notice, then the others
 *  (by title). A page without a kind is placed by its slug or title. */
// Owner, 30 Dec: the page with the slug cookie-settings gets a translated short name too (COOKIES), after the others;
// any other page keeps its own title.
export const LEGAL_ORDER = ['TERMS', 'PRIVACY', 'CANCELLATION', 'LEGAL_NOTICE', 'COOKIES'] as const;
export type LegalKind = (typeof LEGAL_ORDER)[number];
export function legalKind(x: LegalRef): LegalKind | null {
	if (x.slug === 'cookie-settings') return 'COOKIES';
	if (x.kind && x.kind !== 'COOKIES' && (LEGAL_ORDER as readonly string[]).includes(x.kind)) return x.kind as LegalKind;
	if (x.kind) return null;
	const p = pickLegal([x]);
	if (p.terms) return 'TERMS';
	if (p.privacy) return 'PRIVACY';
	if (/cancel|annul|refund|rembours/i.test(`${x.slug} ${x.title}`)) return 'CANCELLATION';
	if (/legal-notice|mentions|imprint|notice/i.test(`${x.slug} ${x.title}`)) return 'LEGAL_NOTICE';
	return null;
}
export function footerPages(list: LegalRef[]): { ref: LegalRef; kind: LegalKind | null }[] {
	const rank = (k: LegalKind | null) => (k ? LEGAL_ORDER.indexOf(k) : LEGAL_ORDER.length);
	return list.map((ref) => ({ ref, kind: legalKind(ref) })).sort((a, b) => rank(a.kind) - rank(b.kind) || a.ref.title.localeCompare(b.ref.title));
}
/** A title typed in capitals reads as normal text ("COOKIE SETTINGS" -> "Cookie settings"). */
export function calmTitle(t: string): string {
	const x = t.trim();
	return x && x === x.toLocaleUpperCase() && x !== x.toLocaleLowerCase() ? x.charAt(0) + x.slice(1).toLocaleLowerCase() : x;
}
