// Shapes of the public transfer API (design/transfer-form/api-contract.md §b–d).
// Money in EUR. Times are Africa/Casablanca, "HH:mm"; dates "YYYY-MM-DD".

export type TransferType = 'airport' | 'cityToCity' | 'inCity' | 'golf';
export type TripType = 'oneWay' | 'roundTrip';

export interface PlacePin {
	id: string;
	name: string;
	lat: number;
	lng: number;
}
export interface Airport extends PlacePin {
	code: string;
}
export interface VehicleClass {
	id: string;
	name: string;
	description: string | null;
	capacity: number;
	/** Owner, 31 Dec (min passengers): the car is offered from this number of people; null / missing = always. */
	minCapacity?: number | null;
	maxBags: number | null;
	imageUrl: string | null;
}
export interface Extra {
	id: string;
	name: string;
	price: number;
	maxQuantity: number;
}

/** GET /api/public/transfer/settings */
export interface TransferSettings {
	/** Batch 16c: {accent "#RRGGBB", size 50..150 (steps of 5), font} (lib/appearance.ts); left out = today's look. */
	appearance?: { accent?: string; size?: number; font?: string } | null;
	brand: { name: string; websiteUrl: string | null };
	/** Form settings › Help: the WhatsApp number (E.164) or null = no Help button (as the booking form). */
	helpWhatsapp?: string | null;
	/** The languages switched on in the hub (form settings → contact), in their order. Missing or empty = all. */
	languages?: string[];
	currency: 'EUR';
	types: TransferType[];
	roundTrip: boolean;
	roundTripDiscountPercent: number;
	window: { minNoticeHours: number; maxMonthsAhead: number; serviceHours: { from: string; to: string }; today: string };
	airports: Airport[];
	golfCourses: PlacePin[];
	serviceArea: { name: string; lat: number; lng: number; radiusKm: number }[];
	vehicleClasses: VehicleClass[];
	extras: Extra[];
	rules: { flightRequiredForAirportPickup: boolean; freeCancellationHours: number | null };
	/** Batch 11: online payment (effective rule). Left out / available false = "Send request", as before. */
	payment?: PaymentRule | null;
	/** Owner, 30 Dec: the hub's old texts (intro, thank-you, trust line, terms link) are gone: the form never shows them,
	 *  even when the live settings still hold some (the form's own translated words are used). Kept only as a shape. */
	texts?: Record<string, unknown>;
}

export interface PaymentRule {
	available: boolean;
	timeToPayMinutes: number;
	depositType: 'none' | 'fixed' | 'percent';
	depositValue: number | null;
	allowFullPayment: boolean;
	/** Owner, 26 Dec (transfer-hold-pay contract): the hold's minutes, and Stripe for the in-page payment. */
	holdMinutes?: number;
	publishableKey?: string | null;
	mode?: 'test' | 'live' | null;
}
export type PayChoice = 'deposit' | 'full';
/** The Stripe Checkout the server opened (201 of a request with `payment`). */
export interface Checkout {
	/** Stripe's page (a request without a hold token); absent with a hold token: the payment is made on the page. */
	checkoutUrl?: string;
	/** Owner, 26 Dec (transfer-hold-pay contract): the PaymentIntent to confirm on the page (with a hold token). */
	clientSecret?: string;
	mode?: 'test' | 'live';
	amount: number;
	currency: 'EUR';
	choice: PayChoice;
	expiresAt: string;
}
/** GET /api/public/payments/status */
export interface PaymentState {
	reference: string;
	status: string; // AWAITING_PAYMENT | CONFIRMED | CANCELLED | …
	paymentStatus: string;
}

// ---- Transfer products (design/transfer-product/backend-contract.md §6, zones-contract.md draft 2) ----
export type ProductKind = 'AIRPORT' | 'CITY_TO_CITY' | 'IN_CITY' | 'GOLF';
/** A product's zones: rings from a center (CITY_TO_CITY, GOLF) or drawn polygons (AIRPORT, IN_CITY). null = no zone check. */
export type ProductZones =
	| { mode: 'radius'; center: { lat: number; lng: number; label?: string | null }; rings: { id: string | null; radiusKm: number; price: number | null }[] }
	| { mode: 'drawn'; polygons: { id: string | null; name: string; price: number | null; points: { lat: number; lng: number }[] }[] };
/** GET /api/public/transfer/products/{slug} (planned, §6; published only, else 404). Only what the form uses. */
export interface TransferProduct {
	slug: string;
	name: string;
	kind: ProductKind;
	shortDescription?: string | null;
	/** Owner, 26 Dec: the product's own info line at the top of step 1 (at most 1000 characters; null = none), as written. */
	infoBox?: string | null;
	/** Owner, 27 Dec: the product's cover photo for the receipt header (as the booking form's product.imageUrl); null = the accent gradient. */
	imageUrl?: string | null;
	route: { airportId?: string | null; golfCourseId?: string | null; fromAreaId?: string | null; toAreaId?: string | null; areaId?: string | null };
	zones: ProductZones | null;
	/** GOLF: one fixed price (EUR) for the whole golf trip, there and back. null for the other kinds. */
	fixedPrice?: number | null;
	/** zones-contract §6: the form type of the kind (airport, cityToCity, inCity, golf). */
	type?: TransferType;
	/** The other kinds: the product's own cars and prices (the quote prices with them). */
	cars?: { vehicleClassId: string; name: string; imageUrl: string | null; capacity: number; minCapacity?: number | null; maxBags: number | null; oneWay: number; roundTrip: number }[];
	/** false = one way only; roundTripOnly (GOLF) = round trip only. */
	roundTripOn?: boolean;
	roundTripOnly?: boolean;
	nightExtraOn?: boolean;
	/** The product's own rules, else the settings ones (shown; the quote still checks the settings ones in v1). */
	rules?: { serviceHours?: { from: string; to: string }; minNoticeHours?: number; freeCancellationHours?: number | null; flightRequired?: boolean } | null;
}
/** POST /api/public/transfer/products/{slug}/zone {lat, lng}. served + zone null = the product has no zones.
 *  zone.price = the zone's extra per leg (EUR); 0.00 for golf (the product's fixedPrice is the price). */
export interface ZoneAnswer { served: boolean; zone: { id: string; name: string | null; radiusKm?: number | null; price: number } | null }

/** One end of the trip. */
export type End =
	| { kind: 'airport'; airportId: string }
	| { kind: 'golf'; golfCourseId: string }
	| { kind: 'address'; label: string; lat: number; lng: number; placeId?: string };

export interface QuoteBody {
	type: TransferType;
	tripType: TripType;
	from: End;
	to: End;
	pickup: { date: string; time: string };
	return?: { date: string; time: string };
	adults: number;
	children: number;
	/** Optional (owner, 26 Dec): null = not given. */
	bags: number | null;
	golfBags: number | null;
	extras?: { id: string; quantity: number }[];
	/** §6: the transfer product (?p=…). The server prices it (golf: its fixed price). Left out = distance pricing. */
	productSlug?: string;
}

export interface LegPrice {
	base: number;
	night: number;
	airportFee: number;
	/** zones-contract §7: the product's zone extra on this leg (0 without a product or for golf). */
	zone?: number;
	/** Owner, 27 Dec: the name of the zone this leg's zone extra comes from (in the city: the higher of the pickup and
	 *  drop-off zones). null / left out = no name: the receipt says "Zone extra". */
	zoneName?: string | null;
	total: number;
}
export interface QuoteVehicle {
	vehicleClassId: string;
	name: string;
	capacity: number;
	minCapacity?: number | null;
	maxBags: number | null;
	imageUrl: string | null;
	fits: boolean;
	tooSmall: 'people' | 'bags' | null;
	price: { outbound: LegPrice; return: LegPrice | null; discount: number; extras: number; total: number; payNow?: { deposit: number | null; full: number } | null };
}
export interface Leg {
	km: number;
	minutes: number;
	source: 'google' | 'osrm' | 'estimate';
	/** Owner, 31 Dec (real roads): the road as an encoded polyline (precision 5); null with an estimate (no fake road). */
	geometry?: string | null;
}
/** POST /api/public/transfer/route: the road between the two ends, before the date, time and car. */
export interface RoadAnswer { geometry: string | null; km: number; minutes: number; source: string }
export interface Quote {
	currency: 'EUR';
	route: { outbound: Leg; return?: Leg | null };
	vehicles: QuoteVehicle[];
	freeCancellationUntil: string | null;
	/** Owner, 31 Dec (min passengers): no car is left and the only reason is a minimum: the smallest minimum. */
	minPeopleNeeded?: number | null;
}

export type Channel = Partial<Record<'utm_source' | 'utm_medium' | 'utm_campaign' | 'utm_term' | 'utm_content' | 'aw_ch' | 'firstSeenAt', string>>;

/** POST /api/public/transfer/requests = the quote body + these. */
export interface RequestBody extends QuoteBody {
	vehicleClassId: string;
	/** Owner, 26 Dec: the hold of the last step (the booking gets the held price). */
	holdToken?: string;
	flight?: string;
	returnFlight?: string;
	fullName: string;
	phone: { country: string; e164: string };
	email: string;
	messaging: { app: 'whatsapp' } | null;
	language: string;
	note: string;
	website: string;
	startedAt: string;
	channel: Channel;
	/** Batch 11: pay online now; left out / null = "Send request". */
	payment?: PayChoice | null;
	/** Batch 17: the promo code (the server checks it again and works out the price itself). */
	promoCode?: string;
}
export interface SendResult {
	reference: string;
	returnReference: string | null;
	payment: Checkout | null;
}

/** A 400 answer: `reasons{field: code}` (e.g. { to: "outside_area", pickup: "too_soon" }). */
export type Reasons = Partial<Record<string, string>>;

/** Owner, 30 Dec (design/form-off): the form is turned off; the 410 body carries only what that page needs. */
export interface FormOff { brand: { id: string | null; name: string; logoUrl: string | null } | null; appearance: unknown; languages: string[]; helpWhatsapp: string | null }

export type LoadResult =
	| { status: 'ok'; settings: TransferSettings }
	| { status: 'off'; off: FormOff }
	| { status: 'inactive' }
	| { status: 'error' };

export type QuoteResult = { ok: true; quote: Quote } | { ok: false; reasons: Reasons };

export type SendError =
	| { kind: 'validation'; reasons: Reasons }
	| { kind: 'rateLimited'; retryAfterSeconds: number | null }
	| { kind: 'off' }
	| { kind: 'paymentUnavailable' } // 502: Stripe could not open the payment (the booking was cancelled)
	| { kind: 'promo'; error: PromoError } // batch 17: 409 promo_invalid {reason}: the code no longer works
	| { kind: 'holdExpired' } // owner, 26 Dec: 409 hold_expired (design/transfer-hold-pay/contract.md)
	| { kind: 'holdMismatch' } // 409 hold_mismatch: the trip, the car or the promo differ from the held ones
	| { kind: 'failed' };

/** Owner, 26 Dec (design/transfer-hold-pay/contract.md): the quote body + the chosen car, held on the last step. */
export interface HoldBody extends QuoteBody { vehicleClassId: string; promoCode?: string; replaceToken?: string }
export interface Hold { token: string; expiresAt: string; serverNow: string; holdMinutes: number; seatsLeft: number | null;
	/** Transfer: the held car total (price.total, before a promo); compared with the price on screen. */
	total?: number | null }
/** The booking form's hold errors (notEnough / full never come from a transfer hold: no seat stock). */
export type HoldError = { kind: 'notEnough'; seatsLeft: number } | { kind: 'full' } | { kind: 'tooMany' } | { kind: 'failed' } | { kind: 'off' } | { kind: 'validation'; reasons: Reasons };

/** Batch 17 (design/batch-17/promo-codes-contract.md): a promo code the server accepted. */
export interface Promo { code: string; type: 'percent' | 'fixed'; value: number;
	/** The server's discount for `forTotal` (used while the total is the one checked; else worked out like the server). */
	discount?: number; forTotal?: number }
/** POST /api/public/promo/check body, kind "transfer". */
/** holdToken (Backend 6db8335): the client's active hold, so a code can still be checked while the form is off. */
export interface PromoCheck { code: string; kind: 'transfer'; total: number; email?: string; holdToken?: string }
/** Why a code doesn't work (the server's reason), with what the message needs. "failed" = no answer. */
export type PromoError = { reason: 'unknown' | 'inactive' | 'not_started' | 'expired' | 'used_up' | 'not_for_this_trip' | 'minimum_not_reached' | 'already_used' | 'too_many' | 'failed'; code: string; min?: number | null; until?: string | null; from?: string | null; appliesTo?: string | null; email?: string | null };
