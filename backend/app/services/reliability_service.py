"""Judge Reliability Lab: blind human labeling and judge-vs-human statistics.

Blinding rules:
- The labeling queue never returns the judge's verdict, rationale or confidence.
- Human verdicts come only from what the person submits. Nothing copies judge output into a label.
- If the person saw the judge's verdict for an item before labeling it (case inspector, or
  "show judge first"), the label is stored with judge_revealed_before=True and is left out of
  metrics unless the analysis explicitly includes unblinded labels.
"""

import hashlib
import random
import statistics
from dataclasses import dataclass

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.evaluation.criteria import CRITERIA
from app.models import (
    Experiment,
    HumanAnnotation,
    JudgeEvaluation,
    JudgeReveal,
    RecheckTask,
    Run,
    TestCase,
    User,
)
from app.stats import agreement as stats

HUMAN_VERDICTS = ("pass", "fail", "uncertain")
DECISIVE = ("pass", "fail")


@dataclass
class Scope:
    judge_model: str | None = None
    criterion: str | None = None
    run_id: str | None = None

    def describe(self) -> dict:
        return {"judge_model": self.judge_model, "criterion": self.criterion, "run_id": self.run_id}


@dataclass(frozen=True)
class _Case:
    id: str
    idx: int
    response_chars: int


@dataclass(frozen=True)
class _Judgement:
    criterion: str
    verdict: str
    confidence: float | None
    confidence_source: str
    token_confidence: float | None = None


@dataclass(frozen=True)
class _Run:
    id: str
    run_number: int


@dataclass
class Item:
    """One judged (case, criterion), with only the small fields every view needs. Long texts (prompt,
    answer, rationale) are loaded separately, for the few items that are actually shown."""

    judgement: _Judgement
    case: _Case
    run: _Run
    experiment_name: str
    judge_model: str
    target_model: str

    @property
    def key(self) -> tuple[str, str]:
        return self.case.id, self.judgement.criterion

    @property
    def self_judged(self) -> bool:
        return self.target_model == self.judge_model


def _order_key(case_id: str, criterion: str) -> str:
    """Stable shuffle: items are not shown in run order or verdict order, so nothing hints at the judge."""
    return hashlib.sha256(f"{case_id}:{criterion}".encode()).hexdigest()


SELECTIONS = ("random", "targeted")

_JUDGE = func.json_extract(Run.config, "$.judge_model.name")
_TARGET = func.json_extract(Run.config, "$.target_model.name")


def _items(db: Session, workspace_id: str, scope: Scope, case_id: str | None = None) -> list[Item]:
    stmt = (
        select(
            JudgeEvaluation.criterion,
            JudgeEvaluation.verdict,
            JudgeEvaluation.confidence,
            JudgeEvaluation.confidence_source,
            JudgeEvaluation.token_confidence,
            TestCase.id,
            TestCase.idx,
            func.coalesce(func.length(TestCase.target_output), 0),
            Run.id,
            Run.run_number,
            Experiment.name,
            _JUDGE,
            _TARGET,
        )
        .join(TestCase, JudgeEvaluation.test_case_id == TestCase.id)
        .join(Run, TestCase.run_id == Run.id)
        .join(Experiment, Run.experiment_id == Experiment.id)
        .where(Experiment.workspace_id == workspace_id)
    )
    if scope.criterion:
        stmt = stmt.where(JudgeEvaluation.criterion == scope.criterion)
    if scope.run_id:
        stmt = stmt.where(Run.id == scope.run_id)
    if scope.judge_model:
        stmt = stmt.where(_JUDGE == scope.judge_model)
    if case_id:
        stmt = stmt.where(TestCase.id == case_id)
    return [
        Item(
            _Judgement(crit, verdict, conf, src, tconf),
            _Case(cid, idx, chars),
            _Run(rid, rnum),
            name,
            judge,
            target,
        )
        for crit, verdict, conf, src, tconf, cid, idx, chars, rid, rnum, name, judge, target in db.execute(
            stmt
        )
    ]


def _cases(db: Session, case_ids: set[str]) -> dict[str, TestCase]:
    if not case_ids:
        return {}
    return {c.id: c for c in db.scalars(select(TestCase).where(TestCase.id.in_(case_ids)))}


def _rationales(db: Session, keys: set[tuple[str, str]]) -> dict[tuple[str, str], str | None]:
    if not keys:
        return {}
    rows = db.execute(
        select(JudgeEvaluation.test_case_id, JudgeEvaluation.criterion, JudgeEvaluation.rationale).where(
            JudgeEvaluation.test_case_id.in_({k[0] for k in keys})
        )
    )
    return {(cid, crit): r for cid, crit, r in rows if (cid, crit) in keys}


def _annotations(
    db: Session, user_id: str, case_ids: set[str]
) -> dict[tuple[str, str, bool], HumanAnnotation]:
    if not case_ids:
        return {}
    # All of this person's labels in one simple query, filtered here: much cheaper than sending
    # thousands of case ids as query parameters.
    rows = db.scalars(select(HumanAnnotation).where(HumanAnnotation.annotator_id == user_id))
    return {(a.test_case_id, a.criterion, a.is_reannotation): a for a in rows if a.test_case_id in case_ids}


def _get_item(db: Session, workspace_id: str, case_id: str, criterion: str) -> Item:
    found = _items(db, workspace_id, Scope(criterion=criterion), case_id=case_id)
    if not found:
        raise AppError(404, "not_found", "No judged item with that test case and criterion.")
    return found[0]


def _criterion_info(cid: str) -> dict:
    c = CRITERIA.get(cid)
    return {"id": cid, "name": c.name if c else cid, "description": c.description if c else ""}


def _queue_item(db: Session, item: Item, is_recheck: bool) -> dict:
    """What the person sees while labeling. Deliberately contains NO judge output."""
    case = db.get(TestCase, item.case.id)
    return {
        "test_case_id": item.case.id,
        "criterion": _criterion_info(item.judgement.criterion),
        "run_id": item.run.id,
        "run_label": f"{item.experiment_name} · run #{item.run.run_number}",
        "case_idx": item.case.idx,
        "prompt": case.prompt,
        "expected": case.expected,
        "context": case.context,
        "response": case.target_output,
        "is_recheck": is_recheck,
    }


def second_opinions(db: Session, workspace_id: str) -> dict[tuple[str, str], set[str]]:
    """Verdicts from second-judge cross-checks, keyed by the ORIGINAL (case id, criterion).
    Only decided verdicts (pass/fail) are kept."""
    out: dict[tuple[str, str], set[str]] = {}
    runs = db.scalars(
        select(Run).join(Experiment).where(Experiment.workspace_id == workspace_id, Experiment.kind == "bias")
    )
    for run in runs:
        b = (run.config or {}).get("bias") or {}
        if b.get("kind") != "cross_check":
            continue
        for case in run.cases:
            item = (case.metadata_ or {}).get("bias") or {}
            res = item.get("result") or {}
            if res.get("second") in DECISIVE and item.get("source_case"):
                out.setdefault((item["source_case"], b["criterion"]), set()).add(res["second"])
    return out


def _uncertainty(item: Item) -> float | None:
    """How unsure the judge looked, 0 (sure) to 1. Token probability first, then self-reported confidence."""
    j = item.judgement
    conf = j.token_confidence
    if conf is None and j.confidence_source == "self_reported":
        conf = j.confidence
    if conf is None:
        return None
    return max(0.0, min(1.0, 1.0 - float(conf)))


def _priority(item: Item, second: dict[tuple[str, str], set[str]]) -> tuple[float, str]:
    """Score for the targeted queue, and the reason shown to the person. The reason never says which
    way the judge decided, so labeling stays blind."""
    others = second.get(item.key)
    if item.judgement.verdict in DECISIVE and others and (others - {item.judgement.verdict}):
        return 2.0 + (_uncertainty(item) or 0.0), "Two judges disagreed on this one."
    u = _uncertainty(item)
    if u is not None and u >= 0.15:
        return 1.0 + u, "The judge seemed unsure about this one."
    return (u or 0.0), "Picked at random: nothing marked this one as uncertain."


def queue(
    db: Session,
    workspace_id: str,
    user_id: str,
    scope: Scope,
    mode: str = "label",
    strategy: str = "random",
) -> dict:
    """Next item to label.

    random (default): a fixed shuffle, so the labels are a fair sample and feed the reliability metrics.
    overlap: only items a teammate already labelled (in the same fair order), so two people's labels can be
    compared. Still a fair sample when the teammate's labels were.
    targeted: the items most likely to show a judge mistake first (two judges disagree, or the judge was
    unsure). Faster at finding errors, but not a fair sample, so those labels are reported separately."""
    items = _items(db, workspace_id, scope)
    anns = _annotations(db, user_id, {i.case.id for i in items})
    if mode == "recheck":
        open_tasks = {
            (t.test_case_id, t.criterion)
            for t in db.scalars(
                select(RecheckTask).where(RecheckTask.user_id == user_id, RecheckTask.done.is_(False))
            )
        }
        todo = [i for i in items if i.key in open_tasks]
    else:
        todo = [i for i in items if (*i.key, False) not in anns]
        if strategy == "overlap":
            others = _others_labelled(db, user_id, {i.case.id for i in todo})
            todo = [i for i in todo if i.key in others]
    labeled = sum(1 for i in items if (*i.key, False) in anns)
    first, reason = None, None
    flagged = 0
    if todo and mode != "recheck" and strategy == "targeted":
        second = second_opinions(db, workspace_id)
        scored = [(_priority(i, second), i) for i in todo]
        flagged = sum(1 for (score, _), _ in scored if score >= 1.0)
        (_, reason), first = max(scored, key=lambda x: (x[0][0], _order_key(*x[1].key)))
    elif todo:
        first = min(todo, key=lambda i: _order_key(*i.key))
    out = {
        "item": _queue_item(db, first, mode == "recheck") if first else None,
        "remaining": len(todo),
        "labeled": labeled,
        "total": len(items),
        "strategy": strategy if mode != "recheck" else "random",
    }
    if strategy == "targeted" and mode != "recheck":
        out["reason"] = reason
        out["flagged"] = flagged
    return out


def _judge_info(db: Session, item: Item) -> dict:
    je = item.judgement
    return {
        "verdict": je.verdict,
        "rationale": _rationales(db, {item.key}).get(item.key),
        "confidence": je.confidence,
        "confidence_source": je.confidence_source,
        "token_confidence": je.token_confidence,
        "model": item.judge_model,
    }


def mark_revealed(db: Session, user_id: str, case_id: str, criteria: list[str]) -> None:
    """Record that the person has now seen the judge verdict(s) for this case."""
    seen = {
        r.criterion
        for r in db.scalars(
            select(JudgeReveal).where(JudgeReveal.user_id == user_id, JudgeReveal.test_case_id == case_id)
        )
    }
    for crit in set(criteria) - seen:
        db.add(JudgeReveal(test_case_id=case_id, criterion=crit, user_id=user_id))
    db.commit()


def reveal(db: Session, workspace_id: str, user_id: str, case_id: str, criterion: str) -> dict:
    """'Show judge first'. The label entered afterwards counts as unblinded."""
    item = _get_item(db, workspace_id, case_id, criterion)
    mark_revealed(db, user_id, case_id, [criterion])
    return _judge_info(db, item)


def _was_revealed(db: Session, user_id: str, case_id: str, criterion: str) -> bool:
    return (
        db.scalar(
            select(JudgeReveal.id).where(
                JudgeReveal.user_id == user_id,
                JudgeReveal.test_case_id == case_id,
                JudgeReveal.criterion == criterion,
            )
        )
        is not None
    )


def annotation_out(a: HumanAnnotation) -> dict:
    return {
        "id": a.id,
        "test_case_id": a.test_case_id,
        "criterion": a.criterion,
        "verdict": a.verdict,
        "notes": a.notes,
        "blinded": not a.judge_revealed_before,
        "is_recheck": a.is_reannotation,
        "selection": a.selection,
        "created_at": a.created_at.isoformat(),
        "updated_at": a.updated_at.isoformat(),
    }


def submit(
    db: Session,
    workspace_id: str,
    user_id: str,
    case_id: str,
    criterion: str,
    verdict: str,
    notes: str,
    selection: str = "random",
) -> dict:
    if verdict not in HUMAN_VERDICTS:
        raise AppError(422, "invalid_verdict", "Verdict must be pass, fail or uncertain.")
    item = _get_item(db, workspace_id, case_id, criterion)
    task = db.scalar(
        select(RecheckTask).where(
            RecheckTask.user_id == user_id,
            RecheckTask.test_case_id == case_id,
            RecheckTask.criterion == criterion,
            RecheckTask.done.is_(False),
        )
    )
    first = None
    if task:
        first = db.scalar(
            select(HumanAnnotation).where(
                HumanAnnotation.annotator_id == user_id,
                HumanAnnotation.test_case_id == case_id,
                HumanAnnotation.criterion == criterion,
                HumanAnnotation.is_reannotation.is_(False),
            )
        )
        task.done = True
    ann = HumanAnnotation(
        test_case_id=case_id,
        criterion=criterion,
        annotator_id=user_id,
        verdict=verdict,
        notes=notes.strip()[:4000],
        judge_revealed_before=_was_revealed(db, user_id, case_id, criterion),
        is_reannotation=task is not None,
        selection="random" if task is not None or selection not in SELECTIONS else selection,
    )
    db.add(ann)
    try:
        db.commit()
    except IntegrityError as e:
        db.rollback()
        raise AppError(
            409, "already_labeled", "You already labeled this item. Edit the existing label instead."
        ) from e
    # Now that the label is stored, the judge verdict is shown to the person.
    mark_revealed(db, user_id, case_id, [criterion])
    judge = _judge_info(db, item)
    agreed = judge["verdict"] == verdict if verdict in DECISIVE and judge["verdict"] in DECISIVE else None
    return {
        "annotation": annotation_out(ann),
        "judge": judge,
        "agreed": agreed,
        "first_label": annotation_out(first) if first else None,
    }


def _own_annotation(db: Session, workspace_id: str, user_id: str, ann_id: str) -> HumanAnnotation:
    ann = db.scalar(
        select(HumanAnnotation)
        .join(TestCase, HumanAnnotation.test_case_id == TestCase.id)
        .join(Run, TestCase.run_id == Run.id)
        .join(Experiment, Run.experiment_id == Experiment.id)
        .where(
            HumanAnnotation.id == ann_id,
            HumanAnnotation.annotator_id == user_id,
            Experiment.workspace_id == workspace_id,
        )
    )
    if ann is None:
        raise AppError(404, "not_found", "Label not found.")
    return ann


def update(db: Session, workspace_id: str, user_id: str, ann_id: str, verdict: str, notes: str) -> dict:
    if verdict not in HUMAN_VERDICTS:
        raise AppError(422, "invalid_verdict", "Verdict must be pass, fail or uncertain.")
    ann = _own_annotation(db, workspace_id, user_id, ann_id)
    if verdict != ann.verdict:
        # The judge verdict was shown after the first submit, so a changed verdict may be anchored on it.
        ann.judge_revealed_before = True
    ann.verdict = verdict
    ann.notes = notes.strip()[:4000]
    db.commit()
    return annotation_out(ann)


def delete(db: Session, workspace_id: str, user_id: str, ann_id: str) -> None:
    ann = _own_annotation(db, workspace_id, user_id, ann_id)
    if ann.is_reannotation:  # undoing a re-check puts it back in the re-check queue
        task = db.scalar(
            select(RecheckTask).where(
                RecheckTask.user_id == user_id,
                RecheckTask.test_case_id == ann.test_case_id,
                RecheckTask.criterion == ann.criterion,
            )
        )
        if task:
            task.done = False
    db.delete(ann)
    db.commit()


def labels_for_case(db: Session, user_id: str, case_id: str) -> list[dict]:
    rows = db.scalars(
        select(HumanAnnotation)
        .where(HumanAnnotation.annotator_id == user_id, HumanAnnotation.test_case_id == case_id)
        .order_by(HumanAnnotation.created_at)
    )
    return [annotation_out(a) for a in rows]


def create_rechecks(db: Session, workspace_id: str, user_id: str, scope: Scope, n: int) -> dict:
    items = _items(db, workspace_id, scope)
    anns = _annotations(db, user_id, {i.case.id for i in items})
    tasked = {
        (t.test_case_id, t.criterion)
        for t in db.scalars(select(RecheckTask).where(RecheckTask.user_id == user_id))
    }
    candidates = [i.key for i in items if (*i.key, False) in anns and i.key not in tasked]
    picked = random.sample(candidates, min(n, len(candidates)))
    for case_id, crit in picked:
        db.add(RecheckTask(test_case_id=case_id, criterion=crit, user_id=user_id))
    db.commit()
    return {"created": len(picked), "available": len(candidates)}


def scopes(db: Session, workspace_id: str, user_id: str) -> list[dict]:
    """Judge models that have graded something, with how much of it has been labeled."""
    items = _items(db, workspace_id, Scope())
    anns = _annotations(db, user_id, {i.case.id for i in items})
    by_model: dict[str, dict] = {}
    for i in items:
        m = by_model.setdefault(
            i.judge_model, {"judge_model": i.judge_model, "judged": 0, "labeled": 0, "criteria": {}}
        )
        crit = m["criteria"].setdefault(
            i.judgement.criterion, {**_criterion_info(i.judgement.criterion), "judged": 0, "labeled": 0}
        )
        labeled = (*i.key, False) in anns
        for bucket in (m, crit):
            bucket["judged"] += 1
            bucket["labeled"] += int(labeled)
    out = []
    for m in sorted(by_model.values(), key=lambda m: (-m["labeled"], m["judge_model"])):
        m["criteria"] = sorted(m["criteria"].values(), key=lambda c: c["name"])
        out.append(m)
    return out


def _others_labelled(db: Session, user_id: str, case_ids: set[str]) -> set[tuple[str, str]]:
    if not case_ids:
        return set()
    rows = db.execute(
        select(HumanAnnotation.test_case_id, HumanAnnotation.criterion).where(
            HumanAnnotation.annotator_id != user_id,
            HumanAnnotation.is_reannotation.is_(False),
            HumanAnnotation.selection == "random",
        )
    )
    return {(c, k) for c, k in rows if c in case_ids}


def team_agreement(db: Session, workspace_id: str, scope: Scope) -> dict:
    """How far two people agree with each other on the same items, next to how far the judge agrees
    with them. Only first-pass, blind, fair-sample labels with a pass/fail answer are used.

    Why it matters: if two careful people agree 85% of the time, a judge that agrees with people 85%
    of the time is about as good as a person, and nobody can expect much more. Without this number
    there's no ceiling to compare the judge to."""
    items = {i.key: i for i in _items(db, workspace_id, scope)}
    case_ids = {k[0] for k in items}
    labels: dict[str, dict[tuple[str, str], str]] = {}
    if case_ids:
        for a in db.scalars(
            select(HumanAnnotation).where(
                HumanAnnotation.is_reannotation.is_(False),
                HumanAnnotation.judge_revealed_before.is_(False),
                HumanAnnotation.selection == "random",
                HumanAnnotation.verdict.in_(DECISIVE),
            )
        ):
            key = (a.test_case_id, a.criterion)
            if key in items:
                labels.setdefault(a.annotator_id, {})[key] = a.verdict
    names = {u.id: u.display_name for u in db.scalars(select(User).where(User.id.in_(list(labels))))}
    people = sorted(labels, key=lambda uid: names.get(uid, ""))
    pairs_out = []
    human_pairs: list[tuple[str, str]] = []
    judge_pairs: list[tuple[str, str]] = []
    overlap_keys: set[tuple[str, str]] = set()
    for x in range(len(people)):
        for y in range(x + 1, len(people)):
            a, b = people[x], people[y]
            shared = sorted(labels[a].keys() & labels[b].keys())
            pairs = [(labels[a][k], labels[b][k]) for k in shared]
            human_pairs += pairs
            overlap_keys |= set(shared)
            agree = sum(1 for u, v in pairs if u == v)
            pairs_out.append(
                {
                    "a": {"id": a, "name": names.get(a, "?")},
                    "b": {"id": b, "name": names.get(b, "?")},
                    "n": len(pairs),
                    "agreement": stats.proportion(agree, len(pairs)),
                    "kappa": stats.cohens_kappa(stats.Confusion.from_pairs(pairs))["value"]
                    if pairs
                    else None,
                    "a_only_fail": sum(1 for u, v in pairs if u == "fail" and v == "pass"),
                    "b_only_fail": sum(1 for u, v in pairs if u == "pass" and v == "fail"),
                }
            )
    # The judge on the very same items, against each person's label.
    for key in overlap_keys:
        jv = items[key].judgement.verdict
        if jv in DECISIVE:
            judge_pairs += [(labels[p][key], jv) for p in people if key in labels[p]]
    h_agree = sum(1 for u, v in human_pairs if u == v)
    j_agree = sum(1 for u, v in judge_pairs if u == v)
    human = stats.proportion(h_agree, len(human_pairs))
    judge = stats.proportion(j_agree, len(judge_pairs))
    verdict = "insufficient"
    if len(human_pairs) >= MIN_TEAM_N and human["ci"] and judge["ci"]:
        if judge["ci"][1] < human["ci"][0]:
            verdict = "judge_below_humans"
        elif judge["ci"][0] > human["ci"][1]:
            verdict = "judge_above_humans"
        else:
            verdict = "judge_like_humans"
    return {
        "scope": scope.describe(),
        "labellers": [{"id": p, "name": names.get(p, "?"), "labels": len(labels[p])} for p in people],
        "pairs": pairs_out,
        "overlap_items": len(overlap_keys),
        "human_agreement": human,
        "human_kappa": stats.cohens_kappa(stats.Confusion.from_pairs(human_pairs))["value"]
        if human_pairs
        else None,
        "judge_agreement_same_items": judge,
        "verdict": verdict,
        "min_n": MIN_TEAM_N,
    }


MIN_TEAM_N = 20


def _labeled_items(db: Session, workspace_id: str, user_id: str, scope: Scope):
    items = _items(db, workspace_id, scope)
    anns = _annotations(db, user_id, {i.case.id for i in items})
    return [(i, anns[(*i.key, False)]) for i in items if (*i.key, False) in anns]


def metrics(
    db: Session,
    workspace_id: str,
    user_id: str,
    scope: Scope,
    include_unblinded: bool = False,
    confidence_source: str = "none",
) -> dict:
    if not scope.judge_model:
        available = scopes(db, workspace_id, user_id)
        if not available:
            raise AppError(404, "no_data", "No judged cases yet. Run an evaluation first.")
        scope.judge_model = available[0]["judge_model"]
    labeled = _labeled_items(db, workspace_id, user_id, scope)
    counts = {
        "labeled": len(labeled),
        "human_uncertain": 0,
        "judge_undecided": 0,
        "unblinded_excluded": 0,
        "targeted_excluded": 0,
        "used": 0,
    }
    used: list[tuple[Item, HumanAnnotation]] = []
    targeted: list[tuple[Item, HumanAnnotation]] = []
    for item, ann in labeled:
        if ann.verdict not in DECISIVE:
            counts["human_uncertain"] += 1
        elif item.judgement.verdict not in DECISIVE:
            counts["judge_undecided"] += 1
        elif ann.judge_revealed_before and not include_unblinded:
            counts["unblinded_excluded"] += 1
        elif ann.selection == "targeted":
            # Not a fair sample: counted as errors found, never mixed into the rates.
            counts["targeted_excluded"] += 1
            targeted.append((item, ann))
        else:
            used.append((item, ann))
    counts["used"] = len(used)
    pairs = [(ann.verdict, item.judgement.verdict) for item, ann in used]
    report = stats.agreement_report(pairs)

    # How often the judge gave no usable verdict on items a person could decide.
    decided_by_human = sum(1 for _, a in labeled if a.verdict in DECISIVE)
    report["judge_undecided"] = stats.proportion(counts["judge_undecided"], decided_by_human)

    report["by_criterion"] = []
    for crit in sorted({i.judgement.criterion for i, _ in used}):
        sub = [(a.verdict, i.judgement.verdict) for i, a in used if i.judgement.criterion == crit]
        r = stats.agreement_report(sub, f1_ci=False)
        report["by_criterion"].append(
            {
                "criterion": _criterion_info(crit),
                "n": r["confusion"]["n"],
                "agreement": r["metrics"]["agreement"],
                "kappa": r["kappa"]["value"],
                "evidence": r["evidence"]["state"],
            }
        )

    report["targeted"] = {
        "n": len(targeted),
        "false_pass": sum(1 for i, a in targeted if a.verdict == "fail" and i.judgement.verdict == "pass"),
        "false_fail": sum(1 for i, a in targeted if a.verdict == "pass" and i.judgement.verdict == "fail"),
    }
    report["calibration"] = _calibration(used, confidence_source)
    report["length"] = _length_effect(used)
    report["self_judging"] = _self_judging(used)
    report["scope"] = scope.describe()
    report["counts"] = counts
    report["include_unblinded"] = include_unblinded
    report["positive_class"] = "fail"
    return report


MIN_CALIBRATION_N = 20


CONFIDENCE_SOURCES = ("self_reported", "token_probability")


def _confidence(j: _Judgement, source: str) -> float | None:
    if source == "self_reported":
        return j.confidence if j.confidence_source == "self_reported" else None
    if source == "token_probability":
        return j.token_confidence
    return None


def _calibration(used: list[tuple[Item, HumanAnnotation]], source: str) -> dict:
    if source not in CONFIDENCE_SOURCES:
        return {
            "available": False,
            "source": source,
            "reason": "Choose a confidence source to check calibration: what the judge says (self-reported) "
            "or the probability its tokens gave the verdict (token probability).",
        }
    items = [
        (c, i.judgement.verdict == a.verdict)
        for i, a in used
        if (c := _confidence(i.judgement, source)) is not None
    ]
    result = stats.calibration(items)
    result.update(
        source=source, available=result["n"] >= MIN_CALIBRATION_N, missing_confidence=len(used) - len(items)
    )
    if not result["available"]:
        what = "a self-reported confidence" if source == "self_reported" else "a token probability"
        result["reason"] = (
            f"{result['n']} labeled verdicts have {what}; at least {MIN_CALIBRATION_N} are needed."
            + (
                " Token probabilities need Ollama 0.12.11 or newer when the judge runs."
                if source == "token_probability" and result["n"] == 0
                else ""
            )
        )
    return result


def _length_effect(used: list[tuple[Item, HumanAnnotation]]) -> dict:
    """Exploratory: answer length in each confusion cell. Not a controlled verbosity test."""
    cells: dict[str, list[int]] = {"tp": [], "fp": [], "fn": [], "tn": []}
    for item, ann in used:
        j = item.judgement.verdict
        cell = ("tp" if j == "fail" else "fn") if ann.verdict == "fail" else ("fp" if j == "fail" else "tn")
        cells[cell].append(item.case.response_chars)
    return {
        cell: {"n": len(v), "median_chars": statistics.median(v) if v else None} for cell, v in cells.items()
    }


def _self_judging(used: list[tuple[Item, HumanAnnotation]]) -> dict:
    groups = {"self": [], "other": []}
    for item, ann in used:
        groups["self" if item.self_judged else "other"].append(item.judgement.verdict == ann.verdict)
    return {name: stats.proportion(sum(v), len(v)) for name, v in groups.items()}


def disagreements(
    db: Session,
    workspace_id: str,
    user_id: str,
    scope: Scope,
    kind: str = "all",
    include_unblinded: bool = False,
) -> list[dict]:
    picked = []
    for item, ann in _labeled_items(db, workspace_id, user_id, scope):
        j, h = item.judgement.verdict, ann.verdict
        if h not in DECISIVE or j not in DECISIVE or j == h:
            continue
        if ann.judge_revealed_before and not include_unblinded:
            continue
        k = "false_pass" if h == "fail" else "false_fail"
        if kind != "all" and k != kind:
            continue
        picked.append((item, ann, k, j, h))
    cases = _cases(db, {item.case.id for item, *_ in picked})
    why = _rationales(db, {item.key for item, *_ in picked})
    out = []
    for item, ann, k, j, h in picked:
        out.append(
            {
                "kind": k,
                "test_case_id": item.case.id,
                "run_id": item.run.id,
                "run_label": f"{item.experiment_name} · run #{item.run.run_number}",
                "case_idx": item.case.idx,
                "criterion": _criterion_info(item.judgement.criterion),
                "prompt": cases[item.case.id].prompt[:300],
                "response_chars": item.case.response_chars,
                "human": h,
                "human_notes": ann.notes,
                "judge": j,
                "judge_rationale": why.get(item.key),
            }
        )
    out.sort(key=lambda d: (d["kind"], d["run_label"], d["case_idx"]))
    return out


def consistency(db: Session, workspace_id: str, user_id: str, scope: Scope) -> dict:
    """Intra-annotator consistency: your first label vs your blind re-label of the same item."""
    items = _items(db, workspace_id, scope)
    anns = _annotations(db, user_id, {i.case.id for i in items})
    pairs, changed, uncertain = [], [], 0
    for i in items:
        first, again = anns.get((*i.key, False)), anns.get((*i.key, True))
        if not first or not again:
            continue
        if first.verdict not in DECISIVE or again.verdict not in DECISIVE:
            uncertain += 1
            continue
        pairs.append((first.verdict, again.verdict))
        if first.verdict != again.verdict:
            changed.append(
                {
                    "test_case_id": i.case.id,
                    "run_id": i.run.id,
                    "criterion": _criterion_info(i.judgement.criterion),
                    "prompt": "",  # filled in below for just these items
                    "first": first.verdict,
                    "again": again.verdict,
                }
            )
    prompts = _cases(db, {x["test_case_id"] for x in changed})
    for x in changed:
        x["prompt"] = prompts[x["test_case_id"]].prompt[:300]
    c = stats.Confusion.from_pairs(pairs)
    keys = {i.key for i in items}
    pending = sum(
        1
        for t in db.scalars(
            select(RecheckTask).where(RecheckTask.user_id == user_id, RecheckTask.done.is_(False))
        )
        if (t.test_case_id, t.criterion) in keys
    )
    return {
        "n": c.n,
        "agreement": stats.proportion(c.tp + c.tn, c.n),
        "kappa": stats.cohens_kappa(c),
        "uncertain": uncertain,
        "changed": changed,
        "pending": pending,
        "enough": c.n >= 10,
    }
