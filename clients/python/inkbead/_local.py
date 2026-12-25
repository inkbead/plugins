"""The two ways to an app on this Mac: its socket, and HTTP with a token."""

from __future__ import annotations

import http.client
import os
import socket
import stat
import tempfile
from typing import Any, Dict, Iterator, List, Optional, Tuple

from ._brand import ENV_PREFIX, NAME, SLUG, SUPPORT_FOLDER
from ._core import OPEN_TIME, Api, _answer, _event

#: How long a stream may be silent: three of the app's pings.
SILENCE = 110.0


def _in_support(file: str) -> str:
    return os.path.join(os.path.expanduser("~/Library/Application Support"), SUPPORT_FOLDER, file)


def _socket_path() -> str:
    path = os.environ.get(f"{ENV_PREFIX}SOCKET") or _in_support(f"{SLUG}.sock")
    # A socket's path holds 103 bytes; the app then uses the temporary folder too.
    return path if len(os.fsencode(path)) < 104 else os.path.join(tempfile.gettempdir(), f"{SLUG}.sock")


def _is_ours(path: str) -> bool:
    """A socket of this user's: in a shared temporary folder anyone may have left one."""
    try:
        file = os.stat(path)
    except OSError:
        return False
    return stat.S_ISSOCK(file.st_mode) and file.st_uid == os.getuid()


def _token() -> str:
    try:
        with open(_in_support("token"), encoding="utf-8") as file:
            return file.read().strip()
    except OSError:
        return ""


class _SocketConnection(http.client.HTTPConnection):
    def __init__(self, path: str) -> None:
        super().__init__("localhost", timeout=OPEN_TIME)
        self._path = path

    def connect(self) -> None:
        self.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.sock.settimeout(OPEN_TIME)
        self.sock.connect(self._path)


class LocalApi(Api):
    """The app on this Mac. `transport` is socket, http, or None for whichever is there."""

    retries = 0

    def __init__(self, base: str, token: Optional[str], transport: Optional[str]) -> None:
        super().__init__(base, token, "python")
        self.transport = transport
        self.missing = f"{NAME} is not running on this Mac"

    def connect(self) -> Tuple[http.client.HTTPConnection, Dict[str, str]]:
        path = _socket_path()
        ours = _is_ours(path)
        if self.transport == "socket" or (self.transport is None and ours):
            if not ours:
                raise FileNotFoundError(f"no socket at {path}")
            return _SocketConnection(path), {}
        token = self.key or os.environ.get(f"{ENV_PREFIX}LOCAL_TOKEN", "").strip() or _token()
        if not token:
            raise FileNotFoundError("no socket and no local token on this machine")
        connection = http.client.HTTPConnection(str(self.url.hostname), self.url.port, timeout=OPEN_TIME)
        return connection, {"Authorization": f"Bearer {token}"}

    def macs(self) -> List[str]:
        return []

    def messages(self, connection: http.client.HTTPConnection, path: str, headers: Dict[str, str]) -> Iterator[Dict[str, Any]]:
        """The stream as Server-Sent Events."""
        connection.request("GET", path, headers={**headers, "Accept": "text/event-stream"})
        sock = connection.sock
        response = connection.getresponse()
        if response.status != 200:
            _answer(response)
        sock.settimeout(SILENCE)
        for line in response:
            event = _event(line[6:]) if line.startswith(b"data: ") else None
            if event:
                yield event
