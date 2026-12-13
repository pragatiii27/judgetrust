"""Judge prompt construction and strict verdict parsing.

Rules: a missing, malformed or ambiguous verdict is NEVER treated as a pass. If the judge's output
can't be parsed, the engine asks once for a corrected answer; if that also fails, the verdict is
'indeterminate'. Self-reported confidence is stored only when it is a number in [0, 1]; nothing is
inferred from wording."""

import json
import math
import re
from dataclasses import dataclass

from app.evaluation.criteria import Criterion

JUDGE_SCHEMA = {
    "type": "object",
    "properties": {
        "rationale": {"type": "string"},
        "verdict": {"type": "string", "enum": ["pass", "fail"]},
        "confidence": {"type": "number", "minimum": 0, "maximum": 1},
    },
    "required": ["rationale", "verdict"],
}

SYSTEM = (
    "You are a careful, strict evaluator of AI assistant responses. You judge ONE criterion at a time, "
    "following the rubric exactly. Think about the evidence first, then decide. "
    "Respond with a single JSON object and nothing else."
)

REPAIR = (
    "Your previous reply was not a valid JSON object in the required format. Reply again with ONLY a JSON "
    'object like {"rationale": "<one or two sentences>", "verdict": "pass" or "fail", "confidence": <number 0-1>}.'
)


def build_messages(
    criterion: Criterion, prompt: str, response: str, expected: str | None, context: str | None
) -> list[dict]:
    parts = [f"CRITERION: {criterion.name}", f"RUBRIC: {criterion.rubric}", "", "USER REQUEST:", prompt]
    if context:
        parts += ["", "CONTEXT:", context]
    if expected:
        parts += ["", "REFERENCE ANSWER:", expected]
    parts += [
        "",
        "AI RESPONSE TO EVALUATE:",
        response if response.strip() else "(empty response)",
        "",
        'Return JSON: {"rationale": "<one or two sentences citing evidence>", "verdict": "pass" or "fail", '
        '"confidence": <your confidence from 0 to 1>}',
    ]
    return [{"role": "system", "content": SYSTEM}, {"role": "user", "content": "\n".join(parts)}]


@dataclass
class ParsedVerdict:
    verdict: str  # pass | fail
    rationale: str
    confidence: float | None


_OBJ = re.compile(r"\{.*\}", re.DOTALL)


def parse_verdict(text: str) -> ParsedVerdict | None:
    """Returns None when the output isn't a usable verdict."""
    if not text or not text.strip():
        return None
    candidates = [text.strip()]
    m = _OBJ.search(text)
    if m and m.group(0) != candidates[0]:
        candidates.append(m.group(0))
    for c in candidates:
        try:
            data = json.loads(c)
        except (ValueError, TypeError):
            continue
        if not isinstance(data, dict):
            continue
        v = data.get("verdict")
        if not isinstance(v, str) or v.strip().lower() not in ("pass", "fail"):
            return None
        rationale = data.get("rationale")
        conf = data.get("confidence")
        confidence = (
            float(conf)
            if isinstance(conf, int | float) and not isinstance(conf, bool) and 0 <= conf <= 1
            else None
        )
        return ParsedVerdict(
            verdict=v.strip().lower(),
            rationale=rationale.strip() if isinstance(rationale, str) else "",
            confidence=confidence,
        )
    return None


_VERDICT_KEY = re.compile(r'"verdict"\s*:\s*"')
TOP_LOGPROBS = 5  # alternatives asked for per token; enough to see both "pass" and "fail"


def _strip_value(t: str) -> str:
    """The part of a token that belongs to the verdict word: no quotes, spaces or case."""
    return t.strip().strip('"').strip().lower()


def verdict_token_confidence(logprobs: list[dict] | None, verdict: str) -> float | None:
    """How much of the judge's probability went to the verdict it wrote, versus the other one.

    At the token where the verdict value starts, the alternatives Ollama returns show how likely
    "pass" and "fail" were. Confidence = P(written verdict) / (P(pass) + P(fail)), so other tokens
    don't count. Returns None when the verdict token or both alternatives can't be found (the
    judge's own stated confidence is kept separately and is unaffected).
    """
    if not logprobs or verdict not in ("pass", "fail"):
        return None
    tokens = [lp.get("token") if isinstance(lp.get("token"), str) else "" for lp in logprobs]
    text = "".join(tokens)
    found = list(_VERDICT_KEY.finditer(text))
    if not found:
        return None
    value_start = found[-1].end()  # the last one: any reasoning before the JSON is ignored
    pos = 0
    for tok, lp in zip(tokens, logprobs, strict=True):
        start, pos = pos, pos + len(tok)
        if pos <= value_start:
            continue
        written = _strip_value(tok[max(0, value_start - start) :])
        if not written:
            continue  # e.g. the token was only the opening quote; the word starts in the next one
        if not verdict.startswith(written):
            return None  # the tokens don't spell the parsed verdict: don't guess
        mass = {"pass": 0.0, "fail": 0.0}
        seen: set[str] = set()
        options = [{"token": tok, "logprob": lp.get("logprob")}, *(lp.get("top_logprobs") or [])]
        for alt in options:
            t, logp = alt.get("token"), alt.get("logprob")
            if not isinstance(t, str) or not isinstance(logp, int | float) or t in seen:
                continue
            seen.add(t)
            w = _strip_value(t)
            for word in mass:
                if w and word.startswith(w):
                    mass[word] += math.exp(logp)
        if not lp.get("top_logprobs"):
            return None  # no alternatives returned: nothing to compare against
        total = mass["pass"] + mass["fail"]
        if total <= 0:
            return None
        # If the other verdict isn't among the top alternatives, its probability is below the
        # smallest one shown, so this is (nearly) 1.0: the judge was close to certain.
        return mass[verdict] / total
    return None


def overall_verdict(verdicts: list[str]) -> str:
    """Case-level verdict from per-criterion verdicts. Any failure fails the case; any error or
    indeterminate result (without a failure) makes the case not-passable."""
    if not verdicts:
        return "indeterminate"
    if "fail" in verdicts:
        return "fail"
    if "error" in verdicts:
        return "error"
    if "indeterminate" in verdicts:
        return "indeterminate"
    return "pass"
