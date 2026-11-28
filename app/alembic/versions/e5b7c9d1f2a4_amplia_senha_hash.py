"""amplia senha_hash para 255 caracteres

Revision ID: e5b7c9d1f2a4
Revises: c7a9f2e4b1d3
Create Date: 2026-11-28 15:05:00.000000

Bancos legados criaram `usuarios.senha_hash` como VARCHAR(50), insuficiente
para hashes bcrypt de 60 caracteres. Esta revisao alinha a coluna ao modelo
`app.model.usuario.Usuario` e a migration inicial, que ja usam VARCHAR(255).
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'e5b7c9d1f2a4'
down_revision: Union[str, Sequence[str], None] = 'c7a9f2e4b1d3'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Amplia a coluna para comportar hashes bcrypt completos."""
    op.alter_column(
        'usuarios',
        'senha_hash',
        existing_type=sa.String(length=50),
        type_=sa.String(length=255),
        existing_nullable=False,
    )


def downgrade() -> None:
    """Volta ao tipo antigo; hashes longos serao truncados pelo banco."""
    op.alter_column(
        'usuarios',
        'senha_hash',
        existing_type=sa.String(length=255),
        type_=sa.String(length=50),
        existing_nullable=False,
    )
