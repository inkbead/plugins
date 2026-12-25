export default {
  async refresh(ctx) {
    // "next" says after how many seconds asking again can bring something new, half an hour at most. Rounds come up to a tenth early.
    const wait = ((await ctx.storage.get("due")) ?? 0) - Date.now();
    if (wait > 12_000 && wait <= 1_800_000) return;
    const res = await ctx.fetch("https://api.inkbead.app/youtube", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ live: ctx.settings.channel }),
    }).catch((error) => { throw new Error(`No answer: ${error.message}.`); });
    const answer = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(answer.error?.message ?? `The service answered ${res.status}.`);
    const { channel, live, next } = answer;

    let stream = await ctx.storage.get("stream");
    if (!live) {
      if (stream) {
        ctx.activity.end("stream", { state: "done" });
        await ctx.storage.delete("stream");
      }
      ctx.widget.set({ id: "viewers", title: "YouTube live", tint: "red", url: channel.url, layout: [{ type: "stat", label: "YouTube", value: "Offline" }, { type: "text", text: "Not live" }] });
      return ctx.storage.set("due", Date.now() + next * 1000);
    }

    if (stream?.id !== live.id) stream = { id: live.id, history: [] };
    // Only what YouTube counted, and each count once: its rules allow no number that is worked out from its own.
    if (live.viewers !== null && stream.asOf !== answer.as_of) stream.history = [...stream.history, live.viewers].slice(-120);
    stream.asOf = answer.as_of;
    await ctx.storage.set("stream", stream);

    const value = live.viewers === null ? "Live" : live.viewers.toLocaleString();
    // Without a ttl, or it would leave and come back whenever our cloud is silent or the Mac sleeps. After half an hour it says how old it is.
    ctx.activity.set({
      id: "stream", template: "counter", title: [...channel.title].slice(0, 40).join("") || "YouTube live", subtitle: live.title, value, status: "YouTube live",
      state: "running", icon: "video.fill", tint: "red", history: stream.history, url: live.url,
    });
    /** @type {import("../../plugin-types/inkbead.d.ts").Block[]} */
    const more = stream.history.length
      // Without a line beside it the app would write how far the chart has come, "+650%": worked out as well.
      ? [{ type: "chart", data: stream.history }, { type: "text", text: live.title?.trim() || "Live now" }]
      : [{ type: "text", text: "YouTube gives no viewer count" }];
    /** @type {import("../../plugin-types/inkbead.d.ts").Block[]} */
    const large = [{ type: "stat", label: "YouTube viewers", value }, ...more];
    // In the smallest size there is room for one word a line.
    /** @type {import("../../plugin-types/inkbead.d.ts").Block[]} */
    const small = live.viewers === null ? [{ type: "stat", label: "YouTube", value }] : [{ type: "stat", label: "YouTube", value }, { type: "text", text: "viewers" }];
    ctx.widget.set({ id: "viewers", title: "YouTube live", tint: "red", url: live.url, layout: { "1x1": small, "2x1": large, "2x2": large } });
    await ctx.storage.set("due", Date.now() + next * 1000);
  },

  // Another channel: forget the old one's stream and look at once.
  async onSettingsChanged(ctx) {
    ctx.activity.end("stream");
    await ctx.storage.delete("stream");
    await ctx.storage.delete("due");
  },
};
