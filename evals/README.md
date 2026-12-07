# CortexFlow eval harness

Offline structural checks and (when configured) live scenario runs against `evals/scenarios/scenarios.json`.

## Run

From the repository root:

```bash
python evals/run_eval.py
```

Run a single scenario id:

```bash
python evals/run_eval.py --only S09
```

## Outputs

Reports are written to `evals/reports/baseline/`:

- `summary.md` — human-readable summary
- `results.json` — machine-readable metadata

When `OPENAI_API_KEY` is not set, the harness runs in **offline** mode: it validates scenario JSON, checks the composed system prompt for global honesty rules, writes the reports, and exits with code `0` (live model calls are skipped).