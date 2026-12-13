"""Phase 5 exit criterion: every reliability metric matches the hand-checked fixtures in
tests/fixtures/metrics/ (each fixture shows its working), and agrees with statsmodels."""

import json
import math
from pathlib import Path

import pytest
from statsmodels.stats.contingency_tables import mcnemar
from statsmodels.stats.inter_rater import cohens_kappa as sm_kappa
from statsmodels.stats.proportion import proportion_confint

from app.stats.agreement import Confusion, agreement_report, calibration, f1_bootstrap_ci

FIXTURES = sorted((Path(__file__).parent / "fixtures" / "metrics").glob("0*.json"))
CONFUSION_FIXTURES = [f for f in FIXTURES if "confusion" in json.loads(f.read_text(encoding="utf-8"))]


def _pairs(c: dict) -> list[tuple[str, str]]:
    return (
        [("fail", "fail")] * c["tp"]
        + [("pass", "fail")] * c["fp"]
        + [("fail", "pass")] * c["fn"]
        + [("pass", "pass")] * c["tn"]
    )


def _close(got, want, name):
    if want is None:
        assert got is None, f"{name}: expected undefined (None), got {got}"
    else:
        assert got is not None and math.isclose(got, want, abs_tol=1e-9), (
            f"{name}: expected {want}, got {got}"
        )


@pytest.mark.parametrize("path", CONFUSION_FIXTURES, ids=lambda p: p.stem)
def test_metrics_match_hand_checked_fixture(path):
    fx = json.loads(path.read_text(encoding="utf-8"))
    want = fx["expected"]
    r = agreement_report(_pairs(fx["confusion"]))
    m = r["metrics"]
    for name in (
        "agreement",
        "precision",
        "recall",
        "specificity",
        "npv",
        "false_pass_rate",
        "false_fail_rate",
        "f1",
    ):
        _close(m[name]["value"], want[name], name)
    for name in ("pabak", "prevalence_index", "bias_index"):
        _close(r["kappa"][name], want[name], name)
    _close(r["kappa"]["value"], want["kappa"], "kappa")
    _close(r["leniency"]["mcnemar_p"], want["mcnemar_p"], "mcnemar_p")
    assert r["leniency"]["direction"] == want["direction"]
    assert r["evidence"]["state"] == want["evidence"]
    assert r["confusion"] == {**fx["confusion"], "n": sum(fx["confusion"].values())}


def test_calibration_matches_hand_checked_fixture():
    fx = json.loads(
        (Path(__file__).parent / "fixtures" / "metrics" / "05_calibration.json").read_text(encoding="utf-8")
    )
    r = calibration([(c, ok) for c, ok in fx["items"]])
    for name in ("ece", "brier", "mean_confidence", "accuracy"):
        _close(r[name], fx["expected"][name], name)
    assert [b["n"] for b in r["bins"]] == fx["expected"]["bins_n"]


@pytest.mark.parametrize(
    "tp,fp,fn,tn", [(8, 2, 3, 17), (2, 0, 10, 38), (5, 5, 5, 5), (30, 4, 6, 60), (1, 7, 0, 2), (40, 1, 1, 3)]
)
def test_agrees_with_statsmodels(tp, fp, fn, tn):
    r = agreement_report(_pairs({"tp": tp, "fp": fp, "fn": fn, "tn": tn}), f1_ci=False)
    sm = sm_kappa([[tp, fn], [fp, tn]])
    assert math.isclose(r["kappa"]["value"], sm.kappa, abs_tol=1e-9)
    assert math.isclose(r["kappa"]["se"], sm.std_kappa, abs_tol=1e-9)
    assert math.isclose(r["kappa"]["ci"][0], max(-1, sm.kappa_low), abs_tol=1e-9)
    assert math.isclose(r["kappa"]["ci"][1], min(1, sm.kappa_upp), abs_tol=1e-9)
    assert math.isclose(
        r["leniency"]["mcnemar_p"], mcnemar([[tp, fn], [fp, tn]], exact=True).pvalue, abs_tol=1e-12
    )
    for name, k, n in [
        ("agreement", tp + tn, tp + fp + fn + tn),
        ("recall", tp, tp + fn),
        ("precision", tp, tp + fp),
    ]:
        lo, hi = proportion_confint(k, n, method="wilson")
        assert r["metrics"][name]["ci"] == pytest.approx([lo, hi], abs=1e-9), name


def test_f1_bootstrap_is_reproducible_and_contains_the_estimate():
    pairs = _pairs({"tp": 8, "fp": 2, "fn": 3, "tn": 17})
    a, b = f1_bootstrap_ci(pairs), f1_bootstrap_ci(pairs)
    assert a == b
    assert a[0] <= 16 / 21 <= a[1]


def test_f1_interval_withheld_when_failures_are_too_rare():
    # One real failure in 40: most resamples contain no failure at all, so an interval would mislead.
    assert f1_bootstrap_ci(_pairs({"tp": 1, "fp": 0, "fn": 0, "tn": 39})) is None


def test_empty_input_is_undefined_not_zero():
    r = agreement_report([])
    assert r["metrics"]["agreement"]["value"] is None and r["kappa"]["value"] is None
    assert r["evidence"]["state"] == "insufficient"
    assert Confusion.from_pairs([]).n == 0


def test_kappa_note_explains_prevalence_paradox():
    # 95% agreement, but almost everything is "pass": kappa is low and the report says why.
    r = agreement_report(_pairs({"tp": 1, "fp": 2, "fn": 3, "tn": 94}), f1_ci=False)
    assert r["metrics"]["agreement"]["value"] == 0.95
    assert r["kappa"]["value"] < 0.3
    assert any("PABAK" in n for n in r["kappa"]["notes"])
