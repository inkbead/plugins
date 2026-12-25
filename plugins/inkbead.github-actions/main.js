const ENDED = {
  success: { state: "done", status: "Passed", icon: "checkmark.circle", tint: "green" },
  failure: { state: "failed", status: "Failed", icon: "xmark.circle", tint: "red" },
  timed_out: { state: "failed", status: "Timed out", icon: "xmark.circle", tint: "red" },
  startup_failure: { state: "failed", status: "Did not start", icon: "xmark.circle", tint: "red" },
};
const RUNNING = { state: "running", status: "Running", icon: "play.circle", tint: "yellow" };
const QUEUED = { state: "running", status: "Queued", icon: "clock", tint: "yellow" };
const WAITING = { state: "needs_action", status: "Needs approval", icon: "hand.raised", tint: "orange" };
// Cancelled, skipped and the like: over, with nothing to celebrate or fix.
const DROPPED = { status: "Cancelled", icon: "minus.circle", tint: "grey" };

const look = (run) => {
  if (run.status === "completed") return ENDED[run.conclusion] ?? DROPPED;
  return { in_progress: RUNNING, waiting: WAITING, action_required: WAITING }[run.status] ?? QUEUED;
};

// null when there is no such repository, or none the token may see.
async function latestRuns(ctx, repo) {
  const actor = ctx.settings.actor ? `&actor=${encodeURIComponent(ctx.settings.actor)}` : "";
  const res = await ctx.fetch(`https://api.github.com/repos/${repo}/actions/runs?per_page=10${actor}`, {
    headers: { Accept: "application/vnd.github+json", Authorization: "Bearer {{secrets.token}}", "X-GitHub-Api-Version": "2022-11-28" },
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
  return (await res.json()).workflow_runs;
}

export default {
  async refresh(ctx) {
    const repos = ctx.settings.repos.slice(0, 6);
    // A finished card is still listed for the moment it stays on show; sending it again would keep it there.
    const live = new Set((await ctx.activity.list()).filter((card) => card.state !== "done" && card.state !== "failed").map((card) => card.id));
    // The newest run of each repository last time. Run ids only grow.
    const seen = (await ctx.storage.get("seen")) ?? {};
    const all = await Promise.all(repos.map((repo) => latestRuns(ctx, repo)));

    const items = repos.map((repo, index) => {
      const runs = all[index];
      const title = repo.split("/")[1].slice(0, 40);
      if (!runs) return { title, value: "Not found", icon: "questionmark.circle", tint: "grey" };
      if (!runs.length) return { title, value: "No runs", icon: "circle", tint: "grey" };

      for (const run of [...runs].reverse()) {
        const id = `run-${run.id}`;
        const { state, status, icon } = look(run);
        // One that ended is only news if it was on show, or if it came and went between two looks.
        const isNews = live.has(id) || (seen[repo] !== undefined && run.id > seen[repo]);
        if (run.status === "completed" && !isNews) continue;
        if (!state) { ctx.activity.end(id); continue; }
        ctx.activity.set({
          id, template: "status", title, status, state, icon, group: "runs", url: run.html_url, ttl: run.status === "completed" ? undefined : 120,
          subtitle: `${run.name ?? "Workflow"} on ${run.head_branch ?? "no branch"}`.slice(0, 200),
        });
      }
      seen[repo] = Math.max(...runs.map((run) => run.id));
      const { status, icon, tint } = look(runs[0]);
      return { title, value: status === "Needs approval" ? "Waiting" : status.slice(0, 12), icon, tint };
    });

    await ctx.storage.set("seen", seen);
    /** @type {import("../../plugin-types/inkbead.d.ts").Block[]} */
    const layout = [{ type: "list", items }];
    // The smallest size has room for three rows, and a list that does not fit is not drawn at all.
    ctx.widget.set({ id: "runs", title: "Actions", size: "3x2", layout: { "3x2": layout, "2x2": layout, "2x1": [{ type: "list", items, max_rows: 3 }] } });
  },
};
