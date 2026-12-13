import pytest
from statsmodels.stats.proportion import proportion_confint

from app.stats.intervals import percentile, wilson_interval


@pytest.mark.parametrize(
    ("k", "n"), [(0, 1), (1, 1), (8, 10), (0, 20), (20, 20), (37, 50), (1, 1000), (500, 1000)]
)
def test_wilson_matches_statsmodels(k, n):
    lo, hi = wilson_interval(k, n)
    ref_lo, ref_hi = proportion_confint(k, n, alpha=0.05, method="wilson")
    assert lo == pytest.approx(ref_lo, abs=1e-9)
    assert hi == pytest.approx(ref_hi, abs=1e-9)


def test_wilson_known_value_and_edges():
    lo, hi = wilson_interval(8, 10)
    assert (round(lo, 4), round(hi, 4)) == (0.4902, 0.9433)  # textbook value
    assert wilson_interval(0, 0) is None
    with pytest.raises(ValueError):
        wilson_interval(5, 3)


def test_percentile_matches_numpy_linear():
    import numpy as np

    vals = [3.0, 1.0, 9.0, 4.0, 7.0]
    for q in (0, 25, 50, 95, 100):
        assert percentile(vals, q) == pytest.approx(float(np.percentile(vals, q)))
    assert percentile([], 50) is None
