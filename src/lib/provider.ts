// Owner, 26 Dec: the provider under the brand ("by Atlas Wings") is the workspace's company name, never hard-coded.
// GET /api/public/workspace (public, no login): companyName (or name), and faviconUrl = the workspace logo (the lion
// with wings, owner, lockup v3: the seal on the brand tile). Not sent yet → no "by" line / no seal until it is.
import { useEffect, useState } from 'react';
import { USE_MOCK } from './api';

const API = (import.meta.env.PUBLIC_BACKOFFICE_API_URL ?? '').replace(/\/$/, '');

export interface Provider {
	name: string;
	/** The workspace logo (absolute URL), or null: the seal is left out. */
	logoUrl: string | null;
}

let cache: Promise<Provider | null> | null = null;

/** "/api/public/favicon?v=3" → the API's address in front; an absolute URL as it is. */
const absolute = (u: unknown): string | null => {
	if (typeof u !== 'string' || !u.trim()) return null;
	if (/^https?:\/\//i.test(u)) return u;
	return u.startsWith('/') ? `${API}${u}` : null;
};

export function getProvider(): Promise<Provider | null> {
	if (USE_MOCK) {
		// Dev only: the mock has no workspace logo; ?mock_lion=<url> shows one (the PNG is never bundled).
		const lion = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('mock_lion');
		// ?mock_provider=<name>: a longer company name, for header checks.
		const pn = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('mock_provider');
		return Promise.resolve({ name: pn?.trim().slice(0, 60) || 'Atlas Wings', logoUrl: lion && /^https?:\/\//.test(lion) ? lion : null });
	}
	cache ??= fetch(`${API}/api/public/workspace`, { credentials: 'omit', headers: { Accept: 'application/json' } })
		.then((r) => (r.ok ? r.json() : null))
		.then((b: Record<string, unknown> | null) => {
			const c = (b?.companyName ?? b?.name ?? (b?.company as Record<string, unknown> | undefined)?.name ?? '') as unknown;
			const name = typeof c === 'string' ? c.replace(/\s+/g, ' ').trim().slice(0, 60) : '';
			return name ? { name, logoUrl: absolute(b?.faviconUrl) } : null;
		})
		.catch(() => { cache = null; return null; });
	return cache;
}

export const getProviderName = (): Promise<string | null> => getProvider().then((p) => p?.name ?? null);

export function useProvider(): Provider | null {
	const [p, setP] = useState<Provider | null>(null);
	useEffect(() => { let live = true; void getProvider().then((v) => { if (live) setP(v); }); return () => { live = false; }; }, []);
	return p;
}

export function useProviderName(): string | null {
	return useProvider()?.name ?? null;
}
