# JudgeTrust on Oracle Cloud's free server: step by step

You do the Oracle and GitHub clicks (about 20 minutes). GitHub then sets up the server by itself
(about 15 minutes). At the end you get a live link where anyone with an account can run real evaluations.

## Part A: Oracle account (5 minutes)

1. Go to **cloud.oracle.com** → **Sign up** (or "Start for free").
2. Fill in your name and email, verify the email.
3. **Home region: choose India West (Mumbai) or India South (Hyderabad).** You can't change this later,
   and free servers only work in your home region.
4. Add your phone and a debit/credit card. It's for verification only; Always Free resources aren't charged.
5. Wait for the "Your account is ready" email (can take a few minutes, sometimes longer), then sign in.

## Part B: Create the server (5 minutes)

1. In the Oracle console, open the menu (☰) → **Compute** → **Instances** → **Create instance**.
2. **Name:** `judgetrust`.
3. **Image and shape** → **Edit**:
   - **Change image** → **Ubuntu** → pick **Canonical Ubuntu 24.04** (not "Minimal") → Select.
   - **Change shape** → **Ampere** → **VM.Standard.A1.Flex** → set **OCPUs: 4** and **Memory: 24 GB** →
     Select. (It should say "Always Free-eligible".)
4. **Networking:** leave the defaults (a new virtual cloud network with a public subnet), and make sure
   **Assign a public IPv4 address** is **on**.
5. **Add SSH keys** → choose **Generate a key pair for me** → click **Save private key**.
   Keep this `.key` file safe: it's the key to your server. Don't share it or commit it.
6. **Boot volume:** leave the default.
7. Click **Create**. Wait until it says **Running**. Copy the **Public IP address** (like `140.238.1.2`).

**"Out of capacity" error?** Free Arm servers are popular. Try again in a few hours, try another
**Availability domain** in step 3, or use **2 OCPUs / 12 GB** for now.

## Part C: Open the web ports (3 minutes)

1. On your instance's page, click the **Subnet** link (under Primary VNIC).
2. Click the **Default Security List**.
3. **Add Ingress Rules**, twice:
   - Source CIDR `0.0.0.0/0`, IP Protocol **TCP**, Destination port **80** → Add.
   - Source CIDR `0.0.0.0/0`, IP Protocol **TCP**, Destination port **443** → Add.

(The server's own firewall is opened automatically in Part E.)

## Part D: GitHub (5 minutes)

1. On GitHub, create a **new public repository** named `judgetrust` (empty: no README, no .gitignore).
   Public is best for your portfolio, and the server downloads the code from it.
2. Tell Claude the repo name. Claude pushes the code.
3. In the repo: **Settings → Secrets and variables → Actions → New repository secret**, add two:
   - `DEPLOY_HOST` = your server's public IP (from Part B, step 7)
   - `DEPLOY_SSH_KEY` = the **whole contents** of the `.key` file from Part B
     (open it in Notepad, select all, copy, paste — including the `-----BEGIN` and `-----END` lines)

## Part E: Let GitHub set up the server (1 click, then about 15 minutes)

1. In the repo, open **Actions** → **Server setup** → **Run workflow**.
2. Enter your email (for the HTTPS certificate). Leave the rest as is:
   models `qwen2.5:3b llama3.2:3b` (two models, so the judge isn't grading itself), sign-up `first_only`.
3. Click **Run workflow** and wait for the green tick. The last lines print your address, like
   `https://140-238-1-2.sslip.io`.

## Part F: Use it

1. Open the address, go to **/signup**, create your account. Sign-up closes after this first account, so
   strangers can't use your server.
2. Run an evaluation, add example data, label in the Reliability Lab — all live, on the server.
3. To add a friend: they can't sign up themselves. Run this on the server (step G) to make an account:
   `./jt create-admin friend@example.com "Friend Name"`.

## Part G: Updates and looking after it

- **Automatic deploys:** in the repo, **Settings → Secrets and variables → Actions → Variables** → add
  `DEPLOY_ENABLED` = `true`. Now every push to `main` deploys itself: backup first, rebuild, health check,
  and an automatic rollback if the new version doesn't start.
- **Get onto the server** (from PowerShell on your PC):
  `ssh -i path\to\your.key ubuntu@<server-ip>` then `cd judgetrust/deploy`, then `./jt status`,
  `./jt logs app`, `./jt pull-model gemma3:4b`. Prefix with `sudo` if it says permission denied.
- **Keep it used.** Oracle stops Always Free servers that sit almost completely idle for a week, and
  emails you first. Using it regularly avoids that; if it does get stopped, start it again from the
  Instances page. (Upgrading the account to Pay-As-You-Go also prevents it, but then anything beyond the
  free limits is charged — set a budget alert if you do.)
- **Backups** are taken daily into `~/judgetrust/deploy/backups`. Copy them to your PC now and then:
  `scp -i your.key ubuntu@<server-ip>:judgetrust/deploy/backups/*.db .`

## If something goes wrong

| What you see | What to do |
|---|---|
| Server setup: "Can't reach … on port 22" | Instance not running, wrong IP in `DEPLOY_HOST`, or the IP changed after a restart |
| Server setup: "Permission denied (publickey)" | `DEPLOY_SSH_KEY` isn't the full private key file; paste it again |
| Page doesn't open | Part C rules missing (ports 80/443). Wait a minute after setup for the certificate |
| "Ollama unreachable" in status | Too little memory; use smaller models (`qwen2.5:1.5b`) |
| Anything else | Copy the failed step's log from the Actions tab and send it to Claude |
