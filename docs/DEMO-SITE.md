# A public demo for your portfolio (free, always on)

JudgeTrust needs local models to *run* evaluations, so it can't run on free hosting. The demo site
doesn't need to: it's the real JudgeTrust interface, loaded with **your real results recorded from your
own runs**, hosted free on Vercel. Visitors can open every page and tab, read the reports, and see the
judge-reliability numbers, without logging in. Buttons that need a model (like running an
evaluation) explain that runs happen with Ollama on your own computer and point to the README.

Nothing in the demo is invented. Every number comes from your database at the time you recorded it.

## 1. Record your results (on your PC)

Have a few finished runs first (evaluations, a comparison, a security test, some labels in the
Reliability Lab: the more you have, the better the demo).

```powershell
powershell -ExecutionPolicy Bypass -File scripts\demo-snapshot.ps1
```

This writes `frontend\public\demo\snapshot.json` and the report files. Your email is replaced with
`owner@judgetrust.demo`; API tokens, the activity log and labeller emails are never recorded.
**Open the file and skim it before publishing**: it is your real data.

Check it locally:

```powershell
cd frontend
npm run build:demo
npx vite preview --mode demo        # open the printed address
```

## 2. Put your GitHub link on it

In `frontend\.env.demo`, set:

```
VITE_DEMO_REPO=https://github.com/<you>/judgetrust
```

## 3. Publish on Vercel (about 2 minutes)

1. Push the project to GitHub (including `frontend/public/demo`).
2. Go to vercel.com → sign in with GitHub → **Add New → Project** → pick the repo.
3. Set **Root Directory** to `frontend`. Everything else is read from `frontend/vercel.json`.
4. Click **Deploy**. You get `https://<name>.vercel.app`. You can rename it under Settings → Domains.

Every push to GitHub redeploys it. To refresh the demo with new results: record again, commit, push.

Prefer Netlify? Same idea: base directory `frontend`, build command `npm run build:demo`, publish
directory `frontend/dist`.

## 4. For LinkedIn and your portfolio

- Link the demo **and** the GitHub repo. Recruiters click the demo; engineers read the code.
- Add a 30–60 second screen recording: start an evaluation locally, watch the live run, open the
  Reliability Lab. The demo shows results; the video shows it working.
- Say what's real: "Live demo with results recorded from local models (Ollama, CPU only). Run it yourself
  for live evaluations: setup in the README."
- Good screenshots: the landing page, a run summary with the confidence interval, the Team tab, and a
  PDF report.
