const HOUR = 3_600_000;
const DAY = 24 * HOUR;

async function ask(ctx, path) {
  const res = await ctx.fetch(`https://api.anthropic.com/v1/organizations/analytics/${path}`, {
    headers: { "x-api-key": "{{secrets.adminKey}}", "anthropic-version": "2026-10-21", "anthropic-beta": "analytics-usage-cost-2026-08-24" },
  });
  if (res.status === 401 || res.status === 403) throw new Error("Anthropic refused the key. It must be an admin key of your team.");
  if (!res.ok) throw new Error(`Anthropic answered ${res.status}`);
  return res.json();
}

const iso = (time) => new Date(time).toISOString();
const sum = (numbers) => numbers.reduce((total, number) => total + number, 0);
const compact = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${(n / 1e3).toFixed(1)}K` : n.toLocaleString());
const dollars = (n) => {
  const digits = n < 1000 ? 2 : 0;
  return `$${n.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
};
// Amounts come as text, in cents.
const spent = (row) => Number(row?.cost.amount ?? 0) / 100;

export default {
  async refresh(ctx) {
    // Anthropic counts in UTC days, and lists a day only once it is over. Today is asked for by itself, in whole hours.
    const now = Date.now(), today = Math.floor(now / DAY) * DAY;
    const answers = [ask(ctx, `cost?starting_at=${iso(today - 6 * DAY)}&ending_at=${iso(today)}&time_bucket_width=1d`)];
    if (now - today >= HOUR) answers.push(ask(ctx, `cost?starting_at=${iso(today)}`), ask(ctx, `usage?starting_at=${iso(today)}`));
    const [past, cost, usage] = await Promise.all(answers);

    // Missing while nothing of today has been counted, which can take hours.
    const counted = cost?.data_refreshed_at;
    const behind = Math.floor((now - Date.parse(counted)) / HOUR);
    const days = [6, 5, 4, 3, 2, 1].map((ago) => spent(past.data.find((row) => Date.parse(row.starting_at) === today - ago * DAY)));
    days.push(spent(cost?.data[0]));
    const tokens = counted ? `${compact(usage.data[0]?.usage.total_tokens ?? 0)} tokens` : "Not counted yet";
    const value = counted ? dollars(days[6]) : "–", late = behind >= 1 && `${behind} h behind`;
    /** @type {import("../../plugin-types/inkbead.d.ts").Block[]} */
    const top = [{ type: "stat", label: late ? `Claude · ${late}` : "Claude today", value }, { type: "text", text: tokens, lines: 1 }];
    // Counted from zero, or the cheapest day would look like no day at all, and a week without use like an even one.
    /** @type {import("../../plugin-types/inkbead.d.ts").Block} */
    const chart = { type: "chart", kind: "bar", min: 0, max: Math.max(...days) || 1, data: days };
    ctx.widget.set({
      id: "usage", title: "Claude API", tint: "orange", sensitive: true, url: "https://platform.claude.com/spending/cost",
      layout: {
        "1x1": [{ type: "stat", label: late || "Claude", value }],
        "2x1": [...top, chart],
        "2x2": [...top, { type: "text", text: `7 days ${dollars(sum(days))}`, lines: 1 }, chart],
      },
    });
  },
};
