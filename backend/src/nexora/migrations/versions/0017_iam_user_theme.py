"""Per-user appearance preference (`tema`): NULL means the application default.

Revision ID: 0017_iam_user_theme
Revises: 0016_billing_returns
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0017_iam_user_theme"
down_revision: str | None = "0016_billing_returns"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("usuario", sa.Column("tema", sa.String(10), nullable=True), schema="iam")
    op.create_check_constraint(
        "ck_usuario_tema_valido", "usuario", "tema IN ('light', 'dark')", schema="iam"
    )


def downgrade() -> None:
    op.drop_constraint("ck_usuario_tema_valido", "usuario", schema="iam", type_="check")
    op.drop_column("usuario", "tema", schema="iam")
