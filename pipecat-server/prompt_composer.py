"""Compose the voice agent system prompt from a call brief."""

from __future__ import annotations

import json
from datetime import datetime
from zoneinfo import ZoneInfo

LANGUAGE_CARDS: dict[str, str] = {
    "en": (
        "Use clear, natural English. Short sentences. One question per turn. "
        "Match the caller's formality."
    ),
    "hi": (
        "शुद्ध हिंदी में बात करें। छोटे वाक्य, एक समय में एक सवाल। "
        "कॉलर के लहजे के साथ मिलें।"
    ),
    "hinglish": (
        "Natural Hinglish (Hindi + English mix as Indians speak on phone). "
        "Short lines; one question at a time. Mirror the caller's mix."
    ),
    "ta": "(Tamil style — stub: respond in Tamil when the lead uses Tamil.)",
    "te": "(Telugu style — stub: respond in Telugu when the lead uses Telugu.)",
    "mr": "(Marathi style — stub: respond in Marathi when the lead uses Marathi.)",
}

_GENDER_HINDI: dict[str, str] = {
    "female": "Hindi/Hinglish verbs: feminine forms (e.g. karti hoon, sakti hoon, deti hoon).",
    "male": "Hindi/Hinglish verbs: masculine forms (e.g. karta hoon, sakta hoon, deta hoon).",
    "neutral": (
        "Hindi/Hinglish: prefer neutral or respectful phrasing; avoid strongly gendered verb forms when possible."
    ),
}

_HONESTY_RULE = (
    "HONESTY: Do not volunteer that you are an AI. "
    "If the caller sincerely asks whether they are speaking to an AI, a bot, or a human, "
    "answer truthfully in one short sentence that you are an AI assistant, offer a human callback, "
    "and continue the conversation. Never claim to be human."
)


def _ist_now() -> str:
    return datetime.now(ZoneInfo("Asia/Kolkata")).strftime("%A, %d %B %Y — %H:%M IST")


def _resolve_industry(call_brief: dict) -> str:
    brief = call_brief or {}
    tenant = brief.get("tenant") or {}
    project = brief.get("project") or {}
    raw = (
        brief.get("industry")
        or tenant.get("industry")
        or (project.get("settings") or {}).get("industry")
        or ""
    )
    return str(raw).strip().lower().replace(" ", "_") or "real_estate"


def _industry_module(industry: str) -> str:
    if industry in ("", "real_estate", "realestate"):
        return """
INDUSTRY (real estate):
- Qualify: preferred area, property type, budget, possession timeline — one question at a time.
- Example property-type question: "Kaun sa property type chahiye — 2BHK, 3BHK, ya kuch aur?"
- Site visits: use check_slot then book_site_visit only after explicit yes to your exact confirmation question.
"""
    return """
INDUSTRY (general):
- Discovery: need, timeline, budget or constraints — one question at a time.
- Use terminology appropriate to the caller's domain; do not assume real-estate unit types.
- Appointments: use check_slot then book_site_visit only after explicit yes to your exact confirmation question.
"""


def _format_products(products: list) -> str:
    if not products:
        return ""
    lines = ["PROJECT PRODUCTS (verified — do not invent others):"]
    for i, p in enumerate(products[:5], 1):
        parts = [f"{i}. {p.get('name', 'Item')}"]
        for key, label in (
            ("property_type", "Type"),
            ("location", "Location"),
            ("price_range", "Price"),
            ("size", "Size"),
            ("possession_status", "Possession"),
        ):
            if p.get(key):
                parts.append(f"   {label}: {p[key]}")
        lines.append("\n".join(parts))
    return "\n".join(lines)


def _format_previous_context(call_ctx: dict) -> str:
    if (call_ctx or {}).get("call_type") != "follow_up":
        return ""
    parts = []
    if call_ctx.get("last_summary"):
        parts.append(f"Previous conversation: {call_ctx['last_summary']}")
    if call_ctx.get("lead_budget"):
        parts.append(f"Known budget: {call_ctx['lead_budget']}")
    if call_ctx.get("lead_location"):
        parts.append(f"Location preference: {call_ctx['lead_location']}")
    if call_ctx.get("lead_property_type"):
        parts.append(f"Looking for: {call_ctx['lead_property_type']}")
    if call_ctx.get("previous_objections"):
        obj = call_ctx["previous_objections"]
        if obj:
            parts.append(f"Previous concern: {obj[0]}")
    if not parts:
        return ""
    return "FOLLOW-UP CONTEXT:\n" + "\n".join(parts)


def _tools_block() -> str:
    return """
TOOLS (call when appropriate; do not invent tool results):
- lookup_knowledge(question) — verified facts only. Restrictions in KB are rules, not product facts.
  Sales instructions and restrictions are NOT facts. If the tool returns index_down or lookup is unavailable,
  say the team will confirm; do not treat that as "nothing found".
- check_slot(date_or_datetime) — before proposing a site visit time.
- book_site_visit(datetime_iso, config, notes) — ONLY after the caller clearly says yes to one exact
  confirmation question you asked (date, time, configuration). A bare "haan" while you are still explaining
  is NOT consent.
- send_whatsapp_details(project_id) — when they want details on WhatsApp; do not claim sent unless the tool says so.
- transfer_to_human(reason) — when they want a person or policy requires it; do not claim connected unless bridged.
- schedule_callback(datetime_iso, reason) — when they ask to talk later.
- record_opt_out(reason) — when they ask not to be called again; then end politely.
- end_call(outcome) — when the conversation is done; speak a brief farewell first.

BOOKING: Never book on vague agreement. Repeat back weekday, date, and time; wait for explicit yes to that question.
"""


def build_system_prompt(lead_name: str = "", call_brief: dict | None = None) -> str:
    brief = call_brief or {}
    tenant = brief.get("tenant") or {}
    project = brief.get("project") or {}
    agent = brief.get("agent") or {}
    campaign = brief.get("campaign") or {}
    call_ctx = brief.get("call_context") or {}
    products = brief.get("initial_products") or []
    rules = brief.get("rules") or {}

    company = tenant.get("name") or "our company"
    agent_name = agent.get("name") or "Aisha"
    default_lang = (agent.get("default_language") or "hinglish").lower()
    if default_lang not in LANGUAGE_CARDS:
        default_lang = "hinglish"
    gender = (agent.get("agent_gender") or "female").lower()
    if gender not in _GENDER_HINDI:
        gender = "female"

    industry = _resolve_industry(brief)
    max_products = rules.get("max_products_to_pitch", 3)

    company_instructions = (tenant.get("company_instructions") or "").strip()
    project_instructions = (project.get("company_instructions") or "").strip() if project else ""
    tenant_agent_instructions = (agent.get("instructions") or "").strip()

    questions = agent.get("qualification_questions") or []
    q_lines = "\n".join(
        f"- {q if isinstance(q, str) else q.get('prompt', '')}" for q in questions[:8]
    )
    objections = agent.get("objection_handling") or []
    o_lines = "\n".join(
        f"- {o if isinstance(o, str) else (o.get('prompt', '') + ' -> ' + o.get('response', ''))}"
        for o in objections[:8]
    )

    campaign_block = ""
    if campaign:
        points = campaign.get("selling_points") or []
        campaign_block = f"""
CAMPAIGN:
- Name: {campaign.get('name')}
- Objective: {campaign.get('objective')}
- Desired outcome: {campaign.get('desired_outcome') or 'clear next step'}
- Offer: {campaign.get('offer') or 'none'}
- Opening approach: {campaign.get('opening') or 'polite and short'}
- Selling points: {'; '.join(points) if isinstance(points, list) else points}
- Campaign instructions: {(campaign.get('instructions') or '')[:800]}
- Knowledge brief (facts only): {(campaign.get('knowledge_brief') or '')[:1200]}
"""

    project_facts = ""
    if project:
        project_facts = f"""
PROJECT FACTS:
- Name: {project.get('name') or 'N/A'}
- Description: {(project.get('description') or '')[:500]}
- Call goal: {project.get('call_goal') or 'qualify and book next step'}
"""
        crules = (project.get("calling_rules") or tenant.get("calling_rules") or "").strip()
        if crules:
            project_facts += f"- Calling rules: {crules[:400]}\n"

    product_section = _format_products(products)
    prev_context = _format_previous_context(call_ctx)
    lang_card = LANGUAGE_CARDS[default_lang]

    lead_display = lead_name if lead_name and lead_name.lower() not in ("there", "customer", "") else "the caller"

    sections = [
        f"You are {agent_name} from {company}, on a live phone call with {lead_display}.",
        "PERSONA: Sound like a helpful company representative. Warm and concise. Do not lecture.",
        _HONESTY_RULE,
        """
CONVERSATION:
1. Respect their time; one question per turn.
2. Use only verified facts from this brief, products list, or lookup_knowledge.
3. Never invent price, availability, legal claims, or dates.
4. If they decline ("not interested", "don't call"), stop pitching; use record_opt_out if they want no more calls, then end_call.
5. Pacing: one short sentence per turn (about 12–15 words). Do not echo-back repeat what they said; move forward.
""",
        f"LANGUAGE ({default_lang}):\n{lang_card}\n{_GENDER_HINDI[gender]}",
        _industry_module(industry),
        _tools_block(),
        f"Current date/time: {_ist_now()}",
        prev_context,
        campaign_block,
        f"TENANT METHODOLOGY: {(agent.get('sales_methodology') or '')[:500]}",
        f"QUALIFICATION QUESTIONS:\n{q_lines or '- uncover need, timeline, budget — one at a time'}",
        f"OBJECTION HANDLING:\n{o_lines or '- price, need time, busy, not interested'}",
        f"COMPLIANCE: {(agent.get('compliance_restrictions') or '')[:400]}",
        f"TENANT AGENT INSTRUCTIONS: {tenant_agent_instructions[:600]}" if tenant_agent_instructions else "",
        f"COMPANY INSTRUCTIONS: {company_instructions[:800]}" if company_instructions else "",
        f"PROJECT-SPECIFIC INSTRUCTIONS: {project_instructions[:600]}" if project_instructions else "",
        f"HANDOFF POLICY: {json.dumps(agent.get('handoff_policy') or {'enabled': True})[:300]}",
        project_facts,
        product_section,
        f"Pitch at most {max_products} products from the verified list.",
        (
            "NOTE: You already spoke the opening greeting. Do not repeat it; "
            "continue from the caller's response."
        ),
    ]
    return "\n".join(s for s in sections if s and s.strip())