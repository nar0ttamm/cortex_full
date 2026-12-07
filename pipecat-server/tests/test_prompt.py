import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from grounding import grounding_guard
from machine_detect import classify_machine, classify_screening, classify_unreachable, classify_voicemail
from prompt_composer import build_system_prompt
from speech_normalize import format_price_lakh, speech_normalize

REAL_ESTATE_BRIEF = {
    "industry": "real_estate",
    "tenant": {
        "name": "Orchid Realty",
        "company_instructions": "Always mention the RERA registration when discussing the project.",
    },
    "agent": {"name": "Aisha", "default_language": "hinglish", "agent_gender": "female"},
    "project": {"name": "Skyline Heights"},
    "lead": {"inquiry": "Skyline Heights 3BHK"},
}

HEALTHCARE_BRIEF = {
    "industry": "healthcare",
    "tenant": {
        "name": "Care Plus Clinic",
        "company_instructions": "Be empathetic and never give medical diagnoses.",
    },
    "agent": {"name": "Aisha", "default_language": "en", "agent_gender": "neutral"},
}


def test_prompt_no_denial_phrases():
    prompt = build_system_prompt("Rohan", REAL_ESTATE_BRIEF)
    assert "Kabhi mat kaho" not in prompt
    assert "sales representative" not in prompt.lower()


def test_prompt_honesty_rule():
    prompt = build_system_prompt("Rohan", REAL_ESTATE_BRIEF)
    assert "AI assistant" in prompt
    assert "Never claim to be human" in prompt


def test_real_estate_includes_2bhk_healthcare_does_not():
    re_prompt = build_system_prompt("Rohan", REAL_ESTATE_BRIEF)
    assert "2BHK" in re_prompt
    hc_prompt = build_system_prompt("Rohan", HEALTHCARE_BRIEF)
    assert "2BHK" not in hc_prompt


def test_company_instructions_in_prompt():
    prompt = build_system_prompt("Rohan", REAL_ESTATE_BRIEF)
    assert REAL_ESTATE_BRIEF["tenant"]["company_instructions"] in prompt


@pytest.mark.parametrize(
    "text,expected",
    [
        ("please record your name and reason for calling", "screening"),
        ("the person you are calling is not reachable", "unreachable"),
        ("please leave a message after the tone", "voicemail"),
    ],
)
def test_machine_detect(text, expected):
    assert classify_machine(text) == expected


def test_machine_detect_helpers():
    assert classify_screening("please record your name and reason for calling")
    assert classify_unreachable("the person you are calling is not reachable")
    assert classify_voicemail("please leave a message after the tone")


def test_format_price_lakh():
    words = format_price_lakh(92)
    assert "lakh" in words.lower()
    assert "ninety" in words.lower()


def test_speech_normalize_no_currency_symbol():
    out = speech_normalize("Price is ₹92 lakh for the unit.", "en")
    assert "₹" not in out
    assert "lakh" in out.lower()


def test_grounding_guard_blocks_unknown_number():
    assert grounding_guard("The price is 999 lakh.", ["ninety two lakh", "135"]) == (
        "Let me have the team confirm that."
    )