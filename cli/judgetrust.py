#!/usr/bin/env python3
"""judgetrust: run JudgeTrust evaluations from scripts and CI, and fail the build when quality drops.

Standard library only, so it runs anywhere with Python 3.10+. Talks to a running JudgeTrust server.

Setup (once):
  1. In JudgeTrust, open Settings > API tokens and create a token.
  2. export JUDGETRUST_TOKEN=jt_...            (PowerShell: $env:JUDGETRUST_TOKEN = "jt_...")
     export JUDGETRUST_URL=http://127.0.0.1:8000   (the default)

Commands:
  judgetrust eval config.json        run an evaluation, wait for it, apply the quality gate
  judgetrust gate RUN_ID [options]   apply the quality gate to a finished run
  judgetrust baseline RUN_ID [--off] mark a run as the baseline later runs are compared to
  judgetrust report RUN_ID -o FILE   save the report (.html or .md)
  judgetrust models                  list installed Ollama models

Exit codes: 0 = gate passed (or command succeeded), 1 = gate failed, 2 = usage, config or connection
error, 3 = the run did not complete. On GitHub Actions a summary is added to the job page.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

VERSION = "2.3.0"
DEFAULT_URL = "http://127.0.0.1:8000"
OK, GATE_FAILED, ERROR, NOT_COMPLETED = 0, 1, 2, 3


class CliError(Exception):
    pass


class Client:
    def __init__(self, url: str, token: str, timeout: float = 60):
        if not token:
            raise CliError(
                "No API token. Create one in JudgeTrust (Settings > API tokens) and set JUDGETRUST_TOKEN."
            )
        self.url = url.rstrip("/")
        self.token = token
        self.timeout = timeout

    def request(self, method: str, path: str, body: dict | None = None, raw: bool = False):
        data = json.dumps(body).encode() if body is not None else None
        req = urllib.request.Request(self.url + path, data=data, method=method)
        req.add_header("Authorization", f"Bearer {self.token}")
        req.add_header("Accept", "application/json")
        req.add_header("User-Agent", f"judgetrust-cli/{VERSION}")
        if data is not None:
            req.add_header("Content-Type", "application/json")
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as r:
                payload = r.read()
        except urllib.error.HTTPError as e:
            try:
                err = json.loads(e.read())["error"]
                msg = err.get("message") or err.get("code")
                details = err.get("details")
            except Exception:  # noqa: BLE001
                msg, details = f"HTTP {e.code}", None
            extra = ""
            if isinstance(details, dict) and details.get("checks"):
                extra = "\n" + "\n".join(
                    f"  - {c['label']}: {c['message']}"
                    for c in details["checks"]
                    if c.get("status") == "fail"
                )
            raise CliError(f"{method} {path} failed: {msg}{extra}") from None
        except urllib.error.URLError as e:
            raise CliError(f"Can't reach JudgeTrust at {self.url} ({e.reason}). Is it running?") from None
        return payload if raw else (json.loads(payload) if payload else None)

    def get(self, path: str, **params):
        q = {k: v for k, v in params.items() if v is not None}
        return self.request("GET", path + ("?" + urllib.parse.urlencode(q) if q else ""))

    def post(self, path: str, body: dict):
        return self.request("POST", path, body)

    def put(self, path: str, body: dict):
        return self.request("PUT", path, body)


# ---------- config ----------


def load_config(path: str) -> dict:
    p = Path(path)
    if not p.is_file():
        raise CliError(f"Config file not found: {path}")
    text = p.read_text(encoding="utf-8")
    if p.suffix.lower() in (".yaml", ".yml"):
        try:
            import yaml  # type: ignore[import-not-found]
        except ImportError:
            raise CliError("YAML configs need PyYAML (pip install pyyaml), or use a .json config.") from None
        cfg = yaml.safe_load(text)
    else:
        try:
            cfg = json.loads(text)
        except json.JSONDecodeError as e:
            raise CliError(f"{path} is not valid JSON: {e}") from None
    if not isinstance(cfg, dict):
        raise CliError(f"{path} must contain an object.")
    missing = [k for k in ("name", "target_model", "judge_model", "dataset") if not cfg.get(k)]
    if missing:
        raise CliError(f"{path} is missing: {', '.join(missing)}")
    return cfg


def resolve_dataset(c: Client, ref: str) -> str:
    """A dataset name (its latest version), or a dataset version id."""

    def find(datasets: list[dict]) -> str | None:
        for d in datasets:
            latest = (d.get("latest") or {}).get("id")
            if latest and ref in (d["name"], d["id"], latest):
                return latest
        return None

    datasets = c.get("/api/datasets")
    found = find(datasets)
    if not found and not any(d["is_sample"] for d in datasets):
        datasets = c.post("/api/datasets/samples", {})  # a fresh workspace: add the built-in samples
        found = find(datasets)
    if found:
        return found
    names = ", ".join(f'"{d["name"]}"' for d in datasets) or "none"
    raise CliError(f'No dataset named "{ref}". Available: {names}')


def eval_body(c: Client, cfg: dict) -> dict:
    body = {
        "name": cfg["name"],
        "description": cfg.get("description", ""),
        "tags": cfg.get("tags", ["ci"]),
        "target_model": cfg["target_model"],
        "judge_model": cfg["judge_model"],
        "dataset_version_id": resolve_dataset(c, cfg["dataset"]),
        "criteria": cfg.get("criteria", ["correctness"]),
    }
    for key in ("target", "judge", "execution", "criteria_rubrics"):
        if key in cfg:
            body[key] = cfg[key]
    if "max_cases" in cfg:
        body.setdefault("execution", {})["max_cases"] = cfg["max_cases"]
    return body


# ---------- output ----------


def pct(v) -> str:
    return "—" if v is None else f"{v * 100:.1f}%"


def print_gate(g: dict) -> None:
    marks = {"pass": "PASS", "fail": "FAIL", "warn": "WARN", "skip": "SKIP"}
    for ch in g["checks"]:
        print(f"  [{marks.get(ch['status'], ch['status']).ljust(4)}] {ch['label']}: {ch['message']}")
    print(f"Quality gate: {'PASSED' if g['passed'] else 'FAILED'}")


def github_summary(run: dict, g: dict | None, url: str) -> None:
    path = os.environ.get("GITHUB_STEP_SUMMARY")
    if not path:
        return
    lines = [
        f"### JudgeTrust: {run['experiment_name']} #{run['run_number']}",
        "",
        f"Target `{run['target_model']}` · judge `{run['judge_model']}` · status **{run['status']}**",
        "",
    ]
    if g:
        icon = {"pass": "✅", "fail": "❌", "warn": "⚠️", "skip": "➖"}
        lines += [
            f"**Quality gate: {'passed' if g['passed'] else 'failed'}**",
            "",
            "| | Check | Result |",
            "|---|---|---|",
        ]
        lines += [f"| {icon.get(c['status'], '')} | {c['label']} | {c['message']} |" for c in g["checks"]]
    lines += [
        "",
        f"[Open the run]({url}/app/runs/{run['id']}) · "
        f"[Report]({url}/api/runs/{run['id']}/report.html?inline=true)",
        "",
    ]
    with open(path, "a", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")


# ---------- commands ----------


def gate_params(args: argparse.Namespace, cfg_gate: dict | None = None) -> dict:
    p = dict(cfg_gate or {})
    for key in ("min_pass_rate", "max_drop", "min_cases", "max_undecided", "baseline_run_id"):
        v = getattr(args, key, None)
        if v is not None:
            p[key] = v
    if getattr(args, "use_lower_bound", False):
        p["use_lower_bound"] = "true"
    return {k: (str(v).lower() if isinstance(v, bool) else v) for k, v in p.items()}


def wait_for(c: Client, run_id: str, timeout_min: float, quiet: bool) -> dict:
    deadline = time.monotonic() + timeout_min * 60
    last = None
    while True:
        run = c.get(f"/api/runs/{run_id}")
        line = f"{run['status']}: {run['done_cases']}/{run['total_cases']} cases"
        if line != last and not quiet:
            print(f"  {line}", flush=True)
            last = line
        if run["status"] in ("completed", "failed", "cancelled", "interrupted"):
            return run
        if time.monotonic() > deadline:
            raise CliError(
                f"Gave up waiting after {timeout_min:g} minutes; the run carries on in JudgeTrust."
            )
        time.sleep(3)


def cmd_eval(c: Client, args: argparse.Namespace) -> int:
    cfg = load_config(args.config)
    body = eval_body(c, cfg)
    pf = c.post("/api/evaluations/preflight", body)
    if not pf["ok"]:
        print("Preflight failed:")
        for ch in pf["checks"]:
            if ch["status"] == "fail":
                print(f"  - {ch['label']}: {ch['message']}")
        return ERROR
    run = c.post("/api/evaluations", body)
    print(
        f"Started {run['experiment_name']} #{run['run_number']}: "
        f"{pf['case_count']} cases, {pf['model_calls']} model calls."
    )
    print(f"  {c.url}/app/runs/{run['id']}")
    if args.no_wait:
        if args.json:
            print(json.dumps({"run": run}))
        return OK
    run = wait_for(c, run["id"], args.timeout, args.json)
    m = c.get(f"/api/runs/{run['id']}/metrics")
    print(
        f"Finished: {run['status']}. Case pass rate {pct(m['case_pass_rate'])}"
        + (
            f" (95% CI {pct(m['case_pass_rate_ci95'][0])}–{pct(m['case_pass_rate_ci95'][1])})"
            if m["case_pass_rate_ci95"]
            else ""
        )
        + f", n = {m['n_determinate_cases']}."
    )
    if args.report:
        save_report(c, run["id"], args.report)
    if run["status"] != "completed":
        github_summary(run, None, c.url)
        return NOT_COMPLETED
    g = c.get(f"/api/runs/{run['id']}/gate", **gate_params(args, cfg.get("gate")))
    print_gate(g)
    if cfg.get("baseline_on_pass") and g["passed"]:
        c.put(f"/api/runs/{run['id']}/baseline", {"is_baseline": True})
        print("Marked as the new baseline.")
    github_summary(run, g, c.url)
    if args.json:
        print(json.dumps({"run": run, "metrics": m, "gate": g}))
    return OK if g["passed"] else GATE_FAILED


def cmd_gate(c: Client, args: argparse.Namespace) -> int:
    g = c.get(f"/api/runs/{args.run_id}/gate", **gate_params(args))
    if args.json:
        print(json.dumps(g))
    else:
        print_gate(g)
    github_summary(c.get(f"/api/runs/{args.run_id}"), g, c.url)
    return OK if g["passed"] else GATE_FAILED


def cmd_baseline(c: Client, args: argparse.Namespace) -> int:
    r = c.put(f"/api/runs/{args.run_id}/baseline", {"is_baseline": not args.off})
    print("Marked as baseline." if r["is_baseline"] else "No longer a baseline.")
    return OK


def save_report(c: Client, run_id: str, out: str) -> None:
    fmt = "md" if out.lower().endswith(".md") else "html"
    Path(out).write_bytes(c.request("GET", f"/api/runs/{run_id}/report.{fmt}", raw=True))
    print(f"Report saved to {out}")


def cmd_report(c: Client, args: argparse.Namespace) -> int:
    save_report(c, args.run_id, args.out)
    return OK


def cmd_models(c: Client, args: argparse.Namespace) -> int:
    st = c.get("/api/models/status")
    if not st.get("reachable"):
        print(f"Ollama isn't reachable from JudgeTrust: {st.get('error')}")
        return ERROR
    for m in st["models"]:
        print(m["name"])
    return OK


def add_gate_options(p: argparse.ArgumentParser) -> None:
    g = p.add_argument_group('quality gate (overrides the config\'s "gate" section)')
    g.add_argument(
        "--min-pass-rate", dest="min_pass_rate", type=float, help="fail below this case pass rate, 0–1"
    )
    g.add_argument(
        "--use-lower-bound", action="store_true", help="compare the 95%% interval's lower end (stricter)"
    )
    g.add_argument(
        "--max-drop", dest="max_drop", type=float, help="allowed drop against the baseline, 0–1 (0.05)"
    )
    g.add_argument("--min-cases", dest="min_cases", type=int, help="fail with fewer decided cases (10)")
    g.add_argument(
        "--max-undecided",
        dest="max_undecided",
        type=float,
        help="fail above this share of undecided cases (0.2)",
    )
    g.add_argument(
        "--baseline", dest="baseline_run_id", help="compare to this run instead of the auto baseline"
    )


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="judgetrust", description=__doc__.split("\n\n")[0])
    ap.add_argument("--url", default=os.environ.get("JUDGETRUST_URL", DEFAULT_URL), help="JudgeTrust address")
    ap.add_argument("--version", action="version", version=f"judgetrust {VERSION}")
    sub = ap.add_subparsers(dest="cmd", required=True)

    e = sub.add_parser("eval", help="run an evaluation from a config file, wait, and apply the gate")
    e.add_argument("config", help=".json (or .yaml with PyYAML)")
    e.add_argument("--no-wait", action="store_true", help="start it and exit")
    e.add_argument("--timeout", type=float, default=120, help="minutes to wait (120)")
    e.add_argument("-o", "--report", help="also save the report here (.html or .md)")
    e.add_argument("--json", action="store_true", help="print machine-readable JSON at the end")
    add_gate_options(e)

    g = sub.add_parser("gate", help="apply the quality gate to a finished run")
    g.add_argument("run_id")
    g.add_argument("--json", action="store_true")
    add_gate_options(g)

    b = sub.add_parser("baseline", help="mark a completed run as the baseline")
    b.add_argument("run_id")
    b.add_argument("--off", action="store_true", help="unmark it")

    r = sub.add_parser("report", help="save a run's report")
    r.add_argument("run_id")
    r.add_argument("-o", "--out", required=True, help="file name ending in .html or .md")

    sub.add_parser("models", help="list installed Ollama models")

    args = ap.parse_args(argv)
    try:
        c = Client(args.url, os.environ.get("JUDGETRUST_TOKEN", ""))
        return {
            "eval": cmd_eval,
            "gate": cmd_gate,
            "baseline": cmd_baseline,
            "report": cmd_report,
            "models": cmd_models,
        }[args.cmd](c, args)
    except CliError as err:
        print(f"judgetrust: {err}", file=sys.stderr)
        return ERROR
    except KeyboardInterrupt:
        print("Stopped. The run carries on in JudgeTrust.", file=sys.stderr)
        return ERROR


if __name__ == "__main__":
    sys.exit(main())
