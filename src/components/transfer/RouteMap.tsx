// The small route map (from A → to B, km and minutes from the quote).
// Google Maps when PUBLIC_GOOGLE_MAPS_KEY is set; else OpenStreetMap (Leaflet). In "pick" mode a click drops
// the pin of that end (the no-key fallback for an address, and "Can't find it? Drop a pin on the map").
// The served zones are shaded in the accent: a product's own zones (polygons for Airport / In the city, rings for City
// to city / Golf), else the service area rings. If Google fails during the visit (lib/maps.ts), the map is built again on OpenStreetMap with the same pins.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useRef } from 'react';
import 'leaflet/dist/leaflet.css';
import { loadGoogle, useMapsMode, watchGoogleErrors } from '../../lib/maps';
import { zonesBox, type Zone } from '../../lib/zones';
import { Ic } from './Icon';
import { T } from '../../config/copy';
import { currentLook } from '../../lib/appearance';

type Pt = { lat: number; lng: number } | null;
type Box = [[number, number], [number, number]];
// Zones: a soft tint of the accent with a thin edge.
const ZONE = { fill: 0.14, edge: 0.75, weight: 2 };
const INK = '#1d1d1f';
// Batch 16c: the route and pins in the form's accent (transfer settings → appearance).
const brand = () => currentLook().accent;
const CENTER = { lat: 31.63, lng: -8.0 };

export const duration = (min: number) => T.duration(Math.floor(min / 60), min % 60);

export function RouteMap({ a, b, info, road = null, roadWait = false, pick, onPick, small, center, zones = [], showArea = false, areaLabel }: {
	a: Pt;
	b: Pt;
	info: { km: number; minutes: number } | null;
	/** Owner, 31 Dec (real roads): the road's points [lat, lng]; null = no line (never a straight one). */
	road?: [number, number][] | null;
	/** The road is being asked: the two pins and a light "finding the road" note. */
	roadWait?: boolean;
	pick: 'from' | 'to' | null;
	onPick: (side: 'from' | 'to', lat: number, lng: number) => void;
	small?: boolean;
	center?: { lat: number; lng: number };
	zones?: Zone[];
	/** A place is outside the zones: keep the whole served area in view with the pins. */
	showArea?: boolean;
	/** A tag for the shaded area (golf: the ring only marks where the car picks up). */
	areaLabel?: string;
}) {
	const el = useRef<HTMLDivElement>(null);
	const roadRef = useRef(road);
	roadRef.current = road;
	const api = useRef<{ draw: (a: Pt, b: Pt) => void; setPick: (p: 'from' | 'to' | null) => void; setZones: (z: Zone[]) => void } | null>(null);
	// null while the key is asked (an empty box for up to 3 s), then Google or OpenStreetMap.
	const maps = useMapsMode();
	const google = maps === true;
	const zonesRef = useRef(zones);
	zonesRef.current = zones;
	const box = (): Box | null => zonesBox(zonesRef.current);
	const areaRef = useRef(showArea);
	areaRef.current = showArea;
	const pickRef = useRef(pick);
	const onPickRef = useRef(onPick);
	pickRef.current = pick;
	onPickRef.current = onPick;

	useEffect(() => {
		let gone = false;
		let cleanup = () => {};
		const start = center ?? CENTER;
		if (maps === null) return () => { gone = true; };
		if (google) {
			loadGoogle().then((g) => {
				if (gone || !el.current) return;
				// Quota, billing or referrer problems show as Google's error box in the map: drop to OpenStreetMap.
				const stopWatch = watchGoogleErrors(el.current);
				cleanup = stopWatch;
				const map = new g.maps.Map(el.current, { center: start, zoom: 11, disableDefaultUI: true, zoomControl: true, gestureHandling: 'cooperative', clickableIcons: false });
				const dot = (fill: string) => ({ path: g.maps.SymbolPath.CIRCLE, scale: 8, fillColor: fill, fillOpacity: 1, strokeColor: '#fff', strokeWeight: 3 });
				const ma = new g.maps.Marker({ map, icon: dot(INK) }), mb = new g.maps.Marker({ map, icon: dot(brand()) });
				const line = new g.maps.Polyline({ map, strokeColor: brand(), strokeWeight: 4, geodesic: true, zIndex: 3 });
				const onClick = (e: any) => pickRef.current && onPickRef.current(pickRef.current, e.latLng.lat(), e.latLng.lng());
				map.addListener('click', onClick);
				let shapes: any[] = [];
				const fitBox = (bx: Box | null) => { if (bx) map.fitBounds({ south: bx[0][0], west: bx[0][1], north: bx[1][0], east: bx[1][1] }, 24); };
				api.current = {
					draw: (pa, pb) => {
						ma.setPosition(pa); mb.setPosition(pb); ma.setVisible(!!pa); mb.setVisible(!!pb);
						const rd = pa && pb ? roadRef.current : null;
						line.setPath(rd ? rd.map(([lat, lng]) => ({ lat, lng })) : []); // the real road only, never a straight line
						const bx = box();
						if (pa && pb) { const bd = new g.maps.LatLngBounds(); bd.extend(pa); bd.extend(pb); if (rd) for (const [lat, lng] of rd) bd.extend({ lat, lng }); if (bx && areaRef.current) { bd.extend({ lat: bx[0][0], lng: bx[0][1] }); bd.extend({ lat: bx[1][0], lng: bx[1][1] }); } map.fitBounds(bd, 40); }
						// One pin: with the whole served area around it (else the city), so the other end is easy to drop.
						else if (pa || pb) { const p = (pa ?? pb)!, bd = new g.maps.LatLngBounds(); bd.extend(p); if (bx) { bd.extend({ lat: bx[0][0], lng: bx[0][1] }); bd.extend({ lat: bx[1][0], lng: bx[1][1] }); } else bd.extend(start); map.fitBounds(bd, 24); }
						else fitBox(bx);
					},
					setPick: (p) => map.setOptions({ draggableCursor: p ? 'crosshair' : null }),
					setZones: (zs) => {
						for (const x of shapes) x.setMap(null);
						const look = { map, fillColor: brand(), fillOpacity: ZONE.fill, strokeColor: brand(), strokeOpacity: ZONE.edge, strokeWeight: ZONE.weight, clickable: true, zIndex: 1 };
						shapes = zs.map((z) => (z.shape === 'polygon'
							? new g.maps.Polygon({ ...look, paths: z.points.map(([lat, lng]) => ({ lat, lng })) })
							: new g.maps.Circle({ ...look, center: { lat: z.lat, lng: z.lng }, radius: z.radiusKm * 1000 })));
						// A click inside a zone still drops the pin.
						for (const x of shapes) x.addListener('click', onClick);
					},
				};
				api.current.setZones(zonesRef.current);
				api.current.draw(a, b);
			}).catch(() => {});
		} else {
			import('leaflet').then((L) => {
				if (gone || !el.current) return;
				const map = L.map(el.current, { zoomControl: !small, attributionControl: true, scrollWheelZoom: false, zoomSnap: 0.25 }).setView([start.lat, start.lng], 11);
				L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '© OpenStreetMap' }).addTo(map);
				const icon = (fill: string) => L.divIcon({ className: 'aw-pin', html: `<span style="background:${fill}"></span>`, iconSize: [22, 22], iconAnchor: [11, 11] });
				const ma = L.marker([0, 0], { icon: icon(INK), interactive: false }), mb = L.marker([0, 0], { icon: icon(brand()), interactive: false });
				const zoneLayer = L.layerGroup().addTo(map);
				const halo = L.polyline([], { color: '#fff', weight: 9, opacity: 0.9 }).addTo(map);
				const line = L.polyline([], { color: brand(), weight: 5, opacity: 1 }).addTo(map);
				map.on('click', (e: any) => pickRef.current && onPickRef.current(pickRef.current, e.latlng.lat, e.latlng.lng));
				let last: [Pt, Pt] = [null, null];
				api.current = {
					draw: (pa, pb) => {
						last = [pa, pb];
						for (const [m, p] of [[ma, pa], [mb, pb]] as const) {
							if (p) { m.setLatLng([p.lat, p.lng]); m.addTo(map); } else m.remove();
						}
						const rd = pa && pb ? roadRef.current : null;
						const path = rd ?? []; // the real road only, never a straight line
						halo.setLatLngs(path); line.setLatLngs(path);
						const area = areaRef.current ? box() : null;
						const ends = pa && pb ? [[pa.lat, pa.lng], [pb.lat, pb.lng], ...path] as [number, number][] : [];
						if (pa && pb) map.fitBounds(L.latLngBounds(area ? [...ends, ...area] : ends), { padding: area ? [20, 20] : [36, 36], maxZoom: 14, animate: false });
						// One pin: with the whole served area around it (else the city), so the other end is easy to drop.
						else if (pa || pb) { const p = (pa ?? pb)!, bx = box(); map.fitBounds(L.latLngBounds(bx ? [[p.lat, p.lng], ...bx] : [[p.lat, p.lng], [start.lat, start.lng]]), { padding: bx ? [14, 14] : [36, 36], maxZoom: 12, animate: false }); }
						// No pin yet: show the whole served area.
						else { const bx = box(); if (bx) map.fitBounds(bx, { padding: [12, 12], maxZoom: 13, animate: false }); }
					},
					setPick: (p) => el.current?.classList.toggle('picking', !!p),
					setZones: (zs) => {
						zoneLayer.clearLayers();
						const look = { color: brand(), weight: ZONE.weight, opacity: ZONE.edge, fillColor: brand(), fillOpacity: ZONE.fill, interactive: false };
						for (const z of zs) (z.shape === 'polygon' ? L.polygon(z.points, look) : L.circle([z.lat, z.lng], { ...look, radius: z.radiusKm * 1000 })).addTo(zoneLayer);
					},
				};
				api.current.setZones(zonesRef.current);
				api.current.draw(a, b);
				// The box grows when a notice shows under the places: fit the same pins again at the new size.
				const ro = new ResizeObserver(() => { map.invalidateSize({ animate: false }); api.current?.draw(...last); });
				ro.observe(el.current);
				cleanup = () => { ro.disconnect(); map.remove(); };
			});
		}
		return () => { gone = true; cleanup(); api.current = null; };
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [maps]);

	const roadSig = road ? `${road.length}:${road[0]}:${road[road.length - 1]}` : '';
	useEffect(() => { api.current?.draw(a, b); }, [a?.lat, a?.lng, b?.lat, b?.lng, showArea, roadSig]); // eslint-disable-line react-hooks/exhaustive-deps
	useEffect(() => { api.current?.setPick(pick); }, [pick]);
	const zonesKey = JSON.stringify(zones);
	useEffect(() => { api.current?.setZones(zones); if (!a && !b) api.current?.draw(null, null); }, [zonesKey]); // eslint-disable-line react-hooks/exhaustive-deps

	return (
		<div className={`map${small ? ' sm' : ''}${pick ? ' picking' : ''}`} aria-label={info ? T.routeAria(info.km, duration(info.minutes)) : T.routeMap}>
			{/* A new element when the map switches to OpenStreetMap (Google leaves its own nodes behind). */}
			<div key={maps === null ? 'wait' : google ? 'g' : 'osm'} ref={el} className="map-el" />
			{areaLabel && !pick && <span className="map-area"><i />{areaLabel}</span>}
			{pick && <span className="map-pick"><Ic n="Location" size={13.5} />{T.clickToPin(pick === 'from')}</span>}
			{roadWait && a && b && !pick && <span className="map-road" role="status"><span className="spin sm" aria-hidden />{T.roadWait}</span>}
			{info && !pick && (
				<span className="map-info"><Ic n="Routing2" size={13.5} /><b className="num">{T.km(info.km)}</b><span>{T.about(duration(info.minutes))}</span></span>
			)}
		</div>
	);
}
