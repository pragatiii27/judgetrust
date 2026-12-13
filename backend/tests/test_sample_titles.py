"""Migration 0007: sample runs seeded as "Demo · …" get proper titles and full descriptions."""

import json

import sqlalchemy as sa

from alembic import command
from app import sample_text as st
from app.migrations import alembic_config, upgrade_to_head


def test_old_demo_names_are_renamed(tmp_path):
    url = f"sqlite:///{tmp_path / 'old.db'}"
    command.upgrade(alembic_config(url), "0006")  # the schema as an old version left it
    eng = sa.create_engine(url)
    with eng.begin() as c:
        c.execute(
            sa.text(
                "INSERT INTO users (id, email, display_name, password_hash, created_at, updated_at) VALUES ('u','a@b.c','A','x', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)"
            )
        )
        c.execute(
            sa.text(
                "INSERT INTO workspaces (id, name, owner_id, created_at, updated_at) VALUES ('w','W','u', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)"
            )
        )
        for i, (name, kind) in enumerate(
            [
                ("Demo · Q&A correctness", "evaluation"),
                ("Demo · verbosity bias", "bias"),
                ("My own run", "evaluation"),
            ]
        ):
            c.execute(
                sa.text(
                    "INSERT INTO experiments (id, workspace_id, kind, name, description, tags, created_at, updated_at) "
                    "VALUES (:i, 'w', :k, :n, '', :t, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)"
                ),
                {"i": f"e{i}", "k": kind, "n": name, "t": json.dumps(["demo"])},
            )
    upgrade_to_head(url)
    with eng.connect() as c:
        rows = {
            r[0]: r[1:] for r in c.execute(sa.text("SELECT id, name, description, tags FROM experiments"))
        }
    assert rows["e0"][0] == st.EVALUATION and "general-knowledge" in rows["e0"][1]
    assert json.loads(rows["e0"][2]) == [st.TAG]
    assert rows["e1"][0] == st.BIAS and rows["e1"][1]
    # Anything the user named themselves is untouched.
    assert rows["e2"][0] == "My own run" and rows["e2"][1] == ""
    assert not any("Demo" in r[0] for r in rows.values())
