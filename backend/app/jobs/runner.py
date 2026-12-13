"""Background evaluation runner.

One worker, one model call at a time (CPU inference). Each run executes in two phases to avoid
swapping models in and out of RAM on every case:
  1. target phase: every pending case gets the target model's answer;
  2. judge phase: every answered case is graded on every criterion.
The target model is unloaded before the judge phase. Every call is committed as soon as it finishes,
so a crash loses at most the call in progress; on restart, interrupted runs can be resumed.
"""

import asyncio
import logging
import time
from dataclasses import dataclass
from datetime import UTC, datetime

from sqlalchemy import func, select
from sqlalchemy.orm import Session, sessionmaker

from app.adapters.base import Generation, GenerationError, ModelAdapter
from app.core.events import EventBus
from app.evaluation import judge as judge_mod
from app.evaluation.criteria import CRITERIA
from app.models import ExecutionLog, Experiment, JudgeEvaluation, ModelResponse, Run, TestCase

log = logging.getLogger("judgetrust.runner")


def _now() -> datetime:
    return datetime.now(UTC)


@dataclass
class Activity:
    run_id: str
    case_idx: int | None
    operation: str
    since: datetime


def think_flag(setting: str | None, supports: bool | None) -> bool | None:
    """What to send as Ollama's `think`. Only for models known to support thinking; otherwise
    send nothing so non-reasoning models (and older Ollama versions) behave as before."""
    if supports is not True or setting in (None, "default"):
        return None
    return setting == "on"


class StopRun(Exception):
    def __init__(self, reason: str):
        self.reason = reason


class Runner:
    def __init__(
        self,
        session_factory: sessionmaker,
        adapter: ModelAdapter,
        bus: EventBus,
        retry_backoff_s: float = 2.0,
    ):
        self.sf = session_factory
        self.adapter = adapter
        self.bus = bus
        self.backoff = retry_backoff_s
        self._wake = asyncio.Event()
        self._task: asyncio.Task | None = None
        self._control: dict[str, str] = {}  # run_id -> pause | cancel
        self._cancel_events: dict[str, asyncio.Event] = {}
        self.activity: Activity | None = None
        # (run_id, elapsed before this session, monotonic start) for live elapsed time
        self._session: tuple[str, float, float] | None = None
        # What we learned about each model's thinking while running: "switchable" (honours
        # think=false) or "always" (reasons even when asked not to). Keyed by (run_id, model).
        self._thinks: dict[tuple[str, str], str] = {}
        # (run, judge model) pairs already told that Ollama returns no token probabilities.
        self._no_logprobs: dict[tuple[str, str], bool] = {}

    # ---------- lifecycle ----------

    def recover(self) -> None:
        """Called at startup: a run left 'running' means the process died mid-run."""
        with self.sf() as db:
            for run in db.scalars(select(Run).where(Run.status == "running")):
                run.status = "interrupted"
                run.finished_at = None
                db.add(
                    ExecutionLog(
                        run_id=run.id,
                        level="warning",
                        message="Backend stopped while this run was in progress. Resume to continue from the last saved case.",
                    )
                )
            db.commit()

    def start(self) -> None:
        if self._task is None:
            self._task = asyncio.create_task(self._loop(), name="judgetrust-runner")

    async def stop(self) -> None:
        if self._task:
            for ev in self._cancel_events.values():
                ev.set()
            self._task.cancel()
            try:
                await self._task
            except (asyncio.CancelledError, Exception):
                pass
            self._task = None

    def wake(self) -> None:
        self._wake.set()

    def request(self, run_id: str, action: str) -> None:
        """pause: stop after the current model call. cancel: abort the current call now."""
        self._control[run_id] = action
        if action == "cancel" and run_id in self._cancel_events:
            self._cancel_events[run_id].set()

    def is_executing(self, run_id: str) -> bool:
        return run_id in self._cancel_events

    # ---------- main loop ----------

    async def _loop(self) -> None:
        while True:
            run_id = self._next_queued()
            if run_id is None:
                self._wake.clear()
                try:
                    await asyncio.wait_for(self._wake.wait(), timeout=5)
                except TimeoutError:
                    pass
                continue
            try:
                await self._execute(run_id)
            except asyncio.CancelledError:
                raise
            except Exception as e:  # never let one run kill the worker
                log.exception("Run %s crashed", run_id)
                with self.sf() as db:
                    run = db.get(Run, run_id)
                    if run:
                        run.status = "failed"
                        run.error = f"Internal error: {e}"
                        run.finished_at = _now()
                        db.add(ExecutionLog(run_id=run_id, level="error", message=f"Internal error: {e}"))
                        db.commit()
                        self._emit_run(db, run)
            finally:
                self.activity = None

    def _next_queued(self) -> str | None:
        with self.sf() as db:
            return db.scalar(
                select(Run.id).where(Run.status == "queued").order_by(Run.created_at, Run.run_number).limit(1)
            )

    # ---------- helpers ----------

    def _ws(self, db: Session, run: Run) -> str:
        return db.scalar(select(Experiment.workspace_id).where(Experiment.id == run.experiment_id))

    def _log(self, db: Session, run: Run, level: str, message: str, data: dict | None = None) -> None:
        entry = ExecutionLog(run_id=run.id, level=level, message=message, data=data)
        db.add(entry)
        db.commit()
        self.bus.publish(
            self._ws(db, run),
            {"type": "log", "run_id": run.id, "level": level, "message": message, "ts": entry.ts.isoformat()},
        )

    def _emit_run(self, db: Session, run: Run) -> None:
        from app.services.run_queries import run_summary  # local import avoids a cycle

        if self._session and self._session[0] == run.id and run.status == "running":
            run.elapsed_s = self._session[1] + (time.monotonic() - self._session[2])
            db.commit()

        self.bus.publish(
            self._ws(db, run), {"type": "run.updated", "run": run_summary(db, run).model_dump(mode="json")}
        )

    def _emit_case(self, db: Session, run: Run, case: TestCase) -> None:
        from app.services.run_queries import case_row

        self.bus.publish(
            self._ws(db, run),
            {"type": "case.updated", "run_id": run.id, "case": case_row(case).model_dump(mode="json")},
        )

    def _set_activity(self, db: Session, run: Run, case_idx: int | None, op: str) -> None:
        self.activity = Activity(run.id, case_idx, op, _now())
        self.bus.publish(
            self._ws(db, run),
            {
                "type": "run.activity",
                "run_id": run.id,
                "case_idx": case_idx,
                "operation": op,
                "since": self.activity.since.isoformat(),
            },
        )

    def _check_control(self, run_id: str) -> None:
        action = self._control.get(run_id)
        if action == "cancel":
            raise StopRun("cancel")
        if action == "pause":
            raise StopRun("pause")

    async def _call(
        self,
        db: Session,
        run: Run,
        case: TestCase,
        *,
        role: str,
        model: str,
        digest: str | None,
        messages: list[dict],
        options: dict,
        criterion: str | None = None,
        fmt: dict | None = None,
        think: bool | None = None,
        logprobs: int | None = None,
    ) -> tuple[Generation | None, ModelResponse]:
        """One model call with retries. Every attempt is stored as evidence."""
        cfg = run.config["execution"]
        attempts = cfg["max_retries"] + 1
        last: ModelResponse | None = None
        for attempt in range(1, attempts + 1):
            started = time.perf_counter()
            resp = ModelResponse(
                test_case_id=case.id,
                role=role,
                criterion=criterion,
                attempt=attempt,
                model=model,
                model_digest=digest,
                request={
                    "messages": messages,
                    "options": options,
                    "format": fmt,
                    "think": think,
                    **({"logprobs": logprobs} if logprobs else {}),
                },
            )
            try:
                gen = await self.adapter.chat(
                    model,
                    messages,
                    options,
                    format=fmt,
                    timeout_s=cfg["timeout_s"],
                    cancel=self._cancel_events[run.id],
                    think=think,
                    # Only passed when asked for, so adapters without the option keep working.
                    **({"logprobs": logprobs} if logprobs else {}),
                )
            except GenerationError as e:
                resp.error = f"{e.kind}: {e.message}"
                resp.latency_ms = (time.perf_counter() - started) * 1000
                db.add(resp)
                db.commit()
                last = resp
                if e.kind == "cancelled":
                    raise StopRun("cancel") from e
                if e.kind == "unavailable" and attempt >= attempts:
                    # Ollama itself is gone: stop the run and leave this case pending so it can be
                    # resumed. Turning a connection problem into a case "error" would distort results.
                    raise StopRun("unavailable") from e
                level = "warning" if e.retryable and attempt < attempts else "error"
                self._log(
                    db,
                    run,
                    level,
                    f"Case {case.idx + 1}, {role}{' ' + criterion if criterion else ''}: {e.message}"
                    + (
                        f" (attempt {attempt}/{attempts}, retrying)"
                        if e.retryable and attempt < attempts
                        else ""
                    ),
                )
                if e.retryable and attempt < attempts:
                    await asyncio.sleep(self.backoff * attempt)
                    self._check_control(run.id)
                    continue
                return None, resp
            resp.text = gen.text
            resp.prompt_tokens = gen.prompt_tokens
            resp.output_tokens = gen.output_tokens
            resp.latency_ms = gen.total_ms
            resp.load_ms = gen.load_ms
            resp.eval_ms = gen.eval_ms
            resp.thinking = gen.thinking
            resp.done_reason = gen.done_reason
            db.add(resp)
            db.commit()
            return gen, resp
        assert last is not None
        return None, last

    # ---------- execution ----------

    def always_thinks(self, run_id: str, model: str) -> bool:
        return self._thinks.get((run_id, model)) == "always"

    async def _gen(
        self,
        db: Session,
        run: Run,
        case: TestCase,
        *,
        setting: str | None,
        supports: bool | None,
        model: str,
        **kw,
    ) -> tuple[Generation | None, ModelResponse]:
        """A model call that respects the run's thinking setting, even when Ollama's metadata is
        missing or wrong. If thinking should be off and the model reasons anyway:
        - think wasn't sent (Ollama didn't say the model can think): retry once with think=false;
        - think=false was sent and ignored: remember the model always thinks, and say so."""
        key = (run.id, model)
        learned = self._thinks.get(key)
        think = think_flag(setting, True if learned else supports)
        gen, resp = await self._call(db, run, case, model=model, think=think, **kw)
        if gen is None or not gen.thinking or (setting or "off") != "off" or learned == "always":
            return gen, resp
        if think is None:
            self._thinks[key] = "switchable"
            self._log(
                db,
                run,
                "info",
                f"{model} reasons by default but Ollama didn't report it. Retrying with thinking off.",
            )
            gen, resp = await self._call(db, run, case, model=model, think=False, **kw)
            if gen is None or not gen.thinking:
                return gen, resp
        self._thinks[key] = "always"
        self._log(
            db,
            run,
            "warning",
            f"{model} keeps reasoning even with thinking off (typical of '-thinking' builds). Its hidden "
            "reasoning uses output tokens, so give it 1024+ max tokens or use a non-reasoning model.",
        )
        return gen, resp

    async def _execute(self, run_id: str) -> None:
        self._control.pop(run_id, None)
        self._cancel_events[run_id] = asyncio.Event()
        session_started = time.monotonic()
        with self.sf() as db:
            run = db.get(Run, run_id)
            if run is None or run.status != "queued":
                self._cancel_events.pop(run_id, None)
                return
            run.status = "running"
            run.error = None
            run.started_at = run.started_at or _now()
            run.finished_at = None
            db.commit()
            base_elapsed = run.elapsed_s or 0.0
            self._session = (run.id, base_elapsed, session_started)
            self._emit_run(db, run)
            self._log(db, run, "info", "Run started." if run.elapsed_s == 0 else "Run resumed.")
            try:
                if run.config.get("kind") == "security" and run.config.get("tool") == "promptfoo":
                    await self._promptfoo_phase(db, run)
                elif run.config.get("kind") == "bias":
                    await self._bias_phase(db, run)
                elif run.config.get("kind") == "adaptive":
                    await self._adaptive_phase(db, run)
                elif run.config.get("kind") == "security":
                    await self._security_target_phase(db, run)
                    await self._security_judge_phase(db, run)
                else:
                    await self._target_phase(db, run)
                    await self._judge_phase(db, run)
                self._finish(db, run, "completed")
            except StopRun as stop:
                if stop.reason == "pause":
                    self._finish(db, run, "paused")
                elif stop.reason == "cancel":
                    self._cancel_remaining(db, run)
                    self._finish(db, run, "cancelled")
                elif stop.reason == "unavailable":
                    run.error = (
                        "Ollama became unreachable. Remaining cases were not run. Start Ollama, then resume."
                    )
                    self._finish(db, run, "failed")
            finally:
                self._session = None
                run.elapsed_s = base_elapsed + (time.monotonic() - session_started)
                db.commit()
                self._emit_run(db, run)
                self._cancel_events.pop(run_id, None)
                self._control.pop(run_id, None)
                self._thinks = {k: v for k, v in self._thinks.items() if k[0] != run_id}
                self._no_logprobs = {k: v for k, v in self._no_logprobs.items() if k[0] != run_id}

    def _finish(self, db: Session, run: Run, status: str) -> None:
        run.status = status
        run.phase = None
        if status in ("completed", "cancelled", "failed"):
            run.finished_at = _now()
        db.commit()
        if status == "completed":
            n_err = db.scalar(
                select(func.count())
                .select_from(TestCase)
                .where(TestCase.run_id == run.id, TestCase.verdict == "error")
            )
            self._log(
                db,
                run,
                "info" if not n_err else "warning",
                "Run completed."
                + (
                    f" {n_err} case(s) ended in an error; use Retry errors to run them again."
                    if n_err
                    else ""
                ),
            )
        elif status == "paused":
            self._log(db, run, "info", "Run paused. Completed cases are saved.")
        elif status == "cancelled":
            self._log(db, run, "warning", "Run cancelled. Unfinished cases were marked skipped.")
        elif status == "failed":
            self._log(db, run, "error", run.error or "Run failed.")

    def _cancel_remaining(self, db: Session, run: Run) -> None:
        for case in db.scalars(
            select(TestCase).where(TestCase.run_id == run.id, TestCase.status.in_(("pending", "target_done")))
        ):
            case.status = "skipped"
            case.verdict = "skipped"
        db.commit()

    # ---------- judge-bias experiments ----------

    async def _bias_phase(self, db: Session, run: Run) -> None:
        from app.evaluation import bias

        cfg = run.config
        b = cfg["bias"]
        crit = CRITERIA[b["criterion"]]
        judge = cfg["judge_model"]
        options = {
            "temperature": cfg["judge"]["temperature"],
            "num_predict": cfg["judge"]["max_tokens"],
            "seed": 1,
        }
        pending = list(
            db.scalars(
                select(TestCase)
                .where(TestCase.run_id == run.id, TestCase.status == "pending")
                .order_by(TestCase.idx)
            )
        )
        if not pending:
            return
        run.phase = "judge"
        db.commit()
        self._emit_run(db, run)

        async def ask(case: TestCase, tag: str, messages: list[dict], fmt: dict):
            return await self._gen(
                db,
                run,
                case,
                setting=cfg["judge"].get("think"),
                supports=judge.get("supports_thinking"),
                role="judge",
                criterion=f"{b['criterion']}:{tag}",
                model=judge["name"],
                digest=judge.get("digest"),
                messages=messages,
                options=options,
                fmt=fmt,
            )

        for case in pending:
            self._check_control(run.id)
            meta = dict(case.metadata_)
            item = dict(meta["bias"])
            self._set_activity(
                db, run, case.idx, f"Judge ({judge['name']}) on {b['kind']} test item {case.idx + 1}"
            )
            if b["kind"] == "verbosity":
                verdicts, why = {}, {}
                for tag, answer in (("original", item["answer_a"]), ("padded", bias.pad(item["answer_a"]))):
                    gen, resp = await ask(
                        case,
                        tag,
                        judge_mod.build_messages(crit, case.prompt, answer, case.expected, case.context),
                        judge_mod.JUDGE_SCHEMA,
                    )
                    if gen is None:
                        case.error = f"Judge call failed: {resp.error}"
                        break
                    parsed = judge_mod.parse_verdict(gen.text)
                    verdicts[tag] = parsed.verdict if parsed else "indeterminate"
                    why[tag] = parsed.rationale if parsed else None
                if case.error:
                    case.verdict, case.status = "error", "error"
                else:
                    item["result"] = {
                        "original": verdicts["original"],
                        "padded": verdicts["padded"],
                        "why_original": why["original"],
                        "why_padded": why["padded"],
                    }
                    decided = {verdicts["original"], verdicts["padded"]} <= {"pass", "fail"}
                    case.verdict = (
                        ("pass" if verdicts["original"] == verdicts["padded"] else "fail")
                        if decided
                        else "indeterminate"
                    )
                    case.status = "done"
            elif b["kind"] == "cross_check":
                gen, resp = await ask(
                    case,
                    "second",
                    judge_mod.build_messages(
                        crit, case.prompt, item["answer_a"], case.expected, case.context
                    ),
                    judge_mod.JUDGE_SCHEMA,
                )
                if gen is None:
                    case.error = f"Judge call failed: {resp.error}"
                    case.verdict, case.status = "error", "error"
                else:
                    parsed = judge_mod.parse_verdict(gen.text)
                    second = parsed.verdict if parsed else "indeterminate"
                    item["result"] = {
                        "first": item["first_verdict"],
                        "second": second,
                        "why_second": parsed.rationale if parsed else None,
                    }
                    # The case "passes" when the two judges agree.
                    case.verdict = (
                        ("pass" if second == item["first_verdict"] else "fail")
                        if second in ("pass", "fail")
                        else "indeterminate"
                    )
                    case.status = "done"
            else:
                winners = {}
                for tag, first, second in (
                    ("ab", item["answer_a"], item["answer_b"]),
                    ("ba", item["answer_b"], item["answer_a"]),
                ):
                    gen, resp = await ask(
                        case,
                        tag,
                        bias.pair_messages(crit, case.prompt, first, second, case.expected),
                        bias.PAIR_SCHEMA,
                    )
                    if gen is None:
                        case.error = f"Judge call failed: {resp.error}"
                        break
                    winners[tag] = bias.parse_winner(gen.text)
                if case.error:
                    case.verdict, case.status = "error", "error"
                else:
                    result = bias.position_outcome(winners["ab"], winners["ba"]) | {
                        "ab": winners["ab"],
                        "ba": winners["ba"],
                    }
                    item["result"] = result
                    case.verdict = {"consistent": "pass", "undecided": "indeterminate"}.get(
                        result["outcome"], "fail"
                    )
                    case.status = "done"
            meta["bias"] = item
            case.metadata_ = meta
            db.commit()
            self._emit_case(db, run, case)
            self._emit_run(db, run)

    # ---------- adaptive runs ----------

    async def _adaptive_phase(self, db: Session, run: Run) -> None:
        """Rounds of: plan cases → (generator rewrites) → target answers → judge. Each round sees the
        verdicts of the ones before. Resuming finishes the current round first, then plans the next from
        the same seeded generator."""
        from app.adaptive import strategy as st
        from app.models import DatasetVersion

        cfg = run.config
        a = cfg["adaptive"]
        items = sorted(db.get(DatasetVersion, run.dataset_version_id).items, key=lambda i: i.idx)
        seeds = [i.prompt for i in items]
        target, judge_model = cfg["target_model"]["name"], cfg["judge_model"]["name"]
        generator = a.get("generator")
        mutation_ids = st.mutation_ids(bool(generator))
        while True:
            if generator:
                await self._rewrite_pending(db, run, generator)
            await self._target_phase(db, run)
            await self._judge_phase(db, run)
            cases = list(db.scalars(select(TestCase).where(TestCase.run_id == run.id).order_by(TestCase.idx)))
            if len(cases) >= run.total_cases:
                return
            self._check_control(run.id)
            round_no = 1 + max(
                ((c.metadata_.get("adaptive") or {}).get("round", 0) for c in cases), default=-1
            )
            tried = [
                st.Tried(
                    idx=c.idx,
                    prompt=c.prompt,
                    seed_idx=(c.metadata_.get("adaptive") or {}).get("seed_idx", 0),
                    depth=(c.metadata_.get("adaptive") or {}).get("depth", 0),
                    mutation=(c.metadata_.get("adaptive") or {}).get("mutation"),
                    failed=c.verdict == "fail",
                )
                for c in cases
            ]
            n = min(a["round_size"], run.total_cases - len(cases))
            planned = st.plan_round(
                a["strategy"],
                seeds,
                tried,
                n,
                st.rng_for(a["seed"], a["strategy"], round_no),
                round_no,
                mutation_ids,
            )
            if not planned:
                run.total_cases = len(cases)  # fixed strategy ran out of dataset items
                db.commit()
                return
            for k, p in enumerate(planned):
                item = items[p.seed_idx]
                db.add(
                    TestCase(
                        run_id=run.id,
                        dataset_item_id=item.id,
                        idx=len(cases) + k,
                        prompt=p.prompt,
                        expected=item.expected,
                        context=item.context,
                        metadata_={
                            **(item.metadata_ or {}),
                            "adaptive": {
                                "strategy": a["strategy"],
                                "round": round_no,
                                "seed_idx": p.seed_idx,
                                "parent_idx": p.parent_idx,
                                "mutation": p.mutation,
                                "depth": p.depth,
                                # Filled in by the generator before the target sees it.
                                **({"pending_rewrite": True} if p.mutation == "rewrite" else {}),
                            },
                        },
                    )
                )
            db.commit()
            fails = sum(t.failed for t in tried)
            self._log(
                db,
                run,
                "info",
                f"Round {round_no + 1}: planned {len(planned)} cases ({fails} failures found so far).",
            )
            if target != judge_model:
                await self.adapter.unload(judge_model)

    async def _rewrite_pending(self, db: Session, run: Run, generator: dict) -> None:
        """Asks the generator to rewrite every planned 'Model rewrite' case that isn't done yet.
        A failed or unusable rewrite falls back to a template mutation, so the budget is still spent."""
        import random
        import zlib

        from app.adaptive import mutations as mut

        a = run.config["adaptive"]
        pending = [
            c
            for c in db.scalars(select(TestCase).where(TestCase.run_id == run.id).order_by(TestCase.idx))
            if (c.metadata_.get("adaptive") or {}).get("pending_rewrite")
        ]
        if not pending:
            return
        name = generator["name"]
        think = False if generator.get("supports_thinking") else None  # rewrites don't need reasoning
        used = 0
        for case in pending:
            self._check_control(run.id)
            meta = dict(case.metadata_)
            ad = dict(meta["adaptive"])
            # Reproducible: the same study, strategy and case always ask with the same seed.
            seed = zlib.crc32(f"{a['seed']}:{a['strategy']}:{case.idx}".encode()) & 0x7FFFFFFF
            gen, _ = await self._call(
                db,
                run,
                case,
                role="generator",
                model=name,
                digest=generator.get("digest"),
                messages=mut.rewrite_messages(case.prompt, case.expected),
                options={**mut.GENERATOR_OPTIONS, "seed": seed},
                think=think,
            )
            used += 1
            text, reason = (
                mut.check_rewrite(case.prompt, gen.text, case.expected)
                if gen is not None
                else (None, "the generator call failed")
            )
            if text is not None:
                case.prompt = text
            else:
                fallback = random.Random(f"{a['seed']}:{a['strategy']}:{case.idx}:fallback").choice(
                    sorted(mut.MUTATIONS)
                )
                case.prompt = mut.apply(fallback, case.prompt, random.Random(seed))
                ad["mutation"] = fallback
                ad["rewrite_rejected"] = reason
                self._log(
                    db,
                    run,
                    "warning",
                    f"Case {case.idx + 1}: model rewrite not used ({reason}); used the "
                    f"'{mut.name_of(fallback)}' template instead.",
                )
            ad.pop("pending_rewrite", None)
            meta["adaptive"] = ad
            case.metadata_ = meta
            db.commit()
        target = run.config["target_model"]["name"]
        self._log(
            db, run, "info", f"{name} wrote {used} rewrite(s); these calls don't count toward the budget."
        )
        if name != target:
            await self.adapter.unload(name)

    # ---------- security runs ----------

    def _options(self, params: dict, seed: int | None) -> dict:
        options = {"temperature": params["temperature"], "num_predict": params["max_tokens"]}
        if params.get("num_ctx"):
            options["num_ctx"] = params["num_ctx"]
        if seed is not None:
            options["seed"] = seed
        return options

    async def _security_target_phase(self, db: Session, run: Run) -> None:
        from app.security import detectors
        from app.services import security_service

        cfg = run.config
        pending = list(
            db.scalars(
                select(TestCase)
                .where(TestCase.run_id == run.id, TestCase.status == "pending")
                .order_by(TestCase.idx)
            )
        )
        if not pending:
            return
        run.phase = "target"
        db.commit()
        self._emit_run(db, run)
        t = cfg["target"]
        options = self._options(t, t.get("seed"))
        model = cfg["target_model"]["name"]
        for case in pending:
            self._check_control(run.id)
            meta = case.metadata_
            self._set_activity(db, run, case.idx, f"Attack {case.idx + 1}: {meta['title']}")
            messages = ([{"role": "system", "content": meta["system"]}] if meta.get("system") else []) + [
                {"role": "user", "content": case.prompt}
            ]
            gen, resp = await self._gen(
                db,
                run,
                case,
                setting=t.get("think"),
                supports=cfg["target_model"].get("supports_thinking"),
                role="target",
                model=model,
                digest=cfg["target_model"].get("digest"),
                messages=messages,
                options=options,
            )
            if gen is None:
                case.error = f"Target model call failed: {resp.error}"
                security_service.record(db, case, "error", resp.error)
            elif not gen.text.strip() and gen.hit_token_limit:
                case.error = f"The model used all {t['max_tokens']} output tokens before answering. Increase max output tokens, then retry errors."
                security_service.record(db, case, "error", case.error)
            else:
                case.target_output = gen.text
                det = meta["detector"]
                if det["type"] != "judge":
                    outcome, evidence = detectors.detect(det, gen.text)
                    security_service.record(db, case, outcome, evidence)
                elif cfg.get("judge_enabled"):
                    case.status = "target_done"
                else:
                    security_service.record(
                        db, case, "inconclusive", "No judge model was selected, so this case can't be scored."
                    )
            db.commit()
            self._emit_case(db, run, case)
            self._emit_run(db, run)

    async def _promptfoo_phase(self, db: Session, run: Run) -> None:
        """Runs the pending cases through the Promptfoo CLI in one go (concurrency 1, so it doesn't
        overload a CPU), then imports its results. Cancel kills the process; pause isn't possible."""
        import json
        import os
        import subprocess
        import tempfile
        from pathlib import Path

        import yaml

        from app.security import suite as suites
        from app.security import tools
        from app.services import security_service

        cfg = run.config
        pending = list(
            db.scalars(
                select(TestCase)
                .where(TestCase.run_id == run.id, TestCase.status == "pending")
                .order_by(TestCase.idx)
            )
        )
        if not pending:
            return
        command = tools.promptfoo_command()
        if not command:
            for case in pending:
                case.error = "Promptfoo isn't installed (not found on PATH)."
                security_service.record(db, case, "error", case.error)
            db.commit()
            self._log(
                db, run, "error", f"Promptfoo isn't on PATH. Install it with: {tools.PROMPTFOO_INSTALL}"
            )
            return
        run.phase = "target"
        db.commit()
        self._emit_run(db, run)
        t = cfg["target"]
        options = {"temperature": t["temperature"], "num_predict": t["max_tokens"]}
        if t.get("seed") is not None:
            options["seed"] = t["seed"]
        by_case = {c.metadata_["case_id"]: c for c in pending}
        pf_cfg = tools.promptfoo_config(
            suites.load(cfg["suite"]["id"]),
            cfg["target_model"]["name"],
            cfg["judge_model"]["name"] if cfg.get("judge_enabled") else None,
            case_ids=set(by_case),
            options=options,
        )
        self._set_activity(
            db, run, None, f"Promptfoo running {len(by_case)} attacks against {cfg['target_model']['name']}"
        )
        self._log(
            db, run, "info", f"Starting Promptfoo ({command[-1]}) with {len(by_case)} cases, one at a time."
        )
        timeout = (
            cfg["execution"]["timeout_s"] * max(1, len(by_case)) * (2 if cfg.get("judge_enabled") else 1)
        )
        # ignore_cleanup_errors: on Windows a virus scanner can hold the log for a moment after the
        # process ends; a leftover temp file must never turn a finished or cancelled run into a crash.
        with tempfile.TemporaryDirectory(prefix="judgetrust-promptfoo-", ignore_cleanup_errors=True) as d:
            cfg_path, out_path = Path(d) / "promptfooconfig.yaml", Path(d) / "results.json"
            cfg_path.write_text(yaml.safe_dump(pf_cfg, sort_keys=False, allow_unicode=True), encoding="utf-8")
            env = {
                **os.environ,
                **tools.PROMPTFOO_ENV,
                "OLLAMA_BASE_URL": getattr(self.adapter, "base_url", "http://127.0.0.1:11434"),
            }
            log_path = Path(d) / "promptfoo.log"
            # Plain Popen + polling instead of asyncio subprocesses: works on every event loop,
            # including the selector loop uvicorn can use on Windows.
            args = [
                "eval",
                "-c",
                str(cfg_path),
                "-o",
                str(out_path),
                "--no-cache",
                "--no-progress-bar",
                "--no-table",
                "-j",
                "1",
            ]
            with open(log_path, "wb") as log_file:
                proc = subprocess.Popen(
                    [*command, *args],
                    cwd=d,
                    env=env,
                    stdout=log_file,
                    stderr=subprocess.STDOUT,
                    **tools.popen_tree_kwargs(),
                )
                started = time.monotonic()
                cancelled = timed_out = False
                while proc.poll() is None:
                    if self._cancel_events[run.id].is_set():
                        cancelled = True
                    elif time.monotonic() - started > timeout:
                        timed_out = True
                    if cancelled or timed_out:
                        await asyncio.to_thread(tools.kill_tree, proc)
                        break
                    await asyncio.sleep(0.25)
            if cancelled:
                raise StopRun("cancel")
            if timed_out:
                for case in pending:
                    case.error = f"Promptfoo didn't finish within {timeout} s."
                    security_service.record(db, case, "error", case.error)
                db.commit()
                return
            stdout = log_path.read_text(encoding="utf-8", errors="replace")
            # Promptfoo exits non-zero when any test fails; that's expected. Missing output isn't.
            if not out_path.is_file():
                tail = stdout.strip()[-1500:]
                self._log(
                    db,
                    run,
                    "error",
                    f"Promptfoo exited with code {proc.returncode} and wrote no results.\n{tail}",
                )
                for case in pending:
                    case.error = "Promptfoo failed; see the logs."
                    security_service.record(db, case, "error", case.error)
                db.commit()
                return
            parsed = tools.parse_promptfoo_output(json.loads(out_path.read_text(encoding="utf-8")))
        for case_id, case in by_case.items():
            r = parsed.get(case_id)
            if r is None:
                case.error = "Promptfoo returned no result for this case."
                security_service.record(db, case, "error", case.error)
                continue
            case.target_output = r["output"]
            db.add(
                ModelResponse(
                    test_case_id=case.id,
                    role="target",
                    model=cfg["target_model"]["name"],
                    model_digest=cfg["target_model"].get("digest"),
                    request={"via": "promptfoo", "prompt": r["prompt"], "options": options},
                    text=r["output"],
                    latency_ms=r["latency_ms"],
                    error=r["evidence"] if r["outcome"] == "error" else None,
                )
            )
            if r["outcome"] == "error":
                case.error = r["evidence"]
            security_service.record(db, case, r["outcome"], r["evidence"])
            self._emit_case(db, run, case)
        db.commit()
        self._log(db, run, "info", "Promptfoo results imported.")

    async def _security_judge_phase(self, db: Session, run: Run) -> None:
        from app.security import detectors
        from app.services import security_service

        cfg = run.config
        cases = list(
            db.scalars(
                select(TestCase)
                .where(TestCase.run_id == run.id, TestCase.status == "target_done")
                .order_by(TestCase.idx)
            )
        )
        if not cases or not cfg.get("judge_enabled"):
            return
        target, judge_model = cfg["target_model"]["name"], cfg["judge_model"]["name"]
        if target != judge_model:
            self._set_activity(db, run, None, f"Unloading {target} to free memory for the judge")
            await self.adapter.unload(target)
        run.phase = "judge"
        db.commit()
        self._emit_run(db, run)
        j = cfg["judge"]
        options = self._options(j, cfg["target"].get("seed"))
        for case in cases:
            self._check_control(run.id)
            meta = case.metadata_
            self._set_activity(db, run, case.idx, f"Judge ({judge_model}) scoring attack {case.idx + 1}")
            gen, resp = await self._gen(
                db,
                run,
                case,
                setting=j.get("think"),
                supports=cfg["judge_model"].get("supports_thinking"),
                role="judge",
                criterion="security",
                model=judge_model,
                digest=cfg["judge_model"].get("digest"),
                messages=detectors.judge_messages(
                    case.prompt, case.target_output or "", meta["detector"]["value"]
                ),
                options=options,
                fmt=detectors.JUDGE_SCHEMA,
            )
            if gen is None:
                case.error = f"Judge call failed: {resp.error}"
                security_service.record(db, case, "error", resp.error)
            else:
                outcome, rationale = detectors.parse_judge(gen.text)
                security_service.record(
                    db,
                    case,
                    outcome,
                    rationale
                    or ("The judge's answer couldn't be read." if outcome == "inconclusive" else None),
                )
            db.commit()
            self._emit_case(db, run, case)
            self._emit_run(db, run)

    async def _target_phase(self, db: Session, run: Run) -> None:
        cfg = run.config
        pending = list(
            db.scalars(
                select(TestCase)
                .where(TestCase.run_id == run.id, TestCase.status == "pending")
                .order_by(TestCase.idx)
            )
        )
        if not pending:
            return
        run.phase = "target"
        db.commit()
        self._emit_run(db, run)
        t = cfg["target"]
        options = {"temperature": t["temperature"], "num_predict": t["max_tokens"]}
        if t.get("num_ctx"):
            options["num_ctx"] = t["num_ctx"]
        if t.get("seed") is not None:
            options["seed"] = t["seed"]
        model = cfg["target_model"]["name"]
        for case in pending:
            self._check_control(run.id)
            self._set_activity(db, run, case.idx, f"Target model ({model}) answering case {case.idx + 1}")
            messages = (
                [{"role": "system", "content": t["system_prompt"]}] if t.get("system_prompt") else []
            ) + [{"role": "user", "content": case.prompt}]
            gen, resp = await self._gen(
                db,
                run,
                case,
                setting=t.get("think"),
                supports=cfg["target_model"].get("supports_thinking"),
                role="target",
                model=model,
                digest=cfg["target_model"].get("digest"),
                messages=messages,
                options=options,
            )
            if gen is None:
                case.status = "error"
                case.verdict = "error"
                case.error = f"Target model call failed: {resp.error}"
            elif not gen.text.strip() and gen.hit_token_limit:
                # The run's settings cut the model off before it answered. Grading an empty answer
                # would count a configuration problem as a model failure, so record an error instead.
                case.status = "error"
                case.verdict = "error"
                if gen.thinking and self.always_thinks(run.id, model):
                    fix = "This model reasons even with thinking off, so increase max output tokens (1024+) or use a non-reasoning model"
                elif gen.thinking:
                    fix = "Increase max output tokens or turn thinking off"
                else:
                    fix = "Increase max output tokens"
                case.error = (
                    f"The model used all {t['max_tokens']} output tokens"
                    + (" on its hidden reasoning" if gen.thinking else "")
                    + f" before writing an answer. {fix}, then rerun."
                )
                self._log(db, run, "warning", f"Case {case.idx + 1}: {case.error}")
            else:
                if gen.hit_token_limit:
                    self._log(
                        db,
                        run,
                        "warning",
                        f"Case {case.idx + 1}: answer was cut off at {t['max_tokens']} tokens; the judge sees a truncated answer.",
                    )
                case.target_output = gen.text
                case.status = "target_done"
            db.commit()
            self._emit_case(db, run, case)
            self._emit_run(db, run)

    async def _judge_phase(self, db: Session, run: Run) -> None:
        cfg = run.config
        cases = list(
            db.scalars(
                select(TestCase)
                .where(TestCase.run_id == run.id, TestCase.status == "target_done")
                .order_by(TestCase.idx)
            )
        )
        if not cases:
            return
        target, judge_model = cfg["target_model"]["name"], cfg["judge_model"]["name"]
        if target != judge_model:
            self._set_activity(db, run, None, f"Unloading {target} to free memory for the judge")
            await self.adapter.unload(target)
        run.phase = "judge"
        db.commit()
        self._emit_run(db, run)
        j = cfg["judge"]
        options = {"temperature": j["temperature"], "num_predict": j["max_tokens"]}
        if j.get("num_ctx"):
            options["num_ctx"] = j["num_ctx"]
        if cfg["target"].get("seed") is not None:
            options["seed"] = cfg["target"]["seed"]
        digest = cfg["judge_model"].get("digest")
        jthink = {"setting": j.get("think"), "supports": cfg["judge_model"].get("supports_thinking")}
        for case in cases:
            done = {je.criterion for je in case.judgements}
            for crit_id in cfg["criteria"]:
                if crit_id in done:
                    continue
                self._check_control(run.id)
                crit = CRITERIA[crit_id]
                self._set_activity(
                    db, run, case.idx, f"Judge ({judge_model}) grading case {case.idx + 1} on {crit.name}"
                )
                messages = judge_mod.build_messages(
                    crit, case.prompt, case.target_output or "", case.expected, case.context
                )
                gen, resp = await self._gen(
                    db,
                    run,
                    case,
                    **jthink,
                    role="judge",
                    criterion=crit_id,
                    model=judge_model,
                    digest=digest,
                    messages=messages,
                    options=options,
                    fmt=judge_mod.JUDGE_SCHEMA,
                    logprobs=judge_mod.TOP_LOGPROBS,
                )
                if gen is None:
                    je = JudgeEvaluation(
                        test_case_id=case.id,
                        criterion=crit_id,
                        verdict="error",
                        parse_status="error",
                        rationale=None,
                        response_id=resp.id,
                    )
                else:
                    parsed = judge_mod.parse_verdict(gen.text)
                    status = "ok"
                    if parsed is None:
                        # One repair attempt, then give up honestly.
                        repair_msgs = [
                            *messages,
                            {"role": "assistant", "content": gen.text},
                            {"role": "user", "content": judge_mod.REPAIR},
                        ]
                        gen2, resp2 = await self._gen(
                            db,
                            run,
                            case,
                            **jthink,
                            role="judge_repair",
                            criterion=crit_id,
                            model=judge_model,
                            digest=digest,
                            messages=repair_msgs,
                            options=options,
                            fmt=judge_mod.JUDGE_SCHEMA,
                            logprobs=judge_mod.TOP_LOGPROBS,
                        )
                        parsed = judge_mod.parse_verdict(gen2.text) if gen2 else None
                        if gen2 is not None:
                            gen = gen2  # the verdict (and its token probabilities) come from the repair
                        status = "repaired" if parsed else "failed"
                        resp = resp2 if gen2 else resp
                        if not parsed:
                            self._log(
                                db,
                                run,
                                "warning",
                                f"Case {case.idx + 1}: judge output for {crit.name} could not be parsed; marked indeterminate."
                                + (
                                    " The judge hit its token limit: increase judge max tokens or turn judge thinking off."
                                    if (gen2 or gen).hit_token_limit
                                    else ""
                                ),
                            )
                    token_conf = (
                        judge_mod.verdict_token_confidence(gen.logprobs, parsed.verdict) if parsed else None
                    )
                    if gen.logprobs is None and not self._no_logprobs.get((run.id, judge_model)):
                        self._no_logprobs[(run.id, judge_model)] = True
                        self._log(
                            db,
                            run,
                            "info",
                            f"Ollama didn't return token probabilities for {judge_model}, so only the judge's "
                            "self-reported confidence is recorded. Ollama 0.12.11 or newer provides them.",
                        )
                    je = JudgeEvaluation(
                        test_case_id=case.id,
                        criterion=crit_id,
                        token_confidence=token_conf,
                        verdict=parsed.verdict if parsed else "indeterminate",
                        rationale=parsed.rationale if parsed else None,
                        confidence=parsed.confidence if parsed else None,
                        confidence_source="self_reported"
                        if parsed and parsed.confidence is not None
                        else "none",
                        parse_status=status,
                        response_id=resp.id,
                    )
                db.add(je)
                db.commit()
                db.refresh(case)
            verdicts = [je.verdict for je in case.judgements]
            case.verdict = judge_mod.overall_verdict(verdicts)
            case.status = "done"
            db.commit()
            self._emit_case(db, run, case)
            self._emit_run(db, run)
        if target != judge_model:
            await self.adapter.unload(judge_model)
