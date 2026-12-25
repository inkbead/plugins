// Deliveries come from roblox/Inkbead.luau: { job, events: [{ kind, data, at }] }. Nothing signs them, so nothing in them
// is taken for granted but its shape is checked.
const robuxOf = (event) => { const robux = Number(event.data?.robux); return robux > 0 && Number.isFinite(robux) ? Math.floor(robux) : 0; };

export default {
  async onWebhook(ctx, request) {
    const events = Array.isArray(request.json?.events) ? request.json.events : [];
    const purchases = events.filter((event) => event?.kind === "purchase" && robuxOf(event));
    const joins = events.filter((event) => event?.kind === "join").length;

    const day = new Date().toDateString();
    let today = await ctx.storage.get("today");
    if (today?.day !== day) today = { day, joins: 0, robux: 0, purchases: 0 };
    const robux = purchases.reduce((sum, event) => sum + robuxOf(event), 0);
    today = { day, joins: today.joins + joins, robux: today.robux + robux, purchases: today.purchases + purchases.length };
    await ctx.storage.set("today", today);

    // One card for a delivery, however many purchases it brings.
    if (purchases.length && ctx.settings.cards) {
      const item = purchases[0].data.item, paid = `R$${robux.toLocaleString()}`.slice(0, 16);
      ctx.activity.set({
        id: `sale-${request.id}`.replace(/[^\w.:-]/g, "-").slice(0, 64), template: "status", title: purchases.length === 1 ? "Sale" : `${purchases.length} sales`,
        value: paid, status: paid, subtitle: typeof item === "string" && purchases.length === 1 ? item.slice(0, 200) : undefined,
        state: "done", icon: "cart", tint: "green", ttl: 20,
      });
    }
    // `refresh`: a quiet day is not out of date.
    ctx.widget.set({ id: "joins", title: "Joins today", tint: "blue", refresh: 86_400, layout: [{ type: "stat", label: "Joins today", value: today.joins.toLocaleString() }] });
    ctx.widget.set({
      id: "robux", title: "Robux today", tint: "green", refresh: 86_400,
      layout: [{ type: "stat", label: "Robux today", value: `R$${today.robux.toLocaleString()}`.slice(0, 12) }, { type: "text", text: `${today.purchases} purchase${today.purchases === 1 ? "" : "s"}` }],
    });
  },
};
