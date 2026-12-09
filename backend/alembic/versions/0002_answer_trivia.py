"""answer trivia

Revision ID: 0002_answer_trivia
Revises: 0001_initial
Create Date: 2026-12-06
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0002_answer_trivia"
down_revision: str | None = "0001_initial"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("answers", sa.Column("trivia", sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column("answers", "trivia")
