// Owner, 26 Dec: the agreement line's "Terms and Conditions" and "Privacy Policy" open the brand's Legal pages
// (back office › Legal pages; design/legal-pages/api-contract.md):
//   GET /api/public/legal?brand=…        → [{title, slug, updatedAt}] (the brand's own page wins, else All brands)
//   GET /api/public/legal/{slug}?brand=… → {title, slug, html, updatedAt}
// The API has no "kind", so the two pages are picked by slug, then title. A page that is missing or off: no link.
import { USE_MOCK } from './api';

export type LegalRef = { title: string; slug: string };
export type LegalPage = { title: string; html: string };

const API = (import.meta.env.PUBLIC_BACKOFFICE_API_URL ?? '').replace(/\/$/, '');
const q = (brand: string | null) => (brand ? `?brand=${encodeURIComponent(brand)}` : '');

const MOCK_LIST: LegalRef[] = [{ title: 'Privacy Policy', slug: 'privacy-policy' }, { title: 'Terms and Conditions', slug: 'terms-and-conditions' }];
const mockPage = (slug: string): LegalPage | null => slug === 'terms-and-conditions'
	? { title: 'Terms and Conditions', html: '<h2>1. Your booking</h2><p>A booking is confirmed when you receive our email with your reference. Prices are per booking and include the taxes shown.</p><h2>2. Free cancellation</h2><p>You can cancel for free up to the time shown on your booking. After that, the deposit is kept.</p><ul><li>Changes depend on availability.</li><li>Pickup times are confirmed the day before.</li></ul><h2>3. Contact</h2><p>Questions? Write to <a href="mailto:hello@example.com">hello@example.com</a>.</p>' }
	: slug === 'privacy-policy'
		? { title: 'Privacy Policy', html: '<h2>What we collect</h2><p>Your name, email, phone and the details of your trip, only to organise your booking.</p><h2>Who sees it</h2><p>Our team and your driver or guide. We never sell your data.</p><h2>Your rights</h2><p>You can ask us to see, correct or delete your data at any time.</p>' }
		: null;

let listCache: Promise<LegalRef[]> | null = null;
/** The legal pages this brand sees ([] on any failure: then no links). */
export function getLegalList(brand: string | null): Promise<LegalRef[]> {
	if (USE_MOCK) return Promise.resolve(MOCK_LIST);
	listCache ??= fetch(`${API}/api/public/legal${q(brand)}`, { credentials: 'omit', headers: { Accept: 'application/json' } })
		.then((r) => (r.ok ? r.json() : []))
		.then((b: unknown) => (Array.isArray(b) ? b : []).map((x) => ({ title: String((x as LegalRef)?.title ?? '').slice(0, 120), slug: String((x as LegalRef)?.slug ?? '') })).filter((x) => /^[a-z0-9-]{1,80}$/.test(x.slug)))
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
