"""Live activities for the notch of a Mac."""

from ._brand import VERSION as __version__
from ._client import Card, Inkbead, verify_callback
from ._core import InkbeadError, InkbeadUnavailableError
from ._types import Action, Activity, ActivityInput, ActivityPatch, Event, WidgetInput, Written

__all__ = [
    "Action", "Activity", "ActivityInput", "ActivityPatch", "Card", "Event", "Inkbead", "InkbeadError", "InkbeadUnavailableError", "WidgetInput",
    "Written", "verify_callback",
]
