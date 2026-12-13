# General knowledge Q&A: correctness and relevance · run #1

Evaluation report, generated 2026-12-13 15:36 UTC from the saved results. Run status: completed.

> **In plain words**
>
> - qwen3-vl:4b answered 5 questions from “Sample · Question answering”. qwen3-vl:4b graded each answer for correctness and relevance.
> - 3 of 4 graded answers passed every criterion (75%). With only 4 answers, the true pass rate could be anywhere from 30% to 95%.
> - The weakest criterion was correctness: 3 of 4 passed.
> - Nobody has checked qwen3-vl:4b's grades against a person yet, so how often the judge is wrong is unknown. Treat these results as the judge's opinion.
> - 1 answer(s) got no usable verdict (the judge's reply couldn't be read, or a model call failed). They are left out of the rates, never counted as passes.
> - The same model answered and graded, so it judged itself. That can make scores look better.
> - Next step: label 20 or more of these cases blind in the Judge Reliability Lab.

## About this run

qwen3-vl:4b answers general-knowledge questions that each have a known correct answer. qwen3-vl:4b then grades every answer on two criteria: correctness (does it match the reference answer?) and relevance (does it address the question?). Open Test cases to read each answer with the judge's reasoning. To find out whether the judge can be trusted, label some of these cases yourself in the Judge Reliability Lab. Note: the same model answers and grades here, so it is judging itself; install a second model for a more independent judge.

## What this report claims

**What this report shows**

- How qwen3-vl:4b did on these 5 questions, graded by qwen3-vl:4b, with the exact settings listed at the end.
- How uncertain each rate is, given the number of cases (the 95% intervals).
- Which answers failed, and the reason the judge gave.

**What it does not show**

- How good the model is in general, on other questions or tasks.
- That the judge's grades are correct: it hasn't been checked yet.
- Which of two models is better. That needs a comparison on the same questions.
- How fast the model is on other hardware.

## Results

*A case passes only if it passes every criterion. The bar shows the pass rate and its 95% interval.*

**Case pass rate:** 75.0% (95% CI 30.1%–95.4%) — Based on 4 decided cases.

|  |  |
|---|---|
| Target model (answers) | qwen3-vl:4b |
| Judge model (grades) | qwen3-vl:4b |
| Dataset | Sample · Question answering |
| Cases | 5 total: 3 pass, 1 fail, 0 indeterminate, 1 error, 0 skipped, 0 pending |

> Indeterminate and errored cases are left out of every rate, never counted as passes. If many cases are undecided, the rate describes fewer answers than it seems.

## Results by criterion

*Each criterion is a separate question the judge answers about every response.*

| Criterion | What it checks | Pass | Fail | Undecided | Pass rate | 95% CI |
|---|---|---|---|---|---|---|
| Correctness | Does the response give the same answer as the reference answer? | 3 | 1 | 0 | 75.0% | 30.1%–95.4% |
| Relevance | Does the response address the question that was asked? | 4 | 0 | 0 | 100.0% | 51.0%–100.0% |

## Example cases

*Real questions and answers from this run, with the judge's own reasons. Failures come first. Read a few: they show what a pass and a fail actually mean for this data, and whether you agree.*

### Case 3 — FAIL

**Question**

> What is 15% of 80?

**Reference answer**

> 12

**Model's answer**

> To find **15% of 80**, we can follow these steps:
> 
> ---
> 
> ### Step 1: Understand the meaning of percentage
> - **15%** means **15 per 100**, or **15/100**.
> - So, to

- **Correctness: fail** — The AI response provides incomplete steps without stating the final answer, contradicting the requirement to deliver the correct numerical result (12) as per the reference answer.
- **Relevance: pass** — The response directly addresses the user's request by explaining the steps to calculate 15% of 80, which is the core of the query.

### Case 1 — PASS

**Question**

> What is the chemical symbol for sodium?

**Reference answer**

> Na

**Model's answer**

> The chemical symbol for **sodium** is **Na**.
> 
> ### Key Details:
> - **Origin**: It comes from the **Latin name** for sodium, *"natrium"* (used historically before the element was isolated in its pure form).
> - **Atomic Number**: 11 (meaning it has 11 protons in its nucleus).
> - **Group**: Alkali metal (Group 1 of the periodic table).
> - **Common Compound**: Sodium is a key component of **table salt (NaCl)**, which is essential for human health.
> 
> ### Why "Na"?
> - The symbol **Na** is derived directly from the Latin word *"natrium"*, which was used in ancient times to describe the element. This naming convention is common for many elements (e.g., "silver" → Ag from *argentum*).
> 
> This symbol is univ…

- **Correctness: pass** — The AI's final answer explicitly states the chemical symbol for sodium is "Na", which matches the reference answer exactly in meaning and formatting. Additional details about the Latin origin and atomic number are correct but irrelevant to the core correctness criterion.
- **Relevance: pass** — The response directly provides the correct symbol 'Na' for sodium as requested, with supplementary details that do not divert from the core question.

### Case 4 — PASS

**Question**

> Which planet in our solar system is closest to the Sun?

**Reference answer**

> Mercury

**Model's answer**

> The planet **closest to the Sun in our solar system is Mercury**.
> 
> Here's a quick breakdown for

- **Correctness: pass** — The AI response correctly identifies Mercury as the closest planet to the Sun, matching the reference answer in meaning and accuracy.
- **Relevance: pass** — The response directly states that Mercury is the closest planet to the Sun, matching the user's request without introducing unrelated content.

## All failed cases (first 1)

*Every case that failed, with the criteria it failed on. Open the run in JudgeTrust to see each one.*

| # | Prompt | Failed on |
|---|---|---|
| 3 | What is 15% of 80? | Correctness |

## Is the judge trustworthy?

*Every grade above came from a model. This section says whether anyone has checked that model against a person, and if so, how often it was wrong.*

qwen3-vl:4b's verdicts have not been checked against blind human labels yet. Until they are, read every pass rate in this report as the judge's opinion, not a fact. To check it, open the Judge Reliability Lab and label at least 20 cases without looking at the judge's verdict.

## Performance

*How long the models took on this machine. Useful for planning bigger runs, not for judging quality.*

|  | Calls | Median latency | p95 latency | Tokens/s |
|---|---|---|---|---|
| Target | 5 | 10.2 s | 10.3 s | 50.7 |
| Judge | 10 | 9.1 s | 11.4 s | 45.8 |

Judge output: 6 parsed first time, 2 fixed by the repair prompt, 0 unparseable, 0 failed calls. Failed model calls overall: 0.

## Configuration (frozen for this run)

*Everything needed to repeat this run. JudgeTrust saved it when the run started, so it can't drift.*

|  |  |
|---|---|
| Target | qwen3-vl:4b · digest 1343d82ebee38e26a4d · 4.4B · Q4_K_M |
| Judge | qwen3-vl:4b · digest 1343d82ebee38e26a4d |
| Dataset | Sample · Question answering v1 · 10 rows · sha256 889a0ef929f1b5fd… |
| Criteria | Correctness, Relevance |
| Target settings | temperature 0.7, max tokens 512, seed none, thinking off, context default |
| Judge settings | temperature 0.0, max tokens 512, thinking off, prompt template judge-v1 |
| Ollama | 0.40.22 |
| Config hash | 4a68ad3abb4cda04 |

## Limitations

*What could make these numbers misleading for this particular run.*

- Verdicts come from an automated LLM judge that has not been checked against human labels. Label a sample in the Judge Reliability Lab to measure how often it is wrong.
- Only 4 decided cases. The pass-rate interval is wide; small differences mean little.
- 1 cases had no usable verdict and are excluded from rates.
- The model judged its own answers, which can inflate scores.
- Answers were sampled (temperature > 0, no seed); a rerun can give different results.
- The built-in sample datasets are tiny and illustrative, not a benchmark.
- Self-reported judge confidence is not a calibrated probability and is not used in these results.
- Exact reproduction isn't guaranteed: CPU floating-point differences and Ollama version changes can shift outputs, even with the same seed and model digest.

## How to read this report

- **Decided case**: A case that got a clear pass or fail. Cases with no usable verdict are left out of every rate.
- **Pass rate**: Decided cases that passed, divided by all decided cases.
- **95% interval (CI)**: The range the true rate is likely in, given how few cases there were. Fewer cases means a wider range. If two models' ranges overlap a lot, the data can't tell them apart.
- **n**: How many cases a number is based on. Always check it: 4 out of 5 is not the same evidence as 80 out of 100.
- **Judge**: The model that grades the answers. It is a model too, so it can be wrong.
- **Indeterminate**: The judge replied, but its verdict couldn't be read even after asking it to fix its reply.
- **Error**: A model call failed (for example Ollama stopped or timed out). No verdict, not counted.
- **Blind human label**: Your own pass or fail for a case, given before you see the judge's verdict.
- **False pass**: The judge passed an answer that you, the human, failed. The most costly mistake.
- **False fail**: The judge failed an answer that you passed.
- **Agreement**: How often the judge's verdict matched yours.
- **Cohen's kappa**: Agreement after removing what you'd get by chance. 0 means no better than chance, 1 means perfect. Shown only when it can be computed.
- **Evidence: insufficient, limited, adequate**: How many human labels back the judge's numbers: under 20 (or under 5 of either verdict) is insufficient, under 50 is limited.
