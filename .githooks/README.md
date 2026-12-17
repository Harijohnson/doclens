# Git hooks

Enable locally once per clone:

```
git config core.hooksPath .githooks
```

## pre-commit

Runs `python scripts/check_readme.py`. Fails the commit if:

- README has placeholders (`_[...]_`, `TODO`, `TBD`, "Add one or two sentences") outside backticks.
- README does not reference the short SHA recorded in the newest `eval/runs/*.json`.
- Headline counts in the README do not match the newest run's summary.
- The newest run's `build_commit` is not a real git object in this clone.

### Platforms

- **macOS, Linux, Windows + Git Bash:** the shell hook runs as-is.
- **Windows without Git Bash:** Git for Windows ships bash, so this should just work after the `git config` above. If your shell cannot execute the hook, run the check manually:

  ```powershell
  python scripts\check_readme.py
  ```

The hook is intentionally short so it stays understandable. Any CI should run the same script.
