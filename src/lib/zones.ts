// Served zones per transfer type (design/transfer-product/zones-contract.md, draft until Backend's lands).
// The form only DRAWS them; whether a place is served always comes from the server (zone check / quote).
import type { TransferSettings, TransferType, Zone } from './types';

/** Airport and In the city use drawn polygons; City to city and Golf use rings. */
export const POLYGON_TYPES: TransferType[] = ['airport', 'inCity'];

/** The zones of a type: from settings.zones, else the serviceArea rings (today's look). */
export function zonesFor(type: TransferType, s: TransferSettings): Zone[] {
	const z = s.zones?.[type];
	if (z && z.length) return z.filter(valid);
	return s.serviceArea.map((a, i) => ({ id: `area-${i}`, name: a.name, shape: 'circle' as const, lat: a.lat, lng: a.lng, radiusKm: a.radiusKm }));
}

const num = (n: unknown) => typeof n === 'number' && Number.isFinite(n);
function valid(z: Zone): boolean {
	if (z.shape === 'circle') return num(z.lat) && num(z.lng) && num(z.radiusKm) && z.radiusKm > 0;
	return Array.isArray(z.points) && z.points.length >= 3 && z.points.every((p) => Array.isArray(p) && num(p[0]) && num(p[1]));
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

function km(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
	const R = 6371, r = (d: number) => (d * Math.PI) / 180;
	const x = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
	return 2 * R * Math.asin(Math.sqrt(x));
}
/** Dev mock only (the real answer is the server's): the zone holding this point, or null. */
export function zoneAt(zones: Zone[], p: { lat: number; lng: number }): Zone | null {
	for (const z of zones) {
		if (z.shape === 'circle') { if (km(z, p) <= z.radiusKm) return z; continue; }
		let inside = false;
		for (let i = 0, j = z.points.length - 1; i < z.points.length; j = i++) {
			const [yi, xi] = z.points[i], [yj, xj] = z.points[j];
			if (yi > p.lat !== yj > p.lat && p.lng < ((xj - xi) * (p.lat - yi)) / (yj - yi) + xi) inside = !inside;
		}
		if (inside) return z;
	}
	return null;
}
