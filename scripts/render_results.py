"""Regenerate the README results block from the newest eval run.

Replaces the content between the two sentinel comments in README.md:

    <!-- EVAL_RESULTS:BEGIN -->
    ... auto-generated ...
    <!-- EVAL_RESULTS:END -->

Numbers come from `eval/runs/*.json`, never hand-edited. Run after each eval:
  `python scripts/render_results.py`.
"""
from __future__ import annotations

import json
import math
import re
import sys
from pathlib import Path


def wilson_ci(successes: int, trials: int, z: float = 1.96) -> tuple[float, float]:
    """Wilson score interval, 95% default. Handles 0 and n edges without blowing up."""
    if trials == 0:
        return (0.0, 0.0)
    p = successes / trials
    denom = 1 + z * z / trials
    centre = (p + z * z / (2 * trials)) / denom
    half = (z * math.sqrt(p * (1 - p) / trials + z * z / (4 * trials * trials))) / denom
    return (max(0.0, centre - half) * 100, min(1.0, centre + half) * 100)


def ci_str(successes: int, trials: int) -> str:
    lo, hi = wilson_ci(successes, trials)
    return f"95% CI {lo:.0f}–{hi:.0f}%"

ROOT = Path(__file__).resolve().parent.parent
README = ROOT / "README.md"
RUNS = ROOT / "eval" / "runs"

BEGIN = "<!-- EVAL_RESULTS:BEGIN -->"
END = "<!-- EVAL_RESULTS:END -->"


def latest_run() -> Path:
    runs = list(RUNS.glob("*.json"))
    if not runs:
        raise SystemExit("eval/runs/ has no JSON runs")
    return max(runs, key=lambda p: p.stat().st_mtime)


def render_block(run_path: Path) -> str:
    run = json.loads(run_path.read_text(encoding="utf-8"))
    prov = run["provenance"]
    s = run["summary"]
    short_sha = prov["build_commit"][:7]
    cov = s["full_expected_location_coverage"]
    cmp_cov = s["comparison_expected_location_coverage"]
    scope = s["scope_respected"]
    abstain = s["expected_abstentions"]

    return (
        f"## Current-build evaluation · {prov['date']}\n\n"
        f"Re-ran all {s['cases']} labeled fictional cases on application commit `{short_sha}`. "
        f"Generated from [`{run_path.relative_to(ROOT).as_posix()}`]"
        f"({run_path.relative_to(ROOT).as_posix()}) — do not hand-edit the numbers below.\n\n"
        f"| Measure | Result |\n"
        f"| --- | --- |\n"
        f"| Retrieved evidence stayed within the submitted scope | **{scope[0]} of {scope[1]}** cases ({ci_str(scope[0], scope[1])}) |\n"
        f"| Full expected-location coverage | **{cov[0]} of {cov[1]}** labeled cases ({ci_str(cov[0], cov[1])}); "
        f"**{cmp_cov[0]} of {cmp_cov[1]}** comparison cases ({ci_str(cmp_cov[0], cmp_cov[1])}) |\n"
        f"| Correct abstentions | **{abstain[0]} of {abstain[1]}** expected gaps ({ci_str(abstain[0], abstain[1])}) |\n"
        f"| Time from question to first visible evidence | "
        f"**{s['median_evidence_seconds']} s median** across "
        f"{s['cases_with_evidence']} cases with evidence |\n"
        f"| Time to a terminal state | {s['median_terminal_seconds']} s median "
        f"({s['min_terminal_seconds']}–{s['max_terminal_seconds']} s range) |\n"
        f"| Index all three sample sources | {prov['index_seconds']} s for "
        f"{prov['indexed_passages']} passages |\n"
    )


def main() -> None:
    run_path = latest_run()
    block = render_block(run_path)
    readme = README.read_text(encoding="utf-8")

    pattern = re.compile(
        rf"{re.escape(BEGIN)}.*?{re.escape(END)}", re.DOTALL
    )
    replacement = f"{BEGIN}\n{block}{END}"

    if not pattern.search(readme):
        sys.exit(
            f"README.md is missing sentinels {BEGIN} / {END}. "
            "Add them around the results block before running this."
        )

    updated = pattern.sub(replacement, readme)
    if updated == readme:
        print(f"README.md already current (checked against {run_path.name})")
        return
    README.write_text(updated, encoding="utf-8")
    print(f"README.md results block regenerated from {run_path.name}")


if __name__ == "__main__":
    main()
