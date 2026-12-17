"""Fail the commit if README claims drift from code or the latest eval run.

Checks:
  1. No template placeholders remain (`_[...]_`, `TODO`, `TBD`, "Add one or two sentences").
  2. The README's "Current-build evaluation" section references a commit SHA
     whose short form matches the `build_commit` in the newest file under
     `eval/runs/`.
  3. The headline numbers in the README results table match the summary in
     the newest `eval/runs/*.json`.

Run from the repo root: `python scripts/check_readme.py`.
"""
from __future__ import annotations

import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
README = ROOT / "README.md"
RUNS = ROOT / "eval" / "runs"

PLACEHOLDER_PATTERNS = [
    (re.compile(r"_\[[^\]]+\]_"), "AI template placeholder `_[...]_`"),
    (re.compile(r"\bTODO\b"), "literal TODO"),
    (re.compile(r"\bTBD\b"), "literal TBD"),
    (re.compile(r"Add one or two sentences", re.IGNORECASE), "unfilled rationale prompt"),
]


def fail(errors: list[str]) -> None:
    print("README check failed:\n", file=sys.stderr)
    for e in errors:
        print(f"  - {e}", file=sys.stderr)
    sys.exit(1)


def latest_run() -> Path:
    runs = list(RUNS.glob("*.json"))
    if not runs:
        raise SystemExit("eval/runs/ has no JSON runs")
    return max(runs, key=lambda p: p.stat().st_mtime)


def sha_is_real(sha: str) -> bool:
    if not sha:
        return False
    try:
        subprocess.run(
            ["git", "cat-file", "-e", sha],
            cwd=ROOT,
            check=True,
            capture_output=True,
        )
        return True
    except (subprocess.CalledProcessError, FileNotFoundError):
        return False


def _strip_backticked(text: str) -> str:
    """Blank out backtick-quoted spans so examples of forbidden strings do not trip the check."""
    return re.sub(r"`[^`\n]*`", lambda m: " " * len(m.group(0)), text)


def main() -> None:
    errors: list[str] = []
    readme = README.read_text(encoding="utf-8")
    scanned = _strip_backticked(readme)

    for pattern, label in PLACEHOLDER_PATTERNS:
        for m in pattern.finditer(scanned):
            line = scanned[: m.start()].count("\n") + 1
            errors.append(f"README.md:{line}: {label} -> {m.group(0)!r}")

    run_path = latest_run()
    run = json.loads(run_path.read_text(encoding="utf-8"))
    prov = run.get("provenance", {})
    summary = run.get("summary", {})
    build_sha = prov.get("build_commit", "")
    short_sha = build_sha[:7] if build_sha else ""

    if short_sha and short_sha not in readme:
        errors.append(
            f"README.md does not reference latest eval build SHA `{short_sha}` "
            f"(from {run_path.name})"
        )

    if build_sha and not sha_is_real(build_sha):
        errors.append(
            f"{run_path.name} records build_commit `{build_sha}` which does not "
            f"exist in this git repository. Re-run the eval or fix the artifact."
        )

    scope = summary.get("scope_respected", [0, 0])
    abstain = summary.get("expected_abstentions", [0, 0])

    expected_fragments = {
        f"**{scope[0]} of {scope[1]}**": "scope-respected count",
        f"**{abstain[0]} of {abstain[1]}** expected gaps": "abstentions count",
    }
    for fragment, label in expected_fragments.items():
        if fragment not in readme:
            errors.append(
                f"README.md missing {label!r} line: expected to see `{fragment}` "
                f"(from {run_path.name})"
            )

    if errors:
        fail(errors)
    print(f"README.md OK (checked against {run_path.name})")


if __name__ == "__main__":
    main()
