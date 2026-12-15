"""Utilitários compartilhados de paginação.

Fornece funções genéricas para contar e recortar consultas SQLAlchemy e montar
o schema padrão de página usado pelos demais serviços.
"""

from typing import Any

from sqlalchemy.orm import Query

from app.schemas.common import Page

# Teto aplicado na camada de serviço, independentemente do valor que venha
# da rota. Isso protege chamadas internas e futuros endpoints que esqueçam de
# declarar ``Query(le=...)``.
LIMITE_MAXIMO = 500


def _limites_seguros(skip: int, limit: int) -> tuple[int, int]:
    """Normaliza offset e limite para valores seguros.

    Regras aplicadas:

    - ``skip < 0`` vira ``0`` (offset negativo é interpretado pelo banco de
      formas diferentes e pode até causar erro);
    - ``limit < 1`` vira ``1`` para não transformar a consulta em uma varredura
      sem recorte;
    - ``limit > 500`` é reduzido a ``500`` para evitar respostas gigantes.

    Args:
        skip: Offset solicitado.
        limit: Tamanho de página solicitado.

    Returns:
        Tupla ``(skip, limit)`` já dentro dos limites permitidos.
    """
    return max(0, skip), min(max(1, limit), LIMITE_MAXIMO)


def paginar(query: Query, skip: int, limit: int) -> tuple[list[Any], int]:
    """Executa uma consulta paginada retornando itens e total.

    Args:
        query: Consulta SQLAlchemy já filtrada e ordenada.
        skip: Quantidade de registros a ignorar (offset); valores negativos
            são corrigidos para zero.
        limit: Quantidade máxima de registros a retornar; ajustado para a
            faixa 1..500 antes de consultar o banco.

    Returns:
        Uma tupla ``(items, total)`` onde ``items`` é a lista de registros da
        página atual e ``total`` é a contagem total sem paginação.

    Raises:
        Erros de banco são propagados pelo SQLAlchemy.
    """
    # A normalização acontece aqui, na camada de serviço, para que a proteção
    # valha mesmo quando ``paginar`` é chamado fora de um endpoint FastAPI.
    skip, limit = _limites_seguros(skip, limit)
    # count() considera os filtros aplicados, mas ignora offset/limit.
    total = query.count()
    # offset/limit recortam a janela de resultados pedida.
    items = query.offset(skip).limit(limit).all()
    return items, total


def montar_pagina(items: list[Any], total: int, skip: int, limit: int) -> Page:
    """Monta o schema de página a partir dos itens e metadados de paginação.

    Args:
        items: Registros da página atual.
        total: Total de registros que atendem aos filtros.
        skip: Offset aplicado.
        limit: Limite aplicado.

    Returns:
        Um schema ``Page`` preenchido com os mesmos ``skip``/``limit``
        efetivamente usados por ``paginar``.

    Raises:
        Erros de validação do schema são propagados.
    """
    # Aplica a mesma normalização de ``paginar``; sem isso, o metadado da
    # resposta poderia informar um skip negativo ou um limit acima do teto,
    # diferente do recorte realmente executado no banco.
    skip, limit = _limites_seguros(skip, limit)
    return Page(items=items, total=total, skip=skip, limit=limit)
