const compact = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${(n / 1e3).toFixed(1)}K` : n.toLocaleString());

// null for a number that Steam has no count for.
async function players(ctx, id) {
  const res = await ctx.fetch(`https://api.steampowered.com/ISteamUserStats/GetNumberOfCurrentPlayers/v1/?appid=${id}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Steam answered ${res.status}`);
  return (await res.json()).response.player_count ?? null;
}

export default {
  async refresh(ctx) {
    const games = ctx.settings.games.slice(0, 6).map((entry) => {
      const [id, ...name] = entry.split(" ");
      // By character: half an emoji at the cut would keep the whole widget from being drawn.
      return { id, title: [...name.join(" ")].slice(0, 40).join("") || `Game ${id}` };
    });
    const before = (await ctx.storage.get("players")) ?? {};
    const counts = await Promise.all(games.map((game) => players(ctx, game.id)));
    const now = Object.fromEntries(games.map((game, index) => [game.id, counts[index]]));

    const items = games
      .sort((a, b) => (now[b.id] ?? -1) - (now[a.id] ?? -1))
      .map(({ id, title }) => {
        if (now[id] === null) return { title, value: "Not found", icon: "questionmark.circle", tint: "grey" };
        const change = now[id] - (before[id] ?? now[id]);
        return { title, value: compact(now[id]), icon: change > 0 ? "arrow.up" : change < 0 ? "arrow.down" : "equal", tint: change > 0 ? "green" : change < 0 ? "red" : "grey" };
      });
    await ctx.storage.set("players", now);
    /** @type {import("../../plugin-types/inkbead.d.ts").Block[]} */
    const layout = [{ type: "list", items }];
    // The smallest size has room for three rows, and for names only without the arrows. A list that does not fit is not drawn at all.
    /** @type {import("../../plugin-types/inkbead.d.ts").Block[]} */
    const small = [{ type: "list", items: items.map(({ icon, ...item }) => item), max_rows: 3 }];
    ctx.widget.set({
      id: "players", title: "Playing now", size: "3x2", tint: "blue", url: `https://store.steampowered.com/app/${games[0].id}`, layout: { "3x2": layout, "2x2": layout, "2x1": small },
    });
  },
};
