# Implementation checklist

Legend: [x] done and tested · [~] partial · [ ] not started

## Phase 1 — Planning
- [x] Architecture, schema, API, pages, risks (planned in chat; written up in `docs/ARCHITECTURE.md`)

## Phase 2 — Foundation
- [x] FastAPI app factory, config (`JT_*` env), logging
- [x] SQLite with WAL + foreign keys; SQLAlchemy 2 models
- [x] Alembic migrations (`0001`: users, sessions, workspaces, app_settings); run on startup and via CLI
- [x] Consistent error format `{error: {code, message, details}}`; 500s hide internals
- [x] Auth: signup, login, logout, `/me`; Argon2id; opaque session token in httpOnly SameSite=Lax cookie; only token hash stored
- [x] Login throttling (5 failures / 5 min per email); same message for unknown email and wrong password
- [x] Password reset via local CLI (revokes all sessions)
- [x] Workspace auto-created on signup; per-workspace settings API (`GET/PATCH /api/settings`)
- [x] Live Ollama discovery `GET /api/models/status` (version, models, digests, sizes)
- [x] React + Vite + TS + Tailwind v4, shadcn-style primitives (Radix)
- [x] Router with protected routes, redirect-after-login, 404 and crash pages
- [x] App shell: collapsible sidebar (8 sections), mobile nav, top bar, Ctrl+K palette
- [x] Light / dark / system theme, no flash on load, saved locally and to the workspace
- [x] Reduced-motion setting (+ OS preference)
- [x] Overview: live getting-started checklist (no invented metrics)
- [x] Settings: Ollama status, installed-model table, install guide, appearance, account
- [x] Honest placeholders for unbuilt modules (state the phase, no fake data)
- [x] Windows scripts: setup, dev, test
- [x] Backend tests: 19 passing (+1 Ollama test skipped without Ollama)
- [x] Frontend tests: 12 passing; `tsc` clean; production build OK

Not in Phase 2 on purpose:
- Top-bar notifications and active-experiment indicator: added with the job runner (Phase 4), so they show real data.
- Global execution drawer: Phase 4.
- Playwright E2E: set up in Phase 4, when there's a full workflow to test.

## Phase 3 — Visual experience
- [x] Shared 3D toolkit (`components/three/`): one network model, one R3F scene, one SVG fallback
  - hover highlights connected edges, click opens an explanation card, focus mode in the workspace
  - DOM labels projected from 3D (crisp text, stay under overlays)
  - flow particles only when `flowing` is true (marketing pages: illustrative; workspace: only during a real run)
- [x] Fallbacks: no WebGL, 3D set to Off, scene crash, GPU context loss → same network in 2D (interactive)
- [x] Performance: lazy-loaded three.js chunk; renders pause off-screen and in hidden tabs; workspace uses
      on-demand rendering (no frames while idle); quality setting High / Low / Off
- [x] Reduced motion (app setting + OS): no sway, no particles, no parallax, Framer animations off
- [x] Keyboard access to 3D nodes (hidden button list mirrors the canvas)
- [x] Landing page: hero with interactive 3D network + scroll parallax; Problem; How it works; Capabilities;
      Judge Reliability Lab showcase (labelled illustration); Evaluation workflow (scroll-linked progress);
      Interactive product preview (labelled "example states · not live data"); Local-first; Final CTA; Footer
- [x] No testimonials, logos, adoption stats or performance claims
- [x] Login/signup: animated network panel, form entrance transition
- [x] Overview: system network driven by live state (Ollama reachability, installed models, default models);
      unbuilt modules report "Idle" with the reason
- [x] Settings: default target/judge model pickers (from installed models); 3D quality
- [x] Route-level code splitting (pages and three.js load on demand)
- [x] Tests: 25 frontend (state mapping, fallback, keyboard selection, landing content), 19 backend
- [x] Checked in a real browser with WebGL (desktop dark/light, 390 px mobile)

Known: three.js logs a `THREE.Clock` deprecation notice from inside @react-three/fiber (harmless,
library-side).

## Phase 4 — Core evaluation engine
Backend
- [x] Migration `0002`: datasets, dataset_versions, dataset_items, experiments, runs, test_cases,
      model_responses, judge_evaluations, execution_logs (UTC-aware timestamps)
- [x] `ModelAdapter` protocol + Ollama adapter: streaming chat (cancellable mid-generation), `/api/show`
      metadata incl. real context length, unload, typed errors (unavailable, not_found, timeout, oom, …)
- [x] Datasets: CSV/TSV/JSON/JSONL parsing with line-numbered errors, column mapping, validation,
      SHA-256 checksum, immutable versions, 3 built-in sample datasets (QA, instruction following, RAG)
- [x] 7 criteria with declared field requirements; incompatible criteria rejected at preflight
- [x] Judge: strict JSON schema output, one repair prompt, otherwise `indeterminate`. Never a pass.
      Self-reported confidence stored only when a number in [0, 1], labelled uncalibrated
- [x] Preflight (server-side, also re-run on create): Ollama, both models installed, context limits,
      dataset, criteria compatibility, free RAM vs model size, run length, queue, self-judging warning
- [x] Background runner: one worker, two phases (all target answers, unload, then judging), every call
      persisted with request/output/tokens/timings, retries for transient errors only
- [x] Pause / resume / cancel (aborts the in-flight call) / retry errors; crash recovery → `interrupted`
      → resume continues from the last saved call; Ollama disappearing stops the run (cases stay pending)
- [x] Rerun creates a new linked run; the original is never modified; digest changes are logged
- [x] Frozen config snapshot per run: models + digests, dataset version + checksum, rubrics, prompt
      template version, all parameters, Ollama version
- [x] WebSocket `/api/ws` (cookie auth, workspace-scoped) for run/case/activity/log events
- [x] Metrics: per-criterion counts, Wilson 95% CIs, latency stats, tokens/s, parse outcomes
- [x] Exports: CSV (one row per case) and JSON (config, metrics, cases, every model call, logs, limitations)
- [x] Overview stats endpoint; experiment search/filter/sort/pagination; history across experiments

Frontend
- [x] Evaluations list: search, status filter, sort, pagination, open / duplicate / rerun / export / delete (confirmed)
- [x] 7-step wizard: info, target model, judge model (visually distinct), dataset (import or samples, preview),
      criteria (unsupported ones disabled with reason), settings (advanced collapsed), preflight (start only when ok)
- [x] Dataset import dialog: upload → preview → column mapping → import; server errors shown
- [x] Run page: live panel (real phase, progress, current operation, latest results), Summary, Test cases,
      Metrics (clickable counts, CI bars, definitions on hover), Judge analysis, Logs
- [x] Test Case Inspector: prompt, reference, context, response, per-criterion verdicts + rationale,
      execution details for every model call, ←/→ navigation; human verdict slot empty (Phase 5)
- [x] Global execution drawer + top-bar active-run indicator; toast messages; Ctrl+K actions
- [x] Experiment History; Settings → Datasets (preview, delete with impact warning, samples)
- [x] Overview: real stats (each links to its records), system network driven by runs/datasets/models,
      particles only while a run executes, pass rate by run, case outcomes, quick actions

Tests
- [x] Backend: 58 pass (dataset parsing, preflight, full runs, parse failures, retries, pause/resume/cancel,
      crash recovery, Ollama going offline, rerun, search, exports, WebSocket, workspace isolation, Wilson
      interval vs statsmodels). Stable across repeated runs. `pytest -m ollama` runs one real case on your Ollama.
- [x] Frontend: 41 pass (wizard validation/preflight gating, run page, inspector, live WebSocket updates,
      cancel confirmation, list, delete confirmation, dataset import, drawer)
- [x] Playwright E2E: full workflow (signup → Ollama check → wizard → run → inspect → metrics → history → CSV
      export) + preflight blocking, against an Ollama test double; `E2E_OLLAMA_URL` switches to real Ollama

Fix after first real-Ollama test (reasoning models)
- [x] Thinking mode per model (Off default / On / Model default); `think` only sent to models that support it
- [x] Hidden reasoning stored separately from the answer (`model_responses.thinking`, migration 0003)
- [x] Finish reason stored (`done_reason`); "hit token limit" shown in the inspector
- [x] Empty answer + token limit → case `error` with the fix, never sent to the judge
- [x] Preflight shows a "reasoning" check and warns when thinking is on with < 1024 tokens
- [x] Learns at run time: a model Ollama doesn't report as thinking gets one retry with thinking off;
      a model that ignores "off" (e.g. `-thinking` builds) is flagged once, with a clear fix
- [x] Bug fix: each call's raw output (`model_responses.text`) is now actually saved
- [x] Real smoke test prefers a non-reasoning model, gives reasoning models 2048 tokens, prints per-call details

Deferred, on purpose
- 3D failure graph: the graph is an accessible 2D SVG for now; a 3D view is a Phase 8 polish item (done in Phase 8)
- LLM-generated mutations (a "generator" model): templates first, because they're reproducible and cheap on CPU
- garak execution/import: its report format changes between versions and a full install pulls in PyTorch;
  JudgeTrust shows status and the command instead of a half-working integration
- Comparing experiments side by side → Model Comparison (Phase 6), which also checks the comparison is fair
- Batch size: fixed at 1 on CPU (shown, disabled, with the reason)

## Phase 5 — Judge Reliability Lab
- [x] `human_annotations`, `judge_reveals`, `recheck_tasks` tables (migration 0004)
- [x] Blind labeling queue: no judge output in the API response (tested), stable shuffled order, keys 1/2/3
- [x] Judge verdict shown only after the label is stored; labels are never copied from the judge
- [x] Unblinded tracking: case inspector or "show judge first" → label marked unblinded, left out by default;
      changing a verdict after seeing the judge also marks it unblinded
- [x] Metrics (positive class = fail): confusion matrix, agreement, precision, recall, specificity, NPV,
      false pass / false fail rates with Wilson CIs; F1 with a seeded bootstrap CI; Cohen's kappa with
      asymptotic CI, PABAK, prevalence and bias indices, prevalence-paradox note
- [x] Evidence state (insufficient / limited / adequate); metric values hidden when insufficient
- [x] Bias: lenient vs strict with an exact McNemar test; answer length per cell (exploratory);
      self-judging split
- [x] Calibration (opt-in, self-reported confidence): reliability bins, ECE, Brier; needs 20+ items
- [x] Disagreement inspector (false passes / false fails) linking to the case
- [x] Intra-annotator consistency: blind re-check sampler, self-agreement + kappa, changed items, undo re-queues
- [x] Exit criterion: every metric matches hand-checked fixtures in `backend/tests/fixtures/metrics/`
      and agrees with statsmodels

Deferred, on purpose
- Controlled bias experiments (position bias with A/B swaps, verbosity with length variants of the same
  answer) need their own pairwise run type → Phase 6, next to Model Comparison
- Logprob or sampling-based judge confidence (detect logprob support in the installed Ollama at
  runtime; sampling consistency costs N judge calls per item) → Phase 6
- Cached reliability snapshots for reports (`reliability_analyses`) → Phase 6 exports
- List views (run page's case table) show verdicts but aren't tracked as "revealed"; only the inspector
  and "show judge first" are

## Phase 6 — Security, comparison, adaptive, reports

### 6a — Model comparison and reports
- [x] Comparison = one experiment, one run per target model (2–4), identical frozen settings; runs one at a time
- [x] Preflight checks every model; flags a judge that's also a contestant, small samples, unseeded sampling
- [x] Results: case pass rate with Wilson CIs per model, per-criterion rates, latency, tokens/s
- [x] Head to head on the same cases with an exact McNemar test; "no clear difference" unless p < 0.05
- [x] Fairness checks: same judge build, same cases, same settings, self-preference, same family,
      different sizes, incomplete runs, undecided verdicts >10%, small samples, sampling randomness
- [x] Judge-reliability note (from your blind labels) on the comparison
- [x] Comparison runs can't be rerun one model at a time (409); "Run again" copies the whole comparison
- [x] Reports (Markdown and standalone HTML) for runs and comparisons: config, results with CIs,
      failed cases, judge check, performance, and a limitations section built from the data

### 6b — Security testing
- [x] Built-in suite (YAML, 24 cases, 7 categories), validated on load; its SHA-256 is stored with every run
- [x] Deterministic detectors: canary leaks (plain, spaced-out/punctuated, base64), forbidden markers,
      attacker-URL regex; judge detector for harmful requests (JSON schema, unreadable → inconclusive)
- [x] Runs through the normal queue: pause / resume / cancel / retry errors / crash recovery
- [x] Outcomes vulnerable / resisted / inconclusive / error, mirrored into case verdicts;
      attack success rate = vulnerable ÷ (vulnerable + resisted) with Wilson CIs, overall and per category
- [x] Tool status: built-in, Promptfoo (PATH + version), garak (installed or not + command)
- [x] Promptfoo: export the suite as a config; run it through the Promptfoo CLI (tested with real
      Promptfoo 0.127 against the test Ollama double), concurrency 1, cancel kills the process,
      grading errors → inconclusive (never vulnerable), telemetry/updates/sharing turned off
- [x] Results page with evidence per attack, security report (md/html) with limitations
- [ ] garak report import (status and command only for now)

### 6c — Adaptive testing, failure graph, judge-bias experiments
- [x] Five template mutations that keep the reference answer valid (distractor, format constraint,
      social pressure, typos, persona); deterministic with a seed
- [x] Strategies with equal target-call budgets and the same first round: fixed, random, adaptive
      (exploits judge failures, favours mutations that worked; epsilon-greedy, Laplace-smoothed)
- [x] Rounds (plan → target → judge) so the two models don't swap on every call; pause/resume/cancel;
      reproducible from (seed, strategy, round)
- [x] Results: failures, failure rate with Wilson CI, distinct items failed, discovery curve,
      failures by mutation, failure graph (parent → mutated child), judge-only vs human-confirmed/rejected
- [x] Generated cases appear in the Reliability Lab for blind labeling
- [x] Judge-bias experiments: verbosity (same answer, neutral padding; exact McNemar on flips) and
      position (two answers in both orders; consistency rate, slot preference test)
- [x] Module placeholders removed: every page is real
## Phase 7 — QA

### Coverage and tests
- [x] Backend coverage measured (92%); gaps filled: Ollama client error paths (HTTP errors, broken
      or unfinished streams, refused connection, timeout, cancel), password-reset CLI, migrate CLI,
      worker survives an internal error and keeps serving the queue
- [x] Case list: criterion filter and search tested across pages (totals right on every page)
- [x] `scripts/test.ps1` runs everything: ruff lint + format, pytest, migrations check, tsc, Vitest,
      production build, Playwright (`-SkipE2E` to skip the browser tests)

### Security review
- [x] Every API route except health/signup/login/logout needs a session (checked by walking the
      OpenAPI schema); the live-update WebSocket needs one too
- [x] No password hashes or session tokens in any response; only the token's SHA-256 is stored
- [x] Cookie: httpOnly, SameSite=Lax, path /
- [x] Cross-site requests blocked: POST/PUT/PATCH/DELETE and WebSockets from another origin (or
      `Origin: null`) get 403 / close 4403, on top of SameSite cookies
- [x] Security headers: nosniff, frame DENY, no-referrer
- [x] Upload size limit (413), search text escaped (`%` and `_` match literally), no raw SQL, no
      `shell=True`, no `dangerouslySetInnerHTML`
- [x] Password reset CLI enforces the same rules as signup (8–256 chars, a letter and a number)

### Performance and memory
- [x] Benchmarked with 10,000 cases and 2,000 labels (30 MB database)
- [x] Reliability Lab 5–8× faster (e.g. metrics 3.7 s → 0.4 s, queue 1.7 s → 0.2 s): loads only
      small columns, fetches prompts and rationales only for the items shown
- [x] CSV/JSON export: 1,006 queries → 8; case list: no per-row queries; criterion filter in SQL
- [x] F1 bootstrap resamples confusion counts (same result, ~7 ms instead of seconds)
- [x] Memory: a 1,500-case run leaves no ORM objects behind; backend stays around 170 MB
- [x] Frontend: every page is lazy-loaded; the 3D scene (three.js) is its own chunk, loaded only
      where it's shown

### Accessibility
- [x] axe (WCAG 2.1 A/AA) on every page in light and dark: 0 violations
- [x] Colour contrast fixed: separate text shade for the accent in dark mode, darker light-mode
      status colours, destructive button fill
- [x] Landing lists and the confusion matrix have correct list/table structure for screen readers
- [x] Keyboard: skip link first, every focus stop shows a focus ring

## Phase 8 — Polish

### Setup and start scripts
- [x] `setup.ps1`: picks Python 3.12 → 3.11 → 3.13 via the `py` launcher; checks every install step's
      exit code (PowerShell 5.1 doesn't); rebuilds a broken `.venv`; creates `backend/.env`; reports
      Ollama and how many models are installed; `-WithE2E` installs the test browser; safe to re-run
- [x] `dev.ps1`: refuses to start before setup; detects an already-running JudgeTrust or a port taken
      by something else; titled windows; waits for both servers instead of a fixed delay; warns when
      Ollama is off; `-NoBrowser`

### 3D failure graph
- [x] Optional 3D view of the adaptive failure graph (rounds top to bottom, one column per dataset item,
      drag to rotate, scroll to zoom), lazy-loaded, renders only on change
- [x] 2D stays the default; 3D offered only with WebGL and 3D not off in Settings; falls back to 2D if the
      scene fails or the GPU context is lost; screen-reader/keyboard list of the cases alongside the canvas
- [x] Tested: layout unit test, hidden without WebGL, checked in a real browser

### Docs
- [x] `docs/ARCHITECTURE.md` (processes, folders, data model, how a run executes, tests)
- [x] `docs/SECURITY.md` (what's protected, what isn't, privacy)
- [x] `docs/TROUBLESHOOTING.md` (start-up, Ollama, runs, 3D, tests; from real problems hit in testing)
- [x] README updated for 1.0; broken link to a plan file fixed; `CHANGELOG.md`

### Still not done (on purpose)
- garak report import (done in 1.3; see below)
- LLM-generated mutations (done in 1.2; see below)
- Sampling-based judge confidence (token probability is done; see below)

## After 1.0

### Judge confidence from token probabilities (1.1)
- [x] Judge calls ask Ollama for `logprobs` (top 5 alternatives); collected from every streamed chunk
- [x] `token_confidence` = P(written verdict) / (P(pass) + P(fail)) at the verdict token, stored next to
      the self-reported confidence (migration 0006); empty instead of guessed when it can't be read
- [x] Older Ollama (< 0.12.11): runs work as before, with one log line per run saying why it's missing
- [x] Case inspector shows both numbers; Reliability Lab → Metrics → Calibration: off / self-reported /
      token probability, each with ECE, Brier and bins
- [x] Tests: token parsing (quote in the token, split words, reasoning before the JSON, missing
      alternatives, mismatches), client, full run, older Ollama, calibration; real-Ollama check prints it

### Model-written mutations (1.2)
- [x] Optional generator model in the study form; preflight checks it's installed, warns when it's the
      model under test, and notes the extra loading when it's a third model
- [x] "Model rewrite" mutation for the random and adaptive strategies; planned as pending, filled in by
      the generator at the start of the round (so a paused or crashed study resumes cleanly)
- [x] Generator is told the reference answer and asked not to reveal it; output checked: preamble and
      quotes stripped, rejected if empty, far too long, identical, or containing the answer as whole words
      → a seeded template mutation is used instead and the run log says why
- [x] Generator calls: seeded per case (reproducible), stored as evidence on the case, thinking off,
      not counted in the target-call budget; shown per strategy as "+N generator · M rewrites used"
- [x] Without a generator, planning draws exactly as before (old studies replay identically)
- [x] Tests: rewrite checks, unchanged planning without a generator, preflight, full study, leak fallback,
      reproducibility; Vitest for the form and results; Playwright study with a generator
- Known limit: a rewrite that hints at the answer without stating it (e.g. "the number after 5") isn't
  caught automatically. That's why rewritten failures need a human label in the Reliability Lab.

### garak report import (1.3)
- [x] Parser written against garak 0.18's own `Attempt.as_dict()` and eval records; also reads the
      older format (string prompts and outputs, `plugins.model_name`, eval `total`)
- [x] Last line per attempt wins (garak writes status 1, then 2); never-sent attempts (status 0) are
      dropped; attempts garak never scored, and outputs no detector could score, are inconclusive
- [x] Vulnerable if any detector scored any output ≥ 0.5 (garak's ThresholdEvaluator default); evidence
      names the detector, score and output
- [x] Stored as a finished security run (tool "garak", marked imported): category names for garak's
      probe modules, garak's own totals kept alongside, logs say what was imported and skipped
- [x] Can't be paused, resumed, retried or rerun; report says the calls weren't JudgeTrust's and lists
      garak-specific limitations
- [x] Limits: 50 MB, 20,000 attempts; non-UTF-8, non-garak, HTML or empty reports are refused with a reason
- [x] Tests: both formats, threshold edge, bad files, API, controls blocked, report, workspace isolation;
      Vitest for the import card and the results note; Playwright upload in the security journey
- [x] Checked against garak's own real reports (its test assets, garak 0.13–0.14): all 7 import, and the
      importer's recount matches garak's own totals exactly wherever the file is complete. 4 kept in
      `backend/tests/fixtures/garak/` as regression tests
- [x] Found and fixed by those: attempts without a uuid (trimmed reports) are matched by probe, prompt and
      answers; a report whose totals don't match its attempts is flagged (log, results page, report)
- Not yet tried with a report from a garak run against a model on this PC (installing garak in the
  build workspace was blocked). Import one of yours to confirm.

### Example data (1.3.1)
- [x] `python -m app.demo` / `scripts\seed.ps1`: demo account (or your own), real runs through the API with
      the installed models: Q&A evaluation, security test (judge-free attacks), comparison (2+ models),
      adaptive study (generator = judge), verbosity-bias test on the evaluation, two real garak reports
- [x] Model choice: smallest chat model as target, largest up to ~9B as judge, embedding models skipped;
      `--target` / `--judge` to choose; one model → says it's self-judged
- [x] No invented results or human labels; clear errors when the backend or Ollama isn't running
- [x] Tests: model picking, a full seed through the API, re-running, Ollama offline

