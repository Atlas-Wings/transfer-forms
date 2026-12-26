// Owner, 26 Dec: the provider under the brand ("by Atlas Wings") is the workspace's company name, never hard-coded.
// GET /api/public/workspace (public, no login): companyName (or name). Not sent yet → no "by" line until it is.
import { useEffect, useState } from 'react';
import { USE_MOCK } from './api';

const API = (import.meta.env.PUBLIC_BACKOFFICE_API_URL ?? '').replace(/\/$/, '');
let cache: Promise<string | null> | null = null;

export function getProviderName(): Promise<string | null> {
	if (USE_MOCK) return Promise.resolve('Atlas Wings');
	cache ??= fetch(`${API}/api/public/workspace`, { credentials: 'omit', headers: { Accept: 'application/json' } })
		.then((r) => (r.ok ? r.json() : null))
		.then((b: Record<string, unknown> | null) => {
			const c = (b?.companyName ?? b?.name ?? (b?.company as Record<string, unknown> | undefined)?.name ?? '') as unknown;
			const s = typeof c === 'string' ? c.replace(/\s+/g, ' ').trim().slice(0, 60) : '';
			return s || null;
		})
		.catch(() => { cache = null; return null; });
	return cache;
}

export function useProviderName(): string | null {
	const [name, setName] = useState<string | null>(null);
	useEffect(() => { let live = true; void getProviderName().then((n) => { if (live) setName(n); }); return () => { live = false; }; }, []);
	return name;
}
