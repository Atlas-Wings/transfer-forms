// Owner, 31 Dec (real roads): Google's encoded polyline format (OSRM uses the same), precision 5 by default.
// decode("_p~iF~ps|U_ulLnnqC_mqNvxq`@") → [[38.5, -120.2], [40.7, -120.95], [43.252, -126.453]]. No form-only code here.

/** The road's points as [lat, lng]. A broken string gives the points read so far (never throws). */
export function decodePolyline(s: string, precision = 5): [number, number][] {
	const f = 10 ** precision;
	const out: [number, number][] = [];
	let i = 0, lat = 0, lng = 0;
	const next = (): number | null => {
		let res = 0, shift = 0, b: number;
		do {
			if (i >= s.length) return null;
			b = s.charCodeAt(i++) - 63;
			res |= (b & 0x1f) << shift;
			shift += 5;
		} while (b >= 0x20);
		return res & 1 ? ~(res >> 1) : res >> 1;
	};
	while (i < s.length) {
		const dLat = next(), dLng = next();
		if (dLat === null || dLng === null) break;
		lat += dLat; lng += dLng;
		out.push([lat / f, lng / f]);
	}
	return out;
}

/** The other way (used by the dev mock to make its roads). */
export function encodePolyline(pts: [number, number][], precision = 5): string {
	const f = 10 ** precision;
	let out = '', pLat = 0, pLng = 0;
	const enc = (v: number) => { let x = v < 0 ? ~(v << 1) : v << 1; let r = ''; while (x >= 0x20) { r += String.fromCharCode((0x20 | (x & 0x1f)) + 63); x >>= 5; } return r + String.fromCharCode(x + 63); };
	for (const [la, ln] of pts) { const a = Math.round(la * f), b = Math.round(ln * f); out += enc(a - pLat) + enc(b - pLng); pLat = a; pLng = b; }
	return out;
}
