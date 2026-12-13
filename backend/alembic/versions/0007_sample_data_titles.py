"""give sample data proper titles

Versions up to 1.7.0 named seeded runs "Demo · …" with short or empty descriptions. This renames them to
proper titles and writes full descriptions, using the models each run actually used. Only experiments
with one of the exact old names are touched; anything the user named themselves is left alone.

Revision ID: 0007
Revises: 0006
Create Date: 2026-12-13
"""

import json
from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op
from app import sample_text as st

revision: str = "0007"
down_revision: str | None = "0006"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _models(conn, exp_id: str) -> tuple[list[str], str, str | None]:  # noqa: ANN001
    """Target model names (one per run), the judge, and the adaptive generator, from the frozen run configs."""
    targets: list[str] = []
    judge = ""
    generator = None
    for (cfg,) in conn.execute(sa.text("SELECT config FROM runs WHERE experiment_id = :e"), {"e": exp_id}):
        c = json.loads(cfg) if isinstance(cfg, str) else (cfg or {})
        t = (c.get("target_model") or {}).get("name")
        if t and t not in targets:
            targets.append(t)
        judge = (c.get("judge_model") or {}).get("name") or judge
        g = c.get("generator") or (c.get("adaptive") or {}).get("generator")
        generator = (g.get("name") if isinstance(g, dict) else g) or generator
    return targets, judge, generator


def upgrade() -> None:
    conn = op.get_bind()
    rows = conn.execute(sa.text("SELECT id, name, description, tags FROM experiments")).fetchall()
    for exp_id, name, description, tags in rows:
        if name not in st.OLD_NAMES:
            continue
        new_name = st.OLD_NAMES[name]
        targets, judge, generator = _models(conn, exp_id)
        target = targets[0] if targets else "the model"
        judge = judge or target
        if new_name == st.EVALUATION:
            desc = st.evaluation(target, judge)
        elif new_name == st.SECURITY:
            desc = st.security(target)
        elif new_name == st.COMPARISON:
            desc = st.comparison(targets or [target], judge)
        elif new_name == st.ADAPTIVE:
            desc = st.adaptive(target, judge, generator)
        elif new_name == st.BIAS:
            desc = st.bias(judge)
        else:  # garak imports from 1.6+ describe themselves; keep that if present
            desc = description or st.GARAK
        old_tags = json.loads(tags) if isinstance(tags, str) else (tags or [])
        new_tags = [t for t in old_tags if t != "demo"]
        if st.TAG not in new_tags:
            new_tags.append(st.TAG)
        conn.execute(
            sa.text("UPDATE experiments SET name = :n, description = :d, tags = :t WHERE id = :i"),
            {"n": new_name, "d": desc, "t": json.dumps(new_tags), "i": exp_id},
        )


def downgrade() -> None:
    """Names are a cosmetic change; nothing to undo."""
