---
title: Price for Purchasing Power (PPP) Safely
excerpt: One dollar price is too high in much of the world. Lower it by country on the server, never raise it, and make sure a VPN alone cannot buy the discount.
difficulty: advanced
tags: Payments, Pricing, Launch
---

## Rule

Regional pricing is decided on the server, only ever lowers the price, and takes the least generous country among the signals for an order.

## Why

The same price costs a buyer in one country a few minutes of work, and in another several days. A purchasing power parity (PPP) discount lets the second buyer pay. It is also money you can lose: a price the browser sends, or a country the buyer picks, is a coupon for everyone.

## Must

- Compute the price on the server, at checkout and in the quote, with the same code. Never accept a price or a discount from the browser.
- Only lower. A richer country, a country with no data and an unknown code pay the base price.
- Cap the largest discount.
- Take the highest multiplier among the country of the request and the country of the shipping address. A source you cannot place counts as full price.
- Ship the price level table in the repository and review each update as a diff. Do not fetch it at run time.
- Keep the feature off until the owner turns it on. A missing or broken setting means full price.
- Record on the order what was applied: the multiplier, the countries and the price before the discount.
- Do the arithmetic in whole minor units (cents), and never charge below the payment provider's minimum.

## Pattern

```ts
// 1 means full price. level is local prices divided by US prices (World Bank data).
export function multiplier(
	level: number | undefined,
	strength: number,
	maxDiscount: number
): number {
	if (level === undefined || level >= 1) return 1;
	const stepped = Math.round((1 - strength * (1 - level)) * 20) / 20; // steps of 5%
	return Math.min(1, Math.max(1 - maxDiscount, stepped));
}

// The least generous country wins. No country at all is full price.
export function orderMultiplier(multipliers: number[]): number {
	return multipliers.length === 0 ? 1 : Math.max(...multipliers);
}
```

On Cloudflare, the country of the request is `request.cf.country`.

## Should

- Discount digital goods by default. A physical product costs you the same to make and send in every country.
- Show the buyer that a regional price applies, and the price before the discount.
- Let the owner override one country, inside the same cap.
- Charging in the local currency is a separate step. A multiplier in your own currency works with any payment provider and needs no setup per price.

## Gotchas

- A VPN into a cheap country is easy. The shipping or billing country is the check.
- Some currencies have no decimals and some have three. Do not assume two.
- A preview override such as `?region=in` is useful in test mode. It must do nothing with live keys.
- A quote can change at checkout when a less generous country appears there. Say so before the buyer pays.

## Validation checklist

- A forged price in the request changes nothing.
- No country code, however unusual, gives a price above the base or below the cap.
- A cheap request country with an expensive shipping country pays the higher price.
- With the setting off or corrupt, the order equals the catalog price.
