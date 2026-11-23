"""adiciona token_version em usuarios

Revision ID: c7a9f2e4b1d3
Revises: 42f6057dee67
Create Date: 2026-11-23 12:00:00.000000

Adiciona a coluna usada para revogação de tokens JWT. O valor padrão 0 mantém
compatibilidade com usuários e tokens já existentes; a aplicação incremena o
contador ao trocar senha ou desativar/reativar um usuário.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'c7a9f2e4b1d3'
down_revision: Union[str, Sequence[str], None] = '42f6057dee67'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Cria a coluna token_version com padrão 0 para linhas já existentes."""
    op.add_column(
        'usuarios',
        sa.Column('token_version', sa.Integer(), server_default='0', nullable=False),
    )


def downgrade() -> None:
    """Remove a coluna token_version, revertendo para tokens sem versionamento."""
    op.drop_column('usuarios', 'token_version')
