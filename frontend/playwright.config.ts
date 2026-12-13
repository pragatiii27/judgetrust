import path from "node:path";
import { defineConfig } from "@playwright/test";

/**
 * End-to-end tests run the real backend and frontend.
 * By default Ollama is replaced by a test double (backend/tests/fake_ollama.py) so the suite is
 * fast and repeatable. Set E2E_OLLAMA_URL=http://127.0.0.1:11434 to run against your real Ollama.
 *
 * Python: set JT_PYTHON to your venv's interpreter, e.g. ..\backend\.venv\Scripts\python.exe on Windows.
 */
const backend = path.resolve(import.meta.dirname, "../backend");
const py = process.env.JT_PYTHON ?? (process.platform === "win32" ? ".venv\\Scripts\\python.exe" : ".venv/bin/python");
const realOllama = process.env.E2E_OLLAMA_URL;
const ollamaUrl = realOllama ?? "http://127.0.0.1:11435";
const db = path.join(backend, "data", `e2e-${Date.now()}.db`).replaceAll("\\", "/");

export default defineConfig({
  testDir: "./e2e",
  timeout: realOllama ? 30 * 60_000 : 90_000,
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: "http://localhost:5174",
    trace: "retain-on-failure",
    launchOptions: process.env.PW_CHROME ? { executablePath: process.env.PW_CHROME } : {},
  },
  webServer: [
    ...(realOllama
      ? []
      : [{ command: `${py} -m tests.run_fake_ollama --port 11435 --delay 0.25`, cwd: backend, url: "http://127.0.0.1:11435/api/version", reuseExistingServer: false }]),
    {
      command: `${py} -m uvicorn app.main:app --port 8001`,
      cwd: backend,
      url: "http://127.0.0.1:8001/api/health",
      env: { JT_OLLAMA_URL: ollamaUrl, JT_DATABASE_URL: `sqlite:///${db}` },
      reuseExistingServer: false,
    },
    {
      // Runs next to your normal dev server (5173): its own port and its own Vite cache, and
      // --bypass-lock because Vite otherwise refuses a second dev server for the same project.
      command: "npx vite --port 5174 --strictPort --bypass-lock",
      url: "http://localhost:5174",
      env: { JT_API_URL: "http://127.0.0.1:8001", JT_VITE_CACHE: "node_modules/.vite-e2e" },
      reuseExistingServer: false,
    },
  ],
});
