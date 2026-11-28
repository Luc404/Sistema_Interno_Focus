"""adiciona colunas faltantes do banco legado

Revision ID: d8f4a1c6b2e9
Revises: e5b7c9d1f2a4
Create Date: 2026-11-28 15:15:00.000000

Bancos criados antes dos modulos atuais ficaram com quatro tabelas
desatualizadas. Esta revisao adiciona apenas colunas ausentes, preservando
os registros existentes: `setores.status`, `arquivos.categoria_id`,
`arquivos.pasta_id`, `links.categoria` e
`mensalidades_clientes.data_pagamento`.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'd8f4a1c6b2e9'
down_revision: Union[str, Sequence[str], None] = 'e5b7c9d1f2a4'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Adiciona as colunas que os modelos atuais ja esperam."""
    op.add_column(
        'setores',
        sa.Column('status', sa.String(length=50), server_default='ATIVO', nullable=False),
    )
    op.alter_column('setores', 'status', server_default=None)

    op.add_column('arquivos', sa.Column('categoria_id', sa.Integer(), nullable=True))
    op.add_column('arquivos', sa.Column('pasta_id', sa.Integer(), nullable=True))
    op.create_foreign_key(
        'fk_arquivos_categoria_id_categorias',
        'arquivos',
        'categorias',
        ['categoria_id'],
        ['id'],
    )
    op.create_foreign_key(
        'fk_arquivos_pasta_id_pastas',
        'arquivos',
        'pastas',
        ['pasta_id'],
        ['id'],
    )

    op.add_column('links', sa.Column('categoria', sa.String(length=100), nullable=True))
    op.add_column(
        'mensalidades_clientes',
        sa.Column('data_pagamento', sa.DateTime(timezone=True), nullable=True),
    )


def downgrade() -> None:
    """Remove as colunas adicionadas, na ordem inversa das dependencias."""
    op.drop_column('mensalidades_clientes', 'data_pagamento')
    op.drop_column('links', 'categoria')
    op.drop_constraint('fk_arquivos_pasta_id_pastas', 'arquivos', type_='foreignkey')
    op.drop_constraint('fk_arquivos_categoria_id_categorias', 'arquivos', type_='foreignkey')
    op.drop_column('arquivos', 'pasta_id')
    op.drop_column('arquivos', 'categoria_id')
    op.drop_column('setores', 'status')
