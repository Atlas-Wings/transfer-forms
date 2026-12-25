// Served zones on the map (design/transfer-product/zones-contract.md, draft 2).
// A transfer product (?p=…) has its own zones: drawn polygons (AIRPORT, IN_CITY) or rings from a center
// (CITY_TO_CITY, GOLF; on GOLF the ring only marks the pickup area). Without a product: the serviceArea rings.
// The form only DRAWS them; whether a place is served always comes from the server (POST …/products/{slug}/zone).
import type { ProductKind, ProductZones, TransferProduct, TransferSettings, TransferType } from './types';

/** A shape to draw: a polygon ([lat, lng] corners) or a ring (center + radius). */
export type Zone =
	| { id: string; name: string; shape: 'polygon'; points: [number, number][] }
	| { id: string; name: string; shape: 'circle'; lat: number; lng: number; radiusKm: number };

export const KIND_TYPE: Record<ProductKind, TransferType> = { AIRPORT: 'airport', CITY_TO_CITY: 'cityToCity', IN_CITY: 'inCity', GOLF: 'golf' };

/** Which address ends the zone check covers. Drawn (AIRPORT, IN_CITY): every address end (on AIRPORT, the one that is
 *  not the airport). Radius (CITY_TO_CITY, GOLF): the pickup (from) only, as the ring marks where the car picks up. */
export const zoneSides = (k: ProductKind): ('from' | 'to')[] => (k === 'CITY_TO_CITY' || k === 'GOLF' ? ['from'] : ['from', 'to']);

const num = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

/** The product's zones as shapes (bad entries skipped). */
export function productShapes(z: ProductZones | null | undefined): Zone[] {
	if (!z) return [];
	if (z.mode === 'radius') {
		if (!z.center || !num(z.center.lat) || !num(z.center.lng)) return [];
		return (z.rings ?? []).filter((r) => num(r.radiusKm) && r.radiusKm > 0)
			.map((r, i) => ({ id: r.id ?? `ring-${i}`, name: z.center.label ?? '', shape: 'circle' as const, lat: z.center.lat, lng: z.center.lng, radiusKm: r.radiusKm }));
	}
	return (z.polygons ?? []).filter((p) => Array.isArray(p.points) && p.points.length >= 3 && p.points.every((q) => num(q?.lat) && num(q?.lng)))
		.map((p, i) => ({ id: p.id ?? `zone-${i}`, name: p.name, shape: 'polygon' as const, points: p.points.map((q) => [q.lat, q.lng] as [number, number]) }));
}

/** What the map shades: the product's zones, else the service area rings (today's look). */
export function zonesFor(s: TransferSettings, product: TransferProduct | null): Zone[] {
	if (product) return productShapes(product.zones);
	return s.serviceArea.filter((a) => num(a.lat) && num(a.lng) && num(a.radiusKm) && a.radiusKm > 0)
		.map((a, i) => ({ id: `area-${i}`, name: a.name, shape: 'circle' as const, lat: a.lat, lng: a.lng, radiusKm: a.radiusKm }));
}

/** The box around every zone ([[south, west], [north, east]]), for the first view of the map. */
export function zonesBox(zones: Zone[]): [[number, number], [number, number]] | null {
	let s = 90, w = 180, n = -90, e = -180;
	const add = (lat: number, lng: number) => { s = Math.min(s, lat); n = Math.max(n, lat); w = Math.min(w, lng); e = Math.max(e, lng); };
	for (const z of zones) {
		if (z.shape === 'polygon') for (const [la, ln] of z.points) add(la, ln);
		else {
			const dLat = z.radiusKm / 111.32, dLng = z.radiusKm / (111.32 * Math.cos((z.lat * Math.PI) / 180));
			add(z.lat - dLat, z.lng - dLng); add(z.lat + dLat, z.lng + dLng);
		}
	}
	return n >= s ? [[s, w], [n, e]] : null;
}

export function km(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
	const R = 6371, r = (d: number) => (d * Math.PI) / 180;
	const x = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
	return 2 * R * Math.asin(Math.sqrt(x));
}
const inPolygon = (pts: { lat: number; lng: number }[], p: { lat: number; lng: number }) => {
	let inside = false;
	for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
		const a = pts[i], b = pts[j];
		if (a.lat > p.lat !== b.lat > p.lat && p.lng < ((b.lng - a.lng) * (p.lat - a.lat)) / (b.lat - a.lat) + a.lng) inside = !inside;
	}
	return inside;
};
/** Dev mock only (the real answer is the server's), as the contract §2a/§2b: the smallest ring that reaches the point,
 *  or the first polygon that holds it. */
export function zoneAnswerOf(z: ProductZones | null, p: { lat: number; lng: number }, golf: boolean) {
	if (!z) return { served: true, zone: null };
	if (z.mode === 'radius') {
		const d = km(z.center, p);
		const r = [...z.rings].sort((a, b) => a.radiusKm - b.radiusKm).find((x) => d <= x.radiusKm);
		return r ? { served: true, zone: { id: r.id ?? 'ring', name: null, radiusKm: r.radiusKm, price: golf ? 0 : r.price ?? 0 } } : { served: false, zone: null };
	}
	const hit = z.polygons.find((x) => inPolygon(x.points, p));
	return hit ? { served: true, zone: { id: hit.id ?? 'zone', name: hit.name, price: hit.price ?? 0 } } : { served: false, zone: null };
}
