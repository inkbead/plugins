const SYMBOLS = { usd: "$", eur: "€", gbp: "£", inr: "₹", jpy: "¥" };
// Amounts are in the currency's smallest unit, which is a hundredth for all but these.
const WHOLE = ["bif", "clp", "djf", "gnf", "jpy", "kmf", "krw", "mga", "pyg", "rwf", "vnd", "vuv", "xaf", "xof", "xpf"];
const THOUSANDTHS = ["bhd", "jod", "kwd", "omr", "tnd"];

const money = (amount, currency) => {
  const digits = WHOLE.includes(currency) ? 0 : THOUSANDTHS.includes(currency) ? 3 : 2;
  const text = (amount / 10 ** digits).toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return SYMBOLS[currency] ? SYMBOLS[currency] + text : `${currency.toUpperCase()} ${text}`;
};

// A snapshot event carries the payment; a thin one only says where it is.
async function paymentOf(ctx, event) {
  if (event.object !== "v2.core.event") return event.data.object;
  const [, id] = /^\/v1\/payment_intents\/(\w+)$/.exec(event.related_object?.url) ?? [];
  if (!id) throw new Error("The thin event does not name a payment.");
  const res = await ctx.fetch(`https://api.stripe.com/v1/payment_intents/${id}`, { headers: { Authorization: "Bearer {{secrets.restrictedKey}}" } });
  if (!res.ok) throw new Error(`Stripe answered ${res.status}`);
  return res.json();
}

export default {
  async onWebhook(ctx, request) {
    const event = request.json;
    if (!event?.type?.endsWith("payment_intent.succeeded")) return ctx.log(`Nothing to do for ${event?.type}`);
    const { id, amount_received: amount, currency, description, livemode } = await paymentOf(ctx, event);
    const paid = money(amount, currency).slice(0, 16);

    ctx.activity.set({
      id: `sale-${id}`.slice(0, 64), template: "status", title: livemode ? "Sale" : "Test sale", value: paid, status: paid, subtitle: description?.slice(0, 200),
      state: "done", icon: "creditcard", tint: "green", sensitive: true, ttl: 20, url: `https://dashboard.stripe.com/${livemode ? "" : "test/"}payments/${id}`,
    });
    if (!livemode) return;

    const day = new Date().toDateString();
    let today = await ctx.storage.get("today");
    if (today?.day !== day) today = { day, count: 0, totals: {} };
    today.count += 1;
    today.totals[currency] = (today.totals[currency] ?? 0) + amount;
    await ctx.storage.set("today", today);

    // Totals in different currencies cannot be added up, so the one just paid in leads and the others follow.
    const others = Object.keys(today.totals).filter((other) => other !== currency).map((other) => money(today.totals[other], other));
    ctx.widget.set({
      // A quiet day is not out of date. Nothing runs at midnight, so the label names the day.
      id: "today", title: "Sales", tint: "green", sensitive: true, refresh: 86_400,
      layout: [
        { type: "stat", label: `Sales on ${day.slice(4, 10)}`, value: money(today.totals[currency], currency).slice(0, 12) },
        { type: "text", text: [`${today.count} sale${today.count === 1 ? "" : "s"}`, ...others].join(" · ").slice(0, 280) },
      ],
    });
  },
};
