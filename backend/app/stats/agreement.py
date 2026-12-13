"""Judge-vs-human agreement statistics.

Conventions (see docs/METRICS.md):
- Positive class = "fail" (we are detecting bad responses). The human label is the reference.
- TP = both say fail, FN = human fail / judge pass ("false pass": a missed failure),
  FP = human pass / judge fail ("false fail"), TN = both say pass.
- Every function returns None for a value whose denominator is zero. Never 0, never a guess.

Pure Python on purpose. Cross-checked against statsmodels in tests/test_reliability_stats.py,
and against hand-computed fixtures in tests/fixtures/metrics/.
"""

import math
import random
from dataclasses import dataclass

from app.stats.intervals import Z95, wilson_interval


@dataclass(frozen=True)
class Confusion:
    tp: int
    fp: int
    fn: int
    tn: int

    @property
    def n(self) -> int:
        return self.tp + self.fp + self.fn + self.tn

    @classmethod
    def from_pairs(cls, pairs: list[tuple[str, str]]) -> "Confusion":
        """pairs = [(human, judge)], each "pass" or "fail"."""
        tp = fp = fn = tn = 0
        for human, judge in pairs:
            if human == "fail" and judge == "fail":
                tp += 1
            elif human == "fail":
                fn += 1
            elif judge == "fail":
                fp += 1
            else:
                tn += 1
        return cls(tp, fp, fn, tn)


def proportion(k: int, n: int) -> dict:
    """A proportion with its Wilson 95% interval, or value None when n == 0."""
    ci = wilson_interval(k, n)
    return {"value": k / n if n else None, "ci": list(ci) if ci else None, "k": k, "n": n}


def f1(c: Confusion) -> float | None:
    denom = 2 * c.tp + c.fp + c.fn
    return 2 * c.tp / denom if denom else None


def _binomial(rng: random.Random, n: int, p: float) -> int:
    if n <= 0 or p <= 0:
        return 0
    if p >= 1:
        return n
    if hasattr(rng, "binomialvariate"):  # Python 3.12+
        return rng.binomialvariate(n, p)
    return sum(rng.random() < p for _ in range(n))


def _multinomial(rng: random.Random, n: int, counts: list[int]) -> list[int]:
    """One resample of n items from the categories in `counts` (same distribution as drawing n pairs
    with replacement), via a chain of binomials: fast even for thousands of labels."""
    out, left, total = [], n, sum(counts)
    for c in counts[:-1]:
        k = _binomial(rng, left, c / total if total else 0)
        out.append(k)
        left -= k
        total -= c
    out.append(left)
    return out


def f1_bootstrap_ci(pairs: list[tuple[str, str]], reps: int = 2000, seed: int = 0) -> list[float] | None:
    """Percentile bootstrap 95% CI for F1. Fixed seed, so the same data always gives the same interval."""
    n = len(pairs)
    c = Confusion.from_pairs(pairs)
    if n == 0 or f1(c) is None:
        return None
    rng = random.Random(seed)
    stats = []
    for _ in range(reps):
        tp, fp, fn, tn = _multinomial(rng, n, [c.tp, c.fp, c.fn, c.tn])
        v = f1(Confusion(tp, fp, fn, tn))
        if v is not None:
            stats.append(v)
    if len(stats) < reps * 0.9:  # too many resamples with no positives: interval would mislead
        return None
    stats.sort()
    lo = stats[int(0.025 * (len(stats) - 1))]
    hi = stats[int(math.ceil(0.975 * (len(stats) - 1)))]
    return [lo, hi]


def cohens_kappa(c: Confusion) -> dict:
    """Cohen's kappa with its asymptotic standard error (Fleiss, Cohen & Everitt 1969; the same
    formula statsmodels uses), a 95% CI, and the diagnostics needed to read it honestly:
    PABAK, prevalence index and bias index (Byrt, Bishop & Carlin 1993).
    Kappa is undefined when chance agreement is 1 (e.g. both raters always said "pass")."""
    n = c.n
    out: dict = {
        "value": None,
        "ci": None,
        "se": None,
        "pabak": None,
        "prevalence_index": None,
        "bias_index": None,
    }
    if n == 0:
        return out
    # 2x2 table, rows = human, cols = judge, index 0 = fail, 1 = pass.
    table = [[c.tp, c.fn], [c.fp, c.tn]]
    p = [[table[i][j] / n for j in range(2)] for i in range(2)]
    row = [p[i][0] + p[i][1] for i in range(2)]
    col = [p[0][j] + p[1][j] for j in range(2)]
    po = p[0][0] + p[1][1]
    pe = row[0] * col[0] + row[1] * col[1]
    out["pabak"] = 2 * po - 1
    out["prevalence_index"] = (c.tp - c.tn) / n
    out["bias_index"] = (c.fp - c.fn) / n
    out["observed_agreement"] = po
    out["chance_agreement"] = pe
    if math.isclose(pe, 1.0):
        return out
    k = (po - pe) / (1 - pe)
    term_a = sum(p[i][i] * (1 - (row[i] + col[i]) * (1 - k)) ** 2 for i in range(2))
    term_b = (1 - k) ** 2 * sum(
        p[i][j] * (col[i] + row[j]) ** 2 for i in range(2) for j in range(2) if i != j
    )
    term_c = (k - pe * (1 - k)) ** 2
    var = (term_a + term_b - term_c) / (1 - pe) ** 2 / n
    se = math.sqrt(max(var, 0.0))
    out.update(value=k, se=se, ci=[max(-1.0, k - Z95 * se), min(1.0, k + Z95 * se)])
    return out


def mcnemar_exact(b: int, c: int) -> float | None:
    """Two-sided exact McNemar test on the discordant counts (binomial, p = 0.5).
    Tests whether the judge's errors lean one way (too lenient vs too strict)."""
    m = b + c
    if m == 0:
        return None
    k = min(b, c)
    tail = sum(math.comb(m, i) for i in range(k + 1)) / 2**m
    return min(1.0, 2 * tail)


def calibration(items: list[tuple[float, bool]], bins: int = 5) -> dict:
    """items = [(confidence that the verdict is right, was it right?)].
    Equal-width bins on [0, 1] (1.0 goes in the last bin). ECE = sum(n_b / N * |acc_b - conf_b|).
    Brier = mean((conf - correct)^2)."""
    n = len(items)
    if n == 0:
        return {"n": 0, "bins": [], "ece": None, "brier": None, "mean_confidence": None, "accuracy": None}
    out_bins = []
    ece = 0.0
    for b in range(bins):
        lo, hi = b / bins, (b + 1) / bins
        inside = [(cf, ok) for cf, ok in items if lo <= cf < hi or (b == bins - 1 and cf == 1.0)]
        if not inside:
            out_bins.append({"lo": lo, "hi": hi, "n": 0, "mean_confidence": None, "accuracy": None})
            continue
        conf = sum(cf for cf, _ in inside) / len(inside)
        acc = sum(1 for _, ok in inside if ok) / len(inside)
        ece += len(inside) / n * abs(acc - conf)
        out_bins.append({"lo": lo, "hi": hi, "n": len(inside), "mean_confidence": conf, "accuracy": acc})
    brier = sum((cf - (1.0 if ok else 0.0)) ** 2 for cf, ok in items) / n
    return {
        "n": n,
        "bins": out_bins,
        "ece": ece,
        "brier": brier,
        "mean_confidence": sum(cf for cf, _ in items) / n,
        "accuracy": sum(1 for _, ok in items if ok) / n,
    }


# Evidence thresholds. Deliberately simple and shown in the UI. See docs/METRICS.md.
MIN_N_LIMITED, MIN_CLASS_LIMITED = 20, 5
MIN_N_ADEQUATE, MIN_CLASS_ADEQUATE = 50, 10


def evidence_state(c: Confusion) -> dict:
    human_fail, human_pass = c.tp + c.fn, c.fp + c.tn
    smaller = min(human_fail, human_pass)
    reasons = []
    if c.n < MIN_N_LIMITED or smaller < MIN_CLASS_LIMITED:
        state = "insufficient"
        if c.n < MIN_N_LIMITED:
            reasons.append(f"Only {c.n} labeled cases; at least {MIN_N_LIMITED} are needed.")
        if smaller < MIN_CLASS_LIMITED:
            which = "fail" if human_fail < human_pass else "pass"
            reasons.append(
                f"Only {smaller} cases you labeled '{which}'; at least {MIN_CLASS_LIMITED} of each are needed "
                "to estimate both error types."
            )
    elif c.n < MIN_N_ADEQUATE or smaller < MIN_CLASS_ADEQUATE:
        state = "limited"
        reasons.append(
            f"{c.n} labels ({human_fail} fail, {human_pass} pass). Intervals are wide; aim for "
            f"{MIN_N_ADEQUATE}+ with {MIN_CLASS_ADEQUATE}+ of each."
        )
    else:
        state = "adequate"
    return {"state": state, "reasons": reasons, "human_fail": human_fail, "human_pass": human_pass}


def agreement_report(pairs: list[tuple[str, str]], f1_ci: bool = True) -> dict:
    """Everything that can be computed from (human, judge) pass/fail pairs."""
    c = Confusion.from_pairs(pairs)
    human_fail, human_pass = c.tp + c.fn, c.fp + c.tn
    judge_fail = c.tp + c.fp
    kappa = cohens_kappa(c)
    notes = []
    if kappa["value"] is None and c.n:
        notes.append("Kappa is undefined: both raters gave the same single verdict to every case.")
    elif kappa["prevalence_index"] is not None and abs(kappa["prevalence_index"]) > 0.5:
        notes.append(
            "One verdict dominates (high prevalence index), which pushes kappa down even when raw agreement "
            "is high. Read it next to PABAK."
        )
    p_value = mcnemar_exact(c.fp, c.fn)
    if c.fn > c.fp:
        direction = "lenient"
    elif c.fp > c.fn:
        direction = "strict"
    else:
        direction = "balanced"
    return {
        "confusion": {"tp": c.tp, "fp": c.fp, "fn": c.fn, "tn": c.tn, "n": c.n},
        "evidence": evidence_state(c),
        "metrics": {
            "agreement": proportion(c.tp + c.tn, c.n),
            "precision": proportion(c.tp, judge_fail),
            "recall": proportion(c.tp, human_fail),
            "specificity": proportion(c.tn, human_pass),
            "npv": proportion(c.tn, c.fn + c.tn),
            "false_pass_rate": proportion(c.fn, human_fail),
            "false_fail_rate": proportion(c.fp, human_pass),
            "f1": {"value": f1(c), "ci": f1_bootstrap_ci(pairs) if f1_ci else None},
        },
        "kappa": {**kappa, "notes": notes},
        "leniency": {
            "false_passes": c.fn,
            "false_fails": c.fp,
            "direction": direction,
            "mcnemar_p": p_value,
            "significant": p_value is not None and p_value < 0.05,
            "human_fail_rate": proportion(human_fail, c.n),
            "judge_fail_rate": proportion(judge_fail, c.n),
        },
    }
