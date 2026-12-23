// The small route map (from A → to B, km and minutes from the quote).
// Google Maps when PUBLIC_GOOGLE_MAPS_KEY is set; else OpenStreetMap (Leaflet). In "pick" mode a click drops
// the pin of that end (the no-key fallback for an address, and "Can't find it? Drop a pin on the map").
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useRef } from 'react';
import 'leaflet/dist/leaflet.css';
import { HAS_GOOGLE, loadGoogle } from '../../lib/maps';
import { Ic } from './Icon';
import { currentLook } from '../../lib/appearance';

type Pt = { lat: number; lng: number } | null;
const INK = '#1d1d1f';
// Batch 16c: the route and pins in the form's accent (transfer settings → appearance).
const brand = () => currentLook().accent;
const CENTER = { lat: 31.63, lng: -8.0 };

export const duration = (min: number) => (min >= 60 ? `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}` : `${min} min`);

export function RouteMap({ a, b, info, pick, onPick, small, center }: {
	a: Pt;
	b: Pt;
	info: { km: number; minutes: number } | null;
	pick: 'from' | 'to' | null;
	onPick: (side: 'from' | 'to', lat: number, lng: number) => void;
	small?: boolean;
	center?: { lat: number; lng: number };
}) {
	const el = useRef<HTMLDivElement>(null);
	const api = useRef<{ draw: (a: Pt, b: Pt) => void; setPick: (p: 'from' | 'to' | null) => void } | null>(null);
	const pickRef = useRef(pick);
	const onPickRef = useRef(onPick);
	pickRef.current = pick;
	onPickRef.current = onPick;

	useEffect(() => {
		let gone = false;
		let cleanup = () => {};
		const start = center ?? CENTER;
		if (HAS_GOOGLE) {
			loadGoogle().then((g) => {
				if (gone || !el.current) return;
				const map = new g.maps.Map(el.current, { center: start, zoom: 11, disableDefaultUI: true, zoomControl: true, gestureHandling: 'cooperative', clickableIcons: false });
				const dot = (fill: string) => ({ path: g.maps.SymbolPath.CIRCLE, scale: 8, fillColor: fill, fillOpacity: 1, strokeColor: '#fff', strokeWeight: 3 });
				const ma = new g.maps.Marker({ map, icon: dot(INK) }), mb = new g.maps.Marker({ map, icon: dot(brand()) });
				const line = new g.maps.Polyline({ map, strokeColor: brand(), strokeWeight: 4, geodesic: true });
				map.addListener('click', (e: any) => pickRef.current && onPickRef.current(pickRef.current, e.latLng.lat(), e.latLng.lng()));
				api.current = {
					draw: (pa, pb) => {
						ma.setPosition(pa); mb.setPosition(pb); ma.setVisible(!!pa); mb.setVisible(!!pb);
						line.setPath(pa && pb ? [pa, pb] : []);
						if (pa || pb) { const bd = new g.maps.LatLngBounds(); bd.extend(pa ?? start); bd.extend(pb ?? start); map.fitBounds(bd, 40); }
					},
					setPick: (p) => map.setOptions({ draggableCursor: p ? 'crosshair' : null }),
				};
				api.current.draw(a, b);
			}).catch(() => {});
		} else {
			import('leaflet').then((L) => {
				if (gone || !el.current) return;
				const map = L.map(el.current, { zoomControl: !small, attributionControl: true, scrollWheelZoom: false }).setView([start.lat, start.lng], 11);
				L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '© OpenStreetMap' }).addTo(map);
				const icon = (fill: string) => L.divIcon({ className: 'aw-pin', html: `<span style="background:${fill}"></span>`, iconSize: [22, 22], iconAnchor: [11, 11] });
				const ma = L.marker([0, 0], { icon: icon(INK), interactive: false }), mb = L.marker([0, 0], { icon: icon(brand()), interactive: false });
				const halo = L.polyline([], { color: '#fff', weight: 9, opacity: 0.9 }).addTo(map);
				const line = L.polyline([], { color: brand(), weight: 5, opacity: 1 }).addTo(map);
				map.on('click', (e: any) => pickRef.current && onPickRef.current(pickRef.current, e.latlng.lat, e.latlng.lng));
				api.current = {
					draw: (pa, pb) => {
						for (const [m, p] of [[ma, pa], [mb, pb]] as const) {
							if (p) { m.setLatLng([p.lat, p.lng]); m.addTo(map); } else m.remove();
						}
						const path = pa && pb ? [[pa.lat, pa.lng], [pb.lat, pb.lng]] as [number, number][] : [];
						halo.setLatLngs(path); line.setLatLngs(path);
						if (pa && pb) map.fitBounds(L.latLngBounds(path), { padding: [36, 36], maxZoom: 14 });
						// One pin: show it with the city around it (so the other end is easy to drop).
						else if (pa || pb) { const p = (pa ?? pb)!; map.fitBounds(L.latLngBounds([[p.lat, p.lng], [start.lat, start.lng]]), { padding: [36, 36], maxZoom: 12 }); }
					},
					setPick: (p) => el.current?.classList.toggle('picking', !!p),
				};
				api.current.draw(a, b);
				const ro = new ResizeObserver(() => map.invalidateSize());
				ro.observe(el.current);
				cleanup = () => { ro.disconnect(); map.remove(); };
			});
		}
		return () => { gone = true; cleanup(); api.current = null; };
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	useEffect(() => { api.current?.draw(a, b); }, [a?.lat, a?.lng, b?.lat, b?.lng]); // eslint-disable-line react-hooks/exhaustive-deps
	useEffect(() => { api.current?.setPick(pick); }, [pick]);

	return (
		<div className={`map${small ? ' sm' : ''}${pick ? ' picking' : ''}`} aria-label={info ? `Route: ${info.km} km, about ${duration(info.minutes)}` : 'Route map'}>
			<div ref={el} className="map-el" />
			{pick && <span className="map-pick"><Ic n="Location" size={13.5} />Click the map to drop the {pick === 'from' ? 'pickup' : 'drop-off'} pin</span>}
			{info && !pick && (
				<span className="map-info"><Ic n="Routing2" size={13.5} /><b className="num">{info.km} km</b><span>· about {duration(info.minutes)}</span></span>
			)}
		</div>
	);
}
