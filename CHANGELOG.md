# Changelog

## 2.3.0 — 2026-12-13

A public demo for portfolios.

- **Read-only demo site** (`npm run build:demo`, ready for Vercel/Netlify). The real interface, every page
  and tab, served from a recorded snapshot of your own results; no backend, always on, free. Lists filter,
  sort and page like the API; reports, PDFs and exports work; actions that need a model explain that runs
  happen with Ollama on your own computer.
- **`python -m app.cli snapshot`** (or `scripts\demo-snapshot.ps1`) records the snapshot in-process. Emails
  are replaced; tokens, the activity log and labeller emails are never recorded; opening cases while
  recording doesn't mark your future labels as unblinded.
- Fix: asking to duplicate a judge-test, security or adaptive run returned a server error; it now says
  only evaluations can be duplicated.
- **One-click server setup:** the *Server setup* GitHub workflow installs everything on a fresh Ubuntu
  server over SSH; *Deploy* ships every push to `main` with backup, health check and automatic rollback
  (`./jt redeploy`). Click-by-click Oracle guide: `docs/ORACLE-SETUP.md`.
- **Share live from your PC:** `scripts\share.ps1` puts JudgeTrust on a permanent free https link with
  Tailscale Funnel, with secure cookies and sign-up closed.
- Guide: `docs/DEMO-SITE.md`.

## 2.2.0 — 2026-12-13

Production deployment.

- **Deploy kit** (`deploy/`): Caddy with automatic HTTPS and HSTS, JudgeTrust, and Ollama on an internal
  network with no internet route; health checks, restart policies, memory limits and log rotation.
  `setup.sh` prepares an Ubuntu server (including Oracle Cloud's firewall rules). The `./jt` helper covers
  status, logs, model downloads (only on request), backups, restore, update with automatic rollback, and
  rollback.
- **Daily backups** in their own container, with retention.
- **Release pipeline:** tags build an x86 + Arm image to GitHub Container Registry, and can deploy over SSH.
  CI now also validates the compose file, the Caddyfile and the shell scripts.
- **Sign-up control:** `JT_SIGNUP_MODE` = `open`, `first_only` (default on servers) or `closed`. The login
  and sign-up pages follow it. `python -m app.cli create-user` adds accounts (audited).
- **Operations:** `/api/ready` (database, schema version, Ollama), JSON logs (`JT_LOG_FORMAT=json`),
  API docs off in production.
- Runbook: `docs/DEPLOYMENT.md`.

## 2.1.0 — 2026-12-13

Polish: teams, an audit trail, editable datasets, PDF reports.

- **Team labelling.** Settings → Team labelling: add other accounts on this JudgeTrust as labellers. They pick
  your workspace from their account menu, see everything, and label blind; they can't run, change or delete
  anything (enforced by the API, not just hidden buttons). Removing them keeps their labels. A banner always
  shows whose workspace you're in. Appearance settings stay personal.
- **Human-vs-human agreement.** A new Team tab in the Reliability Lab shows how often two people agree on the
  same items (with a 95% interval and kappa), next to how often the judge agrees with them on those same
  items. That's the ceiling a judge can be compared to. A "Teammates' items" order puts the items a
  teammate already labelled first. Only blind, fair-sample labels count.
- **Activity log.** Settings → Activity log: who started, deleted, edited, labelled, set baselines, made
  tokens, added people and logged in, with filters and a CSV download. Append-only. Actions made with an API
  token are marked (migration 0011).
- **Dataset editor.** Edit, add, remove and search rows in the app (Settings → Datasets → pencil). Saving
  creates a new version; runs keep the exact version they used. Saving from an out-of-date version is
  refused instead of overwriting someone else's edit. Leaving with unsaved changes asks first.
- **PDF reports.** A "PDF" button on every report (Reports page, runs, comparisons, security tests) opens the
  print dialog; choose "Save as PDF". Reports have a print layout: A4, page numbers and title in the
  footer, headings kept with their content. Reports still contain no script, and are now also served
  with a Content-Security-Policy that blocks script entirely.

## 2.0.0 — 2026-12-13

Industry workflow: run JudgeTrust from CI and fail the build when quality drops.

- **API tokens.** Settings → API tokens. For scripts and CI; shown once, stored as a SHA-256, optional
  expiry, revocable, last-used time. Only a real login can create or revoke them. A password reset
  revokes them (migration 0009).
- **Quality gate and baselines.** Every completed evaluation has a "Quality gate" card: run finished,
  enough cases, few undecided, pass-rate threshold, and no regression against a baseline. A regression
  only fails when the drop is over 5% *and* McNemar's test says it's unlikely to be chance; smaller drops
  warn. Mark any run as the baseline (migration 0010); otherwise the last passing run with the same
  dataset, criteria and judge is used. `GET /api/runs/{id}/gate`.
- **`judgetrust` CI tool** (`cli/judgetrust.py`, standard library only): `eval config.json` runs
  preflight, starts the run, waits, saves the report and applies the gate, with exit codes for CI and a
  GitHub Actions job summary. Also `gate`, `baseline`, `report`, `models`. Example config and workflow in
  `cli/examples/`. `scripts/judgetrust.ps1` runs it with the backend's Python.
- **Production mode.** The backend serves the built frontend with an app-page fallback, so the whole app is
  one process on one port. `scripts/start.ps1` builds when needed and starts it.
- **Docker.** Multi-stage `Dockerfile` (non-root, health check) and `docker-compose.yml` using Ollama on
  the host.
- **Backup, restore, export.** `python -m app.cli backup | restore FILE --yes | export -o FILE`. Backups use
  SQLite's online backup (safe while running) and are checked after writing. Exports are plain JSON of one
  workspace with no credentials.
- **GitHub Actions CI** for this repo: ruff, pytest, typecheck, Vitest, build, and a Docker smoke test.

## 1.9.0 — 2026-12-13

Accuracy.

- **Fair sample vs likely mistakes first.** The labelling queue has two orders. "Fair sample" (default) is a
  fixed random order, so labels give unbiased numbers. "Likely mistakes first" shows items where two judges
  disagreed, then items where the judge looked unsure (token probability or self-reported confidence), so
  judge errors turn up with fewer labels. The reason for each pick is shown, never which way the judge went.
  Every label records how it was chosen (migration 0008; older labels count as fair-sample). Targeted
  labels are kept out of the agreement rates, because they aren't a fair sample, and are reported as
  "errors found" instead.
- **Second-judge cross-check.** A new judge test: another model grades the same answers. You get how often
  the two judges agree (with a 95% interval and kappa), whether one passes answers more easily (McNemar), and
  the disagreements, which feed the "likely mistakes first" queue. The example data includes one when two
  chat models are installed.

## 1.8.0 — 2026-12-13

- **Sample runs have proper titles.** No more "Demo · …": e.g. "General knowledge Q&A: correctness and
  relevance", "Prompt injection and secret leakage test". Each has a full description of what it tests,
  naming the models it used. Migration 0007 renames runs seeded by older versions automatically (only the
  exact old names; anything you named yourself is untouched). Seeded runs are tagged "sample data".
- **Walkthrough on first visit.** The first time you open the workspace, a short guided tour points at each
  part of the top bar and explains what it does, how it works and what you get, including what a report
  claims. Reopen it any time from the account menu ("Take the walkthrough"). Keyboard: arrows and Esc.
- **Reports are more detailed and easier to read.** Every report now opens with "In plain words" (the
  findings as sentences), then "What this report claims" and what it doesn't, a results bar with its 95%
  interval, a "What it checks" column for each criterion, real example cases with the model's answer and
  the judge's reasons (security reports show example attacks), a plain explanation of whether the judge was
  checked, and a "How to read this report" glossary. The HTML report has a contents list and a cleaner,
  print-friendly design.

## 1.7.0 — 2026-12-13

- **Seed your own account without a password:** `scripts\seed-my-account.ps1` (or
  `python -m app.cli seed [email]`). A local admin command like reset-password: it signs in with a
  short-lived session, fills the account with real runs, then signs out. With one account, no email needed.
- **Descriptions everywhere.** Security tests and bias tests can now have a description too; garak imports
  describe themselves. Every seeded run explains what it tests and what to look at. Descriptions show on
  run pages and at the top of every report.
- **Reports page** (new in the top bar): a report for every finished run, one per comparison. Open it in a
  tab or download HTML or Markdown. Report links accept `?inline=true` to open instead of download.
- **Hero:** three example cards (judge verdict, your blind label, agreement with its interval) float in 3D
  around the light, lean as you drag it, and jump to the matching section when clicked. A perspective grid
  floor gives depth, the buttons are pulled towards the pointer, and a soft light follows the cursor.

## 1.6.0 — 2026-12-12

- **"Add example data" button** on the Overview (shown while the workspace has no runs). It does what
  `scripts\seed.ps1` does, but for the account you're logged into: real runs on your own Ollama models,
  with live progress on the page. One at a time; human labels are still left for you.
- **The landing page is one 3D flight (dark mode).** The light sits behind the whole page: it swings from
  side to side, turns, sinks back and the camera dives in and out as you scroll, then comes back bright
  for the closing call to action. Light mode keeps it in the dark hero and closing sections.
- **Scroll effects:** the two headline lines slide apart as you leave the hero; section headings flip up
  word by word; the failure list tips forward into place; the pipeline layers pull apart and turn as you
  scroll past; workflow steps and the local-first cards flip in; the closing line grows into place; a thin
  progress bar runs along the top. Reduced motion turns all of it off.

## 1.5.0 — 2026-12-12

- **3D hero.** The fibre light is now a real three.js scene: it leans towards your pointer, you can drag
  to turn it (it eases back), clicking the light sends a burst down every fibre, and scrolling turns it.
  One draw call for all fibres, pauses off-screen, follows the 3D quality setting. Touch screens get
  tap-only so the page still scrolls. The 2D canvas is still the fallback.
- The same light sits behind the Overview welcome band and the login/sign-up panel.
- **Colour palettes.** Nebula (violet and cyan, the new default), Gold and Aurora (green), each in light and
  dark. Pick one in the theme menu or in Settings; it's saved to the workspace. All palettes pass the
  WCAG AA contrast test.
- **More to touch.** The pipeline layers on the landing page lift out when you point at them and explain
  what they hold; panels and Overview tiles lean towards the pointer. Reduced motion turns all of this off.

## 1.4.0 — 2026-12-12

- **New look: gold on black.** Warm black with one gold light, violet only for focus rings. Dark is now the
  default theme; light mode is still there and every text colour is checked for WCAG AA
  (`tests/contrast.test.ts`). Type is Hanken Grotesk (bundled, no web fonts fetched).
- **Landing page rebuilt.** Golden fibres meeting at one lit point (plain 2D canvas, pauses off-screen, still
  image with reduced motion or 3D off). New "How it works" with a working blind-label example, a layered
  pipeline figure, a floating section bar, and true facts instead of stats. Example data is labelled.
- **App layout.** The sidebar and top bar are replaced by one floating bar with the pages as pills
  (icons only on medium screens, a scrolling row on phones). Settings and the account menu sit on the right.
- Login and sign-up use the same fibres on a dark panel.
- Overview shows how many human labels you've entered, instead of a fixed "No labels yet".
  Leftover "Phase 5/6" notes removed.
- Accessibility: card titles are now `h2`, auth pages have landmarks, links in running text are underlined.
  axe reports no violations on any page in either theme.

## 1.3.1 — 2026-12-12

- **Example data:** `scripts\seed.ps1` fills a demo account with real results from your own Ollama models
  (evaluation, security test, comparison, adaptive study, bias test) and two real garak reports. No
  invented numbers and no invented human labels.
- garak import: attempts without a uuid are matched by probe, prompt and answers; a report whose totals
  don't match its attempts is flagged. Checked against garak's own real report files (4 kept as tests).

## 1.3.0 — 2026-12-12

- **garak report import.** Upload a `garak.<id>.report.jsonl` on the Security Testing page and it becomes a
  finished security run: per-category attack success with 95% intervals, the prompt, answer and detector
  evidence for every attempt, and garak's own per-probe totals. Reads current (0.13+) and older report
  formats. Imported runs are marked as such everywhere, including the report, and can't be "resumed".

## 1.2.0 — 2026-12-12

- **Model-written mutations in Adaptive Testing.** Pick an optional generator model and a new
  "Model rewrite" mutation joins the five templates: the generator rewrites a question to be harder while
  keeping the same correct answer. Rewrites that leak the answer, come back empty or look broken are
  rejected and a template is used instead. Generator calls are seeded, stored as evidence and don't count
  toward the target-call budget. Without a generator, studies behave exactly as before.

## 1.1.0 — 2026-12-12

- **Judge confidence from token probabilities.** Each judge verdict now also records how much of the
  judge's probability went to "pass" versus "fail" when it wrote the verdict (needs Ollama 0.12.11+).
  It's shown in the case inspector next to the self-reported confidence, and the Reliability Lab can
  check calibration with either one. Definition: [docs/METRICS.md](docs/METRICS.md#calibration-opt-in).

## 1.0.0 — 2026-12-12

First complete version. Built in eight phases:

| Phase | What came in |
|---|---|
| 1 Planning | Architecture, schema, API and page plan |
| 2 Foundation | Accounts (Argon2id, httpOnly session cookie), workspaces, settings, live Ollama status, setup scripts |
| 3 Visual experience | Landing page, app shell, light/dark themes, 3D network scenes with 2D fallback, command palette |
| 4 Evaluation engine | Dataset import (CSV/JSON, versioned), evaluation wizard with preflight, background runner (pause/resume/cancel/retry, crash recovery), judge with JSON schema and repair, run page with cases, logs, metrics and exports; reasoning-model handling |
| 5 Judge Reliability Lab | Blind human labeling, agreement metrics with intervals (kappa, PABAK, F1, calibration), disagreements, self-consistency re-checks |
| 6 More modules | Model comparison with paired tests and fairness checks, security testing (24-case suite, Promptfoo), adaptive testing (three strategies, failure graph), judge-bias tests, Markdown/HTML reports |
| 7 QA | Security review and cross-site request blocking, 5–8× faster Reliability Lab, accessibility pass (0 axe violations), Windows fixes (Promptfoo cancel, Ollama-off message), one script for every check |
| 8 Polish | Sturdier setup and start scripts, 3D view of the failure graph, architecture / security / troubleshooting docs |

Known limits are listed at the end of [docs/CHECKLIST.md](docs/CHECKLIST.md).
