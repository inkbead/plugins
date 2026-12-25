const LOOK = {
  "deployment.created": { state: "running", status: "Building", icon: "hammer", tint: "yellow" },
  "deployment.succeeded": { state: "done", status: "Ready", icon: "checkmark.circle", tint: "green" },
  "deployment.error": { state: "failed", status: "Failed", icon: "xmark.circle", tint: "red" },
  "deployment.canceled": { status: "Cancelled", icon: "minus.circle", tint: "grey" },
};
const TARGETS = { production: "Production", staging: "Staging" };
// Vercel stops a build after 45 minutes, so one that is silent for this many seconds has ended unheard.
const LONGEST = 3600;

export default {
  async onWebhook(ctx, request) {
    const { type, payload } = request.json ?? {};
    const look = LOOK[type];
    if (!look) return ctx.log(`Nothing to do for ${type}`);
    const { deployment, links, target } = payload;
    if (target !== "production" && !ctx.settings.previews) return;

    const { id, name, meta } = deployment;
    const { state, status, icon } = look;
    const before = (await ctx.storage.get("recent")) ?? [];
    const isKnown = before.some((one) => one.id === id);
    // Deliveries can overtake each other: a deployment that has ended does not start again.
    if (isKnown && state === "running") return;

    const change = meta?.githubCommitMessage ?? meta?.gitlabCommitMessage ?? meta?.bitbucketCommitMessage;
    if (state) {
      ctx.activity.set({
        id, template: "status", title: name.slice(0, 40), status, state, icon, group: "deployments", url: links?.deployment, ttl: state === "running" ? LONGEST : undefined,
        subtitle: [TARGETS[target] ?? "Preview", change?.split("\n")[0]].filter(Boolean).join(" · ").slice(0, 200),
      });
    } else ctx.activity.end(id);

    const now = { id, name: name.slice(0, 40), type, at: Date.now() };
    const recent = (isKnown ? before.map((one) => (one.id === id ? now : one)) : [now, ...before])
      .filter((one) => LOOK[one.type].state !== "running" || now.at - one.at < LONGEST * 1000)
      .slice(0, 20);
    await ctx.storage.set("recent", recent);
    ctx.widget.set({
      // A quiet day is not out of date.
      id: "deployments", title: "Vercel", size: "3x2", refresh: 86_400,
      layout: [{ type: "list", items: recent.slice(0, 4).map((one) => ({ title: one.name, value: LOOK[one.type].status, icon: LOOK[one.type].icon, tint: LOOK[one.type].tint })) }],
    });
  },
};
