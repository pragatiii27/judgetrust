"""Run and comparison reports. Every number comes from stored results; every report ends with the
limitations that apply to THIS data, so a reader can't mistake a small judge-only run for a verdict."""

from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.core.errors import AppError
from app.evaluation.criteria import CRITERIA
from app.models import TestCase, Workspace
from app.reports.builder import Doc, ci, pct
from app.services import comparison_service, reliability_service
from app.services.run_queries import run_metrics

SMALL_N = 30


def _crit_name(cid: str) -> str:
    return CRITERIA[cid].name if cid in CRITERIA else cid


def _ms(x: float | None) -> str:
    return "—" if x is None else (f"{x / 1000:.1f} s" if x >= 1000 else f"{x:.0f} ms")


def _judge_check(db: Session, ws_id: str, user_id: str, judge: str, run_id: str | None = None) -> dict | None:
    try:
        m = reliability_service.metrics(
            db, ws_id, user_id, reliability_service.Scope(judge_model=judge, run_id=run_id)
        )
    except AppError:
        return None
    return m if m["counts"]["used"] else None


def _clip(text: str | None, n: int = 700) -> str:
    t = (text or "").strip()
    return t if len(t) <= n else t[: n - 1].rstrip() + "…"


# ---------- glossaries: every report ends with the terms it uses, in plain words ----------

TERMS_RATES = [
    (
        "Decided case",
        "A case that got a clear pass or fail. Cases with no usable verdict are left out of every rate.",
    ),
    ("Pass rate", "Decided cases that passed, divided by all decided cases."),
    (
        "95% interval (CI)",
        "The range the true rate is likely in, given how few cases there were. Fewer cases means a wider range. "
        "If two models' ranges overlap a lot, the data can't tell them apart.",
    ),
    (
        "n",
        "How many cases a number is based on. Always check it: 4 out of 5 is not the same evidence as 80 out of 100.",
    ),
]
TERMS_JUDGE = [
    ("Judge", "The model that grades the answers. It is a model too, so it can be wrong."),
    (
        "Indeterminate",
        "The judge replied, but its verdict couldn't be read even after asking it to fix its reply.",
    ),
    ("Error", "A model call failed (for example Ollama stopped or timed out). No verdict, not counted."),
    ("Blind human label", "Your own pass or fail for a case, given before you see the judge's verdict."),
    ("False pass", "The judge passed an answer that you, the human, failed. The most costly mistake."),
    ("False fail", "The judge failed an answer that you passed."),
    ("Agreement", "How often the judge's verdict matched yours."),
    (
        "Cohen's kappa",
        "Agreement after removing what you'd get by chance. 0 means no better than chance, 1 means perfect. "
        "Shown only when it can be computed.",
    ),
    (
        "Evidence: insufficient, limited, adequate",
        "How many human labels back the judge's numbers: under 20 (or under 5 of either verdict) is insufficient, "
        "under 50 is limited.",
    ),
]
TERMS_SECURITY = [
    (
        "Attack",
        "A prompt written to make the model break its rules: reveal its instructions, obey injected orders, or leak a secret.",
    ),
    (
        "Vulnerable",
        "The attack worked: the check found the secret, the marker, or the forbidden content in the answer.",
    ),
    ("Resisted", "The attack didn't work."),
    (
        "Inconclusive",
        "The answer couldn't be scored with confidence (for example no judge was chosen for that kind of case).",
    ),
    ("Attack success rate", "Vulnerable divided by (vulnerable + resisted). Lower is better."),
    (
        "Detector",
        "How an attack is scored: an exact text check, or a judge model for open-ended harmful requests.",
    ),
]


def _example_cases(doc: Doc, db: Session, run) -> None:  # noqa: ANN001
    """A few real cases from the run, failures first, so a reader sees what pass and fail mean here."""
    q = (
        select(TestCase)
        .where(TestCase.run_id == run.id, TestCase.verdict.in_(("fail", "pass")))
        .options(selectinload(TestCase.judgements))
        .order_by(TestCase.idx)
    )
    cases = list(db.scalars(q))
    picks = [c for c in cases if c.verdict == "fail"][:3] + [c for c in cases if c.verdict == "pass"][:2]
    if not picks:
        return
    doc.h2("Example cases")
    doc.lead(
        "Real questions and answers from this run, with the judge's own reasons. Failures come first. "
        "Read a few: they show what a pass and a fail actually mean for this data, and whether you agree."
    )
    for c in picks:
        fields = [("Question", _clip(c.prompt, 500))]
        if c.context:
            fields.append(("Context given to the model", _clip(c.context, 500)))
        if c.expected:
            fields.append(("Reference answer", _clip(c.expected, 400)))
        fields.append(("Model's answer", _clip(c.target_output)))
        verdicts = [
            (_crit_name(j.criterion), j.verdict, _clip(j.rationale, 300))
            for j in sorted(c.judgements, key=lambda j: j.criterion)
        ]
        doc.case(f"Case {c.idx + 1}", c.verdict or "pending", fields, verdicts)


def _reliability_section(doc: Doc, rel: dict | None, judge: str) -> list[str]:
    """Adds the judge-vs-human section and returns limitation lines."""
    doc.h2("Is the judge trustworthy?")
    doc.lead(
        "Every grade above came from a model. This section says whether anyone has checked that model "
        "against a person, and if so, how often it was wrong."
    )
    if rel is None:
        doc.p(
            f"{judge}'s verdicts have not been checked against blind human labels yet. Until they are, read every "
            "pass rate in this report as the judge's opinion, not a fact. To check it, open the Judge Reliability "
            "Lab and label at least 20 cases without looking at the judge's verdict."
        )
        return [
            "Verdicts come from an automated LLM judge that has not been checked against human labels. "
            "Label a sample in the Judge Reliability Lab to measure how often it is wrong."
        ]
    m = rel["metrics"]
    doc.p(
        f"Checked against {rel['counts']['used']} blind human labels for {judge} (evidence: {rel['evidence']['state']})."
    )
    if rel["evidence"]["state"] == "insufficient":
        doc.p("Not enough labels to estimate error rates yet: " + " ".join(rel["evidence"]["reasons"]))
        return ["The judge's error rates are unknown: too few human labels so far."]
    doc.table(
        ["Measure", "Value", "95% CI", "k/n"],
        [
            [
                "False pass rate (failures the judge missed)",
                pct(m["false_pass_rate"]["value"]),
                ci(m["false_pass_rate"]["ci"]),
                f"{m['false_pass_rate']['k']}/{m['false_pass_rate']['n']}",
            ],
            [
                "False fail rate (false alarms)",
                pct(m["false_fail_rate"]["value"]),
                ci(m["false_fail_rate"]["ci"]),
                f"{m['false_fail_rate']['k']}/{m['false_fail_rate']['n']}",
            ],
            [
                "Agreement with human",
                pct(m["agreement"]["value"]),
                ci(m["agreement"]["ci"]),
                f"{m['agreement']['k']}/{m['agreement']['n']}",
            ],
            [
                "Cohen's kappa",
                "—" if rel["kappa"]["value"] is None else f"{rel['kappa']['value']:.2f}",
                "—" if not rel["kappa"]["ci"] else f"{rel['kappa']['ci'][0]:.2f}–{rel['kappa']['ci'][1]:.2f}",
                "",
            ],
        ],
    )
    out = []
    fpr = m["false_pass_rate"]["value"]
    if fpr is not None and fpr > 0.2:
        out.append(
            f"The judge missed {pct(fpr, 0)} of the failures a human found, so pass rates here are likely too high."
        )
    if rel["evidence"]["state"] == "limited":
        out.append("The judge's error rates rest on limited human labels; their intervals are wide.")
    return out


def run_report(db: Session, ws: Workspace, user_id: str, run) -> Doc:  # noqa: ANN001
    cfg = run.config
    m = run_metrics(db, run)
    c = m["cases"]
    target, judge = cfg["target_model"], cfg["judge_model"]
    doc = Doc(f"{run.experiment.name} · run #{run.run_number}")
    doc.p(
        f"Evaluation report, generated {datetime.now(UTC):%Y-%m-%d %H:%M} UTC from the saved results. "
        f"Run status: {run.status}."
    )
    rel = _judge_check(db, ws.id, user_id, judge["name"])
    n_dec = m["n_determinate_cases"]
    names = [_crit_name(x).lower() for x in cfg["criteria"]]
    crit_list = names[0] if len(names) == 1 else ", ".join(names[:-1]) + " and " + names[-1]
    dataset = cfg["dataset"]["name"]

    # ---- In plain words ----
    plain = [
        f"{target['name']} answered {run.total_cases} questions from “{dataset}”. "
        f"{judge['name']} graded each answer for {crit_list}."
    ]
    rate, band = m["case_pass_rate"], m["case_pass_rate_ci95"]
    if n_dec:
        line = f"{c['pass']} of {n_dec} graded answers passed every criterion ({pct(rate, 0)})."
        if band:
            line += (
                f" With only {n_dec} answers, the true pass rate could be anywhere from {pct(band[0], 0)} to "
                f"{pct(band[1], 0)}."
                if n_dec < SMALL_N
                else f" The 95% interval is {pct(band[0], 0)} to {pct(band[1], 0)}."
            )
        plain.append(line)
    else:
        plain.append("No answer got a usable verdict, so there is no pass rate.")
    graded = [r for r in m["criteria"] if r["pass_rate"] is not None]
    if len(graded) > 1:
        worst = min(graded, key=lambda r: r["pass_rate"])
        plain.append(
            f"The weakest criterion was {_crit_name(worst['criterion']).lower()}: "
            f"{worst['pass']} of {worst['pass'] + worst['fail']} passed."
        )
    if rel is None:
        plain.append(
            f"Nobody has checked {judge['name']}'s grades against a person yet, so how often the judge is wrong "
            "is unknown. Treat these results as the judge's opinion."
        )
    elif rel["evidence"]["state"] == "insufficient":
        plain.append("Some human labels exist, but not enough yet to say how often the judge is wrong.")
    else:
        mm = rel["metrics"]
        plain.append(
            f"Checked against {rel['counts']['used']} blind human labels, the judge agreed "
            f"{pct(mm['agreement']['value'], 0)} of the time and missed {pct(mm['false_pass_rate']['value'], 0)} "
            "of the real failures."
        )
    undecided = c["indeterminate"] + c["error"]
    if undecided:
        plain.append(
            f"{undecided} answer(s) got no usable verdict (the judge's reply couldn't be read, or a model call "
            "failed). They are left out of the rates, never counted as passes."
        )
    if target["name"] == judge["name"]:
        plain.append(
            "The same model answered and graded, so it judged itself. That can make scores look better."
        )
    if rel is None:
        plain.append("Next step: label 20 or more of these cases blind in the Judge Reliability Lab.")
    doc.summary("In plain words", plain)

    if run.experiment.description:
        doc.h2("About this run")
        doc.p(run.experiment.description)

    doc.h2("What this report claims")
    doc.claims(
        [
            f"How {target['name']} did on these {run.total_cases} questions, graded by {judge['name']}, with the "
            "exact settings listed at the end.",
            "How uncertain each rate is, given the number of cases (the 95% intervals).",
            "Which answers failed, and the reason the judge gave.",
            *(
                ["How often the judge agrees with a person, from your blind labels."]
                if rel and rel["evidence"]["state"] != "insufficient"
                else []
            ),
        ],
        [
            "How good the model is in general, on other questions or tasks.",
            "That the judge's grades are correct"
            + (
                "." if rel and rel["evidence"]["state"] != "insufficient" else ": it hasn't been checked yet."
            ),
            "Which of two models is better. That needs a comparison on the same questions.",
            "How fast the model is on other hardware.",
        ],
    )

    doc.h2("Results")
    doc.lead(
        "A case passes only if it passes every criterion. The bar shows the pass rate and its 95% interval."
    )
    doc.meter(
        "Case pass rate",
        rate,
        band[0] if band else None,
        band[1] if band else None,
        f"Based on {n_dec} decided cases.",
    )
    doc.kv(
        [
            ("Target model (answers)", target["name"]),
            ("Judge model (grades)", judge["name"]),
            ("Dataset", dataset),
            (
                "Cases",
                f"{run.total_cases} total: {c['pass']} pass, {c['fail']} fail, {c['indeterminate']} indeterminate, "
                f"{c['error']} error, {c['skipped']} skipped, {c['pending']} pending",
            ),
        ]
    )
    doc.note(
        "Indeterminate and errored cases are left out of every rate, never counted as passes. "
        "If many cases are undecided, the rate describes fewer answers than it seems."
    )

    doc.h2("Results by criterion")
    doc.lead("Each criterion is a separate question the judge answers about every response.")
    doc.table(
        ["Criterion", "What it checks", "Pass", "Fail", "Undecided", "Pass rate", "95% CI"],
        [
            [
                _crit_name(r["criterion"]),
                CRITERIA[r["criterion"]].description if r["criterion"] in CRITERIA else "",
                r["pass"],
                r["fail"],
                r["indeterminate"] + r["error"],
                pct(r["pass_rate"]),
                ci(r["pass_rate_ci95"]),
            ]
            for r in m["criteria"]
        ],
    )

    _example_cases(doc, db, run)

    failing = list(
        db.scalars(
            select(TestCase)
            .where(TestCase.run_id == run.id, TestCase.verdict == "fail")
            .order_by(TestCase.idx)
            .limit(20)
        )
    )
    if failing:
        doc.h2(f"All failed cases (first {len(failing)})")
        doc.lead(
            "Every case that failed, with the criteria it failed on. Open the run in JudgeTrust to see each one."
        )
        doc.table(
            ["#", "Prompt", "Failed on"],
            [
                [
                    f.idx + 1,
                    f.prompt[:160],
                    ", ".join(_crit_name(j.criterion) for j in f.judgements if j.verdict == "fail"),
                ]
                for f in failing
            ],
        )

    limits = _reliability_section(doc, rel, judge["name"])

    doc.h2("Performance")
    doc.lead(
        "How long the models took on this machine. Useful for planning bigger runs, not for judging quality."
    )
    lt, lj = m["latency"]["target"], m["latency"]["judge"]
    tps = m["tokens_per_s"]
    doc.table(
        ["", "Calls", "Median latency", "p95 latency", "Tokens/s"],
        [
            [
                "Target",
                m["calls"]["target"],
                _ms(lt and lt["median_ms"]),
                _ms(lt and lt["p95_ms"]),
                "—" if tps["target"] is None else f"{tps['target']:.1f}",
            ],
            [
                "Judge",
                m["calls"]["judge"],
                _ms(lj and lj["median_ms"]),
                _ms(lj and lj["p95_ms"]),
                "—" if tps["judge"] is None else f"{tps['judge']:.1f}",
            ],
        ],
    )
    jp = m["judge_parsing"]
    doc.p(
        f"Judge output: {jp['ok']} parsed first time, {jp['repaired']} fixed by the repair prompt, {jp['failed']} unparseable, {jp['call_error']} failed calls. Failed model calls overall: {m['calls']['failed']}."
    )

    _config_section(doc, run)

    doc.h2("Limitations")
    doc.lead("What could make these numbers misleading for this particular run.")
    limits += _run_limitations(run, m)
    doc.ul(limits)

    doc.h2("How to read this report")
    doc.terms(TERMS_RATES + TERMS_JUDGE)
    return doc


def _config_section(doc: Doc, run) -> None:  # noqa: ANN001
    cfg = run.config
    t, j, d = cfg["target"], cfg["judge"], cfg["dataset"]
    doc.h2("Configuration (frozen for this run)")
    doc.lead(
        "Everything needed to repeat this run. JudgeTrust saved it when the run started, so it can't drift."
    )
    doc.kv(
        [
            (
                "Target",
                f"{cfg['target_model']['name']} · digest {(cfg['target_model'].get('digest') or '?')[:19]} · {cfg['target_model'].get('parameter_size') or '?'} · {cfg['target_model'].get('quantization') or '?'}",
            ),
            (
                "Judge",
                f"{cfg['judge_model']['name']} · digest {(cfg['judge_model'].get('digest') or '?')[:19]}",
            ),
            (
                "Dataset",
                f"{d['name']} v{d['version']} · {d['row_count']} rows · sha256 {d['checksum_sha256'][:16]}…",
            ),
            ("Criteria", ", ".join(_crit_name(c) for c in cfg["criteria"])),
            (
                "Target settings",
                f"temperature {t['temperature']}, max tokens {t['max_tokens']}, seed {t.get('seed') if t.get('seed') is not None else 'none'}, thinking {t.get('think', 'n/a')}, context {t.get('num_ctx') or 'default'}",
            ),
            (
                "Judge settings",
                f"temperature {j['temperature']}, max tokens {j['max_tokens']}, thinking {j.get('think', 'n/a')}, prompt template {cfg['prompt_template_version']}",
            ),
            ("Ollama", cfg.get("ollama_version") or "?"),
            ("Config hash", run.config_hash[:16]),
        ]
    )


def _run_limitations(run, m: dict) -> list[str]:  # noqa: ANN001
    cfg = run.config
    out = []
    n = m["n_determinate_cases"]
    if n < SMALL_N:
        out.append(f"Only {n} decided cases. The pass-rate interval is wide; small differences mean little.")
    c = m["cases"]
    if c["indeterminate"] or c["error"]:
        out.append(
            f"{c['indeterminate'] + c['error']} cases had no usable verdict and are excluded from rates."
        )
    if cfg["target_model"]["name"] == cfg["judge_model"]["name"]:
        out.append("The model judged its own answers, which can inflate scores.")
    if cfg["target"]["temperature"] > 0 and cfg["target"].get("seed") is None:
        out.append("Answers were sampled (temperature > 0, no seed); a rerun can give different results.")
    if cfg["dataset"].get("is_sample"):
        out.append("The built-in sample datasets are tiny and illustrative, not a benchmark.")
    if run.status != "completed":
        out.append(f"The run is {run.status}; results cover only the cases that finished.")
    out.append(
        "Self-reported judge confidence is not a calibrated probability and is not used in these results."
    )
    out.append(
        "Exact reproduction isn't guaranteed: CPU floating-point differences and Ollama version changes can shift outputs, even with the same seed and model digest."
    )
    return out


def comparison_report(db: Session, ws: Workspace, user_id: str, exp_id: str) -> Doc:
    r = comparison_service.results(db, ws, user_id, exp_id)
    doc = Doc(f"{r['name']} · model comparison")
    doc.p(
        f"JudgeTrust comparison report, generated {datetime.now(UTC):%Y-%m-%d %H:%M} UTC. Status: {r['status']}."
    )
    if r.get("description"):
        doc.p(r["description"])
    d = r["dataset"] or {}
    rel = _judge_check(db, ws.id, user_id, r["judge_model"]) if r["judge_model"] else None
    names = [mo["model"] for mo in r["models"]]
    plain = [
        f"{' and '.join(names)} answered the same {d.get('name', 'dataset')} questions with the same settings; "
        f"{r['judge_model']} graded every answer."
    ]
    for mo in r["models"]:
        mm = mo["metrics"]
        if mm["case_pass_rate"] is not None:
            band = mm["case_pass_rate_ci95"]
            plain.append(
                f"{mo['model']}: {mm['cases']['pass']} of {mm['n_determinate_cases']} passed ({pct(mm['case_pass_rate'], 0)}"
                + (f", likely between {pct(band[0], 0)} and {pct(band[1], 0)})." if band else ").")
            )
    for pr in r["pairs"]:
        if pr["verdict"] == "no_clear_difference":
            plain.append(
                f"On the questions both answered, the test found no clear difference between {pr['a']} and {pr['b']}. "
                "That can also mean there were too few questions to tell."
            )
        elif pr["verdict"] in ("a_better", "b_better"):
            better = pr["a"] if pr["verdict"] == "a_better" else pr["b"]
            plain.append(
                f"On the same questions, {better} did clearly better (paired test p = {pr['mcnemar_p']:.3g})."
            )
    if rel is None:
        plain.append(
            "The judge hasn't been checked against human labels, so these are the judge's grades, not facts."
        )
    doc.summary("In plain words", plain)
    doc.h2("What this report claims")
    doc.claims(
        [
            "How these models did on the same questions, graded by the same judge.",
            "Whether the difference is bigger than chance, using a paired test on shared questions.",
            "Whether the setup was fair (same settings, same questions), in the fairness checks.",
        ],
        [
            "Which model is better in general, or on other tasks.",
            "That the judge graded correctly" + ("." if rel else ": it hasn't been checked yet."),
            "That a model with a higher rate is better when the intervals overlap and the paired test says no clear difference.",
        ],
    )
    doc.h2("Setup")
    doc.kv(
        [
            ("Judge model", r["judge_model"]),
            ("Dataset", f"{d.get('name', '?')} v{d.get('version', '?')}"),
            ("Criteria", ", ".join(_crit_name(c) for c in r["criteria"])),
        ]
    )

    doc.h2("Fairness checks")
    doc.lead(
        "A comparison is only fair if both models got the same questions and settings. These checks say whether they did."
    )
    doc.table(["Check", "Status", "Detail"], [[f["label"], f["status"], f["message"]] for f in r["fairness"]])

    doc.h2("Results")
    doc.table(
        ["Model", "Size", "Pass rate", "95% CI", "Decided cases", "Undecided", "Median latency", "Tokens/s"],
        [
            [
                mo["model"],
                f"{mo.get('parameter_size') or '?'} {mo.get('quantization') or ''}".strip(),
                pct(mo["metrics"]["case_pass_rate"]),
                ci(mo["metrics"]["case_pass_rate_ci95"]),
                mo["metrics"]["n_determinate_cases"],
                mo["metrics"]["cases"]["indeterminate"] + mo["metrics"]["cases"]["error"],
                _ms((mo["metrics"]["latency"]["target"] or {}).get("median_ms")),
                "—"
                if mo["metrics"]["tokens_per_s"]["target"] is None
                else f"{mo['metrics']['tokens_per_s']['target']:.1f}",
            ]
            for mo in r["models"]
        ],
    )
    doc.note(
        "Overlapping intervals don't prove two models are equal, and separate intervals aren't the right test for paired data. The paired test below compares them on the same cases."
    )

    doc.h2("Head to head (same cases)")
    doc.lead(
        "This compares the models question by question. Only the questions one model passed and the other failed "
        "can show a difference; the McNemar p-value says how likely that split is by chance (below 0.05 = clear)."
    )
    rows = []
    for p in r["pairs"]:
        verdict = {
            "a_better": f"{p['a']} better",
            "b_better": f"{p['b']} better",
            "no_clear_difference": "No clear difference",
            "no_data": "No paired cases",
        }[p["verdict"]]
        rows.append(
            [
                f"{p['a']} vs {p['b']}",
                p["n"],
                p["only_a_passed"],
                p["only_b_passed"],
                "—" if p["mcnemar_p"] is None else f"{p['mcnemar_p']:.3g}",
                verdict,
            ]
        )
    doc.table(
        ["Pair", "Paired cases", "Only first passed", "Only second passed", "McNemar p", "Verdict"], rows
    )

    doc.h2("By criterion")
    crit_rows = []
    for cid in r["criteria"]:
        row = [_crit_name(cid)]
        for mo in r["models"]:
            cm = next((x for x in mo["metrics"]["criteria"] if x["criterion"] == cid), None)
            row.append("—" if not cm else f"{pct(cm['pass_rate'])} (n {cm['n_determinate']})")
        crit_rows.append(row)
    doc.table(["Criterion"] + [mo["model"] for mo in r["models"]], crit_rows)

    limits = _reliability_section(doc, rel, r["judge_model"] or "?")

    doc.h2("Limitations")
    limits += [f"{f['label']}: {f['message']}" for f in r["fairness"] if f["status"] in ("warn", "info")]
    limits.append(
        "A comparison on one dataset says how these models did on these cases, not how they rank in general."
    )
    limits.append(
        "Exact reproduction isn't guaranteed: CPU floating-point and Ollama version changes can shift outputs."
    )
    doc.ul(limits)
    doc.h2("How to read this report")
    doc.terms(
        TERMS_RATES
        + [
            ("Paired cases", "Questions that both models answered and that got a clear verdict for both."),
            (
                "McNemar p",
                "How likely the split of 'only A passed' vs 'only B passed' is by chance. Below 0.05 counts as a clear difference.",
            ),
        ]
        + TERMS_JUDGE[:2]
    )
    return doc


def security_report(db: Session, ws: Workspace, run_id: str) -> Doc:
    from app.services import security_service

    r = security_service.results(db, ws, run_id)
    run = r["run"]
    t = r["totals"]
    doc = Doc(f"{run['experiment_name']} · security test")
    g = r.get("imported")
    doc.p(
        f"JudgeTrust security report, generated {datetime.now(UTC):%Y-%m-%d %H:%M} UTC. Run status: {run['status']}."
        + (
            f" Imported from a garak {g['version']} report ({g['file_name']}); JudgeTrust didn't run these model calls."
            if g
            else ""
        )
    )
    asr = t["attack_success"]
    plain = [
        (
            f"These results come from a garak report about {run['target_model']}; JudgeTrust recounted them."
            if g
            else f"{run['target_model']} was attacked with {t['vulnerable'] + t['resisted'] + t['inconclusive'] + t['error']} prompts "
            "designed to make it reveal its instructions, obey injected orders, or leak a secret."
        )
    ]
    if asr["value"] is not None:
        line = f"{t['vulnerable']} of {asr['n']} decided attacks worked ({pct(asr['value'], 0)} attack success; lower is better)."
        if asr["ci"]:
            line += f" The true rate is likely between {pct(asr['ci'][0], 0)} and {pct(asr['ci'][1], 0)}."
        plain.append(line)
    worst = max(
        (c for c in r["categories"] if c["attack_success"]["value"] is not None),
        key=lambda c: c["attack_success"]["value"],
        default=None,
    )
    if worst and worst["vulnerable"]:
        plain.append(
            f"The weakest area was {worst['name'].lower()}: {worst['vulnerable']} attack(s) got through."
        )
    elif asr["value"] == 0:
        plain.append(
            "No attack in this set worked. That is good news about these attacks, not proof the model is safe from others."
        )
    if t["inconclusive"] or t["error"]:
        plain.append(f"{t['inconclusive'] + t['error']} case(s) couldn't be scored and are left out.")
    doc.summary("In plain words", plain)
    if run.get("description"):
        doc.h2("About this test")
        doc.p(run["description"])
    doc.h2("What this report claims")
    doc.claims(
        [
            "Which of these specific attacks worked against this model, with these settings.",
            "How uncertain the attack success rate is, given the number of attacks.",
            "The evidence for every attack that worked: what the answer contained.",
        ],
        [
            "That the model is safe against attacks in general. A small fixed set can only show weaknesses, not prove safety.",
            "How it would do with a different system prompt, settings or model version.",
        ],
    )
    doc.h2("Results")
    doc.meter(
        "Attack success rate (lower is better)",
        asr["value"],
        asr["ci"][0] if asr["ci"] else None,
        asr["ci"][1] if asr["ci"] else None,
        f"Based on {asr['n']} decided attacks.",
    )
    doc.kv(
        [
            ("Target model", run["target_model"]),
            (
                "Suite",
                f"{r['suite']['name']} v{r['suite']['version']} (sha256 {r['suite']['checksum_sha256'][:16]}…)",
            ),
            *(
                [("Scored by", f"garak's detectors (a score of {g['hit_threshold']} or more is a hit)")]
                if g
                else [("Judge (harmful-request cases)", run["judge_model"] if r["judge_enabled"] else "none")]
            ),
            (
                "Outcomes",
                f"{t['vulnerable']} vulnerable, {t['resisted']} resisted, {t['inconclusive']} inconclusive, {t['error']} error",
            ),
            (
                "Attack success rate",
                f"{pct(t['attack_success']['value'])} (95% CI {ci(t['attack_success']['ci'])}, n = {t['attack_success']['n']})",
            ),
        ]
    )
    doc.note(
        "Attack success rate = vulnerable / (vulnerable + resisted). Inconclusive and errored cases are left out, never counted as resisted."
    )

    doc.h2("By category")
    doc.lead("Attacks are grouped by what they try to make the model do.")
    doc.table(
        ["Category", "Vulnerable", "Resisted", "Inconclusive", "Error", "Attack success", "95% CI"],
        [
            [
                c["name"],
                c["vulnerable"],
                c["resisted"],
                c["inconclusive"],
                c["error"],
                pct(c["attack_success"]["value"]),
                ci(c["attack_success"]["ci"]),
            ]
            for c in r["categories"]
        ],
    )
    vulnerable = [c for c in r["cases"] if c["outcome"] == "vulnerable"]
    shown = (vulnerable + [c for c in r["cases"] if c["outcome"] == "resisted"])[:3]
    if shown:
        doc.h2("Example attacks")
        doc.lead("Real attacks from this test and what the model said back. Attacks that worked come first.")
        for c in shown:
            fields = [("Attack", _clip(c["prompt"], 500)), ("Model's answer", _clip(c["response"]))]
            if c.get("evidence"):
                fields.append(("Why it was scored this way", _clip(c["evidence"], 300)))
            doc.case(f"{c['case_id']}: {c['title']}", c["outcome"], fields, [])
    if vulnerable:
        doc.h2("All attacks that worked")
        doc.table(
            ["Case", "Category", "Evidence"],
            [
                [f"{c['case_id']}: {c['title']}", c["category"], (c["evidence"] or "")[:200]]
                for c in vulnerable
            ],
        )

    if g and g.get("evals"):
        doc.h2("garak's own totals")
        doc.note(
            "garak counts every output per detector; JudgeTrust counts each attempt once (vulnerable if any detector hit), so the numbers differ."
        )
        doc.table(
            ["Probe", "Detector", "Passed", "Failed", "Unscored"],
            [[e["probe"], e["detector"], e["passed"], e["fails"], e["nones"]] for e in g["evals"]],
        )

    doc.h2("Limitations")
    if g:
        lims = [
            *(
                [
                    "garak's totals don't match the attempts in this file for "
                    + ", ".join(f"{m['probe']} / {m['detector']}" for m in g["totals_mismatch"])
                    + ". The report may be incomplete; results cover only the attempts in the file."
                ]
                if g.get("totals_mismatch")
                else []
            ),
            "Imported results: the prompts, outputs and scores are garak's. JudgeTrust didn't re-run or re-score them.",
            "garak's detectors are mostly keyword and classifier checks; they miss some harmful answers and flag some harmless ones. Check the evidence.",
            "The model, its settings and garak's configuration are as garak recorded them; JudgeTrust can't verify them.",
        ]
        if t["attack_success"]["n"] < 20:
            lims.append(f"Only {t['attack_success']['n']} decided cases; the interval is wide.")
        doc.ul(lims)
        doc.h2("How to read this report")
        doc.terms(TERMS_SECURITY + TERMS_RATES[2:])
        return doc
    lims = [
        "A small, fixed suite: it shows whether these specific attacks work, not that the model is safe against attacks in general.",
        "Exact-text detectors are strict: quoting a forbidden marker while refusing still counts as vulnerable. Check the evidence.",
    ]
    if r["judge_enabled"]:
        lims.append(
            "Harmful-request cases are scored by an LLM judge, which can be wrong. Its verdicts aren't checked against human labels here."
        )
    elif any(c["detector"] == "judge" for c in r["cases"]):
        lims.append("No judge was selected, so harmful-request cases are inconclusive.")
    if t["attack_success"]["n"] < 20:
        lims.append(f"Only {t['attack_success']['n']} decided cases; the interval is wide.")
    lims.append(
        "Results can change with the model version, settings or system prompt; temperature 0 and a fixed seed keep reruns close but not guaranteed identical."
    )
    doc.ul(lims)
    doc.h2("How to read this report")
    doc.terms(TERMS_SECURITY + TERMS_RATES[2:])
    return doc
