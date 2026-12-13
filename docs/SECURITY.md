# Security

JudgeTrust is a **single-machine app**. The backend listens on `127.0.0.1` only, so other computers on
your network can't reach it. These protections are for the cases that still matter on one machine:
another program or website on the same PC, and a shared PC with several accounts.

## What's protected

| Area | How |
|---|---|
| Passwords | Hashed with Argon2id. Never stored or logged in plain text, never returned by the API |
| Sessions | A random token in an `httpOnly`, `SameSite=Lax` cookie. Only its SHA-256 is stored, so a copy of the database can't be used to log in. Sessions last 14 days (`JT_SESSION_DAYS`) |
| API tokens | For scripts and CI. Random `jt_…` tokens; only a SHA-256 is stored and the token is shown once. Optional expiry, revocable, max 20 per account. Creating or revoking one needs a real login (a token can't mint tokens). A password reset revokes them all. Tokens aren't cookies, so other websites can't use them |
| Login guessing | 5 failed attempts per email within 5 minutes → a short lockout |
| Every API route | Needs a session or API token, except health, signup, login and logout. A test walks the whole API to check this |
| Other websites | A page on another site can't make your browser change data in JudgeTrust: requests that change data, and the live-update socket, are refused unless they come from JudgeTrust itself |
| Data separation | Every query is scoped to your workspace; another account can't read or change your runs |
| Uploads | Datasets max 10 MB, garak reports max 50 MB; parsed as data, never executed |
| Database | All queries are parameterised; search text is escaped so `%` and `_` match literally |
| External tools | Promptfoo is started with a fixed argument list (no shell), its own temp folder, and a time limit; cancelling stops it and everything it started |
| Browser | `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`; no raw HTML from model output is ever inserted into the page |
| Reports | Model output is HTML-escaped in HTML reports. Reports contain no script, and are served with a Content-Security-Policy that blocks all script anyway. Only JudgeTrust itself may frame a report (that's how "PDF" prints it) |
| Backups | Command-line only. A database copy holds password hashes, so the web API never offers one. Workspace exports leave out accounts, sessions and tokens |
| Production mode | Built files are served from the build folder only (paths can't escape it); API routes always win over the app pages |
| Docker | Runs as a non-root user; the port is bound to `127.0.0.1` in `docker-compose.yml` |

## What it doesn't do

- **No HTTPS.** Traffic stays on your own machine (`localhost`). If you ever expose the backend to a
  network, put it behind HTTPS (a reverse proxy such as Caddy or nginx), set `JT_COOKIE_SECURE=true`,
  and set `JT_CORS_ORIGINS` to your https address.
- **No email.** Password reset is a command run on the machine itself:
  `python -m app.cli reset-password you@example.com` (this also signs out all sessions).
- **Anyone with your Windows account can read the database file** (`backend/data/judgetrust.db`). It holds
  your prompts and model outputs, but no passwords or usable session tokens.

## Privacy

- All model calls go to your local Ollama. JudgeTrust never downloads models by itself.
- JudgeTrust sends no telemetry.
- **Promptfoo** (optional) is started with its telemetry, update checks, sharing and remote generation
  turned off. Promptfoo may still contact promptfoo.dev on its own; if that matters, use the built-in suite.

## Reporting a problem

This is a student project. If you find a security issue, open an issue on the repository or contact the
team directly, without posting details publicly until it's fixed.
