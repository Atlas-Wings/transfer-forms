import type { Appearance as StripeAppearance } from '@stripe/stripe-js';
// Batch 16c (owner): the form's look comes from the transfer settings → appearance (same as book.atlaswings.ma) {accent "#RRGGBB", size 50..150 (steps of 5),
// font}. Defaults = the form as it was (teal, 90 %, Plus Jakarta Sans).
// - size: real sizes, not zoom. transfer.css gives every size as calc(N * var(--u)), N = its size at 90 %, and
//   --u = 1px × (--s / .9); so 100 % and 110 % are true layouts. Hairlines and breakpoints don't scale.
// - accent: --accent; every brand colour is mixed from it in the CSS (color-mix). Red, the hold red and the
//   WhatsApp green stay fixed.
// - font: the sixteen families are self-hosted (@fontsource, no Google request); a browser downloads only the one used.
// Before the first paint, Layout.astro's inline script puts back the last look this browser saw for the brand
// (localStorage), so a returning visitor sees no flash of the default teal or font.

export type FontKey = 'jakarta' | 'inter' | 'dm-sans' | 'manrope' | 'poppins' | 'outfit'
	| 'figtree' | 'montserrat' | 'work-sans' | 'source-sans-3' | 'lexend' | 'nunito' | 'quicksand' | 'rubik' | 'lora' | 'playfair';
/** Owner, 23 Dec: any size from 50 to 150 %, in steps of 5 (was 90 | 100 | 110). */
export type SizeKey = number;
/** Owner, 23 Dec: the header shows the logo and the brand name (default), or the logo only (the name stays for
 *  screen readers, visually hidden). Put on <html data-header>; the CSS hides the name. */
export type HeaderKey = 'logo_name' | 'logo_only';
/** Owner, 23 Dec: corners "sharp" | "soft" (= the radii as they were) | "round" (larger, pill buttons): <html
 *  data-corners>, the CSS multiplies every radius by --rk. Background "white" | "warm" | "grey" (the page; cards stay
 *  white): <html data-bg>; null = the form's own (white in both forms). */
export type CornersKey = 'sharp' | 'soft' | 'round';
export type BgKey = 'white' | 'warm' | 'grey';
/** Owner, 30 Dec: carPanel = the panel behind every car image, "#rrggbb"; null = the accent (the look as it was).
 *  Put on <html> as --car-panel; the CSS uses var(--car-panel, var(--accent)). No text sits on it: any colour. */
/** Owner, 30 Dec: accentText = the colour of text and icons ON the accent (buttons, chosen days, ticks): "white" (default,
 *  also when missing or unknown) or "dark" (#1d1d1f). Put on <html> as --on-accent. The accent used as text on white stays. */
export type AccentTextKey = 'white' | 'dark';
export const ON_ACCENT: Record<AccentTextKey, string> = { white: '#fff', dark: '#1d1d1f' };
export interface Look { accent: string; size: SizeKey; font: FontKey; header: HeaderKey; corners: CornersKey; background: BgKey | null; carPanel: string | null; accentText: AccentTextKey }

export const DEFAULT_LOOK: Look = { accent: '#008768', size: 90, font: 'jakarta', header: 'logo_name', corners: 'soft', background: null, carPanel: null, accentText: 'white' };
const CORNERS: readonly string[] = ['sharp', 'soft', 'round'];
const BGS: readonly string[] = ['white', 'warm', 'grey'];
/** The CSS family of each font (the @fontsource names). */
export const FONTS: Record<FontKey, string> = {
	jakarta: "'Plus Jakarta Sans Variable'",
	inter: "'Inter Variable'",
	'dm-sans': "'DM Sans Variable'",
	manrope: "'Manrope Variable'",
	poppins: "'Poppins'",
	outfit: "'Outfit Variable'",
	// Owner, 26 Dec: ten more.
	figtree: "'Figtree Variable'",
	montserrat: "'Montserrat Variable'",
	'work-sans': "'Work Sans Variable'",
	'source-sans-3': "'Source Sans 3 Variable'",
	lexend: "'Lexend Variable'",
	nunito: "'Nunito Variable'",
	quicksand: "'Quicksand Variable'",
	rubik: "'Rubik Variable'",
	lora: "'Lora Variable'",
	playfair: "'Playfair Display Variable'",
};
/** localStorage key (per brand) of the last look; Layout.astro's inline script reads the same key. */
export const LOOK_KEY = 'aw-look:';

const HEX = /^#[0-9a-fA-F]{6}$/;
const isFont = (f: unknown): f is FontKey => typeof f === 'string' && f in FONTS;
const isSize = (n: unknown): n is SizeKey => typeof n === 'number' && Number.isInteger(n) && n >= 50 && n <= 150 && n % 5 === 0;

/** The server's appearance (or anything): each part checked, a bad or missing part = its default. */
export function parseLook(raw: unknown): Look {
	const a = (raw ?? {}) as { accent?: unknown; size?: unknown; font?: unknown; header?: unknown; corners?: unknown; background?: unknown; carPanel?: unknown; accentText?: unknown };
	const size = typeof a.size === 'string' ? Number(a.size) : a.size;
	return {
		accent: typeof a.accent === 'string' && HEX.test(a.accent) ? a.accent.toLowerCase() : DEFAULT_LOOK.accent,
		size: isSize(size) ? size : DEFAULT_LOOK.size,
		font: isFont(a.font) ? a.font : DEFAULT_LOOK.font,
		header: a.header === 'logo_only' ? 'logo_only' : 'logo_name', // unknown → the default
		corners: typeof a.corners === 'string' && CORNERS.includes(a.corners) ? (a.corners as CornersKey) : 'soft',
		background: typeof a.background === 'string' && BGS.includes(a.background) ? (a.background as BgKey) : null,
		carPanel: typeof a.carPanel === 'string' && HEX.test(a.carPanel) ? a.carPanel.toLowerCase() : null, // unknown → the accent
		accentText: a.accentText === 'dark' ? 'dark' : 'white', // missing or unknown → white
	};
}

/** Dev only: ?mock_accent=%23c2410c&mock_size=110&mock_font=poppins&mock_header=logo_only&mock_corners=round&mock_bg=grey
 *  &mock_car_panel=%23f5e6c8 (each one alone works too; mock_car_panel=none = null, the accent). */
export function devLook(): Partial<Look> {
	if (!import.meta.env.DEV || typeof location === 'undefined') return {};
	const q = new URLSearchParams(location.search);
	const p = parseLook({ accent: q.get('mock_accent'), size: q.get('mock_size'), font: q.get('mock_font') });
	return { ...(q.get('mock_accent') && HEX.test(q.get('mock_accent')!) ? { accent: p.accent } : {}), ...(q.has('mock_size') && isSize(Number(q.get('mock_size'))) ? { size: p.size } : {}), ...(isFont(q.get('mock_font')) ? { font: p.font } : {}), ...(q.get('mock_header') === 'logo_only' || q.get('mock_header') === 'logo_name' ? { header: q.get('mock_header') as HeaderKey } : {}), ...(CORNERS.includes(q.get('mock_corners') ?? '') ? { corners: q.get('mock_corners') as CornersKey } : {}), ...(BGS.includes(q.get('mock_bg') ?? '') ? { background: q.get('mock_bg') as BgKey } : {}), ...(HEX.test(q.get('mock_car_panel') ?? '') ? { carPanel: q.get('mock_car_panel')!.toLowerCase() } : q.get('mock_car_panel') === 'none' ? { carPanel: null } : {}), ...(q.get('mock_accent_text') === 'dark' || q.get('mock_accent_text') === 'white' ? { accentText: q.get('mock_accent_text') as AccentTextKey } : {}) };
}

/** Puts the look on <html> (--accent, --s, --font) and keeps it for the next visit of this brand. */
export function applyLook(look: Look, brandKey?: string | null): void {
	if (typeof document === 'undefined') return;
	const r = document.documentElement.style;
	r.setProperty('--accent', look.accent);
	r.setProperty('--s', String(look.size / 100));
	r.setProperty('--font', FONTS[look.font]);
	const h = document.documentElement;
	h.dataset.header = look.header;
	h.dataset.corners = look.corners;
	if (look.background) h.dataset.bg = look.background; else delete h.dataset.bg;
	if (look.carPanel) r.setProperty('--car-panel', look.carPanel); else r.removeProperty('--car-panel');
	r.setProperty('--on-accent', ON_ACCENT[look.accentText]);
	h.dataset.accentText = look.accentText; // the CSS fills a chosen radio's centre with --on-accent only when dark
	// The brand's own key, and "_" = the last look seen (a link without aw_brand).
	try { const v = JSON.stringify(look); if (brandKey) localStorage.setItem(LOOK_KEY + brandKey, v); localStorage.setItem(LOOK_KEY + '_', v); } catch { /* storage blocked */ }
	updateNarrow();
}

/** Pilot, 31 Dec: two columns or one is decided by the room the text really has: the width divided by the size setting.
 *  A screen of 768 px or more whose width / (size / 90 %) is under 768 gets the phone layout (<html data-narrow>; the
 *  CSS copies every phone rule for it). At sizes 80 and 90 it can never be set, so nothing changes there. */
export function updateNarrow(): void {
	if (typeof window === 'undefined') return;
	const h = document.documentElement, s = parseFloat(h.style.getPropertyValue('--s')) || 0.9, w = window.innerWidth;
	const narrow = w >= 768 && (w * 0.9) / s < 768;
	if (narrow === (h.dataset.narrow === '1')) return;
	if (narrow) h.dataset.narrow = '1'; else delete h.dataset.narrow;
	window.dispatchEvent(new Event('aw-narrow'));
}
if (typeof window !== 'undefined') window.addEventListener('resize', updateNarrow);

/** The look on <html> now (the Stripe fields can't read our CSS: they get it as values). */
export function currentLook(): Look {
	if (typeof document === 'undefined') return DEFAULT_LOOK;
	const cs = getComputedStyle(document.documentElement);
	const s = Number(cs.getPropertyValue('--s').trim());
	const font = (Object.keys(FONTS) as FontKey[]).find((k) => FONTS[k] === cs.getPropertyValue('--font').trim().replace(/"/g, "'"));
	return parseLook({ accent: cs.getPropertyValue('--accent').trim(), size: Number.isFinite(s) ? Math.round(s * 100) : 90, font, header: document.documentElement.dataset.header, corners: document.documentElement.dataset.corners, background: document.documentElement.dataset.bg, carPanel: document.documentElement.style.getPropertyValue('--car-panel').trim(), accentText: cs.getPropertyValue('--on-accent').trim() === ON_ACCENT.dark ? 'dark' : 'white' });
}

// Owner, 26 Dec: the card fields' look (as the booking form's, lib/appearance.ts there).
const rgba = (hex: string, a: number) => `rgba(${parseInt(hex.slice(1, 3), 16)}, ${parseInt(hex.slice(3, 5), 16)}, ${parseInt(hex.slice(5, 7), 16)}, ${a})`;

/** Stripe's Payment Element styled like the form's own fields (booking.css .in): the sizes at 90 % × the size, the
 *  accent, the font (its name only: the iframe can't use our self-hosted file without CORS, so system-ui is the
 *  fallback there). */
export function stripeLook(look: Look = currentLook()): StripeAppearance {
	const k = look.size / 90;
	const px = (n: number) => `${Math.round(n * k * 10) / 10}px`;
	const rk = look.corners === 'sharp' ? 0.28 : look.corners === 'round' ? 1.6 : 1; // as the CSS --rk
	const ring = `0 0 0 ${px(2.5)} ${rgba(look.accent, 0.35)}`;
	return {
		theme: 'stripe',
		variables: {
			// Owner, 30 Dec: Arabic = Cairo (by name: the iframe can't load our file; the system font stands in).
			fontFamily: typeof document !== 'undefined' && document.documentElement.lang === 'ar' ? 'Cairo, system-ui, sans-serif' : `${FONTS[look.font].replace(' Variable', '')}, system-ui, sans-serif`,
			fontSizeBase: px(14.5),
			colorPrimary: look.accent,
			colorText: '#1d1d1f',
			colorTextSecondary: '#6b6b73',
			colorTextPlaceholder: '#a1a1aa',
			colorDanger: '#c62828',
			colorBackground: '#ffffff',
			borderRadius: px(7 * rk),
			spacingUnit: px(4),
			gridRowSpacing: px(12.5),
			gridColumnSpacing: px(12.5),
			focusBoxShadow: ring,
			focusOutline: 'none',
		},
		rules: {
			'.Input': { border: '1px solid #d9d9de', boxShadow: 'none', padding: `${px(14)} ${px(12.5)}`, lineHeight: px(20.5) }, // as high as .in
			'.Input:focus': { border: `1px solid ${look.accent}`, boxShadow: ring },
			'.Input--invalid': { border: '1px solid #c62828', boxShadow: 'none' },
			'.Label': { fontSize: px(12.5), fontWeight: '600', color: '#1d1d1f', marginBottom: px(5.5) },
			'.Error': { fontSize: px(11.5) },
			'.Tab': { border: '1px solid #e4e4e7', boxShadow: 'none' },
			'.Tab--selected': { borderColor: look.accent, boxShadow: `0 0 0 1px ${look.accent}` },
		},
	};
}
