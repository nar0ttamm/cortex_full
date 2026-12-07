"""Normalize spoken numbers and prices for TTS (words, not raw digits)."""

from __future__ import annotations

import re

_ONES = [
    "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine",
    "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen",
    "seventeen", "eighteen", "nineteen",
]
_TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"]

_PRICE_NUM = re.compile(
    r"(?:₹|Rs\.?|INR\s*)?(\d{1,3}(?:,\d{2,3})+(?:\.\d+)?|\d+(?:\.\d+)?)\s*(?:lakh|lac|crore|cr)?",
    re.I,
)
_BARE_NUM = re.compile(r"\b\d+(?:\.\d+)?\b")


def _int_to_words_en(n: int) -> str:
    if n < 0:
        return "minus " + _int_to_words_en(-n)
    if n < 20:
        return _ONES[n]
    if n < 100:
        t, r = divmod(n, 10)
        return _TENS[t] if r == 0 else f"{_TENS[t]} {_ONES[r]}"
    if n < 1000:
        h, r = divmod(n, 100)
        rest = _int_to_words_en(r) if r else ""
        return f"{_ONES[h]} hundred {rest}".strip()
    if n < 100_000:
        th, r = divmod(n, 1000)
        rest = _int_to_words_en(r) if r else ""
        return f"{_int_to_words_en(th)} thousand {rest}".strip()
    if n < 10_000_000:
        lk, r = divmod(n, 100_000)
        rest = _int_to_words_en(r) if r else ""
        return f"{_int_to_words_en(lk)} lakh {rest}".strip()
    cr, r = divmod(n, 10_000_000)
    rest = _int_to_words_en(r) if r else ""
    return f"{_int_to_words_en(cr)} crore {rest}".strip()


def format_price_lakh(amount_lakh: int | float) -> str:
    """Speak a price stored in lakhs (e.g. 92 -> 'ninety two lakh rupees')."""
    whole = int(round(float(amount_lakh)))
    return f"{_int_to_words_en(whole)} lakh rupees"


def format_price_crore(amount_crore: float) -> str:
    whole = int(amount_crore)
    frac = amount_crore - whole
    base = f"{_int_to_words_en(whole)} crore"
    if frac > 0.001:
        paise_lakh = int(round(frac * 100))
        base += f" {_int_to_words_en(paise_lakh)} lakh"
    return f"{base} rupees"


def _normalize_token(token: str) -> str:
    s = token.strip()
    lower = s.lower()
    if "crore" in lower or lower.endswith("cr"):
        num = re.sub(r"[^\d.]", "", s)
        if num:
            return format_price_crore(float(num))
    if "lakh" in lower or "lac" in lower:
        num = re.sub(r"[^\d.]", "", s)
        if num:
            return format_price_lakh(float(num))
    clean = s.replace(",", "").replace("₹", "").replace("Rs.", "").replace("rs", "").strip()
    try:
        val = float(clean)
    except ValueError:
        return token
    if val >= 1_00_00_000:
        return format_price_crore(val / 1_00_00_000)
    if val >= 1_00_000:
        return format_price_lakh(val / 1_00_000)
    return f"{_int_to_words_en(int(val))} rupees"


def speech_normalize(text: str, lang: str = "en") -> str:
    """Replace numeric prices and bare digits with spoken words (no currency symbol in output)."""
    del lang  # reserved for future Hindi number words
    if not text:
        return text

    out = _PRICE_NUM.sub(lambda m: _normalize_token(m.group(0)), text)
    out = out.replace("₹", "").replace("Rs.", "").replace("INR", "")
    out = _BARE_NUM.sub(lambda m: _int_to_words_en(int(float(m.group(0)))), out)
    return re.sub(r"\s+", " ", out).strip()