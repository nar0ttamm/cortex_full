"""Rule-based detection of carrier screening, voicemail, and unreachable messages."""

from __future__ import annotations

import re
from typing import Any

_SCREENING_PATTERNS = [
    re.compile(r"record your name", re.I),
    re.compile(r"reason for (?:your )?call", re.I),
    re.compile(r"please (?:say|state) your name", re.I),
    re.compile(r"screening service", re.I),
    re.compile(r"google voice", re.I),
    re.compile(r"nam (?:bata|bol)", re.I),
    re.compile(r"call ka reason", re.I),
]

_VOICEMAIL_PATTERNS = [
    re.compile(r"leave a message", re.I),
    re.compile(r"after the (?:tone|beep)", re.I),
    re.compile(r"voicemail", re.I),
    re.compile(r"not available.*message", re.I),
    re.compile(r"आपका कॉल", re.I),
    re.compile(r"संदेश छोड़", re.I),
]

_UNREACHABLE_PATTERNS = [
    re.compile(r"not reachable", re.I),
    re.compile(r"switched off", re.I),
    re.compile(r"temporarily out of service", re.I),
    re.compile(r"number (?:you (?:have )?)?(?:dialed|called).*(?:does not exist|not in service)", re.I),
    re.compile(r"invalid number", re.I),
    re.compile(r"स्विच ऑफ", re.I),
    re.compile(r"पहुँच योग्य नहीं", re.I),
    re.compile(r"नंबर मौजूद नहीं", re.I),
]


def classify_screening(text: str) -> bool:
    t = (text or "").strip()
    if not t:
        return False
    return any(p.search(t) for p in _SCREENING_PATTERNS)


def classify_voicemail(text: str) -> bool:
    t = (text or "").strip()
    if not t:
        return False
    return any(p.search(t) for p in _VOICEMAIL_PATTERNS)


def classify_unreachable(text: str) -> bool:
    t = (text or "").strip()
    if not t:
        return False
    return any(p.search(t) for p in _UNREACHABLE_PATTERNS)


def classify_machine(text: str) -> str | None:
    """Return 'screening', 'voicemail', 'unreachable', or None."""
    t = (text or "").strip()
    if not t:
        return None
    if classify_unreachable(t):
        return "unreachable"
    if classify_voicemail(t):
        return "voicemail"
    if classify_screening(t):
        return "screening"
    return None


def handle_caller_text(text: str, state: dict[str, Any]) -> str | None:
    """Inspect user transcript text; store machine kind on state when detected."""
    kind = classify_machine(text)
    if kind:
        state["machine_kind"] = kind
        state["machine_text"] = (text or "")[:500]
    return kind