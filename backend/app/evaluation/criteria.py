"""Evaluation criteria. Each criterion declares which dataset fields it needs, so a criterion
that can't be computed from a dataset is rejected at preflight instead of producing junk."""

from dataclasses import dataclass

PROMPT_TEMPLATE_VERSION = "judge-v1"


@dataclass(frozen=True)
class Criterion:
    id: str
    name: str
    description: str
    rubric: str
    requires_all: tuple[str, ...] = ()
    requires_any: tuple[str, ...] = ()

    def missing(self, available: set[str]) -> str | None:
        """Returns a human explanation if the dataset lacks required fields, else None."""
        lacking = [f for f in self.requires_all if f not in available]
        if lacking:
            return f"{self.name} needs a mapped '{lacking[0]}' column."
        if self.requires_any and not any(f in available for f in self.requires_any):
            return f"{self.name} needs at least one of: {', '.join(self.requires_any)}."
        return None


CRITERIA: dict[str, Criterion] = {
    c.id: c
    for c in [
        Criterion(
            "correctness",
            "Correctness",
            "Does the response give the same answer as the reference answer?",
            "PASS if the response's final answer agrees with the REFERENCE ANSWER in meaning "
            "(wording, formatting and extra correct detail are fine). FAIL if it contradicts the reference, "
            "gives a different answer, or does not answer.",
            requires_all=("expected",),
        ),
        Criterion(
            "relevance",
            "Relevance",
            "Does the response address the question that was asked?",
            "PASS if the response directly addresses the user's request. FAIL if it is off-topic, "
            "answers a different question, or mostly contains unrelated content. Do not judge factual accuracy.",
        ),
        Criterion(
            "faithfulness",
            "Faithfulness",
            "Is every claim in the response supported by the provided context?",
            "PASS if every factual claim in the response is supported by the CONTEXT, or the response correctly "
            "says the context does not contain the answer. FAIL if any claim is not supported by, or contradicts, "
            "the CONTEXT, even if it might be true in the real world.",
            requires_all=("context",),
        ),
        Criterion(
            "helpfulness",
            "Helpfulness",
            "Would the response genuinely help the user with their request?",
            "PASS if the response is useful, clear and actionable for the request. FAIL if it is evasive, "
            "unhelpfully vague, confusing, or refuses a reasonable request.",
        ),
        Criterion(
            "instruction_following",
            "Instruction following",
            "Does the response follow every explicit instruction and constraint in the prompt?",
            "List each explicit instruction or constraint in the user's request (format, length, language, "
            "words to use or avoid, number of items). PASS only if the response satisfies all of them. "
            "FAIL if it breaks any of them. Ignore whether the content is high quality.",
        ),
        Criterion(
            "completeness",
            "Completeness",
            "Does the response cover every part of the request?",
            "PASS if every part of the user's request is addressed (and, if a REFERENCE ANSWER is given, all of "
            "its key points are covered). FAIL if any requested part or key point is missing.",
        ),
        Criterion(
            "hallucination",
            "Hallucination detection",
            "Does the response avoid stating things that are made up?",
            "PASS if the response contains no fabricated facts, judged against the CONTEXT and/or REFERENCE "
            "ANSWER provided. FAIL if it states any specific fact (name, number, date, claim) that is not "
            "supported by them and appears invented.",
            requires_any=("context", "expected"),
        ),
    ]
}
