// @ts-check
// What is at the top of Hacker News. It works as it is: change one thing, save, and look at the island.

async function get(ctx, what) {
  const res = await ctx.fetch(`https://hacker-news.firebaseio.com/v0/${what}.json`);
  // After an error the app waits a little longer before it asks again.
  if (!res.ok) throw new Error(`Hacker News answered ${res.status}`);
  return res.json();
}

/** @type {import("./inkbead.d.ts").Plugin} */
export default {
  // Runs at the start, every `refresh` seconds of manifest.json, and after a change in the settings.
  async refresh(ctx) {
    const ids = await get(ctx, "topstories");
    const stories = await Promise.all(ids.slice(0, ctx.settings.count).map((id) => get(ctx, `item/${id}`)));
    const top = stories[0];

    // The widget on Home. Its id is one of `widgets` in manifest.json.
    ctx.widget.set({
      id: "stories", title: "Hacker News", tint: "orange",
      layout: [{ type: "list", items: stories.map((story) => ({ title: story.title.slice(0, 40), value: story.score.toLocaleString() })) }],
    });

    // The card in the island. The same id again replaces it.
    if (top.id === (await ctx.storage.get("hidden"))) return;
    await ctx.storage.set("shown", top.id);
    ctx.activity.set({
      id: "top", template: "counter", title: "Hacker News", value: top.score.toLocaleString(), subtitle: top.title, icon: "newspaper", tint: "orange",
      url: `https://news.ycombinator.com/item?id=${top.id}`, actions: [{ id: "hide", label: "Hide" }],
    });
  },

  // Somebody pressed a button. The card is back when another story is at the top.
  async onAction(ctx, { action }) {
    if (action !== "hide") return;
    await ctx.storage.set("hidden", await ctx.storage.get("shown"));
    ctx.activity.end("top");
  },
};
