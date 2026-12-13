# Architecture

JudgeTrust is two local processes and one file:

```
 Browser ──HTTP/WebSocket──▶ Vite dev server (5173) ──proxy /api──▶ FastAPI backend (8000)
                                                                     │        │
                                                       SQLite file ◀─┘        └─▶ Ollama (11434)
                                                  backend/data/judgetrust.db        local models
```

Nothing leaves the machine. The only optional outside tool is Promptfoo (see [SECURITY.md](SECURITY.md)).

## Backend (`backend/app`)

| Folder | What's in it |
|---|---|
| `api/routes/` | One file per area: `auth`, `datasets`, `evaluations`, `runs`, `reliability`, `bias`, `comparisons`, `security`, `adaptive`, `overview`, `settings`, `models`, `health`, and the `ws` live-update socket |
| `services/` | The logic behind the routes. Routes only parse input and call a service |
| `jobs/runner.py` | The single background worker that executes runs |
| `adapters/` | `ModelAdapter` interface and the Ollama client (the only thing that talks to Ollama) |
| `evaluation/` | Criteria, judge prompts and JSON-schema parsing, bias experiment builders |
| `stats/` | Wilson intervals, kappa (with SE), PABAK, McNemar, F1 bootstrap, calibration |
| `security/` | Built-in attack suite (YAML), detectors, Promptfoo integration, garak report import |
| `adaptive/` | Template mutations and the fixed / random / adaptive strategies |
| `reports/` | Markdown and HTML reports, each with a limitations section |
| `models/` | SQLAlchemy tables; schema changes go through Alembic (`alembic/versions/`) |
| `core/` | Settings (`JT_` env vars), database, errors, event bus, origin check, password hashing |

### Data model

```
users ─ sessions
  └─ workspaces ─ app_settings
       ├─ datasets ─ dataset_versions ─ dataset_items          (versions are immutable)
       └─ experiments ─ runs ─ test_cases ─┬─ model_responses     (every model call, raw)
                          │                ├─ judge_evaluations   (one per criterion)
                          │                ├─ human_annotations   (your blind labels)
                          │                ├─ judge_reveals       (when you saw the judge first)
                          │                └─ security_results
                          ├─ execution_logs
                          └─ recheck_tasks                        (consistency re-checks)
```

A run stores a frozen copy of its whole configuration (`runs.config`) and a hash of it, so a finished
run always says exactly what produced it: models with their digests, dataset version, prompts, options.

### How a run executes

The runner is one asyncio task. It takes queued runs oldest first, one at a time, because a CPU-only
machine can't serve two models at once.

1. **Target phase:** every case gets an answer from the target model. Each call is saved before the next.
2. **Unload** the target model, so the judge has the memory.
3. **Judge phase:** each answer is judged per criterion with a JSON schema. Unreadable output gets one
   repair prompt, then becomes `indeterminate` (never a pass).

Pause, resume, cancel and retry-errors work at case boundaries. If the backend stops mid-run, the run is
marked `interrupted` at the next start and can be resumed. Run kinds change the phases:

| Kind | Phases |
|---|---|
| evaluation, comparison | target → judge (a comparison is one run per model, same frozen settings) |
| security | target → detectors (+ judge for harmful requests), or one Promptfoo process |
| adaptive | rounds of plan → (generator rewrites, if a generator is set) → target → judge; each round sees the verdicts before it |
| bias | judge only: the same answer padded, or two answers in both orders |

Progress goes out as events on an in-process bus to WebSocket subscribers in the same workspace. A slow
browser never blocks the runner: its events are dropped and it refetches.

## Frontend (`frontend/src`)

| Folder | What's in it |
|---|---|
| `pages/` | One component per route; every page is lazy-loaded |
| `features/` | Bigger pieces shared by pages: dataset import, the evaluation wizard, the run page tabs, the Reliability Lab tabs |
| `components/` | UI kit (shadcn-style), data components, layout, and `three/` for the 3D scenes |
| `lib/` | API client and TanStack Query hooks per area |
| `stores/` | Zustand: theme, 3D quality, reduced motion |

3D is always optional. It's off when WebGL is missing, when Settings says off, or if the scene fails,
and every 3D view has a 2D or keyboard-accessible equivalent. three.js is loaded only on pages that show it.

## Statistics

Every metric is computed from stored rows and shown with n and a 95% interval. Below the minimum
sample, the UI shows "insufficient evidence" rather than a number. Definitions and formulas:
[METRICS.md](METRICS.md).

## Tests

| Layer | Tool | Notes |
|---|---|---|
| Backend | pytest | Uses an Ollama test double (`tests/fake_ollama.py`); `-m ollama` runs one real case |
| Metrics | pytest | Hand-checked fixtures in `tests/fixtures/metrics/`, cross-checked against statsmodels |
| Frontend | Vitest + Testing Library | API mocked per test |
| End to end | Playwright | Starts its own backend (8001), Ollama double (11435) and frontend (5174) |

`scripts/test.ps1` runs all of them, plus ruff, the TypeScript check, a migrations check and a build.
