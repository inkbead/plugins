"""The Python client, on the Mac itself or through the cloud."""

from __future__ import annotations

import base64
import contextlib
import hashlib
import hmac
import json
import math
import re
import secrets
import time
import urllib.parse
from datetime import datetime, timezone
from typing import TYPE_CHECKING, Any, Callable, Iterator, List, Mapping, Optional, Sequence, TypeVar, Union

from ._brand import CLOUD_URL, HOLD_HEADER, KEY_PREFIX, LOCAL_URL, NAME
from ._core import Api, Inbox, InkbeadError, InkbeadUnavailableError, duration, slug
from ._local import LocalApi

if TYPE_CHECKING:
    from typing_extensions import Unpack

    from ._types import Action, Activity, ActivityInput, ActivityPatch, Event, WidgetInput, Written

T = TypeVar("T")
WEEK = 604_800


class Inkbead:
    """
    `key` decides where it goes: `ink_live_…` or `ink_test_…` is the cloud, `ink_local_…` the app over HTTP, and none the app on
    this Mac, never the cloud. With `optional`, an app that is not running is no error: nothing happens then.
    """

    def __init__(self, key: Optional[str] = None, *, transport: Optional[str] = None, base_url: Optional[str] = None, optional: bool = False) -> None:
        kinds = {"live_": "cloud", "test_": "cloud", "local_": "http"}
        # Whole words only: an error about a header would show the key that has a line break in it.
        kind = next((kinds[name] for name in kinds if key is not None and re.fullmatch(f"{KEY_PREFIX}{name}[!-~]*", key)), None)
        if key is not None and not kind:
            raise ValueError(f"not an {NAME} key: it starts with {', '.join(KEY_PREFIX + name for name in kinds)}, and has no spaces or line breaks")
        if transport not in (None, "socket", "http", "cloud"):
            raise ValueError("transport is socket, http or cloud")
        chosen = transport or kind or ("http" if base_url else None)
        if (chosen == "cloud") != (kind == "cloud"):
            raise ValueError("a cloud key goes with the cloud transport, and only that one")
        base = base_url or (CLOUD_URL if chosen == "cloud" else LOCAL_URL)
        url = urllib.parse.urlsplit(base)
        here = url.hostname in ("localhost", "127.0.0.1", "::1")
        if not here and (chosen != "cloud" or url.scheme != "https"):
            raise ValueError("base_url would send the key in the clear")
        self._cloud = chosen == "cloud"
        self._api = Api(base, key, "python") if self._cloud else LocalApi(base, key, chosen)
        self._optional = optional
        self.widget = _Widgets(self)

    def push(self, **activity: Unpack[ActivityInput]) -> Written:
        """Creates an activity, or replaces the one with its id."""
        return self._try(self._echo(activity), lambda: self._write("POST", "/activities", activity))

    def update(self, id: str, **patch: Unpack[ActivityPatch]) -> Written:
        """Changes some fields of a live activity. None puts one back to its default."""
        return self._try({**self._echo(patch), "id": id}, lambda: self._write("PATCH", _path(id), patch))

    def end(self, id: str, *, state: str = "done") -> None:
        """`state` is done, failed, or none to take it away with no tick or cross. One that is already gone is fine."""

        def end() -> None:
            try:
                self._write("DELETE", f"{_path(id)}?{urllib.parse.urlencode({'state': state})}")
            except InkbeadError as error:
                if error.status != 404:
                    raise

        self._try(None, end)

    def get(self, id: str) -> Optional[Activity]:
        """None only with `optional`."""
        return self._try(None, lambda: self._api.request("GET", _path(id)))

    def list(self) -> List[Activity]:
        """This sender's live activities."""
        return self._try([], lambda: self._api.request("GET", "/activities")["activities"])

    def ask(
        self, title: str, question: str, *, detail: Optional[str] = None, actions: Optional[Sequence[Action]] = None, timeout: float = 120,
    ) -> Optional[str]:
        """
        Asks in the notch and waits. The pressed action's id; None when nobody pressed one within `timeout` seconds or the question was
        dismissed. The actions are Deny (`deny`) and Allow once (`allow`) unless you name others, at most two.
        """
        until = time.monotonic() + timeout
        card = {
            "id": f"ask-{secrets.token_hex(4)}", "template": "approval", "title": title, "subtitle": question, "detail": detail, "state": "needs_action",
            "actions": actions or [{"id": "deny", "label": "Deny"}, {"id": "allow", "label": "Allow once"}],
            # Nobody waits for an answer after that: a killed process leaves no question behind, and a sleeping Mac never shows a late one.
            "ttl": min(max(1, math.ceil(timeout)), WEEK),
        }

        def ask() -> Optional[str]:
            with contextlib.closing(self._api.open(activity=card["id"])) as inbox:
                self._write("POST", "/activities", card, inbox.hold)
                tap = _tap(inbox, card["id"], "", until)
                with contextlib.suppress(InkbeadError):
                    self.end(card["id"], state="done" if tap else "none")
                return tap["action"] if tap else None

        return self._try(None, ask)

    def wait_for(self, id: str, *, timeout: Optional[float] = None) -> Optional[Event]:
        """Waits for a press on a live activity; None when it ends without one."""
        until = None if timeout is None else time.monotonic() + timeout

        def wait() -> Optional[Event]:
            with contextlib.closing(self._api.open(activity=id)) as inbox:
                card = self._api.request("GET", _path(id))
                if card["state"] in ("done", "failed"):
                    return None
                # The app replays taps nobody heard, and one may belong to an earlier card. The cloud does not, and its clock is not the Mac's.
                return _tap(inbox, id, "" if self._cloud else card["updated_at"], until)

        return self._try(None, wait)

    def events(self, *, activity: Optional[str] = None, types: Optional[Sequence[str]] = None) -> Iterator[Event]:
        """
        Open from this call on, so a card with buttons can be pushed next, and opened again when it is lost. It ends with `close()`,
        or when nothing refers to it any more.
        """
        reader = _read(self._try(None, lambda: self._api.open(activity, types)))
        next(reader)  # a generator that never started would not close the inbox
        return reader

    @contextlib.contextmanager
    def activity(self, title: str) -> Iterator[Card]:
        """
        Shows a `with` block as an activity: running, then done or failed. A refused card raises before the block starts; from then
        on only the block decides the outcome.
        """
        card = Card(self, f"run-{slug(title)[:48]}-{secrets.token_hex(2)}")
        started = time.monotonic()
        inbox: Optional[Inbox] = None
        if not self._cloud:
            # Tied to a stream, so the card does not outlive a killed process.
            with contextlib.suppress(InkbeadError):
                inbox = self._api.open(activity=card.id)

        def post(state: str, status: str, **fields: Any) -> None:
            body = {"id": card.id, "title": title, "state": state, "status": status, **fields}
            self._try(None, lambda: self._write("POST", "/activities", body, inbox.hold if inbox else None))

        def finish(state: str, status: str, detail: Optional[str] = None) -> None:
            with contextlib.suppress(InkbeadError):
                post(state, status, subtitle=duration(time.monotonic() - started), detail=detail)

        try:
            post("running", "Running", timer={"started_at": datetime.now(timezone.utc).isoformat(timespec="milliseconds")})
            try:
                yield card
            except BaseException as error:
                if isinstance(error, SystemExit) and not error.code:
                    finish("done", "Done")
                else:
                    # The message stays on this Mac: it may hold anything.
                    finish("failed", "Failed", None if self._cloud else str(error).split("\n")[0][:500] or None)
                raise
            finish("done", "Done")
        finally:
            if inbox:
                inbox.close()

    def run(self, title: str, work: Callable[[Card], T]) -> T:
        """`work(card)` under a card, as `with inkbead.activity(title) as card`. Its result, or its exception, is yours."""
        with self.activity(title) as card:
            return work(card)

    def _try(self, instead: Any, work: Callable[[], Any]) -> Any:
        """With `optional`, an app that is not running, or whose trial has ended, is no error."""
        try:
            return work()
        except InkbeadError as error:
            if self._optional and (isinstance(error, InkbeadUnavailableError) or error.status == 402):
                return instead
            raise

    def _echo(self, fields: Mapping[str, Any]) -> Any:
        title = fields.get("title")
        return {**({"id": slug(title)} if title else {}), **fields, "warnings": []}

    def _write(self, method: str, path: str, body: Any = None, hold: Optional[str] = None) -> Any:
        return self._api.request(method, path, body, {HOLD_HEADER: hold} if hold else None)


class Card:
    """The activity of a `with` block."""

    def __init__(self, inkbead: Inkbead, id: str) -> None:
        self._inkbead = inkbead
        self.id = id

    def update(self, **patch: Unpack[ActivityPatch]) -> None:
        """The app going away does not stop the work; a field that is wrong raises."""
        try:
            self._inkbead.update(self.id, **patch)
        except InkbeadError as error:
            if error.status in (400, 413, 422):
                raise


class _Widgets:
    """Widgets on Home, on this Mac only."""

    def __init__(self, inkbead: Inkbead) -> None:
        self._inkbead = inkbead

    def set(self, id: str, **widget: Unpack[WidgetInput]) -> WidgetInput:
        return self._write("PUT", id, {**widget, "id": id})

    def remove(self, id: str) -> None:
        self._write("DELETE", id)

    def _write(self, method: str, id: str, body: Any = None) -> Any:
        if self._inkbead._cloud:
            raise InkbeadError("widgets exist on the Mac itself, not in the cloud", code="local_only")
        return self._inkbead._try(body, lambda: self._inkbead._write(method, f"/widgets/{urllib.parse.quote(id, safe='')}", body))


def _path(id: str) -> str:
    return f"/activities/{urllib.parse.quote(id, safe='')}"


def _read(inbox: Optional[Inbox]) -> Iterator[Any]:
    try:
        yield
        while inbox:  # None with `optional`, and no app
            event = inbox.next()
            if event is None:
                return
            yield event
    finally:
        if inbox:
            inbox.close()


def _tap(inbox: Inbox, id: str, since: str, until: Optional[float]) -> Any:
    """
    The tap that answers a card; None when it ends another way, or at `until`. `since` leaves out an earlier card's, also one
    of the same millisecond: the app takes none on a new question for its first 0.4 seconds.
    """
    while True:
        event = inbox.next(until)
        if event is None or event["type"] == "reset":  # a reset may have swallowed the answer
            return None
        if event.get("activity") != id or event["at"] <= since:  # both times are the app's, in one format
            continue
        if event["type"] == "action":
            return event
        if event["type"] in ("dismiss", "expired", "ended"):
            return None


def verify_callback(headers: Mapping[str, str], body: Union[str, bytes], secret: str) -> Event:
    """
    Checks a callback of the cloud (Standard Webhooks) and returns its event. Raises an `InkbeadError` with the code `bad_signature`
    when it is not the cloud's, or older than five minutes. `body` is the request's text or bytes, unparsed.
    """
    if not isinstance(body, (str, bytes)):
        raise TypeError("body is the raw text or bytes, before json.loads")
    # Anyone can sign with an empty key, which is what a missing setting would give us.
    key = re.fullmatch("(?:whsec_)?([A-Za-z0-9+/]+={0,2})", secret)
    if not key:
        raise ValueError("secret is the callback secret of a key: it starts with whsec_")
    raw = body.encode() if isinstance(body, str) else body
    given = {name.lower(): value for name, value in headers.items()}
    id, timestamp, signatures = (given.get(f"webhook-{name}", "") for name in ("id", "timestamp", "signature"))
    if not re.fullmatch("[0-9]{1,12}", timestamp) or abs(time.time() - int(timestamp)) > 300:
        raise InkbeadError("this callback is too old, or has no time", code="bad_signature")
    signed = hmac.new(base64.b64decode(key[1]), f"{id}.{timestamp}.".encode() + raw, hashlib.sha256).digest()
    expected = f"v1,{base64.b64encode(signed).decode()}".encode()
    if not any(hmac.compare_digest(expected, signature.encode()) for signature in signatures.split(" ")):
        raise InkbeadError("this callback is not signed with the key's secret", code="bad_signature")
    event: Event = json.loads(raw)
    return event
