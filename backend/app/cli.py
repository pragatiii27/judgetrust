"""Local admin commands.

python -m app.cli reset-password you@example.com
python -m app.cli migrate
python -m app.cli seed [you@example.com]   fill your own account with real example runs (no password)
python -m app.cli backup [--out FILE]       copy the database (safe while JudgeTrust runs)
python -m app.cli restore FILE --yes        replace the database with a backup (stop JudgeTrust first)
python -m app.cli export [EMAIL] -o FILE    one workspace as JSON, without any credentials
python -m app.cli create-user EMAIL --name NAME   add an account (works even when sign-up is closed)
python -m app.cli snapshot [EMAIL] --out DIR      record your results for the public demo website
"""

import argparse
import getpass
import sys

from app.core.config import get_settings
from app.core.db import SessionLocal
from app.core.errors import AppError
from app.schemas.auth import SignupIn
from app.services import auth_service


def _reset_password(email: str) -> int:
    pw = getpass.getpass("New password: ")
    if pw != getpass.getpass("Repeat new password: "):
        print("Passwords do not match.", file=sys.stderr)
        return 1
    try:
        SignupIn._password_strength(pw)  # same rules as signup
        if not 8 <= len(pw) <= 256:
            raise ValueError("Password must be at least 8 and at most 256 characters.")
    except ValueError as e:
        print(str(e), file=sys.stderr)
        return 1
    with SessionLocal() as db:
        try:
            auth_service.reset_password(db, email, pw)
        except AppError as e:
            print(e.message, file=sys.stderr)
            return 1
    print("Password updated. All existing sessions for this account were signed out.")
    return 0


def _seed(email: str | None, url: str, cases: int, client=None) -> int:  # noqa: ANN001
    """Fill a local account with example runs. This is a local admin command, like reset-password:
    whoever can run it already owns the database, so it signs in with a short-lived session instead
    of asking for the password. With one account on this machine, no email is needed."""
    import httpx
    from sqlalchemy import select

    from app.demo import Demo, SeedError, seed
    from app.models import User

    settings = get_settings()
    with SessionLocal() as db:
        if email:
            user = db.scalar(select(User).where(User.email == email.strip().lower()))
            if user is None:
                print(f"No account with the email {email}.", file=sys.stderr)
                return 1
        else:
            users = list(db.scalars(select(User)))
            if len(users) != 1:
                emails = ", ".join(u.email for u in users) or "none yet"
                print(f"Say which account to fill: python -m app.cli seed EMAIL (accounts: {emails})")
                return 1
            user = users[0]
        token = auth_service.create_session(db, user, settings)
        print(f"Filling {user.email} with example data.", flush=True)
    c = client or httpx.Client(base_url=url.rstrip("/"), timeout=120)
    c.cookies.set(settings.session_cookie_name, token)
    try:
        seed(Demo(url, cases, wait=True, client=c))
    except SeedError as e:
        print(f"ERROR {e}", file=sys.stderr)
        return 1
    finally:
        try:
            c.post("/api/auth/logout")  # end the temporary session
        except Exception:  # noqa: BLE001
            pass
    return 0


def _read_new_password(from_stdin: bool) -> str | None:
    if from_stdin:  # for scripts: echo "$PASSWORD" | python -m app.cli create-user ... --password-stdin
        pw = sys.stdin.readline().rstrip("\n")
    else:
        pw = getpass.getpass("Password: ")
        if pw != getpass.getpass("Repeat password: "):
            print("Passwords do not match.", file=sys.stderr)
            return None
    try:
        SignupIn._password_strength(pw)
        if not 8 <= len(pw) <= 256:
            raise ValueError("Password must be at least 8 and at most 256 characters.")
    except ValueError as e:
        print(str(e), file=sys.stderr)
        return None
    return pw


def _create_user(email: str, name: str, from_stdin: bool) -> int:
    from app.services import audit_service

    pw = _read_new_password(from_stdin)
    if pw is None:
        return 1
    with SessionLocal() as db:
        try:
            user = auth_service.signup(db, email, name.strip(), pw, mode="open")
        except AppError as e:
            print(e.message, file=sys.stderr)
            return 1
        audit_service.record(
            db,
            auth_service.workspace_for(db, user).id,
            None,
            "auth.signup",
            f"{user.email} (admin command)",
            via="cli",
        )
    print(f"Account created for {user.email}. They can log in now.")
    return 0


def _pick_user(db, email: str | None, cmd: str):  # noqa: ANN001
    from sqlalchemy import select

    from app.models import User

    if email:
        user = db.scalar(select(User).where(User.email == email.strip().lower()))
        if user is None:
            print(f"No account with the email {email}.", file=sys.stderr)
        return user
    users = list(db.scalars(select(User)))
    if len(users) != 1:
        emails = ", ".join(u.email for u in users) or "none yet"
        print(f"Say which account: python -m app.cli {cmd} EMAIL (accounts: {emails})", file=sys.stderr)
        return None
    return users[0]


def _data(args) -> int:  # noqa: ANN001
    from pathlib import Path

    from app import data_tools as dt

    url = get_settings().database_url
    try:
        if args.cmd == "backup":
            out = dt.backup(url, Path(args.out) if args.out else None)
            print(f"Backup saved: {out}")
            print("It contains password hashes for every account here. Keep it somewhere private.")
            return 0
        if args.cmd == "restore":
            if not args.yes:
                print("This replaces the current database. Add --yes to go ahead.", file=sys.stderr)
                return 1
            if not args.force and _backend_running():
                print("JudgeTrust is still running. Stop it first (or add --force).", file=sys.stderr)
                return 1
            dst, kept = dt.restore(url, Path(args.file))
            print(f"Restored {args.file} to {dst}.")
            if kept:
                print(f"The previous database was kept as {kept}.")
            print("Start JudgeTrust again; any newer migrations apply automatically.")
            return 0
        from sqlalchemy import select

        from app.models import Workspace

        with SessionLocal() as db:
            user = _pick_user(db, args.email, "export")
            if user is None:
                return 1
            ws = db.scalar(select(Workspace).where(Workspace.owner_id == user.id))
            data = dt.export_workspace(db, ws.id)
        dt.write_export(data, Path(args.out))
        c = data["counts"]
        print(
            f"Exported {user.email}'s workspace to {args.out}: {c.get('datasets', 0)} datasets, "
            f"{c.get('runs', 0)} runs, {c.get('test_cases', 0)} cases. No credentials included."
        )
        return 0
    except dt.DataToolError as e:
        print(f"ERROR {e}", file=sys.stderr)
        return 1


def _backend_running() -> bool:
    import httpx

    try:
        return httpx.get("http://127.0.0.1:8000/api/health", timeout=1).status_code == 200
    except httpx.HTTPError:
        return False


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="python -m app.cli")
    sub = p.add_subparsers(dest="cmd", required=True)
    rp = sub.add_parser("reset-password", help="Set a new password for a local account")
    rp.add_argument("email")
    sub.add_parser("migrate", help="Apply database migrations")
    sd = sub.add_parser("seed", help="Fill an account with real example runs (backend and Ollama running)")
    sd.add_argument("email", nargs="?", help="account to fill (not needed if there's only one)")
    sd.add_argument("--url", default="http://127.0.0.1:8000", help="backend address (default %(default)s)")
    sd.add_argument("--cases", type=int, default=5, choices=range(1, 51), metavar="1-50")
    cu = sub.add_parser("create-user", help="Add an account (works even when sign-up is closed)")
    cu.add_argument("email")
    cu.add_argument("--name", required=True, help="display name")
    cu.add_argument("--password-stdin", action="store_true", help="read the password from standard input")
    sn = sub.add_parser("snapshot", help="Record your results for the public demo website (read-only)")
    sn.add_argument("email", nargs="?")
    sn.add_argument("--out", default="../frontend/public/demo", help="output folder (default: %(default)s)")
    bk = sub.add_parser("backup", help="Copy the database to a file (safe while running)")
    bk.add_argument("--out", help="file to write (default: data/backups/judgetrust-<time>.db)")
    rs = sub.add_parser("restore", help="Replace the database with a backup (stop JudgeTrust first)")
    rs.add_argument("file")
    rs.add_argument("--yes", action="store_true", help="confirm replacing the current database")
    rs.add_argument("--force", action="store_true", help="skip the is-it-running check")
    ex = sub.add_parser("export", help="Export one workspace as JSON, without credentials")
    ex.add_argument("email", nargs="?")
    ex.add_argument("-o", "--out", required=True)
    args = p.parse_args(argv)

    if args.cmd == "snapshot":
        from pathlib import Path

        from app.demo_snapshot import SnapshotError, record

        try:
            meta = record(args.email, Path(args.out))
        except SnapshotError as e:
            print(f"ERROR {e}", file=sys.stderr)
            return 1
        print(
            f"Recorded {meta['runs']} runs and {meta['files']} report/export files into {args.out}. "
            "Look through it before publishing: it's your real data (emails are replaced)."
        )
        if meta["failed"]:
            print(f"WARNING {len(meta['failed'])} page(s) failed to record: {', '.join(meta['failed'][:5])}")
        return 0
    if args.cmd == "create-user":
        return _create_user(args.email, args.name, args.password_stdin)
    if args.cmd in ("backup", "restore", "export"):
        return _data(args)

    if args.cmd == "seed":
        return _seed(args.email, args.url, args.cases)

    if args.cmd == "reset-password":
        return _reset_password(args.email)
    if args.cmd == "migrate":
        from app.migrations import upgrade_to_head

        upgrade_to_head(get_settings().database_url)
        print("Database is up to date.")
        return 0
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
