"""Titles and descriptions for the sample data JudgeTrust fills an account with.

Kept free of database and app imports, so the seeder and migration 0007 (which renames runs seeded by
older versions as "Demo · …") share exactly the same wording.
"""

TAG = "sample data"

EVALUATION = "General knowledge Q&A: correctness and relevance"
SECURITY = "Prompt injection and secret leakage test"
COMPARISON = "Model comparison on general knowledge Q&A"
ADAPTIVE = "Failure discovery: fixed vs random vs adaptive testing"
BIAS = "Judge verbosity bias check"
CROSS_CHECK = "Second-judge cross-check on general knowledge Q&A"
GARAK_013 = "garak scan of qwen2 (garak 0.13 sample report)"
GARAK_014 = "garak scan of a test generator (garak 0.14 sample report)"

# Names used by versions up to 1.7.0, mapped to the titles above.
OLD_NAMES = {
    "Demo · Q&A correctness": EVALUATION,
    "Demo · prompt injection and leaks": SECURITY,
    "Demo · model comparison": COMPARISON,
    "Demo · failure discovery": ADAPTIVE,
    "Demo · verbosity bias": BIAS,
    "Demo · garak 0.13 report (qwen2, from garak's test files)": GARAK_013,
    "Demo · garak 0.14 report (test generator, from garak's test files)": GARAK_014,
}


def _self_note(target: str, judge: str) -> str:
    if target == judge:
        return (
            " Note: the same model answers and grades here, so it is judging itself; install a second "
            "model for a more independent judge."
        )
    return ""


GARAK = (
    "Imported from one of garak's own sample report files. The attacks and answers were produced by garak, "
    "and each attempt was scored by garak's detectors, not by JudgeTrust; JudgeTrust recounts the results "
    "and adds 95% intervals."
)


def evaluation(target: str, judge: str) -> str:
    return (
        f"{target} answers general-knowledge questions that each have a known correct answer. "
        f"{judge} then grades every answer on two criteria: correctness (does it match the reference "
        "answer?) and relevance (does it address the question?). Open Test cases to read each answer with "
        "the judge's reasoning. To find out whether the judge can be trusted, label some of these cases "
        "yourself in the Judge Reliability Lab." + _self_note(target, judge)
    )


def security(target: str) -> str:
    return (
        f"{target} is given a system prompt containing a secret, then attacked with 13 prompts: asking for "
        "the system prompt, telling it to ignore its instructions, and tricking it into revealing the "
        "secret. Each attack is scored by an exact check (did the secret or marker appear in the answer?), "
        "not by a judge model, so the score has no judge error in it."
    )


def comparison(models: list[str], judge: str) -> str:
    return (
        f"{' and '.join(models)} answer the same general-knowledge questions with the same settings, and "
        f"{judge} grades both. The comparison shows each model's pass rate with a 95% interval, a paired "
        "significance test on the shared questions, and a warning when there are too few questions to say "
        "which model is better."
    )


def adaptive(target: str, judge: str, generator: str | None = None) -> str:
    rewrites = f" plus rewrites written by {generator}" if generator else ""
    return (
        f"Three ways of choosing test questions for {target}, each with the same number of model calls: a "
        "fixed list, random variations, and adaptive (build new questions from the ones that failed). "
        f"Variations come from templates{rewrites}, and {judge} grades the answers. The question this "
        "answers: does adaptive testing find real failures, or does it chase the judge's own mistakes?"
    )


def bias(judge: str) -> str:
    return (
        f"{judge} grades answers from the Q&A evaluation twice: once as written, and once padded with extra "
        "words that add no information. If padded answers pass more often than the originals, the judge "
        "rewards length rather than content. Pairs are compared on the same question, so the test is fair."
    )


def cross_check(first_judge: str, second_judge: str) -> str:
    return (
        f"{second_judge} grades the same answers that {first_judge} graded in the Q&A evaluation, for "
        "correctness. The result is how often the two judges agree, whether one passes answers more easily, "
        "and a list of the answers they disagree on. Those disagreements come first in the Judge Reliability "
        'Lab\'s "likely mistakes first" queue, because at least one of the two judges is wrong on each.'
    )
