"""record how each human label's item was chosen (random or targeted)

Labels made before this all came from the shuffled queue, so they are "random".

Revision ID: 0008
Revises: 0007
Create Date: 2026-12-13
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0008"
down_revision: str | None = "0007"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("human_annotations") as b:
        b.add_column(sa.Column("selection", sa.String(20), nullable=False, server_default="random"))


def downgrade() -> None:
    with op.batch_alter_table("human_annotations") as b:
        b.drop_column("selection")
