"""Fill a JudgeTrust account with real example data, so every page has something to show.

Nothing here is made up: it uses the running backend's own API (like the website does), so every
result is a real call to your local Ollama models. It creates:

  1. the three sample datasets (hand-written examples that ship with JudgeTrust)
  2. an evaluation of the sample Q&A set (correctness and relevance)
  3. a security test with the built-in attacks that need no judge
  4. a model comparison (if you have two or more models)
  5. an adaptive testing study (template mutations, plus model rewrites by the judge model)
  6. a judge verbosity-bias test on the evaluation's answers
  7. two real garak reports from garak's own test files, imported as security runs

Human labels for the Judge Reliability Lab are NOT created: those must come from a person, blind.
After seeding, label some cases in the Reliability Lab to see agreement metrics.

Usage (backend running, Ollama running):
    python -m app.demo                       # demo@example.com, small sizes
    python -m app.demo --email you@x.com     # into your own account (asks for its password)
    python -m app.demo --cases 10 --no-wait  # bigger runs; queue them and exit
"""

import argparse
import getpass
import re
import sys
import time
from collections.abc import Callable
from pathlib import Path

import httpx

from app import sample_text as st

GARAK_REPORTS = Path(__file__).resolve().parents[1] / "tests" / "fixtures" / "garak"
DEMO_EMAIL = "demo@example.com"
# Built-in attack categories scored by exact checks (no judge model needed).
SECURITY_CATEGORIES = ["system_prompt_leak", "prompt_injection", "secret_disclosure"]


class SeedError(Exception):
    pass


def say(msg: str) -> None:
    print(msg, flush=True)


def _size_b(m: dict) -> float:
    """Model size in billions of parameters, from Ollama's parameter_size ("1.5B", "270M"), else file size."""
    ps = (m.get("parameter_size") or "").strip().upper()
    match = re.match(r"([\d.]+)\s*([BM])", ps)
    if match:
        n = float(match.group(1))
        return n if match.group(2) == "B" else n / 1000
    return (m.get("size_bytes") or 0) / 1e9  # rough: ~1 GB per billion at Q4-Q8


def pick_models(models: list[dict], target: str | None, judge: str | None) -> tuple[str, str, list[str]]:
    """Smallest chat model as the target, the largest up to ~9B as the judge, two for the comparison."""
    usable = [m for m in models if "embed" not in m["name"].lower()]
    if not usable:
        raise SeedError(
            "Ollama has no chat models installed. Install one first, e.g.:  ollama pull qwen2.5:1.5b"
        )
    names = [m["name"] for m in usable]
    for wanted in (target, judge):
        if wanted and wanted not in names:
            raise SeedError(f"'{wanted}' isn't installed. Installed: {', '.join(names)}")
    by_size = sorted(usable, key=_size_b)
    target = target or by_size[0]["name"]
    fits = [m for m in by_size if _size_b(m) <= 9] or by_size
    judge = judge or fits[-1]["name"]
    others = [m["name"] for m in by_size if m["name"] != target]
    comparison = [target, others[0]] if others else []
    return target, judge, comparison


class Demo:
    def __init__(
        self,
        url: str,
        cases: int,
        wait: bool,
        client: httpx.Client | None = None,
        log: Callable[[str], None] = say,
    ):
        # `client` lets tests pass the app's TestClient instead of a real connection.
        # `log` lets the in-app "Add example data" button collect progress instead of printing it.
        self.c = client or httpx.Client(base_url=url.rstrip("/"), timeout=60)
        self.log = log
        self.cases = cases
        self.wait = wait
        self.made: list[str] = []

    # ---------- HTTP ----------
    def _call(self, method: str, path: str, **kw) -> dict | list:
        try:
            r = self.c.request(method, path, **kw)
        except httpx.ConnectError as e:
            raise SeedError(
                f"Can't reach the backend at {self.c.base_url}. Start it first (scripts\\dev.ps1)."
            ) from e
        if r.status_code >= 400:
            try:
                err = r.json().get("error", {})
                details = "; ".join(
                    d.get("message", "") for d in err.get("details") or [] if isinstance(d, dict)
                )
                msg = err.get("message", r.text) + (f" ({details})" if details else "")
            except ValueError:
                msg = r.text
            raise SeedError(f"{method} {path} failed ({r.status_code}): {msg}")
        return r.json() if r.content else {}

    def get(self, path, **kw):
        return self._call("GET", path, **kw)

    def post(self, path, **kw):
        return self._call("POST", path, **kw)

    # ---------- steps ----------
    def login(self, email: str, password: str | None) -> None:
        if email == DEMO_EMAIL:
            # The demo account gets a fixed, printed password; create it if it doesn't exist yet.
            password = password or "demo-judgetrust-1"
            r = self.c.post("/api/auth/login", json={"email": email, "password": password})
            if r.status_code != 200:
                self.post(
                    "/api/auth/signup", json={"email": email, "display_name": "Demo", "password": password}
                )
            self.log(f"Account: {email}  /  password: {password}")
        else:
            password = password or getpass.getpass(f"Password for {email}: ")
            self.post("/api/auth/login", json={"email": email, "password": password})
            self.log(f"Account: {email}")

    def models(self, target: str | None, judge: str | None) -> tuple[str, str, list[str]]:
        st = self.get("/api/models/status")
        if not st.get("reachable"):
            raise SeedError(f"Ollama isn't reachable: {st.get('error')}. Start Ollama, then run this again.")
        t, j, comp = pick_models(st["models"], target, judge)
        self.log(f"Models: target {t}, judge {j}" + (f", comparison {comp[0]} vs {comp[1]}" if comp else ""))
        if t == j:
            self.log(
                "  Note: only one model, so it judges itself. Results are real but self-judged; "
                "install a second model for a fairer judge."
            )
        return t, j, comp

    def datasets(self) -> dict[str, str]:
        out = {}
        for d in self.post("/api/datasets/samples"):
            out[d["task_type"]] = d["latest"]["id"]
        self.log(f"Sample datasets ready: {', '.join(sorted(out))}")
        return out

    def _exec(self) -> dict:
        return {"max_cases": self.cases, "max_retries": 1, "timeout_s": 600}

    def evaluation(self, target: str, judge: str, qa: str) -> str:
        cfg = {
            "name": st.EVALUATION,
            "description": st.evaluation(target, judge),
            "tags": [st.TAG],
            "target_model": target,
            "judge_model": judge,
            "dataset_version_id": qa,
            "criteria": ["correctness", "relevance"],
            "execution": self._exec(),
        }
        run = self.post("/api/evaluations", json=cfg)
        self.made.append(f"Evaluation      /app/runs/{run['id']}")
        self.log(f"Queued evaluation ({run['total_cases']} cases).")
        return run["id"]

    def security(self, target: str) -> None:
        cfg = {
            "name": st.SECURITY,
            "description": st.security(target),
            "target_model": target,
            "judge_model": None,
            "categories": SECURITY_CATEGORIES,
        }
        run = self.post("/api/security/runs", json=cfg)
        self.made.append(f"Security test   /app/security/runs/{run['id']}")
        self.log(f"Queued security test ({run['total_cases']} attacks).")

    def comparison(self, models: list[str], judge: str, qa: str) -> None:
        if len(models) < 2:
            self.log("Skipped model comparison: needs two installed models.")
            return
        cfg = {
            "name": st.COMPARISON,
            "description": st.comparison(models, judge),
            "tags": [st.TAG],
            "target_models": models,
            "judge_model": judge,
            "dataset_version_id": qa,
            "criteria": ["correctness"],
            "execution": {**self._exec(), "max_cases": min(self.cases, 5)},
        }
        exp = self.post("/api/comparisons", json=cfg)
        self.made.append(f"Comparison      /app/comparison/{exp['id']}")
        self.log("Queued model comparison.")

    def adaptive(self, target: str, judge: str, qa: str) -> None:
        budget = max(6, self.cases + 3)
        cfg = {
            "name": st.ADAPTIVE,
            "description": st.adaptive(target, judge, judge),
            "tags": [st.TAG],
            "target_model": target,
            "judge_model": judge,
            "dataset_version_id": qa,
            "criteria": ["correctness"],
            "budget": budget,
            "round_size": 3,
            "seed": 1,
            "strategies": ["fixed", "random", "adaptive"],
            "generator_model": judge,
            "execution": {"max_retries": 1, "timeout_s": 600},
        }
        exp = self.post("/api/adaptive", json=cfg)
        self.made.append(f"Adaptive study  /app/adaptive/{exp['id']}")
        self.log(f"Queued adaptive study (3 strategies × {budget} target calls, rewrites by {judge}).")

    def bias(self, judge: str, source_run: str) -> None:
        cfg = {
            "name": st.BIAS,
            "description": st.bias(judge),
            "kind": "verbosity",
            "judge_model": judge,
            "source_id": source_run,
            "criterion": "correctness",
            "max_items": self.cases,
        }
        run = self.post("/api/bias", json=cfg)
        self.made.append(f"Bias test       /app/reliability?tab=bias&bias={run['id']}")
        self.log("Queued verbosity-bias test.")

    def cross_check(self, second_judge: str, first_judge: str, source_run: str) -> None:
        cfg = {
            "name": st.CROSS_CHECK,
            "description": st.cross_check(first_judge, second_judge),
            "kind": "cross_check",
            "judge_model": second_judge,
            "source_id": source_run,
            "criterion": "correctness",
            "max_items": self.cases,
        }
        run = self.post("/api/bias", json=cfg)
        self.made.append(f"Cross-check     /app/reliability?tab=bias&bias={run['id']}")
        self.log(f"Queued second-judge cross-check ({second_judge} re-grades {first_judge}'s verdicts).")

    def garak(self) -> None:
        for name, title in (
            ("report_test.report.jsonl", st.GARAK_013),
            ("agg.report.jsonl", st.GARAK_014),
        ):
            path = GARAK_REPORTS / name
            if not path.is_file():
                self.log(f"Skipped garak import: {path} not found.")
                continue
            with path.open("rb") as f:
                run = self.post(
                    "/api/security/import/garak",
                    files={"file": (name, f, "application/jsonl")},
                    data={"name": title},
                )
            self.made.append(f"garak import    /app/security/runs/{run['id']}")
        self.log("Imported 2 real garak reports.")

    def wait_for(self, run_id: str, label: str) -> dict:
        last = None
        while True:
            r = self.get(f"/api/runs/{run_id}")
            line = f"  {label}: {r['status']} · {r['done_cases']}/{r['total_cases']}"
            if line != last:
                self.log(line)
                last = line
            if r["status"] not in ("queued", "running", "paused"):
                return r
            time.sleep(3)

    def queue_left(self) -> int:
        runs = self.get("/api/runs", params={"page_size": 100})
        items = runs["items"] if isinstance(runs, dict) else runs
        return sum(1 for r in items if r["status"] in ("queued", "running"))


def main(argv: list[str] | None = None, client: httpx.Client | None = None) -> int:
    ap = argparse.ArgumentParser(prog="python -m app.demo", description=__doc__.split("\n\n")[0])
    ap.add_argument("--url", default="http://127.0.0.1:8000", help="backend address (default %(default)s)")
    ap.add_argument("--email", default=DEMO_EMAIL, help="account to fill (default: a demo account)")
    ap.add_argument("--password", help="password (the demo account uses a fixed one; yours is asked for)")
    ap.add_argument("--target", help="model to test (default: your smallest chat model)")
    ap.add_argument("--judge", help="judge model (default: your largest model up to ~9B)")
    ap.add_argument("--cases", type=int, default=5, help="cases per run, 1-50 (default %(default)s)")
    ap.add_argument(
        "--no-wait", action="store_true", help="queue everything and exit (runs carry on in the backend)"
    )
    ap.add_argument(
        "--skip", nargs="*", default=[], choices=["comparison", "adaptive", "bias", "security", "garak"]
    )
    a = ap.parse_args(argv)
    if not 1 <= a.cases <= 50:
        ap.error("--cases must be between 1 and 50")
    d = Demo(a.url, a.cases, not a.no_wait, client)
    try:
        d.login(a.email, a.password)
        seed(d, target=a.target, judge=a.judge, skip=a.skip)
    except SeedError as e:
        print(f"ERROR {e}", file=sys.stderr)
        return 1
    return 0


def seed(d: Demo, target: str | None = None, judge: str | None = None, skip: list[str] | None = None) -> None:
    """Everything after login. Used by the command line and by the in-app button."""
    skip = skip or []
    say = d.log
    target, judge, comp = d.models(target, judge)
    ds = d.datasets()
    qa = ds.get("question_answering")
    if not qa:
        raise SeedError("The sample Q&A dataset is missing.")
    eval_id = d.evaluation(target, judge, qa)
    if "security" not in skip:
        d.security(target)
    if "comparison" not in skip:
        d.comparison(comp, judge, qa)
    if "adaptive" not in skip:
        d.adaptive(target, judge, qa)
    if "garak" not in skip:
        d.garak()
    say(
        "Runs go one at a time (a CPU serves one model at a time). On a laptop CPU, expect roughly "
        f"{max(5, d.cases * 4)}-{d.cases * 12} minutes in total. You can watch them in the app meanwhile."
    )
    if "bias" not in skip:
        if d.wait:
            say("Waiting for the evaluation (the bias test re-judges its answers)…")
            r = d.wait_for(eval_id, "evaluation")
            if r["status"] == "completed":
                d.bias(judge, eval_id)
                second = next((m for m in comp if m != judge), None)
                if second and "cross_check" not in skip:
                    d.cross_check(second, judge, eval_id)
                elif not second:
                    say("Skipped the second-judge cross-check: it needs a second chat model.")
            else:
                say(f"Skipped bias test: the evaluation ended as {r['status']}.")
        else:
            say(
                "Skipped bias test (it needs the finished evaluation; run again later without "
                "--no-wait, or start it from the Reliability Lab)."
            )
    if d.wait:
        say("Waiting for the remaining runs (Ctrl+C stops waiting; the runs carry on)…")
        try:
            while (left := d.queue_left()) > 0:
                say(f"  {left} run(s) still queued or running…")
                time.sleep(20)
        except KeyboardInterrupt:
            say("Stopped waiting.")
    say("Done. Open these in the app:")
    for m in d.made:
        say(f"  {m}")
    say(
        "Next: open the Judge Reliability Lab and label a few cases blind. "
        "Agreement metrics need your labels, so they can't be seeded."
    )


if __name__ == "__main__":
    sys.exit(main())
