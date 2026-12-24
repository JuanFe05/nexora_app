"""Configurable folder for resubmitted supports (`{EMPRESA}/<correcciones>/...`)."""

import sqlalchemy as sa
from alembic import op

revision = "0031_storage_correction_folder"
down_revision = "0030_remove_closed_state"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "configuracion_almacenamiento",
        sa.Column(
            "carpeta_correcciones",
            sa.String(length=120),
            nullable=False,
            server_default="correcciones",
        ),
        schema="billing",
    )


def downgrade() -> None:
    op.drop_column("configuracion_almacenamiento", "carpeta_correcciones", schema="billing")
