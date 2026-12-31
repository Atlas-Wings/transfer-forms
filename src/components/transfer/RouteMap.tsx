// The small route map (from A → to B, km and minutes from the quote).
// Google Maps when PUBLIC_GOOGLE_MAPS_KEY is set; else OpenStreetMap (Leaflet). In "pick" mode a click drops
// the pin of that end (the no-key fallback for an address, and "Can't find it? Drop a pin on the map").
// The served zones are shaded in the accent: a product's own zones (polygons for Airport / In the city, rings for City
// to city / Golf), else the service area rings. If Google fails during the visit (lib/maps.ts), the map is built again on OpenStreetMap with the same pins.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useRef } from 'react';
import 'leaflet/dist/leaflet.css';
import '../../styles/map-marks.css';
import { drawMarks, makeMarkLayer, type MarkPoint } from '../../lib/mapMarks';
import { loadGoogle, useMapsMode, watchGoogleErrors } from '../../lib/maps';
import { zonesBox, type Zone } from '../../lib/zones';
import { Ic } from './Icon';
import { T } from '../../config/copy';
import { currentLook } from '../../lib/appearance';

type Pt = { lat: number; lng: number } | null;
type Box = [[number, number], [number, number]];
// Zones: a soft tint of the accent with a thin edge.
const ZONE = { fill: 0.14, edge: 0.75, weight: 2 };
const ROAD = '#1f2937'; // design map-pins: the road in ink, the ends carry the colours
// Batch 16c: the route and pins in the form's accent (transfer settings → appearance).
const brand = () => currentLook().accent;
const CENTER = { lat: 31.63, lng: -8.0 };

export const duration = (min: number) => T.duration(Math.floor(min / 60), min % 60);

export type MarkLabel = Omit<MarkPoint, 'lat' | 'lng' | 'end'>;

export function RouteMap({ a, b, labels = {}, info, road = null, roadWait = false, pick, onPick, small, center, zones = [], showArea = false, areaLabel }: {
	a: Pt;
	b: Pt;
	/** Owner, 31 Dec (map labels V1): the label of each end (caption, name, icon, time). */
	labels?: { a?: MarkLabel | null; b?: MarkLabel | null };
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
	const ptsRef = useRef<{ a: Pt; b: Pt }>({ a, b });
	ptsRef.current = { a, b };
	const labelsRef = useRef(labels);
	labelsRef.current = labels;
	// The marks: points + labels (two ends) or the drop pin + label (one end), in a layer over the map.
	const scene = (toPx: (lat: number, lng: number) => { x: number; y: number }, layer: HTMLElement) => {
		const { a: pa, b: pb } = ptsRef.current, L0 = labelsRef.current;
		const points: MarkPoint[] = [];
		const def = (end: 'pick' | 'drop'): MarkLabel => ({ caption: end === 'pick' ? T.pickup : T.dropoff, name: '', icon: 'pin', time: null });
		if (pa) points.push({ ...(L0.a ?? def('pick')), lat: pa.lat, lng: pa.lng, end: 'pick' });
		if (pb) points.push({ ...(L0.b ?? def('drop')), lat: pb.lat, lng: pb.lng, end: 'drop' });
		const lr = layer.getBoundingClientRect();
		const avoid = [...(layer.parentElement?.closest('.map')?.querySelectorAll('.map-info, .map-road, .map-area, .map-pick, .leaflet-control-zoom, .gmnoprint') ?? [])].map((e) => { const r = e.getBoundingClientRect(); return { x1: r.left - lr.left - 4, y1: r.top - lr.top - 4, x2: r.right - lr.left + 4, y2: r.bottom - lr.top + 4 }; }).filter((r) => r.x2 > r.x1 && r.y2 > r.y1);
		drawMarks(layer, { points, road: pa && pb ? roadRef.current : null, toPx, avoid });
	};
	// Room around the two ends when the map is fitted, so a label finds a free side (pilot, 31 Dec): the sides get most
	// of a label's width (at most 30 % of the map), the top a label's height, the bottom that and the km chip.
	const room = () => {
		const box0 = el.current, W = box0?.clientWidth ?? 600, H = box0?.clientHeight ?? 300;
		if (!box0) return { top: 56, bottom: 60, left: 60, right: 60, pin: 52 };
		const probe = document.createElement('i');
		probe.style.cssText = 'position:absolute;visibility:hidden;width:calc(100 * var(--u))';
		box0.appendChild(probe);
		const u = probe.offsetWidth / 100 || 1;
		probe.remove();
		const phone = window.innerWidth < 768 || document.documentElement.dataset.narrow === '1'; // the phone labels (also a big size on a tablet)
		// Labels mostly sit above or below a pin; the top also holds the pin itself (44u). Pilot, 31 Dec (live Google, a map
		// of 617 x 240): on a LOW map that room left ~60 px for the road. So the room follows the map's height: the top keeps
		// at least the pin, at most a quarter of the height; the bottom at least Google's logo line (24 px), at most 12 %
		// (20 % on OpenStreetMap, where the km box sits at the bottom). Labels that don't fit above go to the sides.
		const side = Math.round(Math.min(120 * u, W * 0.2)), lab = ((phone ? 32 : 40) + 9) * u;
		const top = Math.round(Math.min(lab + 44 * u + 8, Math.max(44 * u + 8, H * 0.25)));
		const bottom = Math.round(google ? Math.min(lab, Math.max(24, H * 0.12)) : Math.min(lab + 30, Math.max(40, H * 0.2)));
		return { top, bottom, left: side, right: side, pin: Math.round(44 * u + 8) };
	};
	const api = useRef<{ draw: (a: Pt, b: Pt) => void; marks: () => void; setPick: (p: 'from' | 'to' | null) => void; setZones: (z: Zone[]) => void } | null>(null);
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
				const map = new g.maps.Map(el.current, { center: start, zoom: 11, disableDefaultUI: true, zoomControl: true, gestureHandling: 'cooperative', clickableIcons: false, isFractionalZoomEnabled: true }); // pilot, 31 Dec: whole zoom steps could halve the road on a low map
				// The road in ink on a white halo (design map-pins); the ends are drawn by lib/mapMarks in our own layer.
				const halo = new g.maps.Polyline({ map, strokeColor: '#fff', strokeOpacity: 0.95, strokeWeight: 8, zIndex: 2, clickable: false });
				const line = new g.maps.Polyline({ map, strokeColor: ROAD, strokeOpacity: 0.95, strokeWeight: 4.5, zIndex: 3, clickable: false });
				const layer = makeMarkLayer(el.current);
				const ov = new g.maps.OverlayView();
				const marks = () => { const pr = ov.getProjection(); if (pr) scene((lat, lng) => pr.fromLatLngToContainerPixel(new g.maps.LatLng(lat, lng)), layer); };
				ov.onAdd = () => {}; ov.onRemove = () => {}; ov.draw = marks; ov.setMap(map);
				// Our layer is not Google's: remove it ourselves, so a map built again in this element never shows old pins.
				cleanup = () => { stopWatch(); ov.setMap(null); layer.remove(); };
				map.addListener('bounds_changed', marks);
				const onClick = (e: any) => pickRef.current && onPickRef.current(pickRef.current, e.latLng.lat(), e.latLng.lng());
				map.addListener('click', onClick);
				let shapes: any[] = [];
				const fitBox = (bx: Box | null) => { if (bx) map.fitBounds({ south: bx[0][0], west: bx[0][1], north: bx[1][0], east: bx[1][1] }, 24); };
				api.current = {
					draw: (pa, pb) => {
						const rd = pa && pb ? roadRef.current : null;
						const gp = rd ? rd.map(([lat, lng]) => ({ lat, lng })) : [];
						halo.setPath(gp); line.setPath(gp); // the real road only, never a straight line
						const bx = box();
						if (pa && pb) { const bd = new g.maps.LatLngBounds(); bd.extend(pa); bd.extend(pb); if (rd) for (const [lat, lng] of rd) bd.extend({ lat, lng }); if (bx && areaRef.current) { bd.extend({ lat: bx[0][0], lng: bx[0][1] }); bd.extend({ lat: bx[1][0], lng: bx[1][1] }); } { const R = room(); map.fitBounds(bd, bx && areaRef.current ? { top: Math.max(24, R.pin), bottom: 24, left: 24, right: 24 } : R); } }
						// One pin: with the whole served area around it (else the city), so the other end is easy to drop.
						else if (pa || pb) { const p = (pa ?? pb)!, bd = new g.maps.LatLngBounds(); bd.extend(p); if (bx) { bd.extend({ lat: bx[0][0], lng: bx[0][1] }); bd.extend({ lat: bx[1][0], lng: bx[1][1] }); } else bd.extend(start); map.fitBounds(bd, 24); }
						else fitBox(bx);
					},
					marks,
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
				const zoneLayer = L.layerGroup().addTo(map);
				// The road in ink on a white halo (design map-pins); the ends are drawn by lib/mapMarks in our own layer.
				const halo = L.polyline([], { color: '#fff', weight: 8, opacity: 0.95, interactive: false }).addTo(map);
				const line = L.polyline([], { color: ROAD, weight: 4.5, opacity: 0.95, interactive: false }).addTo(map);
				const layer = makeMarkLayer(map.getContainer());
				const marks = () => scene((lat, lng) => map.latLngToContainerPoint([lat, lng]), layer);
				map.on('move zoom viewreset resize', marks);
				map.on('click', (e: any) => pickRef.current && onPickRef.current(pickRef.current, e.latlng.lat, e.latlng.lng));
				let last: [Pt, Pt] = [null, null];
				api.current = {
					draw: (pa, pb) => {
						last = [pa, pb];
						const rd = pa && pb ? roadRef.current : null;
						const path = rd ?? []; // the real road only, never a straight line
						halo.setLatLngs(path); line.setLatLngs(path);
						const area = areaRef.current ? box() : null;
						const ends = pa && pb ? [[pa.lat, pa.lng], [pb.lat, pb.lng], ...path] as [number, number][] : [];
						if (pa && pb) { const R = room(); map.fitBounds(L.latLngBounds(area ? [...ends, ...area] : ends), area ? { paddingTopLeft: [20, Math.max(20, R.pin)], paddingBottomRight: [20, 20], maxZoom: 14, animate: false } /* the whole served area: still room for the pin on top */ : { paddingTopLeft: [R.left, R.top], paddingBottomRight: [R.right, R.bottom], maxZoom: 14, animate: false }); }
						// One pin: with the whole served area around it (else the city), so the other end is easy to drop.
						else if (pa || pb) { const p = (pa ?? pb)!, bx = box(); map.fitBounds(L.latLngBounds(bx ? [[p.lat, p.lng], ...bx] : [[p.lat, p.lng], [start.lat, start.lng]]), { padding: bx ? [14, 14] : [36, 36], maxZoom: 12, animate: false }); }
						// No pin yet: show the whole served area.
						else { const bx = box(); if (bx) map.fitBounds(bx, { padding: [12, 12], maxZoom: 13, animate: false }); }
						marks();
					},
					marks,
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
				cleanup = () => { ro.disconnect(); map.remove(); layer.remove(); }; // map.remove() leaves our own layer behind
			});
		}
		return () => { gone = true; cleanup(); api.current = null; };
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [maps]);

	const roadSig = road ? `${road.length}:${road[0]}:${road[road.length - 1]}` : '';
	useEffect(() => { api.current?.draw(a, b); }, [a?.lat, a?.lng, b?.lat, b?.lng, showArea, roadSig]); // eslint-disable-line react-hooks/exhaustive-deps
	useEffect(() => { api.current?.setPick(pick); }, [pick]);
	const labelsKey = JSON.stringify(labels);
	useEffect(() => { api.current?.marks(); }, [labelsKey, info, roadWait, pick]); // eslint-disable-line react-hooks/exhaustive-deps
	const zonesKey = JSON.stringify(zones);
	useEffect(() => { api.current?.setZones(zones); if (!a && !b) api.current?.draw(null, null); }, [zonesKey]); // eslint-disable-line react-hooks/exhaustive-deps

	return (
		<div className={`map${small ? ' sm' : ''}${pick ? ' picking' : ''}${google ? ' g' : ''}`} aria-label={info ? T.routeAria(info.km, duration(info.minutes)) : T.routeMap}>
			{/* A new element when the map switches to OpenStreetMap (Google leaves its own nodes behind). */}
			<div key={maps === null ? 'wait' : google ? 'g' : 'osm'} ref={el} className="map-el" />
			{areaLabel && !pick && <span className="map-area"><i />{areaLabel}</span>}
			{pick && <span className="map-pick"><Ic n="Location" size={13.5} />{T.clickToPin(pick === 'from')}</span>}
			{roadWait && a && b && !pick && <span className="map-road" role="status"><span className="spin sm" aria-hidden />{T.roadWait}</span>}
			{info && !pick && !(google && roadWait && a && b) && (
				<span className="map-info"><Ic n="Routing2" size={13.5} /><b className="num">{T.km(info.km)}</b><span>{T.about(duration(info.minutes))}</span></span>
			)}
		</div>
	);
}
