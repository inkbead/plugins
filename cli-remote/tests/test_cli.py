"""
The remote command line beside the app's own: the same arguments, against the cloud and against the app in test mode, must print
the same and end with the same code. `python3 -m unittest discover tests`, in this folder.

It needs node, and what clients/js/test/world.js needs. INKBEAD_CLI names the app's command line; default <repository>/.build/debug/inkbead.
"""

import contextlib
import importlib.machinery
import importlib.util
import json
import os
import pty
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
KIT = HERE.parents[1]
REMOTE = [sys.executable, str(HERE.parent / "inkbead")]
LOCAL = [os.environ.get("INKBEAD_CLI") or str(KIT.parent / ".build/debug/inkbead")]

sys.dont_write_bytecode = True
loader = importlib.machinery.SourceFileLoader("remote", REMOTE[1])
remote = importlib.util.module_from_spec(importlib.util.spec_from_loader("remote", loader))
loader.exec_module(remote)


class ParserTest(unittest.TestCase):
    """The recorded samples of the app's command line, in its CLITests.swift."""

    def updates(self, form, *lines, **named):
        parser = remote.Parser(form, **named)
        return [update for update in map(parser.feed, lines) if update != remote.NOTHING]

    def test_ffmpeg(self):
        found = self.updates(
            "ffmpeg", "  Duration: 00:01:40.00, start: 0.000000, bitrate: 1205 kb/s",
            "frame=  600 fps=120 q=28.0 size=    2048kB time=00:00:25.00 bitrate= 671.1kbits/s speed=4.98x", "out_time_us=50000000", "progress=end",
        )
        self.assertEqual([fields["progress"] for fields, _ in found], [0.25, 0.5, 1])
        self.assertEqual(found[0][0]["subtitle"], "4.98x")
        self.assertEqual(self.updates("ffmpeg", "Conversion failed!"), [remote.FAILED])

    def test_yt_dlp(self):
        found = self.updates("yt-dlp", "[download]  42.3% of   10.00MiB at    2.50MiB/s ETA 00:03", "[youtube] abc: Downloading webpage")
        self.assertEqual(found, [({"progress": 0.423, "value": "42.3%", "subtitle": "2.50MiB/s · ETA 00:03"}, False)])
        self.assertEqual(self.updates("yt-dlp", "ERROR: unable to download"), [remote.FAILED])

    def test_rsync(self):
        found = self.updates("rsync", "      1,234,567  45%   12.34MB/s    0:00:10 (xfr#3, to-chk=7/10)")
        self.assertEqual(found, [({"progress": 0.45, "value": "45%", "subtitle": "12.34MB/s"}, False)])
        self.assertEqual(self.updates("rsync", "rsync error: some files could not be transferred"), [remote.FAILED])

    def test_curl(self):
        self.assertEqual(self.updates("curl", "######################                                    37.5%")[0][0]["progress"], 0.375)
        self.assertEqual(self.updates("curl", " 42  100M   42 42.0M    0     0  10.2M      0  0:00:09  0:00:04  0:00:05 10.2M")[0][0]["progress"], 0.42)
        self.assertEqual(self.updates("curl", "curl: (6) Could not resolve host"), [remote.FAILED])

    def test_docker(self):
        found = self.updates("docker", "#7 [build 3/8] RUN swift build -c release", "#7 0.512 Compiling")
        self.assertEqual(found, [({"steps": {"current": 3, "total": 8}, "subtitle": "RUN swift build -c release"}, False)])

    def test_percent_fraction_and_ndjson(self):
        self.assertEqual(self.updates("percent", "step 1 10% then 55 %")[0][0]["progress"], 0.55)
        self.assertEqual(self.updates("fraction", "copied 3 / 12 files")[0][0]["progress"], 0.25)
        self.assertEqual(self.updates("fraction", "7 files", total=28)[0][0]["progress"], 0.25)
        self.assertEqual(self.updates("ndjson", '{"progress":0.5,"value":"half"}', "not json"), [({"progress": 0.5, "value": "half"}, False)])
        self.assertEqual(self.updates("percent", "45.67%")[0][0]["value"], "45.7%")
        self.assertEqual(self.updates("percent", "250%")[0][0], {"progress": 1, "value": "100%"})

    def test_auto(self):
        for expected, line in {
            "yt-dlp": "[download]  10.0% of 5MiB at 1MiB/s ETA 00:04", "docker": "#5 [2/7] RUN make", "ndjson": '{"progress":0.1}',
            "rsync": "  1,234  45%  1.2MB/s  0:00:01 (xfr#3, to-chk=7/10)", "curl": "  % Total    % Received % Xferd", "ffmpeg": "  Duration: 00:00:10.00, start: 0",
        }.items():
            parser = remote.Parser()
            parser.feed("hello")
            parser.feed(line)
            self.assertEqual(parser.form, expected)
        parser = remote.Parser()
        for _ in range(20):
            parser.feed("plain line")
        self.assertEqual(parser.form, "percent")

    def test_lines(self):
        read, write = os.pipe()
        os.write(write, b"one\ntwo\r 50%\r \x1b[32m60%\x1b[0m\r\n\ntail")
        os.close(write)
        lines = []
        remote.relay(read, None, lines.append)
        os.close(read)
        self.assertEqual(lines, ["one", "two", " 50%", " 60%", "tail"])


class CoreTest(unittest.TestCase):
    def test_the_cloud_part_is_the_librarys(self):
        core = re.split(r"\n# -{100,}\n", (KIT / "clients/python/inkbead/_core.py").read_text())[1]
        self.assertIn(core.strip(), Path(REMOTE[1]).read_text(), "copy it from clients/python/inkbead/_core.py")
        brand = (KIT / "clients/python/inkbead/_brand.py").read_text()
        for name in ("SLUG", "KEY_PREFIX", "ENV_PREFIX", "CLOUD_URL", "VERSION"):
            self.assertRegex(brand, rf'(?m)^{name} = "{re.escape(getattr(remote, name))}"')


class CommandTest(unittest.TestCase):
    maxDiff = None

    @classmethod
    def setUpClass(cls):
        # A shell's background job starts with Ctrl-C ignored, and would hand that on to everything it starts.
        signal.signal(signal.SIGINT, signal.default_int_handler)
        cls.helper = subprocess.Popen(["node", str(KIT / "clients/js/test/world.js")], stdin=subprocess.PIPE, stdout=subprocess.PIPE)
        cls.addClassCleanup(cls.stop)
        line = cls.helper.stdout.readline()
        if not line:
            raise RuntimeError("the test world did not start")
        cls.world = json.loads(line)
        # Nothing here may find the app of whoever runs this.
        cls.home = tempfile.mkdtemp()
        cls.addClassCleanup(shutil.rmtree, cls.home)

    @classmethod
    def stop(cls):
        cls.helper.stdin.close()
        cls.helper.wait()
        cls.helper.stdout.close()

    def setUp(self):
        self.new_key()
        for card in json.loads(self.call(LOCAL, "list", "--json").stdout)["activities"]:
            self.call(LOCAL, "end", card["id"], "--state", "none")

    def new_key(self):
        """One key may send sixty requests a minute."""
        self.key = self.control("/key")[1]["key"]

    def control(self, path, **body):
        request = urllib.request.Request(self.world["control"] + path, json.dumps(body).encode(), method="POST")
        with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(request) as response:
            return response.status, json.load(response)

    def environment(self, **changes):
        given = {
            **os.environ, "HOME": self.home, "INKBEAD_SOCKET": self.world["socket"], "INKBEAD_NO_LAUNCH": "1", "INKBEAD_API_KEY": self.key,
            "INKBEAD_API_URL": self.world["cloud"], "PYTHONDONTWRITEBYTECODE": "1", "PYTHONWARNINGS": "error", **changes,
        }
        return {name: value for name, value in given.items() if value is not None}

    def call(self, program, *arguments, stdin=b"", **changes):
        return subprocess.run([*program, *arguments], input=stdin, capture_output=True, env=self.environment(**changes), timeout=60)

    def start(self, program, *arguments, **named):
        return subprocess.Popen([*program, *arguments], stdout=subprocess.PIPE, stderr=subprocess.PIPE, env=self.environment(), **named)

    def card(self, program):
        """The latest one, without what differs by nature: an id made at random, times, the sender, and a question's own `ttl`."""
        card = max(self.raw(program), key=lambda card: card["updated_at"], default={"id": ""})
        for field in ("created_at", "updated_at", "source", "device", "timer", *(["ttl"] if card.get("template") == "approval" else [])):
            card.pop(field, None)
        if card["id"].startswith(("run-", "ask-")):
            card["id"] = re.sub(r"[0-9a-f]{4,8}$", "…", card["id"])
        if card.get("state") in ("done", "failed") and card["id"].startswith("run-"):
            self.assertRegex(card.pop("subtitle"), r"^\d+\.\d s$")
        return card

    def printed(self, done):
        """Standard output and error without ids made at random, times and the sender."""
        out, err = done.stdout.decode(), done.stderr.decode()
        with contextlib.suppress(ValueError):  # the order of the fields says nothing
            out = json.dumps(json.loads(out), sort_keys=True, ensure_ascii=False, separators=(",", ":"))
        out = re.sub(r"\d{4}-\d\d-\d\dT[\d:.]+Z", "<time>", out)
        out = re.sub(r"\n--remote goes through the cloud .*\n--device names one of them\.\n", "", out)  # this one has no other way
        out = re.sub(r'"source":\{[^}]*\}', '"source":…', re.sub(r',"results":\[.*?\]|,"device":"[^"]*"', "", out))
        if out.startswith("ID "):  # which second it was made in is chance
            out = re.sub(r"(?m) \ds$", " 0s", re.sub(r"\S*…\S*|\bcli\b", "<source>", out))
        out = re.sub(r" +", " ", re.sub(r"\b((?:run|ask)-(?:[a-z0-9-]+-)?)[0-9a-f]{4,8}\b", r"\1…", out))
        out = re.sub(r"\n\n--remote goes .*", "", out)  # in the app's help; here there is no other way
        # The words of an answered error are the server's own; what the command line adds is the code.
        return out, re.sub(r"(?m)^inkbead: (?!usage|warning).* \((\w+)\)$", r"inkbead: … (\1)", err)

    def assertSame(self, *arguments, stdin=b"", card=True):
        local, far = self.call(LOCAL, *arguments, stdin=stdin), self.call(REMOTE, *arguments, stdin=stdin)
        self.assertEqual((far.returncode, *self.printed(far)), (local.returncode, *self.printed(local)), arguments)
        if card:
            self.assertEqual(self.card(REMOTE), self.card(LOCAL), arguments)
        return far

    def test_writes(self):
        for i, arguments in enumerate([
            ["push", "Export", "-p", "64%", "-s", "Final cut"], ["update", "Export", "-v", "3 of 4", "--detail", "a/b.mov"], ["update", "export", "-p", "0.125", "--json"],
            ["end", "Export"], ["end", "export", "--state", "none"], ["end", "nothing"], ["update", "nothing", "-v", "1"], ["push", "日本"],
            ["push", "Match", "--score", "2-1@67'", "--group", "sport", "--json"], ["push", "Match", "--score", "Ad-40", "--icon", "tennis.racket", "--tint", "mint"],
            ["push", "Build", "--steps", "2/5:Lint,Test,Pack,Sign,Ship", "--priority", "high", "--ttl", "600"], ["push", "Build", "--steps=2/5", "--sensitive"], ["push", "Ship?", "-t", "approval"], ["push", "Ship?", "-t", "approval", "--public"], ["update", "ship", "--sensitive", "--json"],
            ["push", "CPU", "--history", "1, 2,3.5", "-t", "counter", "--id", "cpu-load", "--url", "https://example.com/cpu"], ["push", "CPU", "-t", "nope"],
            ["push", "CPU", "--tint", "nope"], ["push", "CPU", "--tint", "nope", "--strict"], ["push", "CPU", "-p", "150%"], ["push", "CPU", "--state", "done", "--status", "Idle"],
            ["push", "x" * 41], ["push", "Cold", "--", "-5"], ["push", "--", "-5 degrees"], ["-q", "push", "Quiet"], ["push", "Quiet", "--json", "-q"],
            ["push", "Board", "--layout", '[{"type":"stat","label":"Subs","value":"48K"},{"type":"divider"}]'], ["push", "End", "--state", "failed"],
        ]):
            if i % 10 == 9:
                self.setUp()
            self.assertSame(*arguments)

    def test_times(self):
        for arguments in (["push", "Tea", "--timer", "1h30m"], ["push", "Tea", "--until", "2030-01-02T03:04:05.123456+01:00"], ["push", "Tea", "--until", "2030-01-02T03:04:05Z"]):
            self.assertSame(*arguments, "--json")
            local, far = (json.loads(self.call(program, "list", "--json").stdout)["activities"][0]["timer"]["ends_at"] for program in (LOCAL, REMOTE))
            self.assertLess(abs((remote.moment(local) - remote.moment(far)).total_seconds()), 5 if "--timer" in arguments else 0.001)

    def test_json_from_a_file_or_stdin(self):
        file = Path(self.home, "card.json")
        file.write_text('{"title":"From a file","progress":0.5,"value":"half"}')
        self.assertSame("push", "--body", f"@{file}")
        self.assertSame("push", "--body", "-", "--id", "typed", "-p", "0.1", stdin=b'{"title":"From stdin","subtitle":"\xe2\x9c\x93"}')
        file.write_text('[{"type":"text","text":"One line"}]')
        self.assertSame("push", "Laid out", "--layout", f"@{file}")

    def test_mistakes(self):
        for line in (
            "push|push a b|push a --title b|push -h|push x --nope|push x --nope=1|push x -p|push x -p half|push x --ttl 1.5|push x --ttl soon|push x --history a,b|push x --history|push x --steps 2|"
            "push x --steps 2/a|push x --timer soon|push x --timer 5x|push x --until tomorrow|push x --until 2030-01-02|push x --score 2|push x --action ok|push x --action =OK|"
            "push x --action a=A --action b=B --action c=C|push x --body [1]|push x --body {|push x --body @/nope|push x --layout {}|push x --layout nope|push x --sensitive=1|push x --public=1|"
            "update|update x y|update ???|push x -p inf|push x -p 1e300|push x --history 1e999|push x --steps=|push x --score=|run --id ??? -- x|pipe x --id ???|ask q --id ???|events --activity ???|end|end ???|end x --state gone|run|run --tail 9 -- x|run --tail x -- x|run --parse x -- x|run --after x -- x|run --title|"
            "pipe|pipe x --format x|pipe x --total 0|pipe x --total x|pipe x --regex (|pipe x --regex (\\d+)|pipe x --regex (?<cur>\\d+)|wait|wait ???|wait x --timeout x|ask|"
            "ask q --action a|ask q --ok nope|ask q --action a=A --ok b|ask q --timeout x|list x|list --nope|events x|events --type tap|nope|-x|--nope push x|help nope nope"
        ).split("|"):
            if line != "help nope nope":
                self.assertSame(*line.split(" "), card=False)

    def test_help_and_version(self):
        for arguments in (["version"], ["--version"], ["-v"], ["version", "x"]):
            # An app that is not in its bundle yet has no number.
            self.assertRegex(self.call(LOCAL, *arguments).stdout, rb"^inkbead \S+\n$")
            self.assertEqual(self.call(REMOTE, *arguments).stdout.decode(), f"inkbead {remote.VERSION}\n")
        for arguments in (["help", "nope"], ["push", "x", "--help"], *(["help", name] for name in remote.COMMANDS)):
            self.assertSame(*arguments, card=False)
        for arguments in ([], ["help"], ["--help"], ["-h"], ["help", "--json"]):
            local, far = (self.call(program, *arguments) for program in (LOCAL, REMOTE))
            self.assertEqual((local.returncode, far.returncode), (0, 0))
            commands = [line for line in local.stdout.decode().splitlines() if re.match("  [a-z]", line) and line.split()[0] not in remote.APP_ONLY]
            self.assertEqual([line.split() for line in far.stdout.decode().splitlines() if line.startswith("  ")], [line.split() for line in commands])

    def test_list(self):
        self.assertSame("list")
        for arguments in (["push", "Export", "-p", "64%"], ["push", "Backup", "--state", "done"], ["push", "Räksmörgås"]):
            self.assertSame(*arguments, card=False)
        self.assertIn("export <source> running 64% Export 0s", self.printed(self.assertSame("list"))[0])
        self.assertSame("list", "--all")
        self.assertEqual([remote.columns(text) for text in ("abc", "日本", "👩‍👩‍👧", "❤️", "e\u0301", "🇩🇪")], [3, 4, 2, 2, 1, 2])

    def test_ask_and_wait(self):
        """Every way a question can end, on both sides."""
        ok, no = ["--action", "no=No", "--action", "yes=Yes"], ["--ok", "no"]
        for more, action, expected in (([], "allow", 0), ([], "deny", 10), (ok, "yes", 0), (ok, "no", 10), ([*ok, *no], "no", 0), (["--json", "--title", "Ship"], "allow", 0), (["--public"], "allow", 0)):
            answers = []
            for program, target in ((LOCAL, "socket"), (REMOTE, "cloud")):
                asking = self.start(program, "ask", "To production?", "--detail", "git push", *more)
                id = self.until(lambda: next((card["id"] for card in self.raw(program) if card["id"].startswith("ask-") and card["state"] == "needs_action"), None))
                shown = self.card(program)
                self.assertEqual(shown["sensitive"], "--public" not in more)
                self.control("/tap", to=target, activity=id, action=action)
                out, err = asking.communicate(timeout=20)
                self.assertEqual((asking.returncode, err), (expected, b""))
                answers.append((re.sub(r"evt_\w+|ask-[0-9a-f]{8}", "…", self.printed(subprocess.CompletedProcess([], 0, out, b""))[0]), shown))
                self.assertEqual([card["state"] for card in self.raw(program) if card["id"] == id], ["done"])
                for card in self.raw(program):
                    self.call(program, "end", card["id"], "--state", "none")
            self.assertEqual(*answers)
        self.new_key()
        self.assertSame("ask", "Nobody?", "--timeout", "0.3")
        self.assertEqual(self.call(REMOTE, "ask", "Nobody?", "--timeout", "2").returncode, 124)

    def raw(self, program):
        return json.loads(self.call(program, "list", "--json").stdout)["activities"]

    def until(self, look):
        for _ in range(100):
            found = look()
            if found:
                return found
            time.sleep(0.2)
        self.fail("it never came")

    def test_wait(self):
        self.assertSame("wait", "nothing")
        self.assertSame("push", "Finished", "--state", "done", card=False)
        self.assertSame("wait", "finished")
        for program, target in ((LOCAL, "socket"), (REMOTE, "cloud")):
            listening = self.start(program, "events", "--type", "action", "--activity", "release")
            time.sleep(1)
            self.assertEqual(self.call(program, "push", "Release", "--state", "needs_action", "--action", "no=No", "--action", "ok=OK").returncode, 0)
            self.assertEqual(self.call(program, "wait", "release", "--timeout", "0.2").returncode, 124)
            waiting = self.start(program, "wait", "release", "--ok", "no")
            time.sleep(1)
            self.control("/tap", to=target, activity="release", action="no")
            self.assertEqual((waiting.communicate(timeout=20), waiting.returncode), ((b"no\n", b""), 0))
            event = json.loads(listening.stdout.readline())
            self.assertEqual((event["type"], event["activity"], event["action"]), ("action", "release", "no"))
            listening.send_signal(signal.SIGINT)
            self.assertEqual((listening.communicate(timeout=20)[1], listening.returncode), (b"", -signal.SIGINT))

    def test_run(self):
        shell = "echo out; echo err >&2; "
        for arguments, code in (
            (["run", "--", "true"], 0), (["run", "echo", "hi", "--json"], 0), (["run", "--no-output", "--", "sh", "-c", shell + "exit 3"], 3), (["run", "--", "nosuchcommand"], 127),
            (["run", "--", "/etc/hosts"], 126), (["run", "--title", "Night", "--id", "Night job", "--", "sh", "-c", "exit 0"], 0), (["run", "--no-output", "--", "sh", "-c", "kill -9 $$"], 137),
            (["run", "--tail", "2", "--alert-on-fail", "--", "sh", "-c", "seq 9; exit 1"], 1), (["run", "--after", "5", "--", "true"], 0), (["run", "--public", "--", "true"], 0),
            (["run", "--after", "5", "--no-output", "--", "false"], 1), (["run", "--parse", "percent", "--no-output", "--", "sh", "-c", "echo 40%; echo 55%"], 0),
        ):
            self.assertEqual(self.assertSame(*arguments).returncode, code)
        self.assertEqual(self.assertSame("run", "--no-output", "--", "cat", stdin=b"passed on").stdout, b"passed on")

    def test_run_changes_nothing_about_the_command(self):
        """Its output arrives whole and where it should, and what it leaves running does not hold us up."""
        slow = subprocess.run(
            ["sh", "-c", '"$@" | (sleep 2; wc -l)', "sh", *REMOTE, "run", "--parse", "percent", "--", "seq", "1", "20000"],
            capture_output=True, env=self.environment(), timeout=30,
        )
        self.assertEqual(slow.stdout.split(), [b"20000"])
        started = time.monotonic()
        left = self.call(REMOTE, "run", "--tail", "1", "--", "sh", "-c", "sleep 20 & echo started")
        self.assertEqual((left.returncode, left.stdout), (0, b"started\n"))
        self.assertLess(time.monotonic() - started, 10)
        log = Path(self.home, "log")
        pid, terminal = pty.fork()
        if pid == 0:
            os.dup2(os.open(log, os.O_CREAT | os.O_WRONLY), 2)
            os.execvpe(REMOTE[0], [*REMOTE, "run", "--parse", "percent", "--", "sh", "-c", "echo out; echo err >&2"], self.environment())
        shown = b""
        with contextlib.suppress(OSError):
            while b"\n" not in shown:
                shown += os.read(terminal, 1024)
        os.waitpid(pid, 0)
        os.close(terminal)
        self.assertEqual((shown.split(), log.read_bytes()), ([b"out"], b"err\n"))

    def test_run_shows_progress_and_keeps_output_here(self):
        running = self.start(REMOTE, "run", "--parse", "auto", "--id", "work", "--", "sh", "-c", 'echo "[download] 42.0% of 5MiB"; echo secret; sleep 4; exit 2')
        self.assertEqual(self.until(lambda: [card["value"] for card in self.raw(REMOTE) if card.get("value")]), ["42%"])
        out, err = running.communicate(timeout=20)
        self.assertEqual((running.returncode, out, err), (2, b"[download] 42.0% of 5MiB\nsecret\n", b""))
        card = self.raw(REMOTE)[0]
        self.assertEqual((card["state"], card["status"]), ("failed", "Exit 2"))
        self.assertNotIn("secret", json.dumps(card))

    def test_run_on_a_terminal(self):
        """The command sees a terminal of the same size, and Ctrl-C ends it."""
        for program in (LOCAL, REMOTE):
            script = "test -t 1 && stty size </dev/tty; sleep 30"
            pid, terminal = pty.fork()
            if pid == 0:
                os.execvpe(program[0], [*program, "run", "--parse", "percent", "--id", "typed", "--", "sh", "-c", script], self.environment())
            shown = b""
            while b"\n" not in shown:
                shown += os.read(terminal, 1024)
            time.sleep(1)
            os.write(terminal, b"\x03")
            with contextlib.suppress(OSError):
                while os.read(terminal, 1024):  # it cannot end before its last words are read
                    pass
            self.assertEqual((shown.split(), os.waitstatus_to_exitcode(os.waitpid(pid, 0)[1])), ([b"0", b"0"], -signal.SIGINT))
            os.close(terminal)
        card = self.raw(REMOTE)[0]
        self.assertEqual((card["state"], card["status"]), ("failed", "Cancelled"))

    def test_a_typed_card_opens_the_island(self):
        """Typed at a terminal it is `high`, unless it says something else. Through a pipe nothing changes."""
        for program in (LOCAL, REMOTE):
            for words, priority in ((["Tea"], "high"), (["Tea", "--priority", "low"], "low"), (["--body", '{"title":"Tea","priority":"normal"}'], "normal")):
                pid, terminal = pty.fork()
                if pid == 0:
                    os.execvpe(program[0], [*program, "push", *words], self.environment())
                shown = b""
                with contextlib.suppress(OSError):
                    while b"\n" not in shown:
                        shown += os.read(terminal, 1024)
                self.assertEqual((shown, os.waitstatus_to_exitcode(os.waitpid(pid, 0)[1])), (b"tea\r\n", 0))
                os.close(terminal)
                self.assertEqual(self.raw(program)[0]["priority"], priority, words)
            self.call(program, "push", "Tea")
            self.assertEqual(self.raw(program)[0]["priority"], "normal")

    def test_pipe(self):
        lines = b"1 of 4\n[download]  10.0% of 5MiB at 1MiB/s ETA 00:04\r[download]  42.3% of 5MiB at 2MiB/s ETA 00:03\nno newline"
        self.assertEqual(self.assertSame("pipe", "Fetch", stdin=lines).stdout, lines)
        done = self.raw(REMOTE)[0]
        self.assertEqual((done["state"], done["progress"], done.get("value")), ("done", 1, None))
        self.assertSame("pipe", "Fetch", "-q", stdin=lines)
        self.assertSame("pipe", "Fetch", "--format", "yt-dlp", stdin=b"ERROR: gone\n")
        self.assertSame("pipe", "Count", "--format", "fraction", "--total", "28", "--id", "Counting", stdin=b"7 files\n")
        self.assertSame("pipe", "Mine", "--regex", r"(?<cur>\d+) of (?<total>\d+) \(eta (?<value>\w+)\)", stdin=b"built 3 of 4 (eta 2s)\n")
        self.assertSame("pipe", "Patch", "--format", "ndjson", stdin=b'{"progress":0.5,"value":"half"}\n{"subtitle":"nearly"}\n')
        self.assertEqual(self.call(REMOTE, "pipe", "日本", stdin=b"50%\n").stderr, b"")
        self.assertRegex(self.raw(REMOTE)[0]["id"], "^pipe-[0-9a-f]{4}$")
        # One line that the card cannot show does not leave it at Running.
        self.new_key()
        self.assertSame("pipe", "Odd", "--format", "ndjson", stdin=b'{"progress":7}\n')
        self.assertEqual(self.raw(REMOTE)[0]["state"], "done")

    def test_output_that_cannot_be_written(self):
        """A full disk does not pass for success, a reader that has seen enough is no failure, and `>&-` is no crash."""
        for words, code, said in (
            ("list --json >&-", 0, b""), ("run --tail 1 -- echo hi >&-", 0, b""), ("push Full", 1, b"inkbead: the output could not be written: No space left on device\n"),
            ("run --tail 1 -- echo hi", 1, b"inkbead: not all of the output could be written: No space left on device\n"),
        ):
            full = ("import runpy, os, sys\nwrite = os.write\ndef full(to, data):\n if to == 1: raise OSError(28, 'No space left on device')\n return write(to, data)\n"
                    f"os.write = full\nsys.argv[0] = {REMOTE[1]!r}\nrunpy.run_path(sys.argv[0], run_name='__main__')") if code else ""
            command = [sys.executable, "-c", full] if full else REMOTE
            done = subprocess.run(["sh", "-c", f'"$@" {words}', "sh", *command], capture_output=True, env=self.environment(), timeout=30)
            self.assertEqual((done.returncode, done.stderr), (code, said), words)
        enough = subprocess.run(["sh", "-c", '(echo 50%; sleep 1; echo 60%) | "$@" pipe Enough | true', "sh", *REMOTE], capture_output=True, env=self.environment(), timeout=30)
        self.assertEqual((enough.stderr, self.raw(REMOTE)[0]["state"]), (b"", "done"))

    def test_nothing_stops_the_work(self):
        for changes, reason in (
            ({"INKBEAD_API_KEY": None}, "no key: set INKBEAD_API_KEY"), ({"INKBEAD_API_URL": self.world["stub"] + "/trial"}, ""), ({"INKBEAD_API_URL": "http://localhost:1"}, "cannot reach localhost"),
        ):
            for arguments in (["run", "--", "echo", "done"], ["pipe", "Work"]):
                done = self.call(REMOTE, *arguments, stdin=b"done\n", **changes)
                self.assertEqual((done.returncode, done.stdout), (0, b"done\n"))
                if reason:
                    self.assertRegex(done.stderr.decode(), f"^inkbead: {reason}.*; carrying on without the activity\n$")
                    self.assertEqual(self.call(REMOTE, "-q", *arguments, stdin=b"done\n", **changes).stderr, b"")

    def test_errors_of_the_cloud(self):
        for changes, code, reason in (
            ({"INKBEAD_API_KEY": None}, 4, "no key"), ({"INKBEAD_API_KEY": self.world["token"]}, 4, "not a cloud key"), ({"INKBEAD_API_KEY": "ink_live_" + "x" * 40}, 4, "unauthorised"),
            ({"INKBEAD_API_KEY": self.key + "\n"}, 4, r"not a cloud key: .* line breaks \(unauthorised\)$"),
            ({"INKBEAD_API_URL": "http://example.com"}, 4, "in the clear"), ({"INKBEAD_API_URL": "https://example.com:abc"}, 4, "is no address"),
            ({"INKBEAD_API_URL": "http://localhost:1"}, 3, r"cannot reach localhost: .*\(unreachable\)"),
            ({"INKBEAD_API_KEY": self.control("/key", scopes=["push"])[1]["key"]}, 4, r"\(\w+\)"),
        ):
            for command in ("list", "events"):
                done = self.call(REMOTE, command, **changes)
                self.assertEqual((done.returncode, done.stdout), (code, b""), done.stderr)
                self.assertRegex(done.stderr.decode(), rf"^inkbead: .*{reason}")
        for arguments in (["open"], ["token", "show"], ["--socket", "x", "list"], ["--device"]):
            self.assertEqual(self.call(REMOTE, *arguments).returncode, 2)
        self.assertEqual(self.call(REMOTE, "ask", "x", "--hook", "codex", "--nope").returncode, 0)

    def test_devices(self):
        self.key = self.world["both_key"]
        self.assertEqual(self.call(REMOTE, "push", "Everywhere", "--remote").stdout, b"everywhere\n")
        self.assertEqual(self.call(REMOTE, "push", "Here", "--device", self.world["macs"][0]).stdout, b"here\n")
        rows = [line.split() for line in self.call(REMOTE, "list").stdout.decode().splitlines()]
        self.assertEqual(rows[0], ["ID", "SOURCE", "STATE", "VALUE", "DEVICE", "TITLE", "AGE"])
        self.assertEqual([row[0] for row in rows[1:]].count("here"), 1)
        here = json.loads(self.call(REMOTE, "list", "--json", "--device=" + self.world["macs"][1]).stdout)["activities"]
        self.assertNotIn("here", [card["id"] for card in here])
        self.assertEqual(self.call(REMOTE, "end", "here", "--device", self.world["macs"][0]).returncode, 0)
        self.assertEqual(self.call(REMOTE, "push", "Nowhere", "--device", "attic").returncode, 4)

    def test_signals(self):
        for number in (signal.SIGINT, signal.SIGTERM):
            asking = self.start(REMOTE, "ask", "Still there?")
            self.until(lambda: self.raw(REMOTE))
            asking.send_signal(number)
            self.assertEqual((asking.communicate(timeout=20), asking.returncode), ((b"", b""), -number))
            self.assertEqual(self.raw(REMOTE), [])  # withdrawn
            piping = self.start(REMOTE, "pipe", "Upload", stdin=subprocess.PIPE)
            self.until(lambda: self.raw(REMOTE))
            piping.send_signal(number)
            self.assertEqual((piping.communicate(timeout=20), piping.returncode), ((b"", b""), -number))
            self.assertEqual([(card["state"], card["status"]) for card in self.raw(REMOTE)], [("failed", "Cancelled")])
            self.call(REMOTE, "end", "upload", "--state", "none")
            running = self.start(REMOTE, "run", "--id", "job", "--", "sleep", "30")
            self.until(lambda: self.raw(REMOTE))
            running.send_signal(number)
            self.assertEqual((running.communicate(timeout=20), running.returncode), ((b"", b""), 128 + number))
            self.assertEqual([(card["state"], card["status"]) for card in self.raw(REMOTE)], [("failed", "Cancelled")])
            self.call(REMOTE, "end", "job", "--state", "none")
        # A reader that goes away ends the tool that feeds us, too.
        done = subprocess.run(["sh", "-c", 'yes "50%" | "$@" pipe Endless | head -1', "sh", *REMOTE], capture_output=True, env=self.environment(), timeout=30)
        self.assertEqual((done.stdout, done.stderr), (b"50%\n", b""))


if __name__ == "__main__":
    unittest.main()
