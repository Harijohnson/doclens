"""Regressions pinned against the 14 Dec 2026 eval.

These tests do not re-run the model; they assert that the checked-in eval
artifact still exhibits the failure modes we have publicly documented. If a
future run silently improves (for example, the "35 years" hallucination
disappears or the model starts abstaining on `exact-passage-gap`), these
tests fail on purpose so the README and eval/RESULTS.md must be updated in
the same commit that changes the numbers.

The guard in the other direction is covered by scripts/check_readme.py.
"""
from __future__ import annotations

import json
from pathlib import Path

import pytest

RUNS = Path(__file__).resolve().parents[2] / "eval" / "runs"


@pytest.fixture(scope="module")
def latest_run() -> dict:
    files = sorted(RUNS.glob("*.json"))
    assert files, "eval/runs/ is empty"
    return json.loads(files[-1].read_text(encoding="utf-8"))


def _case(run: dict, case_id: str) -> dict:
    for case in run["cases"]:
        if case["id"] == case_id:
            return case
    raise AssertionError(f"case {case_id} missing from run")


def test_exact_passage_gap_hallucination_still_recorded(latest_run: dict) -> None:
    """The 'invented 35 years' failure must remain visible in the artifact.

    If the model stops inventing the age, the abstention should flip to True
    AND the claim text should no longer mention an age. If either changes,
    update README 'What this system cannot do' and eval/RESULTS.md in the
    same commit.
    """
    case = _case(latest_run, "exact-passage-gap")
    recorded_age_hallucination = (
        case["abstention_correct"] is False
        and any("35" in c.get("text", "") for c in case["answer"]["claims"])
    )
    assert recorded_age_hallucination, (
        "exact-passage-gap no longer shows the documented hallucination. "
        "Update README and eval/RESULTS.md to describe the new behavior."
    )


def test_abstention_count_matches_documented_regression(latest_run: dict) -> None:
    """Known state: 1 of 3 expected abstentions. Changing this must be deliberate."""
    successes, total = latest_run["summary"]["expected_abstentions"]
    assert (successes, total) == (1, 3), (
        f"Documented abstention rate was 1 of 3; got {successes} of {total}. "
        "Update README 'What this system cannot do' and eval/RESULTS.md."
    )


def test_scope_respected_still_fourteen_of_fourteen(latest_run: dict) -> None:
    """Protects the headline scope claim from silent drift."""
    successes, total = latest_run["summary"]["scope_respected"]
    assert successes == total, (
        f"Scope-respected regressed: {successes} of {total}. Investigate before shipping."
    )
