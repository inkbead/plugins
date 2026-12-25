// Compiled, not run: the types take what the API takes. `deno check test/types.ts`, or tsc. A function that nobody calls, since a
// bare `node --test` runs every file in this folder, and this would reach the app of whoever does it.
import { Inkbead, type ActionEvent, type EndEvent, InkbeadError, InkbeadUnavailableError, verifyCallback } from "../src/index.js";

export async function compiled() {
  const inkbead = new Inkbead(undefined, { optional: true });
  const written = await inkbead.push({ title: "Export", progress: 0.4, steps: { current: 1, total: 3 }, layout: [{ type: "stat", label: "Subs", value: "48K" }] });
  const first: string | undefined = written.warnings[0]?.code;
  await inkbead.update(written.id, { value: null, score: { home: 2, away: { score: "Ad" } } });
  await inkbead.end(written.id, { state: "failed" });
  await inkbead.end(written.id, "failed");
  const answer: string | null = await inkbead.ask({ title: "Deploy", question: "Now?", actions: [{ id: "yes", label: "Yes", style: "primary" }] });
  const tap: ActionEvent | null = await inkbead.waitFor("deploy", { timeoutMs: 1000 });
  for await (const event of inkbead.events({ types: ["action"] })) if (event.type === "action") console.log(event.action, event.device);
  const rows: number = await inkbead.run("Import", async ({ update }) => (await update({ progress: 1 }), 3));
  const checked: ActionEvent | EndEvent = await verifyCallback(new Headers(), "{}", "whsec_");
  const error: InkbeadError = new InkbeadUnavailableError();
  // @ts-expect-error a title is needed
  await inkbead.push({ progress: 1 });
  // @ts-expect-error not a state
  await inkbead.update("x", { state: "paused" });
  console.log(first, answer, tap, rows, checked, error.code, error.details?.errors);
}
