const NEWEST = 20;

async function ask(ctx, url, headers) {
  const res = await ctx.fetch(url, { headers });
  if (!res.ok) throw new Error(`Twitch answered ${res.status}`);
  return res.json();
}

// One card for everybody who came since the last look, the newest first.
function showFollowers(ctx, fresh) {
  const names = fresh.slice(0, 3).map((follow) => follow.user_name).join(", ");
  ctx.activity.set({
    id: `follow-${Date.parse(fresh[0].followed_at)}`, template: "status", state: "done", icon: "person.badge.plus", tint: "purple", ttl: 20,
    title: fresh.length === 1 ? "New Twitch follower" : `${fresh.length}${fresh.length < NEWEST ? "" : "+"} new Twitch followers`,
    status: fresh.length < NEWEST ? "+" + fresh.length : NEWEST + "+",
    subtitle: fresh.length > 3 ? `${names} and others` : names,
    url: `https://www.twitch.tv/${fresh[0].user_login}`,
  });
}

// The smallest tile has no room for "Twitch viewers" in one line.
/** @returns {import("../../plugin-types/inkbead.d.ts").WidgetInput["layout"]} */
const sizes = (value, what, ...more) => {
  const large = [{ type: "stat", label: `Twitch ${what}`, value }, ...more];
  return { "1x1": [{ type: "stat", label: "Twitch", value }, { type: "text", text: what }], "2x1": large, "2x2": large };
};

export default {
  async refresh(ctx) {
    const token = await ctx.oauth.token();
    // Twitch asks every app to check its token at least once an hour. The answer also says whose it is.
    const { client_id, user_id, login } = await ask(ctx, "https://id.twitch.tv/oauth2/validate", { Authorization: `OAuth ${token}` });
    const headers = { Authorization: `Bearer ${token}`, "Client-Id": client_id };
    const [{ data: [live] }, followers] = await Promise.all([
      ask(ctx, `https://api.twitch.tv/helix/streams?user_id=${user_id}`, headers),
      ask(ctx, `https://api.twitch.tv/helix/channels/followers?broadcaster_id=${user_id}&first=${NEWEST}`, headers),
    ]);

    let channel = await ctx.storage.get("channel");
    if (channel?.user !== user_id) {
      // The first look, or somebody else signed in: who follows already is no news.
      ctx.activity.end("stream");
      channel = { user: user_id, followedAt: followers.data[0]?.followed_at ?? "" };
    }
    const fresh = followers.data.filter((follow) => follow.followed_at > channel.followedAt);
    if (fresh.length) {
      channel.followedAt = fresh[0].followed_at;
      if (ctx.settings.follows) showFollowers(ctx, fresh);
    }

    const total = followers.total.toLocaleString();
    const tile = { id: "channel", title: "Twitch", tint: "purple", url: `https://www.twitch.tv/${login}` };
    if (live) {
      if (channel.stream?.id !== live.id) channel.stream = { id: live.id, peak: 0, history: [] };
      const { stream } = channel, value = live.viewer_count.toLocaleString();
      stream.peak = Math.max(stream.peak, live.viewer_count);
      stream.history = [...stream.history, live.viewer_count].slice(-120);
      ctx.activity.set({
        id: "stream", template: "counter", title: live.user_name, subtitle: live.title.slice(0, 200), value, status: "Live on Twitch",
        state: "running", icon: "dot.radiowaves.left.and.right", tint: "purple", history: stream.history, url: tile.url, ttl: 240,
      });
      ctx.widget.set({
        ...tile,
        layout: sizes(
          value, "viewers",
          { type: "text", text: `Peak ${stream.peak.toLocaleString()}` },
          { type: "text", text: `${total} followers` },
          { type: "chart", data: stream.history },
        ),
      });
    } else {
      if (channel.stream) {
        channel.peak = channel.stream.peak;
        delete channel.stream;
        ctx.activity.end("stream", { state: "done", value: channel.peak.toLocaleString() });
      }
      const text = channel.peak ? `Not live. Last peak ${channel.peak.toLocaleString()}` : "Not live";
      ctx.widget.set({ ...tile, layout: sizes(total, "followers", { type: "text", text }) });
    }
    await ctx.storage.set("channel", channel);
  },
};
