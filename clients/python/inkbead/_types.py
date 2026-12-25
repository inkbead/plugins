"""The shapes of the API, for editors and type checkers. At run time all of them are plain dictionaries."""

from __future__ import annotations

from typing import Any, Dict, List, Literal, Optional, Sequence, TypedDict, Union

State = Literal["running", "needs_action", "done", "failed"]
Template = Literal["progress", "status", "counter", "steps", "approval", "timer", "score", "custom"]
#: `type` and the block's own properties; `key` keeps its identity between updates, `fallback` is shown by an app that does not know it.
Block = Dict[str, Any]


class _Action(TypedDict):
    #: `a-z 0-9 _ -`, at most 32 characters.
    id: str
    label: str


class Action(_Action, total=False):
    style: Literal["default", "primary", "danger"]
    #: Opened by the press, which is still reported.
    url: str


class _Steps(TypedDict):
    current: int
    total: int


class Steps(_Steps, total=False):
    labels: Sequence[str]


class Timer(TypedDict, total=False):
    """`ends_at` or `started_at`, in RFC 3339."""

    ends_at: str
    started_at: str
    paused: bool


class _ScoreSide(TypedDict):
    score: Union[float, str]


class ScoreSide(_ScoreSide, total=False):
    name: str
    icon: str
    tint: str


class _Score(TypedDict):
    home: Union[ScoreSide, float]
    away: Union[ScoreSide, float]


class Score(_Score, total=False):
    clock: str


class _Fields(TypedDict, total=False):
    subtitle: Optional[str]
    detail: Optional[str]
    value: Optional[str]
    #: 0 to 1.
    progress: Optional[float]
    template: Optional[Template]
    icon: Optional[str]
    #: A colour name such as "mint", or #RRGGBB.
    tint: Optional[str]
    state: Optional[State]
    #: At most two. A sender needs a way to hear the press: `ask`, or `events` opened before the push.
    actions: Optional[Sequence[Action]]
    priority: Optional[Literal["low", "normal", "high"]]
    #: Seconds until it ends by itself, from its last write.
    ttl: Optional[int]
    url: Optional[str]
    status: Optional[str]
    history: Optional[Sequence[float]]
    steps: Optional[Steps]
    timer: Optional[Timer]
    score: Optional[Score]
    layout: Optional[Sequence[Block]]
    sound: Optional[str]
    #: Hidden on the lock screen and while presenting.
    sensitive: Optional[bool]
    group: Optional[str]
    #: Cloud only: "all", or one Mac's name or id.
    device: Optional[str]
    v: int


class _Title(TypedDict):
    title: str


class ActivityInput(_Title, _Fields, total=False):
    """Everything but the title is optional. The app picks the template from the fields sent."""

    #: Default: the title, so "Nightly build" is `nightly-build`.
    id: str


class ActivityPatch(_Fields, total=False):
    """`None` puts a field back to its default."""

    title: str


class Source(TypedDict):
    id: str
    kind: str
    name: str


class Activity(_Title, _Fields):
    id: str
    source: Source
    created_at: str
    updated_at: str


class _Warning(TypedDict):
    code: str


class Warning(_Warning, total=False):
    field: str
    message: str


class _DeviceResult(TypedDict):
    device: str
    status: Literal["delivered", "queued", "dropped", "failed"]


class DeviceResult(_DeviceResult, total=False):
    error: Dict[str, str]


class _Written(Activity):
    warnings: List[Warning]


class Written(_Written, total=False):
    """An activity as the app stored it. While every Mac is away, the cloud knows only what was sent."""

    #: The user dismissed this id: writes are kept but not shown until it is ended.
    suppressed: bool
    #: Cloud only: what happened on each Mac.
    results: List[DeviceResult]


class _Event(TypedDict):
    #: `dismiss`, `expired` and `ended` are ends without a press. After `reset` events may be missing: `list()` again.
    type: Literal["action", "dismiss", "expired", "ended", "reset"]


class Event(_Event, total=False):
    """All but a `reset` have an event id, a time and an activity, or a widget when the button is one of a widget."""

    activity: str
    widget: str
    #: The pressed button's id.
    action: str
    event_id: str
    at: str
    #: Cloud only.
    device: str


class _WidgetTitle(TypedDict):
    title: str


class WidgetInput(_WidgetTitle, total=False):
    #: Grid cells, "2x2" by default.
    size: str
    sizes: Sequence[str]
    #: One layout, or one for each size.
    layout: Union[Sequence[Block], Dict[str, Sequence[Block]]]
    refresh: int
    icon: str
    tint: str
    url: str
    sensitive: bool
    v: int
