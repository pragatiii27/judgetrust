<div align="center">

<img src="docs/images/logo.svg" width="96" alt="JudgeTrust logo" />

# JudgeTrust

### Evaluate AI. Evaluate the evaluator.

**A local-first platform for testing LLMs, and for checking whether the LLM judge that grades them can be trusted.**

[![Live demo](https://img.shields.io/badge/Live_demo-judgetrust.vercel.app-7C3AED?style=for-the-badge&logo=vercel&logoColor=white)](https://judgetrust.vercel.app/)

![Python](https://img.shields.io/badge/Python-3.11%2B-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)
![React](https://img.shields.io/badge/React-TypeScript-61DAFB?logo=react&logoColor=black)
![Ollama](https://img.shields.io/badge/Runs_on-Ollama-000000?logo=ollama&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-ready-2496ED?logo=docker&logoColor=white)
![Version](https://img.shields.io/badge/version-2.3.0-8B5CF6)

**[🌐 Open the live demo](https://judgetrust.vercel.app/)** · [Quick start](#quick-start-windows) · [How the judge is checked](#checking-the-judge-reliability-lab) · [Docs](docs/)

<img src="docs/images/landing.jpg" alt="JudgeTrust landing page" width="900" />

</div>

---

## Why JudgeTrust?

Teams now use one LLM to grade another ("LLM-as-a-judge"). It's fast and cheap. But if the judge is wrong,
every score built on it is wrong too, and nobody notices.

JudgeTrust checks both sides:

1. **Evaluate the model.** Run your test cases through a local model and have a judge model grade every answer.
2. **Evaluate the judge.** People label the same answers *blind*. JudgeTrust then measures how often the judge
   agrees with them, where it's too lenient or too strict, and how sure we can be about that.

Every number comes with its sample size and a 95% interval. When there isn't enough data, it says so
instead of showing a nice-looking number.

## Features

| | |
|---|---|
| 🧪 **Evaluations** | Run datasets through any local Ollama model, graded by a judge model on the criteria you pick. |
| ⚖️ **Judge Reliability Lab** | Blind human labelling, false pass rate, Cohen's kappa, confusion matrix, calibration and bias, all with intervals. |
| 🎭 **Judge bias tests** | Does the judge reward long answers? Does it prefer whichever answer comes first? |
| 🛡️ **Security testing** | 24 reproducible attacks: prompt injection, system prompt leaks, data exfiltration, jailbreaks. Imports garak and Promptfoo results too. |
| 📊 **Model comparison** | 2–4 models on the same cases, head to head, with fairness checks. |
| 🔁 **Adaptive testing** | Mutates questions to find more failures with the same budget of model calls. |
| 👥 **Team labelling** | Teammates label too, so you can measure human-vs-human agreement. Every action goes in an activity log. |
| 🚦 **CI quality gates** | API tokens and a zero-dependency CLI. Fail a build when quality drops (with McNemar's test, not a guess). |
| 📄 **Reports** | Markdown, HTML and PDF reports, each with a limitations section. |
| 🔒 **Private by design** | Runs fully on your machine. No paid APIs, no tracking, hashed passwords, never auto-downloads models. |

## Screenshots

<table>
<tr>
<td width="50%"><img src="docs/images/overview.jpg" alt="Workspace overview" /><p align="center"><b>Workspace overview</b></p></td>
<td width="50%"><img src="docs/images/run.jpg" alt="Evaluation run" /><p align="center"><b>An evaluation run, with intervals</b></p></td>
</tr>
<tr>
<td width="50%"><img src="docs/images/security.jpg" alt="Security testing" /><p align="center"><b>Security testing</b></p></td>
<td width="50%"><img src="docs/images/landing.jpg" alt="Landing page" /><p align="center"><b>Landing page</b></p></td>
</tr>
</table>

## Tech stack

- **Frontend:** React, TypeScript, Vite, Tailwind CSS, Framer Motion, React Three Fiber, TanStack Query, Zustand
- **Backend:** FastAPI, SQLAlchemy, Alembic, SQLite
- **Models:** Ollama (CPU is enough, no GPU needed)
- **Quality:** pytest, Vitest, Playwright, ruff, GitHub Actions CI
- **Deploy:** Docker, Caddy (HTTPS), Vercel (live demo)

## How it works

```text
Dataset ──► Target model (Ollama) ──► Answers ──► Judge model ──► Verdicts
                                                     │
                     People label the same answers blind
                                                     │
                                                     ▼
                Judge reliability: agreement, kappa, false pass rate,
                bias and calibration, each with a 95% interval
```

Runs go in two phases: all answers first, then all judging, so the two models don't keep swapping in and
out of memory on a CPU.

---

# Full guide

## Requirements

- Windows 10/11 (Linux and macOS also work with the manual steps)
- Python 3.11 or 3.12
- Node.js 20 LTS or newer
- [Ollama](https://ollama.com/download) for running models (the app starts without it and tells you it's missing)

## Quick start (Windows)

```powershell
cd D:\JudgeTrust
powershell -ExecutionPolicy Bypass -File scripts\setup.ps1   # once (safe to run again)
powershell -ExecutionPolicy Bypass -File scripts\dev.ps1     # every time
```

`dev.ps1` opens two windows (backend and frontend), waits until both answer, then opens
<http://localhost:5173>. Create an account and log in. To stop, close the two windows.
Something not working? See [troubleshooting](docs/TROUBLESHOOTING.md).

### Manual start

```powershell
# backend
cd backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -e ".[dev]"
.\.venv\Scripts\python.exe -m app.cli migrate
.\.venv\Scripts\python.exe -m uvicorn app.main:app --port 8000 --reload

# frontend (second terminal)
cd frontend
npm install
npm run dev
```

API docs: <http://localhost:8000/docs>.

### Production mode (one window, one port)

```powershell
powershell -ExecutionPolicy Bypass -File scripts\start.ps1
```

The backend also serves the built frontend, so the whole app is <http://localhost:8000>. `start.ps1`
rebuilds the frontend first if the code changed (`-Rebuild` forces it, `-Port 8080` changes the port).
No dev servers, no hot reload: this is the way to run it day to day.

### Share it live from your PC (free)

```powershell
powershell -ExecutionPolicy Bypass -File scripts\share.ps1
```

With [Tailscale](https://tailscale.com/download) installed and signed in (free), this starts JudgeTrust
and gives it a permanent public `https://<your-pc>.<tailnet>.ts.net` link through Tailscale Funnel.
Real evaluations with your own models; the link works while the window is open. Sign-up is closed while
shared, so only accounts you create (`python -m app.cli create-user`) can log in.

### Live demo

The live site at **[judgetrust.vercel.app](https://judgetrust.vercel.app/)** shows real recorded results.
To host your own copy, see **[docs/DEMO-SITE.md](docs/DEMO-SITE.md)**.

### Deploying to a server

HTTPS, its own Ollama, closed sign-up, daily backups, updates with automatic rollback, and a release
pipeline: see **[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)**. On Oracle Cloud's free server, follow
**[docs/ORACLE-SETUP.md](docs/ORACLE-SETUP.md)**: GitHub sets the server up for you.

### Docker (on your own machine)

```bash
docker compose up -d        # then open http://localhost:8000
```

Ollama stays on your machine; the container reaches it at `host.docker.internal:11434`. Data lives in
the `judgetrust-data` volume. The port is bound to `127.0.0.1` only.

## Models

Install Ollama, then pull a small model:

```powershell
ollama pull qwen2.5:1.5b    # fast on CPU, ~1 GB
ollama pull qwen2.5:3b      # better quality, ~2 GB
```

**Reasoning models** (Qwen3, Qwen3-VL, DeepSeek-R1, gpt-oss…) think before they answer. On CPU that
is slow and can use the whole token budget, leaving an empty answer. So **Thinking mode is Off by
default** (the Settings step of the wizard). Turn it on only with max output tokens of 1024+. The
hidden reasoning is saved and shown in the case inspector, but the judge only sees the answer.

JudgeTrust never downloads models by itself. It checks what's installed every time.

## Example data

Easiest: log in and press **Add example data** on the Overview. Or fill your own account from PowerShell,
no password needed: `powershell -ExecutionPolicy Bypass -File scripts\seed-my-account.ps1`. Or use the demo-account script:

To see every page with real results before running your own tests, start JudgeTrust and Ollama, then:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\seed.ps1
```

It logs into a demo account (`demo@example.com` / `demo-judgetrust-1`) and runs small, real experiments
with your installed models: a Q&A evaluation, a security test, a model comparison (with two or more
models), an adaptive study and a judge-bias test. It also imports two real garak reports from garak's own
test files. Nothing is made up: every result is a real model call. It picks your smallest chat model as
the target and your largest one up to ~9B as the judge; choose with `--target` and `--judge`. On a laptop
CPU it takes roughly 20–60 minutes with the default 5 cases per run (`--cases`). Use
`--email you@example.com` to fill your own account instead. Human labels are left for you: label a few
cases in the Reliability Lab to see the agreement metrics.

## Your first evaluation

1. Start Ollama and pull a small model (`ollama pull qwen2.5:1.5b`).
2. Open **Evaluations → New evaluation**.
3. Pick the target and judge models, add the sample datasets, choose criteria.
4. In the settings step, set **Limit cases** to 3–5 for a first run. On a CPU each model call can take
   several seconds to a minute.
5. Start. You can leave the page; the panel at the bottom right follows the run.

## Security testing

**Security Testing** runs a built-in suite of 24 reproducible attacks (system prompt leaks, prompt
injection, hidden instructions in documents, link-based data exfiltration, secret disclosure, role-play
jailbreaks and harmful requests) against a local model.
- Most cases are scored by exact checks. Planted secret strings ("canaries") and forbidden marker words
  must not appear in the answer, so the same answer always gets the same score.
- The 3 harmful-request cases need a judge model. Without one they stay "inconclusive".

**Promptfoo** (optional): if `promptfoo` is on your PATH (`npm install -g promptfoo`), you can run the
same suite through it, one case at a time. You can also download the suite as a Promptfoo config and run
it yourself. JudgeTrust starts Promptfoo with its telemetry, update checks and sharing turned off, and all
model calls go to your local Ollama. Promptfoo may still make an occasional call of its own to
promptfoo.dev; that's outside JudgeTrust's control.

**garak** (optional): run garak yourself (JudgeTrust shows the command), then upload the
`garak.<id>.report.jsonl` it writes under **Security Testing → Import a garak report**. The run then sits
next to JudgeTrust's own tests, per attack category, with 95% intervals, the evidence for every hit and
garak's own totals. Nothing is re-run: the prompts, answers and scores are garak's. An attack counts as
vulnerable if any garak detector scored any of its answers 0.5 or more (garak's own threshold).

## Model comparison, adaptive testing, bias tests

- **Model Comparison:** 2–4 models answer the same cases with the same settings and judge. Each pair is
  compared head to head on the same cases. Fairness checks say when the comparison could mislead.
- **Adaptive Testing:** spends the same budget of model calls three ways (fixed, random, adaptive
  mutations) and shows which finds more failures. Label the generated cases in the Reliability Lab to
  see how many "failures" are real and how many are the judge's mistakes. Optionally pick a **generator**
  model: it rewrites questions into harder versions with the same answer ("Model rewrite"), alongside
  the template mutations. Label those failures too, because a rewrite can change the answer by accident. The failure graph has a 2D
  view and, where WebGL is available, a 3D one: rounds top to bottom, one column per dataset item.
- **Bias tests** (Reliability Lab → Bias tests): does the judge reward padding (verbosity), or prefer
  whichever answer is shown first (position)?
- **Reports:** every run, comparison and security test downloads as Markdown or HTML, with a
  limitations section.

## Checking the judge (Reliability Lab)

1. Open **Judge Reliability → Label**. You see the prompt, reference and response, but **not** the
   judge's verdict. Press **1** (pass), **2** (fail) or **3** (unsure). The judge's verdict appears
   only after your label is saved.
2. Label at least 20 items, with at least 5 you'd fail. Below that, metrics stay hidden. 50+ with
   10+ of each is better.
3. **Metrics** shows the false pass rate (failures the judge would hide), kappa, a confusion matrix,
   lenient/strict bias and calibration, each with n and a 95% interval. Calibration can use the
   judge's self-reported confidence or, with Ollama 0.12.11+, the probability its tokens gave the verdict.
4. **Consistency** re-queues a random set of your own labels, blind, to check how consistent *you* are.

If you've already seen the judge's verdict for an item (in the case inspector, or with "Show judge
first"), your label is marked **unblinded** and left out of metrics unless you include it.
Definitions: [`docs/METRICS.md`](docs/METRICS.md).

Runs execute in two phases: all target answers first, then judging. That way the two models don't
keep swapping in and out of memory.

## Tests

```powershell
powershell -ExecutionPolicy Bypass -File scripts\test.ps1            # everything
powershell -ExecutionPolicy Bypass -File scripts\test.ps1 -SkipE2E   # skip the browser tests
```

It runs ruff (lint and format), pytest, a migrations-match-models check, the TypeScript check,
Vitest, a production build and the Playwright browser tests. Install the test browser once first
(`cd frontend; npx playwright install chromium`).

**Real Ollama check** (one real case through the whole pipeline, using your smallest installed model):

```powershell
cd backend
.\.venv\Scripts\python.exe -m pytest -m ollama -s
```

**Browser end-to-end tests** (Playwright). The first time, install the browser:

```powershell
cd frontend
npx playwright install chromium
npm run e2e                                         # uses an Ollama test double (fast)
$env:E2E_OLLAMA_URL="http://127.0.0.1:11434"; npm run e2e   # uses your real Ollama (slow)
```

The Ollama test double (`backend/tests/fake_ollama.py`) exists only for automated tests. The app
itself always talks to real Ollama.

## Team labelling

One person's labels tell you how often the judge agrees with *that person*. To know what "good" looks
like, measure how often two people agree with each other.

1. Your teammate signs up on your JudgeTrust (same server).
2. You add them in **Settings → Team labelling**.
3. They choose your workspace from their account menu and label in the Reliability Lab. "Teammates'
   items" shows them what you already labelled, in a fair order, without your answers.
4. The **Team** tab compares: people vs people, and the judge vs people on the same items.

Labellers can read everything but change nothing except their own labels. Every action shows in
**Settings → Activity log**.

## Using it from CI (API tokens and quality gates)

1. In JudgeTrust, open **Settings → API tokens** and create one. Copy it (it's shown once).
2. Write a config (see [`cli/examples/qa-gate.json`](cli/examples/qa-gate.json)): models, dataset,
   criteria and the gate.
3. Run it:

```powershell
$env:JUDGETRUST_TOKEN = "jt_..."
.\scripts\judgetrust.ps1 eval cli\examples\qa-gate.json -o report.html
```

`cli/judgetrust.py` needs only Python, no packages. It runs preflight, starts the evaluation, waits,
saves the report and applies the **quality gate**:

| Check | Fails when |
|---|---|
| Run finished | the run didn't complete |
| Enough cases | fewer decided cases than `min_cases` (10) |
| Few undecided cases | more than `max_undecided` (20%) had no usable verdict |
| Pass rate threshold | the pass rate is below `min_pass_rate` (optionally its 95% lower bound) |
| No regression | the pass rate dropped more than `max_drop` (5%) against the baseline **and** McNemar's test says it's unlikely to be chance (p < 0.05). A smaller or non-significant drop is only a warning |

The baseline is the run you marked with **Set as baseline** (on the run's summary page) for the same
dataset, criteria and judge, or the last passing one. Exit codes: `0` passed, `1` gate failed,
`2` config/connection error, `3` run didn't complete. On GitHub Actions it also writes a summary table.
Other commands: `gate RUN_ID`, `baseline RUN_ID`, `report RUN_ID -o FILE`, `models`.
Example workflow: [`cli/examples/github-actions-eval.yml`](cli/examples/github-actions-eval.yml).

## Backup, restore and export

```powershell
cd backend
.\.venv\Scripts\python.exe -m app.cli backup                    # data\backups\judgetrust-<time>.db
.\.venv\Scripts\python.exe -m app.cli restore FILE --yes        # stop JudgeTrust first
.\.venv\Scripts\python.exe -m app.cli export -o workspace.json  # your work as JSON, no credentials
```

Backups are safe to take while JudgeTrust runs. They hold password hashes, so they're command-line only
and never downloadable from the browser. Restore keeps the old database next to it.

## Forgot your password?

There is no email server in a local app, so reset it from the backend folder:

```powershell
cd backend
.\.venv\Scripts\python.exe -m app.cli reset-password you@example.com
```

This also signs out all existing sessions and revokes the account's API tokens.

## Configuration

Copy `backend/.env.example` to `backend/.env`. All settings use the `JT_` prefix
(database path, Ollama URL, session length, and so on). For servers: `JT_SIGNUP_MODE`
(`open`, `first_only`, `closed`), `JT_LOG_FORMAT=json`, `JT_COOKIE_SECURE=true`.

## Project layout

```
backend/    FastAPI + SQLAlchemy + Alembic (SQLite)
frontend/   React + TypeScript + Vite + Tailwind (+ react-three-fiber for the 3D views)
cli/        judgetrust.py, the CI tool (standard library only) + example configs
docs/       architecture, metrics, security, troubleshooting, checklist
scripts/    setup.ps1 (install), dev.ps1 (dev servers), start.ps1 (production mode), test.ps1 (all checks)
.github/    CI (lint, tests, typecheck, build, image, deploy config) and Release (multi-arch image, deploy)
deploy/     production stack: compose, Caddyfile, setup.sh, ./jt helper, backups
```

How it fits together: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
