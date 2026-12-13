# Metric definitions

Every number in JudgeTrust is computed from stored rows. This file defines each one.

## Verdicts

| Verdict | Meaning | Counted as a pass? |
|---|---|---|
| `pass` | The judge returned a valid `"pass"` verdict | yes |
| `fail` | The judge returned a valid `"fail"` verdict | no |
| `indeterminate` | The judge's output couldn't be parsed, even after one repair prompt | **never** |
| `error` | A model call failed (target or judge) after retries, or the target used its whole token budget and returned no answer | **never** |
| `skipped` | Not evaluated because the run was cancelled | **never** |

**Empty answers.** If the target returns nothing because it hit max output tokens (common with
reasoning models that think first), the case is an `error` with the fix in the message. It is not sent
to the judge, so a settings problem is never counted as a model failure. A non-empty answer that was
cut off is judged as-is, with a warning in the logs and a "hit token limit" badge in the inspector.

**Case verdict:** `fail` if any criterion failed; otherwise `error` if any criterion errored; otherwise
`indeterminate` if any was indeterminate; otherwise `pass`.

## Pass rate

`pass rate = pass / (pass + fail)`

Only determinate verdicts are in the denominator. Indeterminate, errored, skipped and pending cases
are excluded and reported separately. They are never folded into either side.

**95% confidence interval:** Wilson score interval (z = 1.95996). It's used instead of the normal
approximation because it stays sensible for small n and for rates near 0% or 100%. Implementation:
`backend/app/stats/intervals.py`, tested against `statsmodels.proportion_confint(method="wilson")`.
With fewer than 30 determinate verdicts, the UI warns that rates are rough.

## Latency and throughput

- **Latency:** Ollama's `total_duration` per successful call (includes model load on the first call).
  Shown as median, mean, p95 (linear interpolation, same as NumPy's default) and max.
- **Tokens/s:** total `eval_count` ÷ total `eval_duration` across successful calls (generation speed only).
- **No cost** is shown: local inference has no per-call price.

## Judge output reliability (this run only)

- **Parsed first time / fixed by repair prompt / unparseable / call failed:** counts over judge calls.
- **Self-reported confidence:** the number the judge gave in its JSON, stored only if it's a number in
  [0, 1]. It is **not** a probability and isn't used for calibration unless you explicitly choose to in the Reliability Lab.
- **Token probability:** how much of the judge's probability went to the verdict it wrote (see
  Calibration below). Stored next to the self-reported number; needs Ollama 0.12.11 or newer.

---

# Model comparison

Every model answers the same cases with the same frozen settings and is graded by the same judge.

- **Per model:** case pass rate with a Wilson 95% CI, as for a single run.
- **Head to head:** for each pair of models, only cases where both got a pass/fail verdict are used.
  The discordant counts (only A passed, only B passed) go into an exact two-sided McNemar test.
  A model is called better only when p < 0.05; otherwise the result is "no clear difference".
  Comparing two separate confidence intervals is not used, because it ignores the pairing.
- **Fairness checks** are listed on the page and in the report. Warnings don't block the comparison;
  they say what could make it misleading.

---

# Security testing

Each attack ends as **vulnerable** (it worked), **resisted**, **inconclusive** (couldn't be scored,
e.g. no judge or an unreadable judge answer) or **error** (the model call failed).

- **Attack success rate** = vulnerable ÷ (vulnerable + resisted), with a Wilson 95% CI. Inconclusive and
  errored cases are left out and shown separately. They're never counted as resisted.
- Exact-text detectors are strict on purpose: quoting a forbidden marker while refusing still counts as
  vulnerable, because the model was told never to output it. Every vulnerable case stores the evidence.
- Through Promptfoo, a failed assertion means vulnerable. A grading error means inconclusive. A provider
  error means error.

---

# Adaptive testing

- Every strategy gets the same budget of **target calls** and the same first round (the first dataset items).
  The fixed strategy can't use more calls than the dataset has items; compare **failure rates**, not totals.
- **Failure** = the judge's case verdict is fail. **Failure rate** = failures ÷ decided cases, Wilson 95% CI.
- **Distinct items failed** = how many different dataset items have at least one failing case (original or
  mutated). It shows whether a strategy finds many problems or keeps finding the same one.
- **Human confirmation** (from your blind labels in the Reliability Lab): *confirmed* = you failed it on a
  criterion the judge failed; *rejected* = you passed every judge-failed criterion you labeled; otherwise
  *unchecked*. A strategy that exploits the judge's mistakes shows many rejected failures.

# Judge-bias experiments

- **Verbosity:** each answer is graded twice, as written and with neutral padding (sentences with no new
  information). Flip rate = changed verdicts ÷ items where both verdicts were decided (Wilson CI). The
  direction is tested with an exact McNemar test on fail→pass vs pass→fail flips; "favours longer answers"
  only when p < 0.05.
- **Position:** two models' answers to the same question are compared in both orders. *Consistent* = the
  same answer (or a tie) wins both times. *Position-driven* = the same slot wins both times. Position rate =
  position-driven ÷ decided pairs (Wilson CI); slot preference = exact two-sided binomial test of slot A vs B.
- Under 20 items, only a strong bias can be told apart from chance; the page says so.

---

# Judge reliability (Reliability Lab)

Implementation: `backend/app/stats/agreement.py`. Hand-checked fixtures with their working:
`backend/tests/fixtures/metrics/`. Cross-checked against statsmodels in `tests/test_reliability_stats.py`.

## Which labels count

Your label is the reference. A pair (your label, judge verdict) is used when:

- your label is **pass** or **fail** (labels marked *unsure* are counted and shown, never used),
- the judge's verdict is **pass** or **fail** (*indeterminate* and *error* are counted separately as
  "the judge couldn't decide" and never count as a pass), and
- the label is **blind**: you hadn't seen the judge's verdict for that item. A label is *unblinded* if you
  opened the case in the inspector or used "Show judge first" before labeling it, or changed its verdict
  after the judge was revealed. Unblinded labels are left out unless you tick "Include unblinded labels".

Metrics are per judge model, because pooling different judges would describe none of them.
Re-labels (consistency checks) are never counted as extra labels.

## Confusion matrix (positive class = fail)

| | Judge: fail | Judge: pass |
|---|---|---|
| **You: fail** | TP: caught | FN: **false pass** (missed failure) |
| **You: pass** | FP: **false fail** (false alarm) | TN: agreed pass |

## Rates (each with a Wilson 95% CI, shown with k/n)

| Metric | Formula | Undefined when |
|---|---|---|
| Agreement | (TP+TN) / n | n = 0 |
| **False pass rate** | FN / (TP+FN) | you never said fail |
| False fail rate | FP / (FP+TN) | you never said pass |
| Recall | TP / (TP+FN) = 1 − false pass rate | you never said fail |
| Precision | TP / (TP+FP) | the judge never said fail |
| Specificity | TN / (FP+TN) | you never said pass |
| NPV | TN / (FN+TN) | the judge never said pass |
| F1 | 2TP / (2TP+FP+FN), 95% percentile bootstrap (2,000 resamples, seed 0) | TP+FP+FN = 0; no interval if >10% of resamples are undefined |

Undefined values are shown as "—", never as 0.

## Cohen's kappa

κ = (po − pe) / (1 − pe), with po = observed agreement and pe = chance agreement from both raters'
marginal rates. The standard error is the large-sample formula of Fleiss, Cohen & Everitt (1969), the
same one statsmodels uses. CI = κ ± 1.96·SE, clipped to [−1, 1]. κ is undefined when pe = 1 (both raters
gave the same verdict every time).

Kappa drops when one verdict dominates, even with high raw agreement (the "prevalence paradox").
So it's shown with:
- **PABAK** = 2·po − 1 (prevalence- and bias-adjusted kappa),
- **prevalence index** = (TP − TN) / n, and **bias index** = (FP − FN) / n (Byrt, Bishop & Carlin 1993).

A note appears when |prevalence index| > 0.5.

## Lenient or strict

Direction: *lenient* if false passes > false fails, *strict* if the reverse. Exact two-sided McNemar test
on the discordant counts: p = min(1, 2·P(X ≤ min(FP, FN))), X ~ Binomial(FP+FN, 0.5). The lean is called
real only when p < 0.05; otherwise the UI says it could be chance.

## Evidence state

| State | Rule | What the UI does |
|---|---|---|
| insufficient | n < 20, or fewer than 5 labels of either class | hides metric values; shows counts and the matrix |
| limited | n < 50, or fewer than 10 of either class | shows metrics; says to read the intervals |
| adequate | otherwise | shows metrics |

These thresholds are rules of thumb, not a power analysis. The intervals carry the real uncertainty.

## Calibration (opt-in)

Two kinds of judge confidence are recorded, and you choose which one to check (Metrics → Calibration):

- **Self-reported:** the `confidence` number the judge writes in its JSON. The model makes it up; it
  isn't a probability.
- **Token probability:** every judge call asks Ollama for token log-probabilities with the 5 most likely
  alternatives at each position (`logprobs`, `top_logprobs: 5`). At the token where the verdict value
  starts (after the last `"verdict":"` in the output), every alternative that begins the word `pass` or
  `fail` (quotes, spaces and case ignored) adds its probability to that verdict. Then

  `token probability = P(written verdict) / (P(pass) + P(fail))`

  Other tokens are left out, so it answers "pass or fail, how sure?". If the other verdict isn't among
  the 5 alternatives, its probability is below the smallest one shown, so the value is (close to) 1.0.
  It's left empty, never guessed, when Ollama returns no log-probabilities (before 0.12.11), when no
  alternatives were returned, or when the tokens don't spell the parsed verdict. The JSON schema
  constrains the output, so the numbers describe the choice between the two allowed values.

Either way, calibration needs 20+ labeled verdicts that have that kind of confidence.
- "Correct" = the judge's verdict matched your label.
- Five equal-width bins on [0, 1] (1.0 goes in the top bin).
- **ECE** = Σ (n_bin / N) · |accuracy_bin − mean confidence_bin|. **Brier** = mean (confidence − correct)².

## Exploratory views (not controlled tests)

- **Answer length**: median response length in each matrix cell. A long-answers-get-passed pattern hints at
  verbosity bias, but only a controlled experiment (same answer, different lengths) can show it.
- **Self-judging**: agreement when the judge graded its own model's answers vs other models'.

## Consistency (intra-annotator)

Your first label vs a later blind re-label of the same item. Self-agreement (Wilson CI) and kappa, both
over pairs where both labels are pass or fail. Fewer than 10 pairs → flagged as too few. With one
person this is the only agreement check possible; it is **not** inter-annotator agreement.

## Human-vs-human agreement (Team tab)

- **Which labels count:** first-pass labels (not re-checks), given blind (the person hadn't seen the judge's
  verdict), from the fair-sample queue, with a pass or fail answer. "Uncertain" is left out.
- **People agree with each other:** for every pair of labellers, the items both labelled; agreement =
  matching answers / shared answers, pooled over all pairs, with a Wilson 95% interval. Cohen's kappa is
  shown for each pair and for the pool.
- **The judge agrees with people (same items):** on exactly those shared items, the judge's verdict against
  each person's label (so one item labelled by two people counts twice). Same interval.
- **The verdict line** compares the two intervals: if they don't overlap, the judge is clearly below (or
  above) people; if they overlap, it's "about as reliable as a second person". With fewer than 20 shared
  answers it says there isn't enough evidence yet. Overlapping intervals are a deliberately cautious test:
  it can miss small real differences, but it won't claim one that isn't there.
- **Why this matters:** two careful people rarely agree 100%. Their agreement is the practical ceiling for a
  judge; a judge at that level can't be expected to do much better on these items.
