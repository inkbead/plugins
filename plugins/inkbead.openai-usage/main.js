const DAY = 86_400;

async function ask(ctx, path) {
  const res = await ctx.fetch(`https://api.openai.com/v1/organization/${path}`, { headers: { Authorization: "Bearer {{secrets.adminKey}}" } });
  if (res.status === 401 || res.status === 403) throw new Error("OpenAI refused the key. It must be an admin key that may read usage.");
  if (!res.ok) throw new Error(`OpenAI answered ${res.status}`);
  return (await res.json()).data;
}

const sum = (numbers) => numbers.reduce((total, number) => total + number, 0);
const compact = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${(n / 1e3).toFixed(1)}K` : n.toLocaleString());
const dollars = (n) => {
  const digits = n < 1000 ? 2 : 0;
  return `$${n.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
};

export default {
  async refresh(ctx) {
    // OpenAI counts in UTC days.
    const today = Math.floor(Date.now() / 1000 / DAY) * DAY;
    const [costs, usage] = await Promise.all([
      ask(ctx, `costs?start_time=${today - 6 * DAY}&bucket_width=1d&limit=7`),
      ask(ctx, `usage/completions?start_time=${today}&bucket_width=1d&limit=1`),
    ]);
    // undefined for a day that OpenAI does not list, which is not the same as nothing spent.
    const spent = [6, 5, 4, 3, 2, 1, 0].map((ago) => {
      const bucket = costs.find((one) => one.start_time === today - ago * DAY);
      return bucket && sum(bucket.results.map((one) => Number(one.amount.value)));
    });
    const tokens = usage[0] ? `${compact(sum(usage[0].results.map((one) => one.input_tokens + one.output_tokens)))} tokens` : "Not counted yet";
    const days = spent.map((day) => day ?? 0);
    const value = spent[6] === undefined ? "–" : dollars(spent[6]);
    /** @type {import("../../plugin-types/inkbead.d.ts").Block[]} */
    const top = [{ type: "stat", label: "OpenAI today", value }, { type: "text", text: tokens, lines: 1 }];
    // Counted from zero, or the cheapest day would look like no day at all, and a week without use like an even one.
    /** @type {import("../../plugin-types/inkbead.d.ts").Block} */
    const chart = { type: "chart", kind: "bar", min: 0, max: Math.max(...days) || 1, data: days };
    ctx.widget.set({
      id: "usage", title: "OpenAI API", tint: "teal", sensitive: true, url: "https://platform.openai.com/analytics/usage",
      layout: {
        "1x1": [{ type: "stat", label: "OpenAI", value }],
        "2x1": [...top, chart],
        "2x2": [...top, { type: "text", text: `7 days ${dollars(sum(days))}`, lines: 1 }, chart],
      },
    });
  },
};
