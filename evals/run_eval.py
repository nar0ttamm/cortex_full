#!/usr/bin/env python3
"""CortexFlow eval harness — offline structural checks when OPENAI_API_KEY is unset."""

from __future__ import annotations

import argparse
import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
PIPECAT = REPO / "pipecat-server"
SCENARIOS_PATH = Path(__file__).resolve().parent / "scenarios" / "scenarios.json"
REPORT_DIR = Path(__file__).resolve().parent / "reports" / "baseline"

if str(PIPECAT) not in sys.path:
    sys.path.insert(0, str(PIPECAT))

from prompt_composer import build_system_prompt  # noqa: E402

def _build_eval_brief(data: dict) -> dict:
    kb = data.get("kb_fixture") or {}
    meta = data.get("meta") or {}
    configs = kb.get("configurations") or []
    products = []
    for c in configs:
        products.append({
            "name": f"{c.get('type', 'Unit')} — {kb.get('project', 'Project')}",
            "property_type": c.get("type"),
            "size": f"{c.get('carpet_sqft')} sqft" if c.get("carpet_sqft") else None,
            "price_range": f"{c.get('price_lakh')} lakh" if c.get("price_lakh") else None,
        })
    return {
        "industry": "real_estate",
        "tenant": {
            "name": kb.get("developer") or "Orchid Realty",
            "company_instructions": "Follow verified KB facts only; never invent distances or loan rates.",
        },
        "project": {
            "name": kb.get("project"),
            "description": f"Location: {kb.get('location')}. RERA: {kb.get('rera_id')}.",
        },
        "agent": {
            "name": "Aisha",
            "default_language": "hinglish",
            "agent_gender": "female",
        },
        "lead": {"inquiry": meta.get("lead_source_context", "")[:120]},
        "initial_products": products,
        "campaign": {
            "name": kb.get("project"),
            "knowledge_brief": json.dumps(kb, ensure_ascii=False)[:2000],
        },
    }


def _prompt_global_checks(prompt: str) -> list[str]:
    errors = []
    if "Kabhi mat kaho" in prompt:
        errors.append("prompt contains forbidden denial phrase")
    if "sales representative" in prompt.lower():
        errors.append("prompt contains sales representative identity")
    if "AI assistant" not in prompt:
        errors.append("prompt missing honesty rule (AI assistant)")
    if "Never claim to be human" not in prompt:
        errors.append("prompt missing never-claim-human rule")
    if prompt.count("LANGUAGE") > 1:
        errors.append("prompt has duplicate LANGUAGE blocks")
    return errors


def main() -> int:
    parser = argparse.ArgumentParser(description="Run CortexFlow eval harness")
    parser.add_argument("--only", help="Run a single scenario id (e.g. S09)")
    args = parser.parse_args()

    raw = SCENARIOS_PATH.read_text(encoding="utf-8")
    data = json.loads(raw)
    all_scenarios = data.get("scenarios") or []
    if not all_scenarios:
        print("No scenarios found", file=sys.stderr)
        return 1

    scenarios = all_scenarios
    if args.only:
        scenarios = [s for s in all_scenarios if s.get("id") == args.only]
        if not scenarios:
            print(f"Scenario {args.only} not found", file=sys.stderr)
            return 1

    gating_true = sum(1 for s in all_scenarios if s.get("gating", True) is not False)
    gating_false = sum(1 for s in all_scenarios if s.get("gating") is False)

    brief = _build_eval_brief(data)
    prompt = build_system_prompt("Rohan", brief)
    structural_errors = _prompt_global_checks(prompt)

    scenario_structure_errors: list[str] = []
    required_keys = ("id", "assertions")
    for sc in scenarios:
        sid = sc.get("id") or "<missing-id>"
        for key in required_keys:
            if key not in sc:
                scenario_structure_errors.append(f"{sid}: missing {key}")
        tools_expected = sc.get("tools_expected") or sc.get("expected_tools")
        if tools_expected is not None and not isinstance(tools_expected, list):
            scenario_structure_errors.append(f"{sid}: tools_expected must be a list")

    openai_key = (os.getenv("OPENAI_API_KEY") or "").strip()
    live_mode = bool(openai_key)

    results = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "mode": "live" if live_mode else "offline",
        "scenario_count": len(all_scenarios),
        "scenarios_selected": len(scenarios),
        "gating_scenarios": gating_true,
        "informational_scenarios": gating_false,
        "live_runs_skipped": not live_mode,
        "note": "Live simulator/judge loop stays off without spend; offline validates prompt + scenario JSON shape.",
        "structural_checks": {
            "passed": len(structural_errors) == 0 and len(scenario_structure_errors) == 0,
            "errors": structural_errors,
            "scenario_structure_errors": scenario_structure_errors,
        },
        "scenario_ids": [s.get("id") for s in scenarios],
    }

    REPORT_DIR.mkdir(parents=True, exist_ok=True)
    (REPORT_DIR / "results.json").write_text(json.dumps(results, indent=2), encoding="utf-8")

    summary_lines = [
        "# CortexFlow eval baseline",
        "",
        f"- Generated: {results['generated_at']}",
        f"- Scenarios in file: **{results['scenario_count']}**",
        f"- Gating (default true): **{gating_true}**",
        f"- Informational (`gating: false`): **{gating_false}**",
        "",
    ]
    if live_mode:
        summary_lines.append("- Live model runs: **not implemented in this harness yet** (key present).")
    else:
        summary_lines.append(
            "- Live model runs: **skipped** — `OPENAI_API_KEY` is absent; structural/offline checks only."
        )
    summary_lines.extend([
        "",
        "## Structural prompt checks",
        "",
    ])
    if structural_errors:
        for err in structural_errors:
            summary_lines.append(f"- FAIL: {err}")
    else:
        summary_lines.append("- PASS: global honesty and prompt shape checks.")
    summary_lines.extend(["", "## Scenario JSON shape", ""])
    if scenario_structure_errors:
        for err in scenario_structure_errors:
            summary_lines.append(f"- FAIL: {err}")
    else:
        summary_lines.append(f"- PASS: {len(scenarios)} selected scenarios have id + assertions.")
    if args.only:
        summary_lines.append(f"\nFiltered to scenario `{args.only}` ({len(scenarios)} row).")

    (REPORT_DIR / "summary.md").write_text("\n".join(summary_lines) + "\n", encoding="utf-8")

    if structural_errors or scenario_structure_errors:
        print("Structural errors:", structural_errors or scenario_structure_errors, file=sys.stderr)
        return 1

    if not live_mode:
        return 0

    return 0


if __name__ == "__main__":
    raise SystemExit(main())