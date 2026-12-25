"""
The library against the app in test mode and the local cloud (see clients/js/test/world.js), driven by the kit's conformance files.
`python3 -m unittest discover tests`, in the package's folder.
"""

import functools
import gc
import json
import os
import re
import shutil
import ssl
import subprocess
import sys
import tempfile
import threading
import time
import typing
import unittest
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import Future
from pathlib import Path
from unittest import mock

from inkbead import Inkbead, InkbeadError, InkbeadUnavailableError, __version__, verify_callback
from inkbead._core import Api, Inbox
from inkbead._types import ActivityInput, WidgetInput

HERE = Path(__file__).resolve().parent
KIT = HERE.parents[2]
VECTORS = json.loads((KIT / "conformance/vectors/activities.json").read_text())
CASES = [case for name in ("requests", "events") for case in json.loads((KIT / f"conformance/cases/{name}.json").read_text())["cases"]]
TARGETS = ("socket", "http", "cloud")


def setUpModule():
    global WORLD, helper, home
    helper = subprocess.Popen(["node", str(KIT / "clients/js/test/world.js")], stdin=subprocess.PIPE, stdout=subprocess.PIPE)
    line = helper.stdout.readline()
    if not line:
        raise RuntimeError("the test world did not start")
    WORLD = json.loads(line)
    # Nothing here may find the app of whoever runs this.
    home = tempfile.mkdtemp()
    os.environ.pop("INKBEAD_LOCAL_TOKEN", None)
    os.environ.update(HOME=home, INKBEAD_SOCKET=WORLD["socket"])


def tearDownModule():
    helper.stdin.close()
    helper.wait()
    helper.stdout.close()
    shutil.rmtree(home)


def control(path, **body):
    request = urllib.request.Request(WORLD["control"] + path, json.dumps(body).encode(), method="POST")
    try:
        with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(request) as response:
            return response.status, json.load(response)
    except urllib.error.HTTPError as error:
        with error:
            return error.code, json.load(error)


def connect(target, *scopes):
    """A client for one target with no activities yet, and its source. In the cloud that is a new key, and `scopes` are what it may do."""
    if target == "cloud":
        key = control("/key", **({"scopes": scopes} if scopes else {}))[1]
        return Inkbead(key["key"], base_url=WORLD["cloud"]), key["source"]
    inkbead = Inkbead() if target == "socket" else Inkbead(WORLD["token"], base_url=WORLD["http"])
    clear(inkbead)
    return inkbead, "cli" if target == "socket" else "token:default"


def clear(inkbead):
    for card in inkbead.list():
        inkbead.end(card["id"], state="none")


def approval(id):
    return {"id": id, "title": id, "state": "needs_action", "actions": [{"id": "no", "label": "No"}, {"id": "ok", "label": "OK"}]}


class ClientTest(unittest.TestCase):
    def assertSubset(self, actual, expected, source=None, at=""):
        if isinstance(expected, dict):
            for key, value in expected.items():
                self.assertSubset((actual or {}).get(key), value, source, f"{at}.{key}")
        elif isinstance(expected, list):
            self.assertEqual(len(actual), len(expected), at)
            for i, value in enumerate(expected):
                self.assertSubset(actual[i], value, source, f"{at}[{i}]")
        else:
            self.assertEqual(actual, source if expected == "{{source}}" else expected, at)

    def failure(self, work, *given, **named):
        with self.assertRaises(InkbeadError) as caught:
            work(*given, **named)
        return caught.exception

    def on_every_target(self):
        for target in TARGETS:
            with self.subTest(target):
                yield target

    def test_vectors(self):
        for target in self.on_every_target():
            # One of them has buttons and no way to hear a tap. In the cloud that is a key without the permission.
            inkbead, source = connect(target, "push")
            for vector in VECTORS["valid"]:
                written = inkbead.push(**vector["activity"])
                self.assertSubset(written, vector.get("expect", {}), source, vector["activity"]["title"])
                self.assertEqual([warning["code"] for warning in written["warnings"]], vector.get("warnings", []))
                inkbead.end(written["id"], state="none")
            for vector in VECTORS["invalid"]:
                error = self.failure(inkbead.push, **vector["activity"])
                self.assertEqual([error.status, error.field, error.code], [vector["status"], vector["field"], vector["code"]], vector["name"])

    def call(self, inkbead, target, method, path, body=None, headers=None, raw_body=None, auth=True):
        """A step of a case as a call of the library; None when the library has no words for it."""
        if path == "/_test/tap":

            def tap():
                status, answer = control("/tap", to=target, **body)
                if status >= 400:
                    raise InkbeadError("", status=status, details=answer["error"])

            return tap
        known = re.fullmatch(r"/activities(?:/([^?]+))?(?:\?(.*))?", path)
        if not known or raw_body is not None or not auth or "strict" in (known[2] or "") or set(headers or {}) - {"Inkbead-Hold"}:
            return None
        id, query = known[1], dict(urllib.parse.parse_qsl(known[2] or ""))
        return {
            "POST": lambda: inkbead.push(**body), "PATCH": lambda: inkbead.update(id, **body), "DELETE": lambda: inkbead.end(id, **query),
            "GET": lambda: inkbead.get(id) if id else {"activities": inkbead.list()},
        }.get(method)

    def test_cases_a_library_can_express(self):
        for target in self.on_every_target():
            played = 0
            for case in CASES:
                # A key that may hear taps always has a way for them, so the cloud refuses only the one that may not.
                inkbead, source = connect(target, *(["push"] if "no delivery route" in case["name"] else []))
                if not all(
                    "read" in step or ("stream" in step and "headers" not in step["request"]) or ("stream" not in step and self.call(inkbead, target, **step["request"]))
                    for step in case["steps"]
                ):
                    continue
                played += 1
                streams = {}
                for step in case["steps"]:
                    if "stream" in step:
                        query = dict(urllib.parse.parse_qsl(urllib.parse.urlsplit(step["request"]["path"]).query))
                        streams[step["stream"]] = inkbead.events(activity=query.get("activity"))
                    for event in step.get("expect_events", []):
                        self.assertSubset(next(streams[step["read"]]), event["data"], source, case["name"])
                    if "expect" not in step or "stream" in step:
                        continue
                    work = self.call(inkbead, target, **step["request"])
                    if step["expect"]["status"] >= 400:
                        error = self.failure(work)
                        self.assertEqual(error.status, step["expect"]["status"], case["name"])
                        self.assertSubset(error.details, step["expect"]["body"]["error"], source, case["name"])
                    else:
                        answer = work()
                        if answer and step["request"]["path"] != "/_test/tap":
                            self.assertSubset(answer, step["expect"].get("body", {}), source, case["name"])
                for stream in streams.values():
                    stream.close()
            self.assertEqual(played, 5)

    def test_ask(self):
        for target in self.on_every_target():
            inkbead, _ = connect(target)
            seen = []

            def tap():
                while not seen:
                    seen.extend(card for card in inkbead.list() if card["id"].startswith("ask-") and card["state"] == "needs_action")
                    time.sleep(0.1)
                control("/tap", to=target, activity=seen[0]["id"], action="deny")

            tapping = threading.Thread(target=tap)
            tapping.start()
            self.assertEqual(inkbead.ask("Deploy", "To production?", detail="git push", timeout=20), "deny")
            tapping.join()
            self.assertSubset(seen[0], {
                "template": "approval", "title": "Deploy", "subtitle": "To production?", "detail": "git push", "ttl": 20, "actions": [{"id": "deny"}, {"id": "allow"}],
            })
            self.assertIsNone(inkbead.ask("Deploy", "Nobody there?", actions=[{"id": "ok", "label": "OK"}], timeout=0.3))
            self.assertEqual([card for card in inkbead.list() if card["state"] == "needs_action"], [])  # withdrawn

    def test_wait_for(self):
        for target in self.on_every_target():
            inkbead, _ = connect(target)
            taps = inkbead.events()
            inkbead.push(**approval("release"))
            threading.Timer(0.3, control, ["/tap"], {"to": target, "activity": "release", "action": "ok"}).start()
            self.assertSubset(inkbead.wait_for("release"), {"type": "action", "activity": "release", "action": "ok"})
            inkbead.push(**approval("again"))
            threading.Timer(0.3, inkbead.end, ["again"]).start()
            self.assertIsNone(inkbead.wait_for("again"))
            self.assertIsNone(inkbead.wait_for("again"))  # finished, still on screen
            self.assertEqual(self.failure(inkbead.wait_for, "nothing").code, "not_found")
            inkbead.push(**approval("silent"))
            self.assertIsNone(inkbead.wait_for("silent", timeout=0.1))
            taps.close()
            # The app keeps a tap that nobody heard for the next stream. It is no answer to a newer activity with the same id.
            time.sleep(0.3)
            control("/tap", to=target, activity="silent", action="ok")
            inkbead.push(id="silent", title="New")
            self.assertIsNone(inkbead.wait_for("silent", timeout=0.3))
            inkbead.end("silent")

    def test_activity_and_run(self):
        for target in self.on_every_target():
            inkbead, _ = connect(target)

            def work(card):
                card.update(progress=0.5)
                self.assertSubset(inkbead.get(card.id), {"title": "Nightly import", "status": "Running", "progress": 0.5})
                self.assertRegex(card.id, r"^run-nightly-import-[0-9a-f]{4}$")
                self.assertEqual(self.failure(card.update, progress=7).field, "progress")
                return card.id

            self.assertSubset(inkbead.get(inkbead.run("Nightly import", work)), {"state": "done", "status": "Done"})
            with self.assertRaises(ZeroDivisionError), inkbead.activity("Broken") as broken:
                raise ZeroDivisionError("line 7\nof a long story")
            # What went wrong stays on this Mac.
            self.assertSubset(inkbead.get(broken.id), {"state": "failed", "status": "Failed", "detail": None if target == "cloud" else "line 7"})
            with self.assertRaises(SystemExit), inkbead.activity("Script") as script:
                sys.exit(0)
            self.assertSubset(inkbead.get(script.id), {"state": "done"})

    def test_a_body_too_large(self):
        for target in self.on_every_target():
            self.assertEqual(self.failure(connect(target)[0].push, title="Big", subtitle="x" * 70_000).code, "payload_too_large")

    def test_a_lost_stream_is_opened_again_and_misses_nothing(self):
        for target in ("http", "cloud"):
            with self.subTest(target):
                inkbead = Inkbead(control("/key")[1]["key"] if target == "cloud" else WORLD["token"], base_url=WORLD[f"{target}_proxied"])
                taps = inkbead.events(types=["action"])
                for id in ("one", "two", "three"):
                    inkbead.push(**approval(id))
                control("/tap", to=target, activity="one", action="ok")
                self.assertEqual(next(taps)["activity"], "one")
                control("/cut")
                control("/tap", to=target, activity="two", action="ok")
                time.sleep(0.6)  # long enough for a refused try
                control("/mend")
                self.assertEqual(next(taps)["activity"], "two")
                control("/tap", to=target, activity="three", action="ok")
                self.assertEqual(next(taps)["activity"], "three")  # and not "two" again
                taps.close()
                clear(inkbead)

    def test_a_question_goes_away_with_whoever_asked(self):
        owner, _ = connect("http")
        inkbead = Inkbead(WORLD["token"], base_url=WORLD["http_proxied"])
        answers = []
        asking = threading.Thread(target=lambda: answers.append(inkbead.ask("Deploy", "Still there?", timeout=60)))
        asking.start()
        while not owner.list():
            time.sleep(0.05)
        control("/cut")  # what the app sees of a killed process
        since = time.monotonic()
        while any(card["state"] == "needs_action" for card in owner.list()):
            time.sleep(0.2)
        self.assertLess(time.monotonic() - since, 20)  # and not by its `ttl`
        control("/mend")
        asking.join()
        self.assertEqual(answers, [None])

    def test_taps_from_every_mac_the_key_reaches(self):
        inkbead = Inkbead(WORLD["both_key"], base_url=WORLD["cloud"])
        taps = inkbead.events()
        self.assertEqual(sorted(result["device"] for result in inkbead.push(**approval("shared"))["results"]), sorted(WORLD["macs"]))
        control("/tap", to="second", activity="shared", action="ok")
        self.assertSubset(next(taps), {"type": "action", "activity": "shared", "device": WORLD["macs"][1]})
        control("/tap", to="cloud", activity="shared", action="no")
        self.assertSubset(next(taps), {"type": "action", "action": "no", "device": WORLD["macs"][0]})
        taps.close()
        inkbead.end("shared")
        self.assertEqual(self.failure(connect("cloud", "push")[0].events).status, 403)

        # Sent by the cloud when the tap above was made.
        callback, secret = control("/callback")[1], WORLD["callback_secret"]
        headers, body = callback["headers"], callback["body"]
        self.assertEqual(verify_callback(headers, body, secret)["type"], "action")
        self.assertEqual(verify_callback({name.title(): value for name, value in headers.items()}, body.encode(), secret)["type"], "action")
        old, *odd = ({**headers, "webhook-timestamp": time} for time in (str(int(headers["webhook-timestamp"]) - 301), "9" * 400, "9" * 5000, "\u0661", "-1"))
        for given in [(headers, body.replace("action", "Action"), secret), (headers, body, "whsec_YW5vdGhlcg=="), *((one, body, secret) for one in (old, *odd, {}))]:
            self.assertEqual(self.failure(verify_callback, *given).code, "bad_signature")
        with self.assertRaises(TypeError):
            verify_callback(headers, json.loads(body), secret)
        for missing in ("", "whsec_", "whsec_?", secret + "\n"):
            with self.assertRaisesRegex(ValueError, "whsec_"):
                verify_callback(headers, body, missing)

    def test_a_mac_that_joins_later_is_heard_and_one_that_leaves_ends_nothing(self):
        key = control("/key")[1]  # for the first Mac alone
        inkbead = Inkbead(key["key"], base_url=WORLD["cloud_proxied"])
        taps = inkbead.events(types=["action"])

        def tap(to, activity):
            control("/tap", to=to, source=key["source"], activity=activity, action="ok")

        def heard(activity):
            return next(event["device"] for event in iter(lambda: next(taps), None) if event["activity"] == activity)

        inkbead.push(**approval("first"))
        control("/reach", id=key["id"], macs=["first", "second"])
        joined = Future()
        threading.Thread(target=lambda: joined.set_result(heard("joined")), daemon=True).start()
        while not joined.done():
            tap("second", "joined")
            time.sleep(0.1)
        self.assertEqual(joined.result(), WORLD["macs"][1])
        control("/cut")
        tap("cloud", "first")
        control("/mend")
        self.assertEqual(heard("first"), WORLD["macs"][0])  # its stream names the Mac, now that there are two
        control("/reach", id=key["id"], macs=["second"])
        time.sleep(1.5)  # long enough for the first Mac's stream to be refused
        tap("second", "still")
        self.assertEqual(heard("still"), WORLD["macs"][1])
        taps.close()

    def test_the_real_way_to_the_cloud(self):
        """TLS, and a proxy named by the environment."""
        key = control("/key")[1]["key"]
        self.assertIn("certificate", str(self.failure(Inkbead(key, base_url=WORLD["cloud_tls"]).list)))  # not trusted yet
        trusting = functools.partial(ssl.create_default_context, cafile=WORLD["certificate"])
        inkbead = Inkbead(key, base_url=WORLD["cloud_tls"])
        for proxy in ({}, {"HTTPS_PROXY": WORLD["https_proxy"]}):
            with mock.patch("ssl.create_default_context", trusting), mock.patch.dict(os.environ, proxy):
                taps = inkbead.events()
                inkbead.push(**approval("far"))
                control("/tap", to="cloud", activity="far", action="ok")
                self.assertEqual(next(taps)["action"], "ok")
                taps.close()
                inkbead.end("far")
        self.assertEqual(control("/tries")[1]["tunnels"], 4)  # the Macs, the stream, the push, the end

    def test_what_is_tried_again_and_what_is_not(self):
        inkbead = Inkbead(WORLD["both_key"], base_url=WORLD["stub"])
        inkbead.push(id="busy", title="busy")
        inkbead.push(id="cut", title="cut")
        self.assertIsInstance(self.failure(inkbead.push, id="dead", title="dead"), InkbeadUnavailableError)
        self.assertEqual(self.failure(inkbead.push, id="full", title="full").code, "too_many_live")
        self.assertEqual(self.failure(inkbead.push, id="trial", title="trial").status, 402)
        self.assertEqual(self.failure(inkbead.push, id="moved", title="moved").status, 307)
        self.assertEqual(self.failure(inkbead.push, id="tomorrow", title="tomorrow").retry_after, 86_400)  # nobody waits for a day without a word
        odd = self.failure(inkbead.push, id="odd", title="odd")
        self.assertEqual((odd.status, odd.retry_after), (422, None))
        seen = control("/tries")[1]
        self.assertEqual({id: len(keys) for id, keys in seen["tries"].items()}, {"busy": 2, "cut": 2, "dead": 4, "full": 1, "trial": 1, "moved": 1, "tomorrow": 1, "odd": 1})
        for keys in seen["tries"].values():
            self.assertTrue(keys[0] and len(set(keys)) == 1, "one Idempotency-Key for every try")
        self.assertEqual(seen["leaks"], [], "the key does not follow a redirect")

    def test_a_stream_that_talks_nonsense_or_hangs_up_goes_on_and_is_not_stormed(self):
        inkbead = Inkbead(WORLD["both_key"], base_url=WORLD["stub"])
        babble = inkbead.events(activity="babble")
        self.assertEqual([next(babble)["event_id"], next(babble)["event_id"]], ["evt_1", "evt_2"])
        babble.close()
        rude = inkbead.events(activity="rude")
        time.sleep(3)
        rude.close()
        streams = control("/tries")[1]["streams"]
        self.assertEqual(streams["babble"], [None, "evt_1"])
        self.assertIn(len(streams["rude"]), range(2, 8))

    def test_a_night_without_a_network_does_not_end_a_stream(self):
        inbox, opened, waits = Inbox(), Future(), []
        opened.set_result(None)

        def wait(seconds):
            waits.append(seconds)
            if len(waits) == 1100:
                inbox.close()

        with mock.patch.object(inbox.closed, "wait", wait):
            Api("http://localhost:1", "ink_test_x", "python")._follow("/events", inbox, opened, True)
        self.assertEqual(len(waits), 1100)
        self.assertTrue(all(15 <= seconds <= 30 for seconds in waits[7:]))

    def test_a_tap_in_the_millisecond_of_a_card_is_the_one_befores(self):
        inkbead = Inkbead(WORLD["token"], base_url=WORLD["stub"] + "/api")
        self.assertEqual(inkbead.wait_for("tie")["action"], "new")

    def test_widgets_go_to_the_mac_itself(self):
        inkbead = Inkbead(WORLD["token"], base_url=WORLD["stub"] + "/api")
        self.assertEqual(inkbead.widget.set("subs", title="Subscribers", layout=[])["id"], "subs")
        inkbead.widget.remove("subs")
        self.assertEqual(control("/tries")[1]["widgets"], ['PUT /api/widgets/subs {"title": "Subscribers", "layout": [], "id": "subs"}', "DELETE /api/widgets/subs "])
        self.assertEqual(self.failure(Inkbead(WORLD["both_key"]).widget.remove, "subs").code, "local_only")

    def test_no_key_stays_on_this_mac_and_optional_forgives_a_missing_app(self):
        self.addCleanup(os.environ.update, INKBEAD_SOCKET=WORLD["socket"])
        os.environ.update(INKBEAD_SOCKET=os.path.join(home, "none.sock"), INKBEAD_API_KEY=WORLD["both_key"])
        self.addCleanup(os.environ.pop, "INKBEAD_API_KEY")
        self.assertIsInstance(self.failure(Inkbead().push, title="Hi"), InkbeadUnavailableError)
        os.environ["INKBEAD_LOCAL_TOKEN"] = WORLD["token"]
        self.assertEqual(Inkbead(base_url=WORLD["http"]).push(title="By token")["source"]["id"], "token:default")
        del os.environ["INKBEAD_LOCAL_TOKEN"]
        inkbead = Inkbead(optional=True)
        self.assertSubset(inkbead.push(title="Nightly build"), {"id": "nightly-build", "warnings": []})
        inkbead.update("x", value="1")
        inkbead.end("x")
        self.assertEqual([inkbead.get("x"), inkbead.list(), inkbead.ask("Q", "?"), inkbead.wait_for("x"), list(inkbead.events())], [None, [], None, None, []])
        self.assertEqual(inkbead.run("Work", lambda card: 7), 7)

    def test_a_key_goes_only_where_it_belongs(self):
        local, cloud = WORLD["token"], WORLD["both_key"]
        for reason, given in {
            "not an Inkbead key": [{"key": ""}, {"key": "sk_live_1"}, {"key": cloud + "\n"}],
            "cloud key": [{"transport": "cloud"}, {"key": local, "transport": "cloud"}, {"key": cloud, "transport": "http"}],
            "in the clear": [{"key": cloud, "base_url": "http://api.example.com"}, {"key": local, "base_url": "https://example.com/api"}],
        }.items():
            for one in given:
                with self.assertRaisesRegex(ValueError, reason):
                    Inkbead(**one)

    def test_a_dropped_stream_leaves_nothing_behind(self):
        inkbead, _ = connect("cloud")
        before = threading.active_count()
        events = inkbead.events()
        self.assertEqual(threading.active_count(), before + 1)
        del events
        gc.collect()
        for _ in range(50):
            if threading.active_count() == before:
                return
            time.sleep(0.02)
        self.fail("a stream's thread is still running")

    def test_the_calls_in_the_documents_do_what_they_say(self):
        inkbead, asked = Inkbead(WORLD["token"], base_url=WORLD["http"]), []
        inkbead._api = mock.Mock(request=lambda method, path, *rest: asked.append((method, path)) or {"activities": []})
        table = (KIT / "docs/client-libraries.md").read_text()
        for row in ("Clear a field", "End it", "Your live cards"):
            cell = table.split(f"\n| {row} | ")[1].split(" | ")[1]
            for call in re.findall("`([^`]+)`", cell):
                eval(f"inkbead.{call}", {"inkbead": inkbead, "id": "x"})
        card = "/activities/x"
        self.assertEqual(asked, [("PATCH", card), ("DELETE", card + "?state=done"), ("DELETE", card + "?state=failed"), ("GET", "/activities")])

    def test_the_types_have_the_schemas_fields(self):
        for declared, file in ((typing.get_type_hints(ActivityInput), "activity"), ({"id", *typing.get_type_hints(WidgetInput)}, "widget")):
            properties = json.loads((KIT / f"schema/{file}.schema.json").read_text())["properties"]
            # The ones that are ignored are the app's own.
            self.assertEqual(set(declared), {name for name, rules in properties.items() if rules.get("x-code") != "ignored_field"})

    def test_the_version_is_the_packages(self):
        self.assertIn(f'\nversion = "{__version__}"\n', (HERE.parent / "pyproject.toml").read_text())
