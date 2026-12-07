"""Guard assistant speech against ungrounded numbers."""

from __future__ import annotations

import re

_NUMBER = re.compile(r"\d+(?:\.\d+)?")
_FALLBACK = "Let me have the team confirm that."


def _allowed_numbers(allowed_strings: list[str]) -> set[str]:
    nums: set[str] = set()
    for item in allowed_strings:
        for m in _NUMBER.findall(item or ""):
            nums.add(m)
            if "." in m:
                nums.add(m.split(".")[0])
    return nums


def grounding_guard(sentence: str, allowed_strings: list[str]) -> str:
    """If sentence contains a number not present in allowed sources, return a safe line."""
    if not sentence:
        return sentence
    allowed = _allowed_numbers(allowed_strings)
    found = _NUMBER.findall(sentence)
    if not found:
        return sentence
    for num in found:
        if num not in allowed and num.split(".")[0] not in allowed:
            return _FALLBACK
    return sentence