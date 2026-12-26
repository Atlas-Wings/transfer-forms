// The transfer form's own interface text (owner, 26 Dec: moved here from the components so it can be translated).
// English here; French, Spanish and Arabic in ./i18n (AI translation, to be checked). The brand's own texts (intro,
// info box, thank-you text, product names, car and extra names) come from the back office and are not translated.
// The globe in the header switches the language at once (T reads the current one).
import { AR } from './i18n/ar';
import { ES } from './i18n/es';
import { FR } from './i18n/fr';

const s = (n: number, one: string, many: string) => (n === 1 ? one : many);

export const EN = {
	// ---- header, steps ----
	steps: 'Steps',
	stepTrip: 'Trip',
	stepCar: 'Car',
	stepDetails: 'Details',
	language: (name: string) => `Language: ${name}`,
	help: 'Help',
	helpAria: 'Help on WhatsApp',
	by: 'by',
	// Owner, 26 Dec (lockup v3): the verified rosette and the seal's tooltip.
	verified: 'Verified operator',
	operatedBy: (n: string) => `Operated by ${n}`,
	operatorText: (n: string) => `Your trip is run by ${n}, a licensed tour operator in Marrakech. Bookings, payments and support go through us.`,
	loading: 'Loading',
	/** The arrow between the two places (points the reading way). */
	arrow: '→',

	// ---- types of transfer ----
	typeAirport: 'Airport',
	typeCity: 'City to city',
	typeInCity: 'In the city',
	typeGolf: 'Golf',
	airportSub: 'Airport',
	golfSub: 'Golf course',

	// ---- the server's reasons ----
	rOutsideArea: "We don't serve this place online yet. Ask us on WhatsApp.",
	rTooFarInCity: 'Too far for "In the city". Choose City to city.',
	rAirportRequired: 'One end must be an airport.',
	rGolfRequired: 'One end must be a golf course.',
	minNotice: (h: number) => `Book at least ${h} ${s(h, 'hour', 'hours')} before pickup.`,
	rTooFar: 'This date is too far ahead.',
	rOutsideHours: 'This time is outside our service hours.',
	rBeforeArrival: 'The return must start after you arrive.',
	rFlightRequired: 'Enter the flight number.',
	rRequired: 'This is required.',
	rInvalid: 'Check this.',
	rTooSmall: 'This car is too small for your group.',
	rNotOffered: 'This car is not offered for this trip.',
	rRoundOff: 'Round trip is not offered for this trip. Choose One way.',
	rTypeOff: 'This type of transfer is not available.',
	rProductMismatch: 'This link is for another type of transfer.',
	rRoundOnly: 'This trip is a round trip only.',
	rGolfMismatch: 'This trip goes to its own golf course only.',
	rAirportMismatch: 'This trip starts or ends at its own airport only.',
	rPayUnavailable: 'Online payment is not available right now. Try again in a moment.',
	rFullNotAllowed: 'Paying in full is not possible for this trip. Pay the deposit.',

	// ---- passengers and bags ----
	paxBags: 'Passengers and bags',
	fewer: (what: string) => `Fewer: ${what}`,
	more: (what: string) => `More: ${what}`,
	adults: 'Adults',
	adultsSub: 'Age 12+',
	children: 'Children',
	childrenSub: 'Age 0–11',
	bags: 'Bags',
	bagsSub: 'Suitcases',
	golfBags: 'Golf bags',
	golfBagsSub: 'Full size',
	peopleN: (n: number) => `${n} ${s(n, 'person', 'people')}`,
	bagsN: (n: number) => `${n} ${s(n, 'bag', 'bags')}`,
	group: (adults: number, children: number, bags: number) =>
		`${adults} ${s(adults, 'adult', 'adults')}${children ? `, ${children} ${s(children, 'child', 'children')}` : ''}${bags ? ` · ${bags} ${s(bags, 'bag', 'bags')}` : ''}`,

	// ---- outside the zones ----
	zoneNoPickup: "We don't pick up here yet.",
	zoneNoDrop: "We don't drop off here yet.",
	zoneArea: 'We drive in the shaded area on the map.',
	askOnPre: 'Ask us on',
	askOnPost: '.',

	// ---- step 1 checks ----
	eFrom: 'Choose where you start.',
	ePin: 'Drop a pin on the map for this address.',
	eTo: 'Choose where you go.',
	eDate: 'Choose a date.',
	eTime: 'Choose a time.',
	eRetDate: 'Choose the return date.',
	eRetTime: 'Choose the return time.',
	eFlightFormat: (example: string) => `Use the format ${example}.`,
	eFlight: 'Enter your flight number.',

	// ---- step 3 checks ----
	eName: 'Enter your full name.',
	ePhone: 'Enter your phone number.',
	ePhoneBad: 'This number does not look right for this country.',
	eEmail: 'Enter a valid email.',
	eNoteMax: (n: number) => `${n} characters at most.`,

	// ---- sending ----
	sendFail: 'We could not send your request. Try again.',
	sendCheckTrip: 'Check your trip and try again.',
	sendTooMany: (min: number | null) => `Too many tries. Wait ${min ? `${min} min` : 'a moment'} and try again.`,
	sendPayUnavailable: 'Online payment is not available right now. Try again in a moment, or write to us on WhatsApp.',
	sendPromoGone: 'Your promo code no longer works. We took it off the total: check the new price, then send again.',
	sendFailNet: 'We could not send your request. Check your connection and try again.',

	// ---- form off / failed ----
	paused: 'Transfers are paused',
	notAvailable: 'This page is not available',
	loadFail: 'We could not load the form',
	pausedText: 'We are not taking new transfer requests online right now. Write to us on WhatsApp and we will help you.',
	notAvailableText: 'Check the link, or write to us on WhatsApp.',
	loadFailText: 'Check your connection and try again.',
	tryAgain: 'Try again',
	writeWa: 'Write on WhatsApp',

	// ---- step 1: trip ----
	pickup: 'Pickup',
	dropoff: 'Drop-off',
	pickupArea: 'Pickup area',
	pinnedPlace: 'Pinned place',
	pin: 'Pin',
	landingTime: 'Landing time',
	pickupTime: 'Pickup time',
	ret: 'Return',
	outbound: 'Outbound',
	date: 'Date',
	choose: 'Choose',
	timeNoteLanding: 'Pick the time your flight lands. Your driver is there when you come out.',
	timeNotePickup: 'The time your driver picks you up.',
	retFlight: 'Return flight',
	flightNumber: 'Flight number',
	optional: 'optional',
	flightPh: 'e.g. AT 805',
	flightOk: 'Format looks right. It helps your driver know when you land.',
	flightRetHint: 'Your flight home, so we plan the pickup.',
	flightHint: 'It helps your driver know when you land.',
	heroTitle: 'Book a private transfer',
	heroText: 'A fixed price for your trip, not a meter. Your driver meets you and helps with your bags.',
	fixedThereBack: 'fixed price · there and back',
	typeAria: 'Type of transfer',
	wayAria: 'One way or round trip',
	oneWay: 'One way',
	roundTrip: 'Round trip',
	swap: 'Swap from and to',
	quoteFail: 'We could not get the price. Check your connection; it tries again when you change the trip.',

	// ---- step 2: car ----
	chooseCar: 'Choose your car',
	forGroup: (people: number, bags: number) => `For ${people} ${s(people, 'person', 'people')}${bags ? ` and ${bags} ${s(bags, 'bag', 'bags')}` : ''}`,
	// Owner, 26 Dec: the receipt's people block; the optional step-2 section; a chosen car too small for the added bags.
	passengers: 'Passengers',
	tripDetailsOpt: 'Trip details (optional)',
	carTooSmallPick: (car: string) => `The ${car} is too small for your bags now. Choose another car.`,
	oneFixedPrice: 'one fixed price',
	km: (n: number) => `${n} km`,
	carAria: 'Car',
	bestForYou: 'Best for you',
	upTo: (n: number) => `Up to ${n}`,
	tooSmallFor: (what: string) => `Too small for ${what}`,
	fixedThereBack2: 'fixed price, there and back',
	bothWays: 'both ways',
	wholeCar: 'whole car, fixed price',
	extras: 'Extras',
	optionalCap: 'Optional',
	free: 'Free',
	each: 'each',

	// ---- step 3: details ----
	payCancelledTitle: 'Payment cancelled — try again',
	payCancelledText: 'Nothing was charged. Your trip is kept: check it and pay again when you are ready.',
	yourDetails: 'Your details',
	yourDetailsSub: 'We send the booking to this email.',
	fullName: 'Full name',
	fullNameSub: 'As on your passport',
	phone: 'Phone',
	phoneSub: 'For your driver, on the day',
	email: 'Email',
	emailSub: 'We send the confirmation here',
	contactLang: 'Language',
	contactLangSub: 'To talk with you',
	note: 'Note for the driver',
	noteSub: 'Optional · e.g. a child seat for a 2-year-old, a wheelchair',
	notePh: 'Anything your driver should know',
	howPay: 'How do you want to pay?',
	stripe: 'Secure payment by Stripe',
	payWith: 'Pay with',
	howMuch: 'How much to pay now',
	fullPrice: 'Full price',
	deposit: 'Deposit',
	restToDriver: (m: string) => `${m} on the day, to your driver`,
	nothingOnDay: 'Nothing to pay on the day',
	payNowDeposit: (dep: string, rest: string | null) => `Pay now ${dep} (deposit)${rest ? `, ${rest} on the day` : ''}`,
	restCashCard: 'The rest goes to your driver on the day, in cash or by card.',
	held: (min: number) => `Your car is held for ${min} minutes while you pay.`,
	nothingNow: 'Nothing to pay now',
	nothingNowText: 'Send your request. We confirm by email or WhatsApp, usually within 1 hour, and tell you how to pay.',
	openingPay: 'Opening the payment…',
	opening: 'Opening…',
	sending: 'Sending…',
	pay: (m: string) => `Pay ${m}`,
	sendRequest: 'Send request',

	// ---- summary ----
	yourTrip: 'Your trip',
	dateNotChosen: 'Date and time: not chosen',
	retNotChosen: 'Return: not chosen',
	carLine: (name: string, cap: number) => `${name} · up to ${cap}`,
	carNext: 'Car: next step',
	freeCancel: 'Free cancellation',
	freeUntil: (day: string, time: string) => `until ${day}, ${time}`,
	golfTrip: 'Golf trip · there and back',
	pickupZone: 'Pickup zone',
	rtDiscount: (p: number) => `Round trip −${p}%`,
	total: 'Total',
	totNotePay: (now: string, rest: string | null) => `Fixed price for the whole car. Pay ${now} now${rest ? `, ${rest} on the day` : ''}.`,
	totNoteNone: 'Fixed price for the whole car. Nothing to pay now.',
	fixedPrice: 'Fixed price',
	thereBack: 'there and back',
	fromPrice: 'From',
	from: 'From',
	to: 'To',
	forKm: (n: number) => `for ${n} km`,
	promoNext: 'Taken off every car in the next step. Transfers are included in this code.',
	nextCar: 'Next: choose your car',
	nextDetails: 'Next: your details',
	viewDetails: 'View details',
	back: 'Back',
	edit: 'Edit',

	// ---- done ----
	thankYou: 'Thank you',
	payCancelled: 'Payment cancelled',
	paidOther: "We've received your payment. We'll confirm your booking by email and WhatsApp soon.",
	cancelledOther: 'Nothing was charged. You can pay later with the same link.',
	yourRef: 'Your reference',
	bookTransfer: 'Book a transfer',
	confirming: 'Confirming your payment…',
	notCompleted: 'Payment not completed',
	confirmingText: 'This takes a few seconds. Please keep this page open.',
	notCompletedText: 'The time to pay ran out, or the payment did not go through. Nothing was charged. You can book again.',
	received: 'Request received',
	thanksPaid: (first: string, amount: string | null) => `Thank you${first ? `, ${first}` : ''}. We've received your request and your payment${amount ? ` of ${amount}` : ''}. We'll confirm your booking by email and WhatsApp soon.`,
	thanksReq: (first: string) => `Thank you${first ? `, ${first}` : ''}. We've received your request. We'll confirm it by email and WhatsApp soon.`,
	paid: (m: string) => `Paid ${m}`,
	onDay: (m: string) => `${m} on the day`,
	nothingPaid: 'nothing paid yet',
	whatNext: 'What happens next',
	next1: 'We check your request and confirm it.',
	next2: "The day before, you get your driver's name and phone.",
	next3: (sign: boolean) => `Your driver waits for you${sign ? ' with a name sign' : ''}.`,
	bookAnother: 'Book another transfer',

	// ---- pickers ----
	chooseDate: 'Choose a date',
	prevMonth: 'Previous month',
	nextMonth: 'Next month',
	chooseTime: 'Choose a time',
	hour: 'Hour',
	minutes: 'Minutes',
	done: (t: string) => `Done · ${t}`,
	chooseGolf: 'Choose a golf course',
	chooseAirport: 'Choose an airport',
	address: 'Address',
	addressPh: 'Hotel, riad or address',
	typeAddress: 'Type the address',
	addressAria: (label: string) => `${label}: hotel, riad or address`,
	dropPin: 'Drop a pin on the map',
	typeThenPin: 'Type the address, then drop a pin on the map.',
	cantFind: "Can't find it?",
	then: 'Then',
	clickMap: 'Click the map',
	country: (name: string, dial: string) => `Country: ${name} ${dial}`,
	searchCountry: 'Search a country',
	countryAria: 'Country',
	popular: 'Popular',
	allCountries: 'All countries',
	noCountry: 'No country found',

	// ---- map ----
	routeAria: (km: number, time: string) => `Route: ${km} km, about ${time}`,
	routeMap: 'Route map',
	clickToPin: (pickup: boolean) => `Click the map to drop the ${pickup ? 'pickup' : 'drop-off'} pin`,
	about: (time: string) => `· about ${time}`,
	duration: (h: number, m: number) => (h ? `${h} h${m ? ` ${m} min` : ''}` : `${m} min`),

	// ---- promo code ----
	promo: 'Promo',
	promoRemove: 'Remove the promo code',
	promoHave: 'Have a promo code?',
	promoCode: 'Promo code',
	cancel: 'Cancel',
	promoPh: 'e.g. SUMMER10',
	apply: 'Apply',
	/** The error under the field: [before, after] the code (shown in bold). */
	pNotStarted: (from: string | null): [string, string] => ['', from ? ` starts on ${from}.` : " isn't active yet."],
	pTooMany: ['Too many tries. Wait a few minutes, then try ', ' again.'] as [string, string],
	pExpired: (until: string | null): [string, string] => ['', until ? ` ended on ${until}.` : ' has ended.'],
	pNotForTrip: (appliesTo: string | null): [string, string] => ['', ` is not for this trip.${appliesTo ? ` It works on ${appliesTo} only.` : ''}`],
	pMinimum: (min: string | null, total: string | null): [string, string] => ['', min ? ` needs a total of ${min} or more.${total ? ` Your total is ${total}.` : ''}` : ' needs a higher total.'],
	pUsed: (email: string | null): [string, string] => ['', ` was already used${email ? ` with ${email}` : ''}. It works once per email.`],
	pUsedUp: ['', ' has been used up.'] as [string, string],
	pFailed: ['We could not check ', '. Check your connection and try again.'] as [string, string],
	pUnknown: ["We don't know the code ", '. Check the spelling.'] as [string, string],

	// ---- legal line ----
	agreePre: (paying: boolean) => `By ${paying ? 'paying' : 'sending'}, you agree to the `,
	agreeMid: ' and the ',
	agreePost: (brand: string) => ` of ${brand}.`,
	terms: 'Terms and Conditions',
	privacy: 'Privacy Policy',
	close: 'Close',
	loadingDots: 'Loading…',
	legalFail: 'This page could not be loaded. Try again in a moment.',
};

export type Copy = typeof EN;

export type UiLang = 'en' | 'fr' | 'es' | 'ar';
export const UI_LANGS: UiLang[] = ['en', 'fr', 'es', 'ar'];
const PACKS: Record<UiLang, Copy> = { en: EN, fr: FR, es: ES, ar: AR };
let current: Copy = EN;
let currentLang: UiLang = 'en';
/** The form's text in the current language (a missing key falls back to English). */
export const T: Copy = new Proxy({} as Copy, {
	get: (_t, key) => (current as Record<string | symbol, unknown>)[key] ?? (EN as Record<string | symbol, unknown>)[key],
});
export const isUiLang = (c: unknown): c is UiLang => typeof c === 'string' && (UI_LANGS as string[]).includes(c);
/** Switch the text (the app re-renders right after, from its own state). */
export function setUiLang(l: UiLang) { current = PACKS[l] ?? EN; currentLang = PACKS[l] ? l : 'en'; }
export const uiLang = (): UiLang => currentLang;
export const isRtl = (): boolean => currentLang === 'ar';
/** The locale for dates, numbers and money (Arabic keeps Western digits). */
export const intlLocale = (): string => ({ en: 'en-GB', fr: 'fr-FR', es: 'es-ES', ar: 'ar-MA-u-nu-latn' })[currentLang];
