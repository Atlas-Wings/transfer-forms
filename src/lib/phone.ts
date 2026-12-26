// Phone helpers: the country list, detection from the browser, and real-number checks (libphonenumber).
import { getCountries, getCountryCallingCode, parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js/min';
import { uiLang } from '../config/copy';

export interface Country {
	iso: CountryCode;
	name: string;
	dial: string; // "+44"
}

let cache: Country[] | null = null;
let cacheLang = '';
export function countries(): Country[] {
	// Owner, 26 Dec: the country names in the form's language.
	if (cache && cacheLang === uiLang()) return cache;
	cacheLang = uiLang();
	let names: Intl.DisplayNames | null = null;
	try { names = new Intl.DisplayNames([uiLang()], { type: 'region' }); } catch { /* old browser: ISO codes */ }
	// EH (Western Sahara) shares +212 with Morocco: left out.
	cache = getCountries()
		.filter((iso) => iso !== 'EH')
		.map((iso) => ({ iso, name: names?.of(iso) ?? iso, dial: `+${getCountryCallingCode(iso)}` }))
		.sort((a, b) => a.name.localeCompare(b.name, uiLang()));
	return cache;
}
export const countryOf = (iso: string) => countries().find((c) => c.iso === iso) ?? countries().find((c) => c.iso === 'MA')!;

// A few time zones of our main markets, used when the browser language has no region.
const TZ: Record<string, CountryCode> = {
	'Africa/Casablanca': 'MA', 'Europe/London': 'GB', 'Europe/Paris': 'FR', 'Europe/Madrid': 'ES', 'Europe/Berlin': 'DE',
	'Europe/Rome': 'IT', 'Europe/Amsterdam': 'NL', 'Europe/Brussels': 'BE', 'Europe/Zurich': 'CH', 'Europe/Dublin': 'IE',
	'Europe/Lisbon': 'PT', 'Europe/Stockholm': 'SE', 'America/New_York': 'US', 'America/Chicago': 'US', 'America/Los_Angeles': 'US',
	'America/Toronto': 'CA', 'Asia/Dubai': 'AE', 'Asia/Riyadh': 'SA',
};

/** The country detected from the browser language (en-GB → GB), else the time zone, else Morocco. */
export function detectCountry(): CountryCode {
	if (typeof navigator === 'undefined') return 'MA';
	const known = new Set<string>(getCountries().filter((iso) => iso !== 'EH'));
	for (const l of navigator.languages ?? [navigator.language]) {
		const r = (l.split('-')[1] ?? '').toUpperCase();
		if (known.has(r)) return r as CountryCode;
	}
	try {
		const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
		if (TZ[tz]) return TZ[tz];
	} catch { /* ignore */ }
	return 'MA';
}

/** The number in E.164 (+447700900123) if it is a real number for that country, else null. */
export function toE164(iso: string, number: string): string | null {
	const p = parsePhoneNumberFromString(number, iso as CountryCode);
	return p && p.isValid() ? p.number : null;
}
/** "+44 7700 900123" for display, or the raw text. */
export function formatIntl(iso: string, number: string): string {
	const p = parsePhoneNumberFromString(number, iso as CountryCode);
	return p ? p.formatInternational() : number;
}
