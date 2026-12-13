"""The judgetrust CI tool, driven end to end through the real API with an API token."""

import importlib.util
import json
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("judgetrust_cli", ROOT / "cli" / "judgetrust.py")
cli = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cli)


@pytest.fixture
def wired(logged_in, monkeypatch):
    """Route the CLI's HTTP calls into the test app, keeping its Bearer header."""
    c = logged_in
    token = c.post("/api/tokens", json={"name": "CI", "expires_in_days": 30}).json()["token"]
    c.cookies.clear()  # from here on, only the token authenticates

    def request(self, method, path, body=None, raw=False):
        r = c.request(method, path, json=body, headers={"Authorization": f"Bearer {self.token}"})
        if r.status_code >= 400:
            err = r.json()["error"]
            raise cli.CliError(f"{method} {path} failed: {err.get('message') or err['code']}")
        return r.content if raw else (r.json() if r.content else None)

    monkeypatch.setattr(cli.Client, "request", request)
    real_sleep = cli.time.sleep
    monkeypatch.setattr(cli.time, "sleep", lambda s: real_sleep(0.05))
    monkeypatch.setenv("JUDGETRUST_TOKEN", token)
    return c


def _config(tmp_path, **extra) -> str:
    cfg = {
        "name": "CI check",
        "target_model": "tiny-target:1b",
        "judge_model": "tiny-judge:1b",
        "dataset": "Sample · Question answering",
        "max_cases": 12,
        "execution": {"max_retries": 0, "timeout_s": 10},
        **extra,
    }
    p = tmp_path / "jt.json"
    p.write_text(json.dumps(cfg), encoding="utf-8")
    return str(p)


def test_eval_passes_then_regression_fails_the_build(wired, fake, tmp_path, capsys, monkeypatch):
    summary = tmp_path / "summary.md"
    monkeypatch.setenv("GITHUB_STEP_SUMMARY", str(summary))
    fake.judge_rule = lambda msg: {"rationale": "ok", "verdict": "pass", "confidence": 0.9}
    cfg = _config(tmp_path, gate={"min_pass_rate": 0.8}, baseline_on_pass=True)
    report = tmp_path / "r.md"
    assert cli.main(["eval", cfg, "-o", str(report)]) == cli.OK
    out = capsys.readouterr().out
    assert "Quality gate: PASSED" in out and "Marked as the new baseline." in out
    assert report.read_text(encoding="utf-8").startswith("#")
    assert "Quality gate: passed" in summary.read_text(encoding="utf-8")

    fake.judge_rule = lambda msg: {"rationale": "no", "verdict": "fail", "confidence": 0.9}
    assert cli.main(["eval", cfg, "--json"]) == cli.GATE_FAILED
    out = capsys.readouterr().out
    result = json.loads(out.strip().splitlines()[-1])
    checks = {c["id"]: c["status"] for c in result["gate"]["checks"]}
    assert checks["threshold"] == "fail" and checks["regression"] == "fail"
    # The gate command gives the same answer for a finished run, and flags override.
    rid = result["run"]["id"]
    assert cli.main(["gate", rid, "--min-pass-rate", "0", "--max-drop", "1"]) == cli.OK


def test_config_and_auth_errors_exit_2(wired, tmp_path, capsys, monkeypatch):
    assert cli.main(["eval", str(tmp_path / "missing.json")]) == cli.ERROR
    assert "not found" in capsys.readouterr().err
    assert cli.main(["eval", _config(tmp_path, dataset="Nope")]) == cli.ERROR
    assert 'No dataset named "Nope"' in capsys.readouterr().err
    monkeypatch.setenv("JUDGETRUST_TOKEN", "jt_wrong")
    assert cli.main(["models"]) == cli.ERROR
    monkeypatch.delenv("JUDGETRUST_TOKEN")
    assert cli.main(["models"]) == cli.ERROR
    assert "No API token" in capsys.readouterr().err
