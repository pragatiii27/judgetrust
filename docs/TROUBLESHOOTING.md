# Troubleshooting

## Starting up

**"running scripts is disabled on this system"**
Run the scripts through PowerShell with a one-time bypass, as the README shows:
`powershell -ExecutionPolicy Bypass -File scripts\dev.ps1`

**"JudgeTrust isn't set up yet"**
Run `scripts\setup.ps1` once. It's safe to run again any time; it only adds what's missing.

**"Port 8000 (or 5173) is used by another program"**
Another app is using that port. If it's an old JudgeTrust window, close it. To find the program:
`Get-NetTCPConnection -LocalPort 8000 | Select-Object OwningProcess` then look the number up in Task Manager.

**The page says the backend is down**
Look at the window titled *JudgeTrust backend*. The last lines say why. Common causes: the
`.venv` was made with a Python that has since been removed (run `setup.ps1` again, it rebuilds it), or the
database is on a drive that isn't connected.

**Setup fails installing Python packages**
Use Python 3.11–3.13; 3.12 is the safest. If you use Anaconda, run setup from a normal PowerShell
window, not the `(base)` prompt, so the right Python is picked.

## Ollama and models

**"Cannot connect to Ollama"**
Start the Ollama app, or run `ollama serve` in a terminal. JudgeTrust checks again every 30 seconds, or right away when you press **Run checks**.

**"Model … is not installed"**
Run the `ollama pull …` command shown in the message. JudgeTrust never downloads models itself.

**Answers come back empty, or the case says the model used all its tokens on hidden reasoning**
That's a reasoning model (Qwen3, DeepSeek-R1, …) thinking before it answers. Keep **Thinking mode** off in
the wizard's **Settings** step, or raise **Max output tokens** to 1024 or more. Some `-thinking` builds
ignore "off"; the run log says so once. A non-reasoning model such as `qwen2.5` avoids this entirely.

**Everything is very slow**
On a CPU, one model call can take seconds to a minute. Start with **Limit cases** at 3–5, use small
models (1–3B), and close other heavy programs. Runs execute one at a time on purpose.

**Ollama runs out of memory**
The case shows an out-of-memory error. Use a smaller model or a smaller quantisation (Q4). JudgeTrust
unloads the target before judging so only one model is in memory at a time.

## Runs

**A run says "interrupted"**
The backend stopped while it was running (closed window, restart, PC shut down). Open the run and press
**Resume**; finished cases are kept.

**The judge's verdict is "indeterminate"**
The judge's reply couldn't be read as the required JSON, even after one repair prompt. It's never
counted as a pass. A bigger judge model usually fixes it.

**Promptfoo isn't offered**
It has to be on your PATH: `npm install -g promptfoo`, then reload the Security page.

**"No garak entries found" when importing**
Upload the `garak.<id>.report.jsonl` file, not `report.html` or the `.hitlog.jsonl`. garak prints where it
wrote the report at the end of its run (by default in your user folder under `.local/share/garak/garak_runs`).

**An imported garak run shows "unknown model"**
That report didn't record a target name (very old garak versions). The results are still correct.

## The 3D views

**No 3D, or a "2D" picture instead**
3D needs WebGL. It's also off if **Settings → 3D rendering** is Off, or if the 3D scene failed once (the
page falls back to 2D on its own). Everything shown in 3D is also available in 2D.

## Tests

**Browser tests time out with `ERR_NETWORK_IO_SUSPENDED` in the trace**
The PC went to sleep during the tests. Keep it awake while they run.

**"Found another Vite dev process"**
Fixed: the browser tests run their own server next to yours. Update `frontend/playwright.config.ts` if
you have an old copy.

**First test in a file fails only on a slow PC**
Tests wait up to 5 s for each element. If your PC needs longer, close other programs and run again.

## Forgot your password

```powershell
cd backend
.\.venv\Scripts\python.exe -m app.cli reset-password you@example.com
```

## Production mode, CI tool and Docker

- **`start.ps1` says port 8000 is in use.** The dev backend (`dev.ps1`) is probably still open. Close its
  window, or run `start.ps1 -Port 8080`.
- **The page is old after updating.** `start.ps1` rebuilds when source files are newer than the build; to
  force it, run `start.ps1 -Rebuild`.
- **`judgetrust: No API token`.** Create one in Settings → API tokens and set `JUDGETRUST_TOKEN` in the
  same terminal. A password reset revokes all tokens, so create a new one after a reset.
- **`judgetrust: Can't reach JudgeTrust`.** Start it first, or point `--url` / `JUDGETRUST_URL` at it.
- **Exit code 1 in CI but the run looks fine.** That's the gate. The printed checks (and the run's
  "Quality gate" card) say which one failed: often "Enough cases" with a small `max_cases`.
- **Docker: "Cannot connect to Ollama".** Ollama must listen on more than localhost for a container to
  reach it: set the Windows environment variable `OLLAMA_HOST=0.0.0.0` and restart Ollama.
