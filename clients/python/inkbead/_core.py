"""Errors, requests and event streams. The remote command line is one file, so it holds a copy of everything below the line."""

from __future__ import annotations

import base64
import contextlib
import hashlib
import http.client
import itertools
import json
import os
import queue
import random
import re
import socket
import ssl
import threading
import time
import urllib.parse
import urllib.request
import uuid
from concurrent.futures import Future
from typing import Any, Callable, Dict, Iterator, List, Optional, Sequence, Set, Tuple

from ._brand import SLUG, VERSION

# ---------------------------------------------------------------------------------------------------------------------------

REQUEST_TIME = 30.0
OPEN_TIME = 10.0
PING = 50.0
RETRIES = 3
#: Seconds. A server may ask for a day; whoever waits for an answer hears of that instead.
LONGEST_WAIT = 60
#: A stream that ends sooner counts as one that failed: a cloud in trouble may say hello and hang up, over and over.
STEADY = 30.0
#: No event is nearly as large, in bytes.
LARGEST = 1 << 20


class InkbeadError(Exception):
    """What the app or the cloud answered instead of doing it. `details` is the answer's whole error object."""

    def __init__(
        self, message: str, *, status: Optional[int] = None, code: str = "", field: Optional[str] = None,
        retry_after: Optional[int] = None, details: Optional[Dict[str, Any]] = None,
    ) -> None:
        super().__init__(message)
        self.status = status
        self.code = code
        self.field = field
        self.retry_after = retry_after
        self.details = details


class InkbeadUnavailableError(InkbeadError):
    """Nobody answered: the app is not running, or the cloud cannot be reached."""


def slug(title: str) -> str:
    """The app's own rule for the id of an activity without one: "Nightly build" is `nightly-build`."""
    return re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")[:64]


def duration(seconds: float) -> str:
    if seconds < 60:
        return f"{seconds:.1f} s"
    whole = round(seconds)
    return f"{whole // 60} min {whole % 60:02} s" if whole < 3600 else f"{whole // 3600} h {whole % 3600 // 60:02} min"


def _answer(response: http.client.HTTPResponse) -> Dict[str, Any]:
    """The answer's JSON, or the error it stands for."""
    try:
        answer = json.loads(response.read())
    except ValueError:
        answer = None  # not the API's
    if isinstance(answer, dict) and 200 <= response.status < 300:
        return answer
    details = answer.get("error") if isinstance(answer, dict) else None
    details = details if isinstance(details, dict) else {}
    seconds = response.headers.get("Retry-After", "")
    raise InkbeadError(
        details.get("message") or f"unexpected answer (HTTP {response.status})", status=response.status, code=details.get("code", "unexpected_answer"),
        field=details.get("field"), retry_after=int(seconds) if re.fullmatch("[0-9]{1,9}", seconds) else None, details=details,
    )


def _event(text: bytes) -> Optional[Dict[str, Any]]:
    """An event of a stream; None for the "pong" to our ping, and for what is not the API's."""
    with contextlib.suppress(ValueError, RecursionError):
        event = json.loads(text)
        if isinstance(event, dict) and isinstance(event.get("type"), str):
            return event
    return None


def _passes(error: InkbeadError) -> bool:
    """Whether the same request may work in a moment: never when a limit or the licence said no."""
    return isinstance(error, InkbeadUnavailableError) or error.code == "rate_limited" or (error.status or 0) >= 500


class Inbox:
    """What the streams of one reader said, in order."""

    def __init__(self) -> None:
        self._events: queue.Queue[Any] = queue.Queue()
        self._lock = threading.Lock()
        self._sockets: Dict[str, socket.socket] = {}
        self._macs: Set[Optional[str]] = set()
        self.closed = threading.Event()
        #: The stream's id, for the header that ties a card to it: the app ends the card when the stream has gone.
        self.hold: Optional[str] = None

    def put(self, event: Any) -> None:
        self._events.put(event)

    def next(self, until: Optional[float] = None) -> Optional[Dict[str, Any]]:
        """The next event; None once closed, or at `until` on the clock of `time.monotonic()`."""
        try:
            event = self._events.get(timeout=None if until is None else max(0, until - time.monotonic()))
        except queue.Empty:
            return None
        if isinstance(event, Exception):
            raise event
        return event

    def join(self, macs: Sequence[Optional[str]]) -> List[Optional[str]]:
        """Those of `macs` that had no stream yet, and have one from now on."""
        with self._lock:
            new = [mac for mac in macs if mac not in self._macs]
            self._macs.update(new)
            return new

    def leave(self, mac: Optional[str]) -> int:
        """How many Macs are still heard without this one."""
        with self._lock:
            self._macs.discard(mac)
            return len(self._macs)

    def attach(self, stream: str, sock: socket.socket) -> None:
        with self._lock:
            if self.closed.is_set():
                raise OSError("closed")
            self._sockets[stream] = sock

    def close(self) -> None:
        with self._lock:
            self.closed.set()
            for sock in self._sockets.values():
                with contextlib.suppress(OSError):
                    sock.shutdown(socket.SHUT_RDWR)  # wakes the thread that reads it
        self._events.put(None)


class Api:
    """The cloud."""

    retries = RETRIES

    def __init__(self, base: str, key: Optional[str], agent: str) -> None:
        self.url = urllib.parse.urlsplit(base)
        self.path = self.url.path.rstrip("/")
        self.key = key
        self.agent = f"{SLUG}-{agent}/{VERSION}"
        self.timeout = REQUEST_TIME
        self.missing = f"cannot reach {self.url.hostname}"

    def connect(self) -> Tuple[http.client.HTTPConnection, Dict[str, str]]:
        """A connection, through the environment's proxy if there is one, and the headers that go with it."""
        headers = {"Authorization": f"Bearer {self.key}", "User-Agent": self.agent}
        host, port = str(self.url.hostname), self.url.port
        if self.url.scheme == "http":  # this machine only
            return http.client.HTTPConnection(host, port, timeout=OPEN_TIME), headers
        context = ssl.create_default_context()
        proxy = None if urllib.request.proxy_bypass(host) else urllib.request.getproxies().get("https")
        if not proxy:
            return http.client.HTTPSConnection(host, port, timeout=OPEN_TIME, context=context), headers
        via = urllib.parse.urlsplit(proxy if "://" in proxy else f"http://{proxy}")
        connection = http.client.HTTPSConnection(str(via.hostname), via.port or 80, timeout=OPEN_TIME, context=context)
        name = urllib.parse.unquote(f"{via.username}:{via.password or ''}").encode()
        connection.set_tunnel(host, port or 443, {"Proxy-Authorization": f"Basic {base64.b64encode(name).decode()}"} if via.username else {})
        return connection, headers

    @contextlib.contextmanager
    def _connected(self) -> Iterator[Tuple[http.client.HTTPConnection, Dict[str, str]]]:
        connection = None
        try:
            connection, headers = self.connect()
            connection.connect()
            yield connection, headers
        except (OSError, http.client.HTTPException) as error:
            raise InkbeadUnavailableError(f"{self.missing}: {error}", code="unreachable") from error
        finally:
            if connection:
                connection.close()

    def request(self, method: str, path: str, body: Any = None, headers: Optional[Dict[str, str]] = None) -> Dict[str, Any]:
        """One request, with more tries where that helps."""
        given = dict(headers or {})
        data = None
        if body is not None:
            data = json.dumps(body, ensure_ascii=False, allow_nan=False).encode("utf-8", "replace")
            given["Content-Type"] = "application/json"
        if method != "GET" and self.retries:
            given["Idempotency-Key"] = str(uuid.uuid4())
        for tries in itertools.count():
            try:
                with self._connected() as (connection, own):
                    connection.sock.settimeout(self.timeout)
                    # A body that is too large is answered before all of it is sent; with no answer, the next line fails too.
                    with contextlib.suppress(OSError):
                        connection.request(method, self.path + path, data, {**own, **given})
                    return _answer(connection.getresponse())
            except InkbeadError as error:
                if tries >= self.retries or not _passes(error) or (error.retry_after or 0) > LONGEST_WAIT:
                    raise
                time.sleep(error.retry_after or 0.5 * 2**tries)
        raise AssertionError  # never

    # Event streams ----------------------------------------------------------------------------------------------------------

    def macs(self) -> List[str]:
        return [mac["id"] for mac in self.request("GET", "/devices")["devices"]]

    def open(self, activity: Optional[str] = None, types: Optional[Sequence[str]] = None, device: Optional[str] = None) -> Inbox:
        """Every stream it takes, open: one on this Mac, one for each Mac in the cloud, also for one that joins later."""
        inbox = Inbox()

        def listen(mac: Optional[str], opened: Future[Optional[str]]) -> Future[Optional[str]]:
            asked = [*types, "devices"] if types and mac else types
            query = {"activity": activity, "types": ",".join(asked) if asked else None, "device": mac}
            path = "/events?" + urllib.parse.urlencode({name: value for name, value in query.items() if value})
            look = lookout if mac and not device else None
            threading.Thread(target=self._follow, args=(path, inbox, opened, not types or "reset" in types, mac, look), daemon=True).start()
            return opened

        def lookout() -> None:
            # A network that fails now is no reason to end the streams that are open: the next one to be opened again looks again.
            with contextlib.suppress(InkbeadError):
                for mac in inbox.join(self.macs()):
                    late: Future[Optional[str]] = Future()
                    late.set_result(None)
                    listen(mac, late)

        # With none, the cloud says in words what is missing.
        macs = inbox.join([device] if device else self.macs() or [None])
        opening = [listen(mac, Future()) for mac in macs]
        try:
            inbox.hold = [stream.result() for stream in opening][0]
        except BaseException:
            inbox.close()
            raise
        return inbox

    def _follow(
        self, path: str, inbox: Inbox, opened: Future[Optional[str]], resets: bool, mac: Optional[str] = None, look: Optional[Callable[[], None]] = None,
    ) -> None:
        """One stream, opened again whenever it is lost, from the last event it had. Ends when it is refused or never opened."""
        last = None
        failures = 0
        while not inbox.closed.is_set():
            since = time.monotonic()
            wait = None
            try:
                for event in self._listen(path, last, inbox):
                    last = event.get("event_id", last)
                    if look and (event["type"] == "devices" or (event["type"] == "hello" and opened.done())):
                        threading.Thread(target=look, daemon=True).start()  # not here: a slow answer would hold up the taps
                    if event["type"] == "hello":
                        if not opened.done():
                            opened.set_result(event.get("stream"))
                    elif event["type"] != "devices" and (event["type"] != "reset" or resets):
                        inbox.put(event)
            except Exception as error:  # any: whoever waits hears of nothing else that goes wrong here
                wait = error.retry_after if isinstance(error, InkbeadError) else None
                passes = isinstance(error, InkbeadError) and (_passes(error) or error.status == 429)
                if not passes or (not opened.done() and (failures >= self.retries or (wait or 0) > LONGEST_WAIT)):
                    if inbox.leave(mac) and isinstance(error, InkbeadError) and error.status == 403 and (error.details or {}).get("reason") == "device":
                        if not opened.done():  # the key no longer reaches this Mac: the others go on
                            opened.set_result(None)
                    elif opened.done():
                        inbox.put(error)
                    else:
                        opened.set_exception(error)
                    return
            if time.monotonic() - since > STEADY:
                failures = 0
            # Spread out, so a cloud that comes back is not met by everyone at once.
            inbox.closed.wait(wait or min(0.25 * 2**failures, 30) * random.uniform(0.5, 1))
            failures = min(failures + 1, 7)  # enough for the longest wait; after a night, 2**failures would be no float any more

    def _listen(self, path: str, last: Optional[str], inbox: Inbox) -> Iterator[Dict[str, Any]]:
        """One connection, until either side ends it or it falls silent."""
        with self._connected() as (connection, headers):
            inbox.attach(path, connection.sock)
            yield from self.messages(connection, self.path + path, {**headers, "Last-Event-ID": last} if last else headers)

    def messages(self, connection: http.client.HTTPConnection, path: str, headers: Dict[str, str]) -> Iterator[Dict[str, Any]]:
        """The stream as a WebSocket, which costs the cloud nothing while it is quiet."""
        nonce = base64.b64encode(os.urandom(16)).decode()
        connection.request("GET", path, headers={
            **headers, "Connection": "Upgrade", "Upgrade": "websocket", "Sec-WebSocket-Version": "13", "Sec-WebSocket-Key": nonce,
        })
        sock = connection.sock
        response = connection.getresponse()
        proof = base64.b64encode(hashlib.sha1((nonce + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").encode()).digest()).decode()
        if response.status != 101 or response.headers.get("Sec-WebSocket-Accept") != proof:
            _answer(response)
            raise http.client.HTTPException("not a WebSocket")
        received = response.fp.peek()  # what came with the headers, or the first message
        sock.settimeout(PING)
        quiet = False
        message = b""
        while True:
            frame = _frame(received)
            if frame is None:
                try:
                    more = sock.recv(65536)
                except socket.timeout:
                    if quiet:
                        raise
                    quiet = True
                    _send(sock, 1, b"ping")
                    continue
                if not more:
                    return
                quiet = False
                received += more
                if len(message) + len(received) > LARGEST:
                    raise http.client.HTTPException("a message too large")
                continue
            final, kind, content, size = frame
            received = received[size:]
            if kind == 8:
                return
            if kind == 9:
                _send(sock, 10, content)
            elif kind <= 2:
                message += content
                if final:
                    event = _event(message)
                    if event:
                        yield event
                    message = b""


def _frame(data: bytes) -> Optional[Tuple[bool, int, bytes, int]]:
    """The first WebSocket frame in `data`: whether it ends its message, its kind, its content and its size. None while it is incomplete."""
    if len(data) < 2:
        return None
    length, start = data[1] & 127, 2
    if length > 125:
        start = 4 if length == 126 else 10
        length = int.from_bytes(data[2:start], "big")
    if len(data) < start + length:
        return None
    return data[0] >= 128, data[0] & 15, data[start : start + length], start + length


def _send(sock: socket.socket, kind: int, content: bytes) -> None:
    """A WebSocket frame from a client, which has to mask it. `content` is a ping's or a pong's: at most 125 bytes."""
    mask = os.urandom(4)
    sock.sendall(bytes([128 | kind, 128 | len(content)]) + mask + bytes(byte ^ mask[i % 4] for i, byte in enumerate(content)))
