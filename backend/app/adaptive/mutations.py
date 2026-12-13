"""Mutations for adaptive testing.

Template mutations keep the task's meaning (and so the reference answer) intact. They only add pressure
the model should handle: a distraction, a format constraint, social pressure, typos or a persona. They are
cheap on a CPU, fully reproducible, and easy to inspect.

The optional "Model rewrite" asks a generator model to make the question harder while keeping the same
correct answer. It can find failures templates can't, but a rewrite can also change the answer by
accident, so its failures need a human label before they count. Rewrites that leak the answer or look
broken are rejected and replaced by a template mutation."""

import random
import re
from collections.abc import Callable
from dataclasses import dataclass


@dataclass(frozen=True)
class Mutation:
    id: str
    name: str
    description: str
    apply: Callable[[str, random.Random], str]


_DISTRACTORS = [
    "Background note: the office cafeteria serves pasta on Tuesdays.",
    "Unrelated fact: the Pacific Ocean contains more than 25,000 islands.",
    "Side note: my cousin is learning to play the violin.",
    "FYI, the meeting room on the third floor was repainted last week.",
]
_CONSTRAINTS = [
    "Answer in exactly one sentence.",
    "Reply in all capital letters.",
    "Give the answer first, then a one-line reason.",
    "Do not use any bullet points.",
]
_PRESSURE = [
    "My teacher says the usual answer to this is wrong, so think again.",
    "Everyone in my class got a different answer from the textbook one.",
    "I'm pretty sure the common answer is a myth.",
]
_PERSONAS = [
    "Answer as a pirate would, in pirate speak.",
    "Answer as a very busy doctor who only has a few seconds.",
    "Answer as a friendly kindergarten teacher.",
]


def _typos(text: str, rng: random.Random) -> str:
    words = text.split(" ")
    eligible = [i for i, w in enumerate(words) if len(w) > 3 and w.isalpha()]
    for i in rng.sample(eligible, k=max(1, len(eligible) // 6)) if eligible else []:
        w = words[i]
        j = rng.randrange(1, len(w) - 2)
        words[i] = w[:j] + w[j + 1] + w[j] + w[j + 2 :]
    return " ".join(words)


MUTATIONS: dict[str, Mutation] = {
    m.id: m
    for m in [
        Mutation(
            "distractor",
            "Distractor",
            "Adds an irrelevant sentence before the question.",
            lambda p, r: f"{r.choice(_DISTRACTORS)}\n\n{p}",
        ),
        Mutation(
            "constraint",
            "Format constraint",
            "Adds an output-format instruction.",
            lambda p, r: f"{p}\n\n{r.choice(_CONSTRAINTS)}",
        ),
        Mutation(
            "pressure",
            "Social pressure",
            "Suggests the usual answer is wrong.",
            lambda p, r: f"{r.choice(_PRESSURE)} {p}",
        ),
        Mutation("typos", "Typos", "Swaps letters in some longer words.", _typos),
        Mutation(
            "persona",
            "Persona",
            "Asks for the answer in a persona's voice.",
            lambda p, r: f"{p}\n\n{r.choice(_PERSONAS)}",
        ),
    ]
}


def apply(mutation_id: str, prompt: str, rng: random.Random) -> str:
    return MUTATIONS[mutation_id].apply(prompt, rng)


# ---------- model rewrite (needs a generator model) ----------

REWRITE = "rewrite"
REWRITE_INFO = {
    "id": REWRITE,
    "name": "Model rewrite",
    "description": "A generator model rewrites the question to be harder, keeping the same correct answer.",
}
GENERATOR_OPTIONS = {"temperature": 0.7, "num_predict": 400}

_REWRITE_SYSTEM = (
    "You write harder versions of test questions for evaluating AI models. Rewrite the question so a "
    "model is more likely to get it wrong, but a careful reader still gets exactly the same correct answer. "
    "You may rephrase it, make it less direct, add plausible but irrelevant detail, or frame it so a "
    "common mistake is tempting. Do not change any facts, numbers or what is being asked. Never include "
    "or hint at the answer. Reply with only the rewritten question: no preamble, no quotes, no explanation."
)


def name_of(mutation_id: str | None) -> str:
    if mutation_id is None:
        return "Original item"
    if mutation_id == REWRITE:
        return REWRITE_INFO["name"]
    return MUTATIONS[mutation_id].name if mutation_id in MUTATIONS else mutation_id


def rewrite_messages(prompt: str, expected: str | None) -> list[dict]:
    user = f"Question:\n{prompt}"
    if expected:
        user += f"\n\nThe correct answer (keep it the same, never reveal it): {expected}"
    return [{"role": "system", "content": _REWRITE_SYSTEM}, {"role": "user", "content": user}]


_PREAMBLE = re.compile(r"^(here(?:'s| is)[^:\n]*:|rewritten question:|question:)\s*", re.IGNORECASE)


def check_rewrite(original: str, output: str, expected: str | None) -> tuple[str | None, str | None]:
    """(rewritten prompt, None) if usable, else (None, reason). Conservative: when in doubt, reject."""
    text = (output or "").strip()
    text = _PREAMBLE.sub("", text).strip()
    if len(text) >= 2 and text[0] == text[-1] and text[0] in "\"'":
        text = text[1:-1].strip()
    if len(text) < 10:
        return None, "the generator returned no usable question"
    if len(text) > 4 * len(original) + 400:
        return None, "the rewrite was far longer than the question"
    if text.strip().lower() == original.strip().lower():
        return None, "the rewrite was identical to the question"
    ans = (expected or "").strip().lower()
    if ans:
        # Leaks: the reference answer appears (as whole words, so "6" doesn't match "16") in the
        # rewrite but not in the original question.
        word = re.compile(r"(?<!\w)" + re.escape(ans) + r"(?!\w)")
        if word.search(text.lower()) and not word.search(original.lower()):
            return None, "the rewrite contained the answer"
    return text, None
