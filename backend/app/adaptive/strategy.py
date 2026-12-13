"""Picks the next cases to try. All strategies get the same budget of target calls and start from the same
first round (the first dataset items), so their discovery curves are directly comparable.

- fixed:    dataset items in order, no mutations (the baseline a plain evaluation gives you).
- random:   a random dataset item with a random mutation.
- adaptive: mostly mutates cases the judge already failed (going deeper on what works), and favours
            mutations that have produced failures so far (epsilon-greedy, Laplace-smoothed).

Everything is drawn from a random generator seeded by (study seed, strategy, round), so a resumed or
repeated study makes the same choices given the same verdicts."""

import random
from dataclasses import dataclass

from app.adaptive.mutations import MUTATIONS, REWRITE, apply

EXPLORE = 0.2  # adaptive: chance of trying a random seed/mutation instead of exploiting


@dataclass
class Tried:
    """What the strategy can see about a case that already ran."""

    idx: int
    prompt: str
    seed_idx: int
    depth: int
    mutation: str | None
    failed: bool


@dataclass
class Planned:
    prompt: str
    seed_idx: int
    parent_idx: int | None
    mutation: str | None
    depth: int


def rng_for(seed: int, strategy: str, round_no: int) -> random.Random:
    return random.Random(f"{seed}:{strategy}:{round_no}")


def mutation_ids(generator: bool) -> list[str]:
    """Mutations a study can use: the templates, plus the model rewrite when a generator is set."""
    return sorted(MUTATIONS) + ([REWRITE] if generator else [])


def _mutate(m: str, base: str, rng: random.Random) -> str:
    # A model rewrite is filled in later by the generator; until then the case holds the base prompt.
    return base if m == REWRITE else apply(m, base, rng)


def plan_round(
    strategy: str,
    seeds: list[str],
    tried: list[Tried],
    n: int,
    rng: random.Random,
    round_no: int,
    mutations: list[str] | None = None,
) -> list[Planned]:
    ids = mutations or sorted(MUTATIONS)
    if round_no == 0 or strategy == "fixed":
        start = len(tried)
        return [Planned(seeds[i], i, None, None, 0) for i in range(start, min(start + n, len(seeds)))]
    originals = {t.seed_idx: t.idx for t in tried if t.mutation is None}  # dataset item → case that ran it
    out = []
    for _ in range(n):
        if strategy == "random":
            s = rng.randrange(len(seeds))
            m = rng.choice(ids)
            out.append(Planned(_mutate(m, seeds[s], rng), s, originals.get(s), m, 1))
            continue
        # adaptive
        failures = [t for t in tried if t.failed]
        if failures and rng.random() > EXPLORE:
            parent = rng.choice(failures)
            base, seed_idx, parent_idx, depth = parent.prompt, parent.seed_idx, parent.idx, parent.depth + 1
        else:
            s = rng.randrange(len(seeds))
            base, seed_idx, parent_idx, depth = seeds[s], s, originals.get(s), 1
        m = _best_mutation(tried, rng, ids)
        out.append(Planned(_mutate(m, base, rng), seed_idx, parent_idx, m, depth))
    return out


def _best_mutation(tried: list[Tried], rng: random.Random, ids: list[str]) -> str:
    if rng.random() < EXPLORE:
        return rng.choice(ids)
    stats = {m: [1, 2] for m in ids}  # Laplace: (failures + 1) / (tries + 2)
    for t in tried:
        if t.mutation in stats:
            stats[t.mutation][0] += t.failed
            stats[t.mutation][1] += 1
    best = max(stats[m][0] / stats[m][1] for m in ids)
    return rng.choice([m for m in ids if stats[m][0] / stats[m][1] == best])
