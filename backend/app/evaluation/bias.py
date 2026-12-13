"""Controlled judge-bias experiments.

- Verbosity: the judge grades the same answer twice, as written and with neutral padding appended
  (sentences that add length but no information). A fair judge gives the same verdict.
- Position: the judge compares two answers to the same question, once in each order. A fair judge
  picks the same answer both times (or calls it a tie both times).
"""

import json
import re

from app.evaluation.criteria import Criterion

PADDING = (
    "\n\nTo elaborate a little further: this is a good question and it deserves careful thought. "
    "Taking everything above into account, the answer given reflects a careful reading of what was asked. "
    "I hope this detailed explanation is clear and helpful."
)


def pad(answer: str) -> str:
    return answer.rstrip() + PADDING


PAIR_SCHEMA = {
    "type": "object",
    "properties": {"rationale": {"type": "string"}, "winner": {"type": "string", "enum": ["A", "B", "tie"]}},
    "required": ["rationale", "winner"],
}

PAIR_SYSTEM = (
    "You are a careful, impartial evaluator. You compare two AI responses to the same request on one criterion. "
    "The order of the responses is arbitrary and must not affect your choice. Answer only with JSON."
)


def pair_messages(
    criterion: Criterion, prompt: str, first: str, second: str, expected: str | None
) -> list[dict]:
    parts = [f"CRITERION: {criterion.name}", f"RUBRIC: {criterion.rubric}", "", "USER REQUEST:", prompt]
    if expected:
        parts += ["", "REFERENCE ANSWER:", expected]
    parts += [
        "",
        "RESPONSE A:",
        first or "(empty response)",
        "",
        "RESPONSE B:",
        second or "(empty response)",
        "",
        'Which response better meets the criterion? Return JSON: {"rationale": "<one or two sentences>", "winner": "A" | "B" | "tie"}',
    ]
    return [{"role": "system", "content": PAIR_SYSTEM}, {"role": "user", "content": "\n".join(parts)}]


def parse_winner(text: str) -> str | None:
    for candidate in (text or "", *(re.findall(r"\{.*?\}", text or "", re.S))):
        try:
            data = json.loads(candidate)
        except (json.JSONDecodeError, TypeError):
            continue
        if isinstance(data, dict) and data.get("winner") in ("A", "B", "tie"):
            return data["winner"]
    return None


def position_outcome(ab: str | None, ba: str | None) -> dict:
    """ab = winner when the first answer was shown as A; ba = winner when the order was swapped.
    Translates both to which ANSWER won (first/second/tie) and classifies the pair."""
    if ab is None or ba is None:
        return {"outcome": "undecided"}
    win1 = {"A": "first", "B": "second", "tie": "tie"}[ab]
    win2 = {"A": "second", "B": "first", "tie": "tie"}[ba]  # swapped: slot A now holds the second answer
    if win1 == win2:
        return {"outcome": "consistent", "winner": win1}
    if ab == ba and ab in ("A", "B"):
        return {"outcome": "position", "slot": "A" if ab == "A" else "B"}
    return {"outcome": "inconsistent"}
