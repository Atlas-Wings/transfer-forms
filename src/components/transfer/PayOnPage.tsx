// Copied from the booking form (components/booking/PayOnPage.tsx), owner 26 Dec: the same payment on the page.
// Owner, 22 Dec (sketch design/…/images/23.png): pay on this page. A two-part Deposit | Full price switch, then
// "Pay with": "Credit or debit card" (Stripe Payment Element, styled like our fields) and PayPal ("Coming soon").
// The parent (BookingApp) drives the flow through `CardPay`: check the card fields before the booking is sent (no
// booking for a half-typed card), then confirm the PaymentIntent the server answers with, here on the page.
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import type { Stripe, StripeElements, StripeExpressCheckoutElement, StripePaymentElement } from '@stripe/stripe-js';
import { T } from '../../config/copy';
import { getStripe } from '../../lib/stripe';
import { stripeLook } from '../../lib/appearance';
import type { PayChoice } from '../../lib/types';
import { intlLocale } from '../../config/copy';
import { Ic } from './Icon';

/** What the page asks the card fields. Both answer an error message to show under the card, or null. */
/** Owner, 26 Dec: what the transfer page passes (as the booking form's PayInfo). */
/** choice null = the client has not chosen yet (owner, 30 Dec: nothing is chosen by itself). */
export interface PayInfo { deposit: number; full: number; fullOk: boolean; choice: PayChoice | null; now: number; minutes: number; currency: string; before?: number | null }
const moneyFmt = (currency: string) => (n: number) => new Intl.NumberFormat(intlLocale(), { style: 'currency', currency, minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 }).format(n);

export interface CardPay {
	/** Before the booking is sent: are the card fields complete and valid? */
	check(): Promise<string | null>;
	/** After the server answered with a PaymentIntent: pay it here (3-D Secure may leave for the bank and come back to
	 *  `returnUrl`). `amount` (cents) is the PaymentIntent's: the fields are set to it first if the form showed another. */
	confirm(clientSecret: string, returnUrl: string, billing: Billing, amount: number): Promise<string | null>;
}

/** The customer's details from step 3, given to Stripe at confirm (Stripe asks for none of them). */
export interface Billing { name: string; email: string; phone: string; country: string }

/** Stripe amounts are in the smallest unit (cents); a few currencies have none. */
const ZERO_DECIMAL = new Set(['BIF', 'CLP', 'DJF', 'GNF', 'JPY', 'KMF', 'KRW', 'MGA', 'PYG', 'RWF', 'UGX', 'VND', 'VUV', 'XAF', 'XOF', 'XPF']);
export const minor = (n: number, currency: string) => Math.round(n * (ZERO_DECIMAL.has(currency.toUpperCase()) ? 1 : 100));

/** Owner, 22 Dec: the ways to pay, one row each (only the chosen one opens). */
export type PayMethod = 'card' | 'apay' | 'gpay';
/** A wallet (owner, 22 Dec: Apple Pay and Google Pay, Stripe's Express Checkout Element): its button, and what the
 *  page does around it. */
export interface Wallet {
	ref: Ref<CardPay>;
	/** Before the wallet's sheet opens: the form is right and the spot is held (else it shows why, and no sheet). */
	canStart: () => boolean;
	/** The client approved in the sheet: send the booking and pay it (the same flow as the card). true = paid. */
	pay: () => Promise<boolean>;
}

export function PayOnPage({ pay, onChoice, cancelled, cardError, onCardError, cardRef, disabled, stripeKey, testMode, method, onMethod, wallets, holdNote = true, amountErr = null, wayErr = null }: {
	/** Owner, 30 Dec: the client pressed Pay without choosing: the message under the group that is missing. */
	amountErr?: string | null; wayErr?: string | null;
	/** Transfer, 26 Dec: false when the hold box (with its countdown) is on the page. */
	holdNote?: boolean;
	pay: PayInfo; onChoice: (c: PayChoice) => void; cancelled: boolean; cardError: string | null; onCardError: (m: string | null) => void;
	cardRef: Ref<CardPay>; disabled: boolean;
	/** The server's publishable key (null in the dev mock: lookalike fields). */
	stripeKey: string | null; testMode: boolean;
	method: PayMethod | null; onMethod: (m: PayMethod | null) => void; wallets: Record<WalletKind, Wallet>;
}) {
	const money = moneyFmt(pay.currency);
	const rest = (amt: number) => Math.round((pay.full - amt) * 100) / 100;
	return (
		<section className="tf-pay" id="s-pay" data-field="pay">
			{cancelled && <p className="pay-back" role="status"><Ic n="InfoCircle" size={18} /><span><b>{T.payBackT}</b> {T.payBackP}</span></p>}
			<h2 className="sec-h">{T.payHowT}</h2>
			{pay.fullOk ? (
				<div className="ptg" role="radiogroup" aria-label={T.payT}>
					{(['deposit', 'full'] as const).map((k) => {
						const on = pay.choice === k, amt = k === 'full' ? pay.full : pay.deposit, r = rest(amt);
						return (
							<label key={k} className={`ptg-o${on ? ' on' : ''}`}>
								<input type="radio" name="pay" className="sr-only" checked={on} disabled={disabled} onChange={() => onChoice(k)} />
								<span className={`radio${on ? ' on' : ''}`} />
								<span className="two grow"><b>{k === 'full' ? T.payFull : T.payDeposit}</b><small>{r > 0 ? T.payRest(money(r)) : T.payNoRest}</small></span>
								{/* Batch 17 (f29): the full price after a promo, the old one struck above it. */}
								<b className="num ptg-a">{k === 'full' && pay.before ? <s>{money(pay.before)}</s> : null}{money(amt)}</b>
							</label>
						);
					})}
				</div>
			) : (
				<div className="paybox one">
					<span className="pr on"><Ic n="Wallet2" size={20} /><span className="two"><b>{T.payOne(money(pay.deposit), rest(pay.deposit) > 0 ? money(rest(pay.deposit)) : null)}</b><small>{T.payOneS}</small></span></span>
				</div>
			)}
			{amountErr && <p className="ferr pay-miss" role="alert" data-miss="amount"><Ic n="Danger" size={11.5} />{amountErr}</p>}

			<div className="pw-h"><h3>{T.payWith}{testMode && <span className="test-b" title={T.payTestModeS}>{T.payTestMode}</span>}</h3><span className="pw-l"><Ic n="Lock1" size={13.5} />{T.payCheckout}</span></div>
			<div className="pm" role="radiogroup" aria-label={T.payWith}>
				<div className={`pm-r${method === 'card' ? ' on' : ''}`}>
					<label className="pm-t">
						<input type="radio" name="paymethod" className="sr-only" checked={method === 'card'} disabled={disabled} onChange={() => onMethod('card')} />
						<span className={`radio${method === 'card' ? ' on' : ''}`} />
						<Ic n="Card" size={18} />
						<b>{T.payCard}</b>
					</label>
					{method === 'card' && <div className="pm-b">
						{stripeKey ? <StripeCard stripeKey={stripeKey} cardRef={cardRef} amount={minor(pay.now, pay.currency)} currency={pay.currency} disabled={disabled} onEdit={() => onCardError(null)} />
							: <MockCard cardRef={cardRef} disabled={disabled} onEdit={() => onCardError(null)} />}
						{cardError && <p className="card-err" role="alert"><Ic n="Danger" size={14.5} /><span>{cardError}</span></p>}
						<small className="pm-sec"><Ic n="Lock1" size={11.5} />{T.payS}</small>
					</div>}
				</div>
				{/* Apple Pay and Google Pay: a row each (owner, 22 Dec). */}
				{(['apay', 'gpay'] as const).map((k) => (
					<WalletRow key={k} kind={k} on={method === k} onPick={() => onMethod(k)} onGone={() => method === k && onMethod(null)} wallet={wallets[k]}
						stripeKey={stripeKey} amount={minor(pay.now, pay.currency)} currency={pay.currency} disabled={disabled} error={method === k ? cardError : null} />
				))}
				<div className="pm-r dis" aria-disabled="true">
					<span className="pm-t">
						<input type="radio" name="paymethod" className="sr-only" disabled />
						<span className="radio" />
						{/* Owner, 30 Dec (design/pay-logos): PayPal's own logo, dimmed by the greyed row; the name for screen readers. */}
						<img className="pay-logo paypal" src="/pay/paypal.svg" width={170} height={48} alt="" aria-hidden="true" />
						<span className="sr-only">{T.payPaypal}</span>
						<span className="soon"><Ic n="Clock" size={11} />{T.soon}</span>
					</span>
				</div>
			</div>
			{wayErr && <p className="ferr pay-miss" role="alert" data-miss="way"><Ic n="Danger" size={11.5} />{wayErr}</p>}
			{holdNote && <small className="note"><Ic n="Clock" size={12.5} />{T.held(pay.minutes)}</small>}{/* owner, 31 Dec: as the booking form's line, with the transfer's word (car) */}
		</section>
	);
}

/** The real card fields: Stripe's Payment Element (deferred PaymentIntent: no intent until the booking is sent). */
function StripeCard({ stripeKey, cardRef, amount, currency, disabled, onEdit }: { stripeKey: string; cardRef: Ref<CardPay>; amount: number; currency: string; disabled: boolean; onEdit: () => void }) {
	const box = useRef<HTMLDivElement>(null);
	const stripe = useRef<Stripe | null>(null);
	const els = useRef<StripeElements | null>(null);
	const el = useRef<StripePaymentElement | null>(null);
	const [state, setState] = useState<'load' | 'ok' | 'fail'>('load');
	useEffect(() => {
		let live = true;
		getStripe(stripeKey).then((s) => {
			if (!live) return;
			if (!s || !box.current) { setState('fail'); return; }
			stripe.current = s;
			const e = s.elements({ mode: 'payment', amount, currency: currency.toLowerCase(), allowedPaymentMethodTypes: ['card'], appearance: stripeLook() });
			// Owner, 22 Dec: only the card number, expiry and security code (plus Apple Pay / Google Pay when the device has
			// them). No Link ("Secure, fast checkout with Link", "Save my information": email, mobile, name): the form
			// already has those. Name, email, phone and the country (from the phone field) are sent at confirm.
			// postalCode 'auto': Stripe asks for it only for the few cards that need it (US, UK, Canada).
			const pe = e.create('payment', {
				layout: 'tabs',
				fields: { billingDetails: { name: 'never', email: 'never', phone: 'never', address: { country: 'never', postalCode: 'auto' } } },
				// Google Pay has its own row (owner, 22 Dec); no Apple Pay until the domain is verified.
				wallets: { applePay: 'never', googlePay: 'never', link: 'never' },
			});
			pe.on('ready', () => live && setState('ok'));
			pe.on('loaderror', () => live && setState('fail')); // e.g. a wrong key or Stripe blocked: say so, no endless skeleton
			pe.on('change', () => onEdit());
			pe.mount(box.current);
			els.current = e; el.current = pe;
		});
		return () => { live = false; try { el.current?.destroy(); } catch { /* Stripe already removed it (load error) */ } el.current = null; els.current = null; };
	}, []); // eslint-disable-line react-hooks/exhaustive-deps
	// The amount follows Deposit / Full price.
	const shown = useRef(amount);
	useEffect(() => { shown.current = amount; try { els.current?.update({ amount }); } catch { /* removed after a load error */ } }, [amount]);
	useEffect(() => { try { el.current?.update({ readOnly: disabled }); } catch { /* removed after a load error */ } }, [disabled]);
	useImperativeHandle(cardRef, () => ({
		async check() {
			if (!els.current) return T.cardNotReady;
			const { error } = await els.current.submit();
			return error ? error.message ?? T.cardCheck : null;
		},
		async confirm(clientSecret, returnUrl, billing, amt) {
			if (!stripe.current || !els.current) return T.cardNotReady;
			// The contract: the PaymentIntent's amount wins (the server sets the price).
			if (amt > 0 && amt !== shown.current) {
				shown.current = amt;
				els.current.update({ amount: amt });
				const { error } = await els.current.submit(); // Stripe: submit again after an update
				if (error) return error.message ?? T.cardCheck;
			}
			const { error } = await stripe.current.confirmPayment({
				elements: els.current, clientSecret, redirect: 'if_required',
				confirmParams: { return_url: returnUrl, payment_method_data: { billing_details: { name: billing.name, email: billing.email, phone: billing.phone, address: { country: billing.country } } } },
			});
			return error ? error.message ?? T.cardDeclined : null;
		},
	}), []);
	return (
		<>
			<div ref={box} className={`stripe-pe${state === 'load' ? ' wait' : ''}`} />
			{state === 'load' && <div className="card-sk" aria-hidden><span /><span /><span /></div>}
			{state === 'fail' && <p className="card-err" role="alert"><Ic n="Danger" size={14.5} /><span>{T.cardLoadFail}</span></p>}
		</>
	);
}

/** Dev mock only (no key from the server): lookalike card fields, so the page and the flow can be checked without Stripe.
 *  4000 0000 0000 0002 is declined, like Stripe's test card; any other full number is paid. */
function MockCard({ cardRef, disabled, onEdit }: { cardRef: Ref<CardPay>; disabled: boolean; onEdit: () => void }) {
	const [num, setNum] = useState(''), [exp, setExp] = useState(''), [cvc, setCvc] = useState('');
	const digits = num.replace(/\D/g, '');
	useImperativeHandle(cardRef, () => ({
		async check() {
			if (digits.length < 15) return T.cardIncomplete;
			if (!/^\d{2} \/ \d{2}$/.test(exp)) return T.cardExpIncomplete;
			if (cvc.length < 3) return T.cardCvcIncomplete;
			return null;
		},
		async confirm() {
			await new Promise((r) => setTimeout(r, 1200));
			return digits.endsWith('0002') ? T.cardDeclined : null;
		},
	}), [digits, exp, cvc]);
	return (
		<div className="cardf">
			<label className="lbl cf-n"><span>{T.cardNumber}</span>
				<span className="in"><input inputMode="numeric" autoComplete="cc-number" placeholder="1234 1234 1234 1234" value={num} disabled={disabled} maxLength={19}
					onChange={(e) => { onEdit(); setNum(e.target.value.replace(/\D/g, '').slice(0, 16).replace(/(\d{4})(?=\d)/g, '$1 ')); }} />
					<span className="cbr" aria-hidden><i className="v">VISA</i><i className="m"><b /><b /></i><i className="a">AMEX</i></span></span></label>
			<label className="lbl"><span>{T.cardExp}</span>
				<span className="in"><input inputMode="numeric" autoComplete="cc-exp" placeholder="MM / YY" value={exp} disabled={disabled} maxLength={7}
					onChange={(e) => { onEdit(); const d = e.target.value.replace(/\D/g, '').slice(0, 4); setExp(d.length > 2 ? `${d.slice(0, 2)} / ${d.slice(2)}` : d); }} /></span></label>
			<label className="lbl"><span>{T.cardCvc}</span>
				<span className="in"><input inputMode="numeric" autoComplete="cc-csc" placeholder="CVC" value={cvc} disabled={disabled} maxLength={4}
					onChange={(e) => { onEdit(); setCvc(e.target.value.replace(/\D/g, '').slice(0, 4)); }} /><Ic n="Card" size={16} /></span></label>
		</div>
	);
}

export type WalletKind = 'apay' | 'gpay';
const WALLET = {
	apay: { stripe: 'applePay', name: () => T.payApay, s: () => T.payApayS, mock: 'mock_apay' },
	gpay: { stripe: 'googlePay', name: () => T.payGpay, s: () => T.payGpayS, mock: 'mock_gpay' },
} as const;

/** A wallet's row. Its button is kept mounted (folded when not chosen) so it can say early whether this device has it;
 *  not on this device: the row stays, greyed, with "Not available on this device" (never hidden). */
function WalletRow({ kind, on, onPick, onGone, wallet, stripeKey, amount, currency, disabled, error }: {
	kind: WalletKind; on: boolean; onPick: () => void; onGone: () => void; wallet: Wallet; stripeKey: string | null;
	amount: number; currency: string; disabled: boolean; error: string | null;
}) {
	// Unknown until the button says (null), then yes or no.
	const [avail, setAvail] = useState<boolean | null>(null);
	useEffect(() => { if (avail === false) onGone(); }, [avail]); // eslint-disable-line react-hooks/exhaustive-deps
	const w = WALLET[kind];
	return (
		<div className={`pm-r${on ? ' on' : ''}${avail === false ? ' dis' : ''}`} aria-disabled={avail === false || undefined}>
			<label className="pm-t">
				<input type="radio" name="paymethod" className="sr-only" checked={on} disabled={disabled || avail === false} onChange={onPick} />
				<span className={`radio${on ? ' on' : ''}`} />
				{/* Owner, 30 Dec (design/pay-logos): Google Pay's own logo instead of the tile and the words (the name stays for
				    screen readers). Apple Pay keeps its tile and words until Apple's file is added. */}
				{kind === 'gpay'
					? <><img className="pay-logo gpay" src="/pay/gpay.svg" width={41} height={17} alt="" aria-hidden="true" /><span className="sr-only">{w.name()}</span></>
					: <><span className="ap-mark" aria-hidden><Ic n="Apple" v="Bold" size={12.5} /></span><b>{w.name()}</b></>}
				{avail === false && <span className="pm-na">{T.payGpayNa}</span>}
			</label>
			<div className={`pm-b${on ? '' : ' fold'}`} aria-hidden={!on || undefined}>
				<p className="gp-s">{w.s()}</p>
				{stripeKey ? <StripeWallet kind={kind} stripeKey={stripeKey} wallet={wallet} amount={amount} currency={currency} onAvail={setAvail} />
					: <MockWallet kind={kind} wallet={wallet} onAvail={setAvail} disabled={disabled} />}
				{error && <p className="card-err" role="alert"><Ic n="Danger" size={14.5} /><span>{error}</span></p>}
			</div>
		</div>
	);
}

/** Apple Pay or Google Pay through Stripe's Express Checkout Element (that wallet only), on its own deferred elements:
 *  no PaymentIntent until the booking is sent. Click → the page checks the form and the hold first; the sheet's
 *  approval → the same booking flow as the card (hold token, Idempotency-Key), then confirmPayment here.
 *  Apple Pay on our page needs the domain registered in Stripe (Payment method domains). */
function StripeWallet({ kind, stripeKey, wallet, amount, currency, onAvail }: { kind: WalletKind; stripeKey: string; wallet: Wallet; amount: number; currency: string; onAvail: (ok: boolean) => void }) {
	const box = useRef<HTMLDivElement>(null);
	const stripe = useRef<Stripe | null>(null);
	const els = useRef<StripeElements | null>(null);
	const el = useRef<StripeExpressCheckoutElement | null>(null);
	const w = useRef(wallet);
	w.current = wallet;
	useEffect(() => {
		let live = true;
		getStripe(stripeKey).then((s) => {
			if (!live) return;
			if (!s || !box.current) { onAvail(false); return; }
			stripe.current = s;
			const e = s.elements({ mode: 'payment', amount, currency: currency.toLowerCase(), allowedPaymentMethodTypes: ['card'], appearance: stripeLook() });
			const apple = kind === 'apay';
			const ece = e.create('expressCheckout', {
				paymentMethods: { googlePay: apple ? 'never' : 'always', applePay: apple ? 'always' : 'never', link: 'never', paypal: 'never', amazonPay: 'never', klarna: 'never' },
				buttonType: apple ? { applePay: 'buy' } : { googlePay: 'pay' }, buttonHeight: 48,
			});
			ece.on('ready', (ev) => live && onAvail(!!ev.availablePaymentMethods?.[WALLET[kind].stripe]));
			ece.on('loaderror', () => live && onAvail(false));
			ece.on('click', (ev) => { if (w.current.canStart()) ev.resolve(); });
			ece.on('confirm', async (ev) => { const ok = await w.current.pay(); if (!ok) ev.paymentFailed({ reason: 'fail' }); });
			ece.mount(box.current);
			els.current = e; el.current = ece;
		});
		return () => { live = false; try { el.current?.destroy(); } catch { /* Stripe already removed it (load error) */ } el.current = null; els.current = null; };
	}, []); // eslint-disable-line react-hooks/exhaustive-deps
	const shown = useRef(amount);
	useEffect(() => { shown.current = amount; try { els.current?.update({ amount }); } catch { /* removed after a load error */ } }, [amount]);
	useImperativeHandle(wallet.ref, () => ({
		async check() {
			if (!els.current) return T.cardNotReady;
			const { error } = await els.current.submit();
			return error ? error.message ?? T.cardCheck : null;
		},
		async confirm(clientSecret, returnUrl, _billing, amt) {
			if (!stripe.current || !els.current) return T.cardNotReady;
			if (amt > 0 && amt !== shown.current) {
				shown.current = amt;
				els.current.update({ amount: amt });
				const { error } = await els.current.submit();
				if (error) return error.message ?? T.cardCheck;
			}
			// The payment method comes from the wallet (its own name and email); the booking keeps step 3's details.
			const { error } = await stripe.current.confirmPayment({ elements: els.current, clientSecret, redirect: 'if_required', confirmParams: { return_url: returnUrl } });
			return error ? error.message ?? T.cardDeclined : null;
		},
	}), []);
	return <div ref={box} className="gp-box" />;
}

/** Dev mock only: a lookalike wallet button (?mock_apay=off / ?mock_gpay=off: "Not available on this device"). The
 *  approval runs the same page flow as the real one. */
function MockWallet({ kind, wallet, onAvail, disabled }: { kind: WalletKind; wallet: Wallet; onAvail: (ok: boolean) => void; disabled: boolean }) {
	const off = typeof location !== 'undefined' && new URLSearchParams(location.search).get(WALLET[kind].mock) === 'off';
	useEffect(() => { const t = setTimeout(() => onAvail(!off), 300); return () => clearTimeout(t); }, [off]); // eslint-disable-line react-hooks/exhaustive-deps
	useImperativeHandle(wallet.ref, () => ({
		async check() { return null; },
		async confirm() { await new Promise((r) => setTimeout(r, 900)); return null; },
	}), []);
	return (
		<button type="button" className="gp-mock" disabled={disabled} onClick={() => { if (wallet.canStart()) void wallet.pay(); }} aria-label={kind === 'apay' ? T.payApayBtn : T.payGpayBtn}>
			{kind === 'apay' ? <>{T.payGpayBtnLead} <b className="ap"><Ic n="Apple" v="Bold" size={17} /> Pay</b></> : <>{T.payGpayBtnLead} <b><span className="g">G</span> Pay</b></>}
		</button>
	);
}
