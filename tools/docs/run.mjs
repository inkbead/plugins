// Runs samples as a reader would: one terminal for each page, where a variable or a folder of one sample is still there in
// the next. The Mac is the app in test mode with an empty home folder, and the cloud is the backend's local server. Nothing
// here can reach the app that is installed on this Mac, or the network. check.mjs says what the options of a sample mean.
//
//   INKBEAD_APP          the app's executable, a debug build: only those have the scripted tap
//   INKBEAD_CLOUD        the backend's folder
//   INKBEAD_CLI          the app's command, with its helper for plugins (inkbead-dev) beside it. Several with a colon between
//                        them: the first that knows a command runs it
//   INKBEAD_PLUGIN_TOOL  what runs a plugin as `<tool> <verb> <folder>`: `test` compares its fixtures, `record` writes what they
//                        give, and `script` runs a script plugin once. Without it, the command's own `test`, or `dev --simulate` for a page that
//                        leaves out what is expected, and no script runs
//   INKBEAD_SWIFT_BUILD  a folder for what SwiftPM builds, to have it again the next time
import { execFileSync, spawn } from "node:child_process";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { existsSync, cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import http from "node:http";
import net from "node:net";
import { basename, delimiter, dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as pause } from "node:timers/promises";
import { check } from "../schema/check.mjs";
import { hosts, keyPrefix, name, port as usualPort, product } from "../schema/names.mjs";
import { kit } from "./read.mjs";

const variable = `${name.toUpperCase()}_`;
export const setting = (key) => process.env[variable + key];
export const command = (path) => execFileSync(path, ["completion", "bash"], { encoding: "utf8" });

/** What the samples call that is not theirs: programs in the PATH, and files in the page's folder. */
const PROGRAMS = {
  npm: 'echo "> shop@1.0.0 $*"; sleep 0.3; echo "24 tests passed"',
  make: 'echo "make $*"; sleep 0.2',
  rclone: 'for i in 20 60 100; do echo "Transferred: $i%"; sleep 0.1; done',
  claude: 'echo "claude $*"',
  brew: 'echo "brew $*"',
};
const FILES = {
  "deploy.sh": 'echo "deployed"', "backup.sh": 'sleep 0.3; echo "3 files copied"', "import.sh": 'for i in 1 2 3; do echo "$i/3 files"; sleep 0.2; done',
  "failing.sh": 'echo "disk is full" >&2; exit 4', "home/job.sh": 'sleep 0.3; echo "done"', "home/Documents/letter.txt": "", "disk/README": "",
  "train.py": "import time\nfor i in range(1, 5): print(f'epoch {i}/4', flush=True); time.sleep(0.1)",
};
/** Runs a program in a terminal of its own, and types an answer to its question. */
const TERMINAL = `import os, pty, sys
pid, fd = pty.fork()
if not pid: os.execvp(sys.argv[2], sys.argv[2:])
while True:
    try: data = os.read(fd, 4096)
    except OSError: break
    if not data: break
    os.write(1, data.replace(b"\\r", b""))
    if b"[y/N]" in data: os.write(fd, sys.argv[1].encode() + b"\\n")
sys.exit(os.waitstatus_to_exitcode(os.waitpid(pid, 0)[1]))`;
const TIME = { sh: 40_000, swift: 600_000 };

const request = (to, method, path, { token, body } = {}) => new Promise((done, fail) => {
  const text = body === undefined ? "" : JSON.stringify(body);
  http.request({
    ...to, method, path: `/api${path}`, agent: false,
    headers: { Connection: "close", ...(token && { Authorization: `Bearer ${token}` }), ...(text && { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(text) }) },
  }, async (response) => done({ status: response.statusCode, body: JSON.parse((await response.setEncoding("utf8").toArray()).join("")) })).on("error", fail).end(text);
});

const freePort = () => new Promise((done) => {
  const server = net.createServer().listen(0, "127.0.0.1", () => {
    const { port } = server.address();
    server.close(() => done(port));
  });
});

/** A text of the page stands for what was printed: `…` is anything within a line, and alone on a line any number of lines. A column may be wider than the page shows it. */
export function fits(text, printed) {
  const lines = (text) => text.trim().split("\n").map((line) => line.trimEnd().replace(/ {2,}/g, "  "));
  const pattern = (line) => new RegExp(`^${line.split("…").map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".*")}$`);
  const compare = (want, got) => {
    if (!want.length) return !got.length;
    if (want[0].trim() === "…") return Array.from({ length: got.length + 1 }, (_, i) => i).some((i) => compare(want.slice(1), got.slice(i)));
    return got.length > 0 && pattern(want[0]).test(got[0]) && compare(want.slice(1), got.slice(1));
  };
  return compare(lines(text), lines(printed));
}

/** The commands of a workflow's steps: what follows `run:`, on its line or indented under `run: |`. */
export const workflowSteps = (yaml) => [...yaml.matchAll(/^( *)(- )?run: (?:\|\n((?:\1 +.*(?:\n|$))+)|(.+))/gm)].map(([, , , block, line]) => line ?? block.replace(new RegExp(`^${/^ */.exec(block)[0]}`, "gm"), ""));

export class World {
  #children = new Set();
  #servers = [];

  static async open() {
    const missing = ["APP", "CLOUD", "CLI"].filter((key) => !setting(key));
    if (missing.length) throw new Error(`set ${missing.map((key) => variable + key).join(", ")}; the top of tools/docs/run.mjs says to what`);
    const world = new World();
    process.on("exit", () => world.close());
    // A socket's path holds 103 bytes, and the usual temporary folder leaves too few.
    world.root = mkdtempSync("/tmp/docs-");
    // The libraries' own test world has the cloud with an app behind it. It hands out keys, but no webhook URL.
    const shared = await world.#start(process.execPath, [join(kit, "clients/js/test/world.js")]);
    world.api = shared.cloud;
    world.control = async (path, body) => (await fetch(shared.control + path, { method: "POST", body: JSON.stringify(body) })).json();
    world.#install();
    return world;
  }

  /** A webhook URL from a cloud of its own, since one address may add only ten Macs an hour. The backend's stand-in plays the Mac. */
  async #ingress() {
    const { startServer } = await import(join(setting("CLOUD"), "dev/server.ts"));
    const { Mac } = await import(join(setting("CLOUD"), "test/mac.ts"));
    const server = await startServer({ port: 0 });
    this.#servers.push(server);
    const mac = await Mac.online({
      api: server.origin, in: server.origin, web: server.origin, fetch: (request) => fetch(request),
      dial: (url, headers) => new Promise((done, fail) => {
        const socket = new WebSocket(url.replace(/^http/, "ws"), { headers }), early = [];
        let on;
        socket.onmessage = ({ data }) => (on ? on.message(data) : early.push(data));
        socket.onclose = ({ code, reason }) => on?.close(code, reason);
        socket.onerror = () => fail(new Error("the cloud refused the Mac"));
        socket.onopen = () => done({ send: (text) => socket.send(text), close: (code) => socket.close(code), listen: (l) => { on = l; early.splice(0).forEach(l.message); } });
      }),
    });
    return { mac, ingress: server.origin };
  }

  async #start(path, args, env = {}) {
    const child = spawn(path, args, { env: { ...process.env, NODE_TEST_CONTEXT: undefined, ...env }, stdio: ["pipe", "pipe", "inherit"] });
    this.#children.add(child);
    const line = await new Promise((done, fail) => {
      createInterface(child.stdout).once("line", done);
      child.once("exit", (code) => fail(new Error(`${basename(path)} ended with ${code}`)));
    });
    return { ...JSON.parse(line), child };
  }

  /** The commands and the libraries. Those that know only the real cloud get this one's address. */
  #install() {
    const put = (path, text, mode) => {
      mkdirSync(dirname(join(this.root, path)), { recursive: true });
      writeFileSync(join(this.root, path), text, { mode });
    };
    const copy = (from, to, mode) => {
      const path = join(kit, from);
      if (statSync(path).isFile()) return put(to, readFileSync(path, "utf8").replaceAll(`https://${hosts.api}`, this.api), mode);
      for (const file of readdirSync(path)) if (file !== "__pycache__") copy(join(from, file), join(to, file), mode);
    };
    copy("clients/js/src", `node_modules/${name}/src`);
    copy("clients/js/package.json", `node_modules/${name}/package.json`);
    copy(`clients/python/${name}`, `python/${name}`);
    copy(`cli-remote/${name}`, `remote/${name}`, 0o755);
    cpSync(kit, join(this.root, "kit"), { recursive: true, filter: (path) => ![".build", "node_modules", ".git"].includes(basename(path)) });
    const cases = setting("CLI").split(":").map((path) => `${/-W "([^"]*)"/.exec(command(path))[1].replaceAll(" ", "|")}) exec '${path}' "$@" ;;`);
    put(`bin/${name}`, `#!/bin/sh\ncase "$1" in\n${cases.join("\n")}\n*) exec '${setting("CLI").split(":")[0]}' "$@" ;;\nesac\n`, 0o755);
    const ffmpeg = process.env.PATH.split(delimiter).map((folder) => join(folder, "ffmpeg")).find(existsSync);
    if (ffmpeg) put("bin/ffmpeg", `#!/bin/sh\nexec '${ffmpeg}' "$@"\n`, 0o755);
    for (const [program, script] of Object.entries(PROGRAMS)) put(`bin/${program}`, `#!/bin/sh\n${script}\n`, 0o755);
    // SwiftPM builds beside the package it is started in; one folder for all of them saves minutes.
    if (setting("SWIFT_BUILD")) put("bin/swift", `#!/bin/sh\nverb="$1"; shift\nexec /usr/bin/swift "$verb" --scratch-path '${setting("SWIFT_BUILD")}' "$@"\n`, 0o755);
  }

  /** A folder, a Mac and keys of its own for the samples that belong together. */
  async page(id) {
    const folder = join(this.root, id), home = join(folder, "home"), support = join(home, "Library/Application Support", product);
    mkdirSync(support, { recursive: true });
    // Fixtures for plugins whose page shows none.
    const fixtures = join(kit, "tools/docs/fixtures", id);
    if (existsSync(fixtures)) cpSync(fixtures, folder, { recursive: true });
    // In a terminal curl draws no meter over an answer that it prints.
    writeFileSync(join(home, ".curlrc"), "silent\nshow-error\n");
    // The coding agents have run here before.
    for (const agent of [".claude", ".codex"]) mkdirSync(join(home, agent));
    const { socket, port, child } = await this.#start(setting("APP"), ["--test-mode"], { [`${variable}SUPPORT_DIR`]: support });
    for (const [file, script] of Object.entries(FILES)) {
      mkdirSync(dirname(join(folder, file)), { recursive: true });
      writeFileSync(join(folder, file), `${file.endsWith(".sh") ? "#!/bin/sh\n" : ""}${script}\n`, { mode: 0o755 });
    }
    return new Page(this, { id, folder, home, socket, port, app: child, ...(await this.#ingress()), token: readFileSync(join(support, "token"), "utf8").trim() });
  }

  close() {
    for (const child of this.#children) child.kill();
    for (const server of this.#servers) server.close();
    if (this.root) rmSync(this.root, { recursive: true, force: true });
    this.root = undefined;
  }
}

class Page {
  #count = 0;
  #whole = {};

  constructor(world, parts) {
    Object.assign(this, parts, { world, callbackSecret: `whsec_${randomBytes(24).toString("base64")}`, taps: [] });
  }

  /** A cloud key for the samples that speak of one. An account has only fifty, and one key may send sixty times a minute. */
  async #getKey(code, isRemote) {
    if (isRemote || [`${variable}API_KEY`, `${keyPrefix}live_`, hosts.api].some((word) => code.includes(word))) this.key ??= (await this.world.control("/key", {})).key;
  }

  /** The samples name no real secret and no address of this test. */
  #real(code, isRemote) {
    const { world, mac, key, token, port, ingress } = this;
    const local = code.replaceAll(`https://${hosts.ingress}`, ingress).replaceAll(`https://${hosts.api}`, world.api);
    // The addresses are real ones. Written in another way than above, the sample would ask our cloud and not the one of this test.
    if ([hosts.ingress, hosts.api].some((host) => local.includes(host))) throw new Error(`the sample asks the real ${hosts.site}`);
    return local
      .replaceAll(`${keyPrefix}wh_…`, mac.webhook.secret).replaceAll(`${keyPrefix}live_…`, key).replaceAll(`${keyPrefix}local_…`, token)
      .replaceAll(String(usualPort), String(port)).replaceAll("/usr/local/bin/", `${world.root}/${isRemote ? "remote" : "bin"}/`)
      .replaceAll("/Volumes/Backup", join(this.folder, "disk"));
  }

  #environment(isRemote) {
    const { world, mac } = this;
    return {
      HOME: this.home, CFFIXED_USER_HOME: this.home, USER: "you", SHELL: "/bin/zsh", LANG: "en_US.UTF-8", TERM: "dumb", TMPDIR: process.env.TMPDIR ?? "/tmp",
      PATH: [...(isRemote ? [join(world.root, "remote")] : []), join(world.root, "bin"), dirname(process.execPath), "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin"].join(delimiter),
      PYTHONPATH: join(world.root, "python"), PYTHONDONTWRITEBYTECODE: "1", PYTHONUNBUFFERED: "1",
      [`${variable}SOCKET`]: this.socket, [`${variable}NO_LAUNCH`]: "1", [`${variable}API_URL`]: world.api, ...(this.key && { [`${variable}API_KEY`]: this.key }),
      [`${variable}WEBHOOK_URL`]: mac.webhook.url, [`${variable}CALLBACK_SECRET`]: this.callbackSecret,
    };
  }

  /** The first card with this button gets a tap, whoever sent it. */
  async #tap(action, signal) {
    const { world, socket, port, token } = this;
    const has = (card) => !["done", "failed"].includes(card.state) && [...(card.actions ?? []), ...(card.layout ?? []).flatMap((block) => (block.type === "buttons" ? block.items : []))].some(({ id }) => id === action);
    for (let round = 0; !signal.aborted; round++) {
      for (const [to, bearer] of [[{ socketPath: socket }], [{ host: "127.0.0.1", port }, token]]) {
        const card = (await request(to, "GET", "/activities", { token: bearer })).body.activities.find(has);
        if (card) return request(to, "POST", "/_test/tap", { token: bearer, body: { activity: card.id, action } });
      }
      // The key is the sample's too, and may send sixty requests a minute.
      const card = round % 10 === 0 && (await this.#remoteCards()).find(has);
      if (card) return world.control("/tap", { to: "cloud", activity: card.id, action });
      await pause(100);
    }
  }

  /** Runs one program to its end, and returns its output and exit code. */
  async #spawn(path, args, { env, input, seconds = TIME.sh, stop, during }) {
    const child = spawn(path, args, { cwd: this.folder, env, stdio: ["pipe", "pipe", "pipe"], detached: true });
    let printed = "";
    for (const stream of [child.stdout, child.stderr]) stream.setEncoding("utf8").on("data", (text) => (printed += text));
    child.stdin.on("error", () => {}).end(input);
    const kill = (signal) => { try { process.kill(-child.pid, signal); } catch { /* it has ended */ } };
    const ended = new Promise((done, fail) => child.on("error", fail).on("close", (code, signal) => done(code ?? signal)));
    let isLate = false;
    const limit = setTimeout(() => { isLate = true; kill("SIGKILL"); }, seconds);
    if (stop) void (async () => { await during?.(); await pause(1500); kill("SIGINT"); await pause(1000); kill("SIGKILL"); })();
    const code = await ended;
    clearTimeout(limit);
    return { printed, code: isLate ? `no end after ${seconds / 1000} s` : code };
  }

  /** Signed and unsigned calls to a sample that listens for them. */
  async #call(port) {
    const url = `http://127.0.0.1:${port}/`, id = randomUUID(), at = Math.floor(Date.now() / 1000);
    const body = JSON.stringify({ type: "action", activity: "deploy", action: "allow", event_id: "evt_1", at: new Date().toISOString(), device: "studio" });
    const signature = createHmac("sha256", Buffer.from(this.callbackSecret.slice(6), "base64")).update(`${id}.${at}.${body}`).digest("base64");
    const post = async (signature) => (await fetch(url, { method: "POST", body, headers: { "Content-Type": "application/json", "webhook-id": id, "webhook-timestamp": String(at), "webhook-signature": `v1,${signature}` } })).status;
    for (let i = 0; i < 100; i++) {
      try { await fetch(url); break; } catch { await pause(50); }
    }
    this.answers = [await post(signature), await post(Buffer.alloc(32).toString("base64"))];
  }

  async #remoteCards() {
    if (!this.key) return [];
    return (await (await fetch(`${this.world.api}/activities`, { headers: { Authorization: `Bearer ${this.key}` } })).json()).activities ?? [];
  }

  /** The cards that are on the Mac now, through whichever door they came: the app, the key or the webhook. */
  async cards() {
    const { body } = await request({ socketPath: this.socket }, "GET", "/activities?scope=all");
    return [...body.activities, ...(await this.#remoteCards()), ...this.mac.live.values()];
  }

  /** Why a sample is wrong, or nothing. `next` is the sample after it, which may be what this one prints. */
  async run({ language, options, code }, next) {
    const isRemote = "remote" in options, { world } = this;
    await this.#getKey(code, isRemote);
    const env = this.#environment(isRemote);
    const id = ++this.#count;
    // The Swift library finds the app by its usual port only, not by its socket.
    const real = language !== "swift" ? this.#real(code, isRemote) : code.replace(`import ${product}Client`, `import Foundation\n$&`)
      .replaceAll(`${product}()`, `${product}(baseURL: URL(string: "http://127.0.0.1:${this.port}")!)`);
    const script = (end) => join(this.folder, `sample-${id}.${end}`);
    const save = (path, text) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text); return path; };
    if (options.file !== undefined) save(join(this.folder, options.file), `${real}\n`);
    if (language === "json") return this.#json(JSON.parse(real), options);
    if (options.file !== undefined) return;

    const state = join(this.folder, ".state"), extra = { stop: "stop" in options };
    let runs;
    if (language === "sh") {
      if (real.includes("in.mov") && !existsSync(join(this.folder, "in.mov"))) execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "testsrc=duration=3:size=640x360:rate=30", join(this.folder, "in.mov")]);
      const before = `[ -f '${state}' ] && . '${state}'\n${options.in ? `cd '${join(this.folder, options.in)}'\n` : ""}export PATH='${env.PATH}'\nzshexit() { { echo "cd \${(q)PWD}"; export -p | grep -v "PATH=" } > '${state}' }\n`;
      runs = [["/bin/zsh", ["-f", "-e", "-o", "pipefail", save(script("sh"), `${before}${real}\n`)], env]];
    } else if (language === "js") runs = [[process.execPath, [save(script("mjs"), real)], env]];
    else if (language === "python") runs = [["python3", [save(script("py"), real)], env]];
    else if (language === "yaml") {
      // The command that the workflow finds in its repository, and what GitHub puts in for a job that went well.
      if (real.includes(`tools/${name}`) && !existsSync(join(this.folder, "tools"))) cpSync(join(world.root, "remote"), join(this.folder, "tools"), { recursive: true });
      runs = workflowSteps(real.replace(/\$\{\{ job\.status == 'success' && '(\w+)'[^}]*\}\}/g, "$1")).map((step) => ["/bin/bash", ["-e", "-o", "pipefail", save(script("sh"), step)], { ...env, GITHUB_REF_NAME: "main" }]);
    }
    else if (language === "cron") {
      // What cron gives a job: next to nothing.
      const own = { HOME: env.HOME, SHELL: "/bin/sh", PATH: "/usr/bin:/bin", [`${variable}SOCKET`]: this.socket, [`${variable}NO_LAUNCH`]: "1" };
      runs = [];
      for (const line of real.split("\n").filter((line) => line && !line.startsWith("#"))) {
        const [, key, value] = /^([A-Z_]+)=(.*)$/.exec(line) ?? [];
        if (key) own[key] = value;
        else runs.push(["/bin/sh", ["-c", line.split(/\s+/).slice(5).join(" ")], { ...own }]);
      }
    } else return `nobody knows how to run ${language || "a block without a language"}; say skip="why", or make it text after what prints it`;
    if (!runs.length) return "there is nothing in it to run";
    if (options.terminal) runs = runs.map(([path, args, own]) => ["python3", ["-c", TERMINAL, options.terminal, path, ...args], own]);

    let port;
    if (options.callback) {
      port = await freePort();
      for (const [, args] of runs) if (existsSync(args.at(-1))) writeFileSync(args.at(-1), readFileSync(args.at(-1), "utf8").replaceAll(options.callback, String(port)));
      Object.assign(extra, { stop: true, during: () => this.#call(port) });
    }
    const finished = new AbortController(), taps = options.tap ? this.#tap(options.tap, finished.signal) : undefined;
    let printed = "", code_ = 0;
    for (const [path, args, own] of runs) {
      const result = await this.#spawn(path, args, { env: own, ...extra, ...(/\bswift (run|build)\b/.test(real) && { seconds: TIME.swift }) });
      printed += result.printed;
      if ((code_ = result.code)) break;
    }
    finished.abort();
    const tapped = await taps;
    if (options.tap && tapped?.status !== undefined && tapped.status !== 200) return `the tap was refused: ${JSON.stringify(tapped.body)}`;
    this.printed = printed;
    if (options.callback) {
      const [signed, unsigned] = this.answers ?? [];
      return signed >= 200 && signed < 300 && unsigned >= 400 ? undefined : `answered ${signed} to a signed call and ${unsigned} to an unsigned one\n${printed}`;
    }
    const wanted = options.exit ?? (extra.stop ? "any" : "0");
    if (wanted !== "any" && String(code_) !== wanted) return `ended with ${code_}, not ${wanted}\n${printed}`;
    if (next?.language === "text" && !("skip" in next.options) && !fits(next.code, printed)) return `prints something else than the page says:\n${printed}`;
  }

  /** The checker's verdict and, for a card, the app's own. */
  async #json(value, { kind, from = "token", part, warns }) {
    if (kind === undefined) return 'say kind="…", or kind="none" when no schema describes it';
    if (kind === "none") return;
    // A part of a file is looked at in the last whole one of the page.
    if (part !== undefined) value = { ...this.#whole[kind], ...value };
    else this.#whole[kind] = value;
    const { errors, warnings, hints } = check(kind, value, { source: from });
    if (warns !== undefined && !warnings.length) return "there is no warning";
    const found = [...errors, ...(warns === undefined ? warnings : []), ...hints].map(({ path, message }) => `${path} ${message}`);
    if (!found.length && (kind === "activity" || kind === "blocks")) {
      if (kind === "blocks") value = { title: "Blocks", layout: value };
      // Something has to listen before a card may have buttons.
      const to = { socketPath: this.socket };
      const stream = await new Promise((done) => { const stream = http.get({ ...to, path: "/api/events", agent: false }, (response) => response.once("data", () => done(stream))); });
      const answer = await request(to, "POST", "/activities?strict=1", { body: value });
      if (answer.status !== 200) found.push(`the app says ${JSON.stringify(answer.body)}`);
      stream.on("error", () => {}).destroy();
    }
    return found.join("\n") || undefined;
  }

  /** The plugins that the page's files make up: a script runs once, and the others with their fixtures. A page may leave out what is expected of one. */
  async plugins() {
    const found = [], tool = setting("PLUGIN_TOOL");
    for (const entry of readdirSync(this.folder, { recursive: true })) {
      if (/(^|\/)(home|kit)\//.test(entry) || !(basename(entry) === "manifest.json" || entry.endsWith(".recipe.json"))) continue;
      const folder = dirname(join(this.folder, entry));
      const isScript = JSON.parse(readFileSync(join(this.folder, entry), "utf8")).type === "script";
      if (isScript ? !tool : !existsSync(join(folder, "fixtures"))) continue;
      const fixtures = isScript ? [] : readdirSync(join(folder, "fixtures"));
      const isBare = fixtures.some((file) => !fixtures.includes(file.replace(/(\.expected)?\.json$/, ".expected.json"))), verb = isScript ? "script" : !isBare ? "test" : tool ? "record" : "dev";
      let printed, code, simulated = [];
      for (const more of verb === "dev" ? fixtures.filter((file) => !file.endsWith(".expected.json")).map((file) => ["--simulate", join(folder, "fixtures", file), "--once", "--json"]) : [[]]) {
        ({ printed, code } = await this.#spawn(tool ?? join(this.world.root, "bin", name), [verb, folder, ...more], { env: this.#environment() }));
        if (code !== 0) break;
        if (verb === "dev") simulated.push(...JSON.parse(printed).steps);
      }
      const steps = verb === "dev" ? simulated : isScript && code === 0 ? [JSON.parse(printed)] : verb === "record" && code === 0
        ? readdirSync(join(folder, "fixtures")).filter((file) => file.endsWith(".expected.json")).flatMap((file) => JSON.parse(readFileSync(join(folder, "fixtures", file), "utf8")).steps) : [];
      const wrong = steps.filter(({ outcome = "ok", problem, problems = [], log = [] }) => outcome !== "ok" || problem || problems.length || log.some(([level]) => level === "error" || (isScript && level === "warn")));
      found.push({ entry, error: code === 0 && !wrong.length ? undefined : `it fails:\n${code ? printed : JSON.stringify(wrong, null, 2)}` });
    }
    return found;
  }

  close() {
    this.mac.disconnect();
    this.app.kill();
  }
}
