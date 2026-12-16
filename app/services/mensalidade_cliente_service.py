"""Serviço de mensalidades de clientes.

Responsável pelo CRUD de mensalidades, pela listagem filtrada por período e
status, pelo registro de pagamento (com regra de não pagar duas vezes) e pela
consolidação do resumo financeiro (contagens e valores pendentes/recebidos).

O status de uma mensalidade não paga é DERIVADO da data de vencimento: se o
vencimento passou, o status é ``ATRASADO``; se ainda não passou, ``PENDENTE``.
``PAGO`` é terminal e prevalece sobre a data. A normalização acontece na
gravação e também antes das consultas, para corrigir registros antigos ou
inseridos diretamente no banco sem passar pelo serviço.
"""

from datetime import datetime, timezone
from decimal import Decimal

from fastapi import HTTPException, status
from sqlalchemy import func, update
from sqlalchemy.orm import Session

from app.model.agenda import MensalidadeCliente
from app.schemas.mensalidade_cliente_schema import (
    MensalidadeClienteCreate,
    MensalidadePagarRequest,
    MensalidadeResumo,
)
from app.services.common_service import montar_pagina, paginar


def _para_utc_sem_fuso(data: datetime) -> datetime:
    """Normaliza ``datetime`` aware/naive para UTC sem fuso antes de comparar.

    O banco de produção usa ``timestamptz``, enquanto os testes com SQLite e
    alguns clientes enviam datas sem fuso. Comparar diretamente os dois tipos
    levantaria ``TypeError`` em Python; por isso definimos a convenção de que
    uma data sem fuso já representa UTC e convertemos as demais para UTC.

    Args:
        data: Data/hora a ser normalizada.

    Returns:
        A mesma data/hora em UTC, sem objeto ``tzinfo``.
    """
    if data.tzinfo is None or data.utcoffset() is None:
        return data
    return data.astimezone(timezone.utc).replace(tzinfo=None)


def _status_derivado(data_vencimento: datetime, status_pagamento: str) -> str:
    """Calcula o status coerente a partir do vencimento e do status atual.

    Args:
        data_vencimento: Data limite de pagamento da mensalidade.
        status_pagamento: Valor armazenado/enviado (PENDENTE, PAGO ou ATRASADO).

    Returns:
        ``PAGO`` para mensalidades pagas. Para as demais, ``ATRASADO`` quando
        o vencimento é anterior a agora (UTC) e ``PENDENTE`` caso contrário.
    """
    # Pagamento é fato consumado: nunca volta para PENDENTE/ATRASADO por data.
    if status_pagamento == "PAGO":
        return "PAGO"
    # Tanto PENDENTE quanto ATRASADO são recalculados pela data de vencimento.
    if _para_utc_sem_fuso(data_vencimento) < _para_utc_sem_fuso(datetime.now(timezone.utc)):
        return "ATRASADO"
    return "PENDENTE"


def _sincronizar_status_por_vencimento(db: Session) -> None:
    """Atualiza em lote o status das mensalidades cujo prazo já expirou.

    Chamada antes das leituras para que o status exposto pela API (e usado
    pelo resumo/dashboard) esteja sempre consistente, mesmo para registros
    criados antes desta regra. São duas únicas instruções UPDATE — uma para
    marcar vencidos como ATRASADO e outra para devolver ao estado PENDENTE os
    registros que tinham ATRASADO mas cujo vencimento foi alterado para o
    futuro —, evitando carregar registros um a um (N+1).

    Args:
        db: Sessão do SQLAlchemy.

    Returns:
        ``None``.

    Raises:
        Erros de banco são propagados.
    """
    # Mesma convenção de UTC sem fuso usada nas comparações em Python.
    agora = _para_utc_sem_fuso(datetime.now(timezone.utc))
    db.execute(
        update(MensalidadeCliente)
        .where(
            MensalidadeCliente.status_pagamento == "PENDENTE",
            MensalidadeCliente.data_vencimento < agora,
        )
        .values(status_pagamento="ATRASADO")
        .execution_options(synchronize_session="fetch")
    )
    db.execute(
        update(MensalidadeCliente)
        .where(
            MensalidadeCliente.status_pagamento == "ATRASADO",
            MensalidadeCliente.data_vencimento >= agora,
        )
        .values(status_pagamento="PENDENTE")
        .execution_options(synchronize_session="fetch")
    )
    # Persistimos a normalização para que outras consultas (inclusive o
    # dashboard, fora deste serviço) vejam o mesmo status sem recalculá-lo.
    db.commit()


def obter_mensalidade_por_id(db: Session, mensalidade_id: int) -> MensalidadeCliente | None:
    """Busca uma mensalidade pelo ID.

    Args:
        db: Sessão do SQLAlchemy.
        mensalidade_id: Identificador primário da mensalidade.

    Returns:
        A mensalidade encontrada ou ``None``.

    Raises:
        Nenhuma exceção de negócio; erros de banco são propagados.
    """
    # Antes de devolver o registro, aplica a regra derivada de atraso para
    # não entregar um status antigo (por exemplo, PENDENTE com vencimento
    # já passado).
    _sincronizar_status_por_vencimento(db)
    return db.get(MensalidadeCliente, mensalidade_id)


def listar_mensalidades(
    db: Session,
    skip: int = 0,
    limit: int = 100,
    busca: str | None = None,
    status_pagamento: str | None = None,
    vencimento_inicio: datetime | None = None,
    vencimento_fim: datetime | None = None,
):
    """Lista mensalidades com filtros de cliente, status e período de vencimento.

    Args:
        db: Sessão do SQLAlchemy.
        skip: Offset da paginação.
        limit: Máximo de mensalidades retornadas.
        busca: Texto parcial pesquisado no nome do cliente.
        status_pagamento: Status exato do pagamento.
        vencimento_inicio: Limite inferior (inclusivo) de vencimento.
        vencimento_fim: Limite superior (inclusivo) de vencimento.

    Returns:
        Um objeto ``Page`` com as mensalidades e o total filtrado.

    Raises:
        Nenhuma exceção de negócio; erros de banco são propagados.
    """
    # Sincroniza o status derivado antes de filtrar: sem isso, uma mensalidade
    # vencida poderia continuar aparecendo como PENDENTE e não entrar no
    # filtro de ATRASADO.
    _sincronizar_status_por_vencimento(db)
    query = db.query(MensalidadeCliente)
    if busca:
        # Pesquisa parcial e case-insensitive pelo nome do cliente.
        query = query.filter(MensalidadeCliente.nome_cliente.ilike(f"%{busca}%"))
    if status_pagamento:
        query = query.filter(MensalidadeCliente.status_pagamento == status_pagamento)
    if vencimento_inicio:
        query = query.filter(MensalidadeCliente.data_vencimento >= vencimento_inicio)
    if vencimento_fim:
        query = query.filter(MensalidadeCliente.data_vencimento <= vencimento_fim)

    # Ordena pela data de vencimento (mais próximas primeiro).
    query = query.order_by(MensalidadeCliente.data_vencimento)
    items, total = paginar(query, skip, limit)
    return montar_pagina(items, total, skip, limit)


def criar_mensalidade(
    db: Session,
    mensalidade: MensalidadeClienteCreate,
) -> MensalidadeCliente:
    """Cria uma nova mensalidade de cliente.

    Args:
        db: Sessão do SQLAlchemy.
        mensalidade: Dados de criação da mensalidade.

    Returns:
        A mensalidade persistida e recarregada do banco.

    Raises:
        Erros de banco são propagados.
    """
    # O status enviado pelo cliente é uma sugestão: o valor final é derivado
    # do vencimento. Assim, criar com vencimento passado já grava ATRASADO e
    # criar com vencimento futuro corrige um eventual "ATRASADO" enviado.
    status_final = _status_derivado(
        mensalidade.data_vencimento, mensalidade.status_pagamento
    )
    db_mensalidade = MensalidadeCliente(
        nome_cliente=mensalidade.nome_cliente,
        valor=mensalidade.valor,
        data_vencimento=mensalidade.data_vencimento,
        status_pagamento=status_final,
        observacao=mensalidade.observacao,
    )
    # Se o cliente marcar a mensalidade como PAGO na criação, precisamos
    # preencher a data do pagamento para manter status e data coerentes.
    if status_final == "PAGO":
        db_mensalidade.data_pagamento = _para_utc_sem_fuso(datetime.now(timezone.utc))
    db.add(db_mensalidade)
    db.commit()
    db.refresh(db_mensalidade)
    return db_mensalidade


def atualizar_mensalidade(
    db: Session,
    db_mensalidade: MensalidadeCliente,
    dados: dict,
) -> MensalidadeCliente:
    """Atualiza parcialmente uma mensalidade.

    Args:
        db: Sessão do SQLAlchemy.
        db_mensalidade: Mensalidade já carregada que será modificada.
        dados: Campos a alterar.

    Returns:
        A mensalidade atualizada e recarregada do banco.

    Raises:
        HTTPException: 400 quando o novo vencimento ficaria depois de uma
            data de pagamento já registrada (datas incoerentes).
        Erros de banco são propagados.
    """
    # Aplica dinamicamente os campos recebidos no objeto ORM.
    for campo, valor in dados.items():
        setattr(db_mensalidade, campo, valor)

    # Coerência das datas: se já existe pagamento, o vencimento não pode ser
    # movido para depois dele — isso transformaria um pagamento válido em
    # "anterior ao vencimento" sem que o cliente percebesse.
    if db_mensalidade.data_pagamento is not None:
        vencimento = _para_utc_sem_fuso(db_mensalidade.data_vencimento)
        pagamento = _para_utc_sem_fuso(db_mensalidade.data_pagamento)
        if vencimento > pagamento:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="A data de vencimento não pode ser posterior à data de pagamento",
            )

    # Recalcula o status com os valores finais (inclusive quando o cliente
    # enviou apenas a data de vencimento).
    status_final = _status_derivado(
        db_mensalidade.data_vencimento, db_mensalidade.status_pagamento
    )
    db_mensalidade.status_pagamento = status_final
    # Status PAGO exige data de pagamento; status não pago não pode manter
    # uma data de pagamento órfã.
    if status_final == "PAGO" and db_mensalidade.data_pagamento is None:
        db_mensalidade.data_pagamento = _para_utc_sem_fuso(datetime.now(timezone.utc))
    elif status_final != "PAGO" and db_mensalidade.data_pagamento is not None:
        db_mensalidade.data_pagamento = None

    db.commit()
    db.refresh(db_mensalidade)
    return db_mensalidade


def pagar_mensalidade(
    db: Session,
    db_mensalidade: MensalidadeCliente,
    dados: MensalidadePagarRequest,
) -> MensalidadeCliente:
    """Registra o pagamento de uma mensalidade ainda não paga.

    Args:
        db: Sessão do SQLAlchemy.
        db_mensalidade: Mensalidade a ser marcada como paga.
        dados: Dados do pagamento (data opcional e observação opcional).

    Returns:
        A mensalidade atualizada e recarregada do banco.

    Raises:
        HTTPException: 409 quando a mensalidade já está com status ``PAGO``.
    """
    # Impede pagamento duplicado da mesma mensalidade.
    if db_mensalidade.status_pagamento == "PAGO":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Esta mensalidade já foi paga",
        )
    db_mensalidade.status_pagamento = "PAGO"
    # Usa a data informada ou a data/hora atual em UTC como fallback.
    # DECISÃO DE COMPATIBILIDADE: pagamento antecipado (data anterior ao
    # vencimento) é permitido de propósito — é uma situação comum e já
    # aceita pela API/testes existentes. Por isso a regra "pagamento não
    # anterior ao vencimento" só é aplicada quando o vencimento é alterado
    # em ``atualizar_mensalidade``, nunca aqui.
    db_mensalidade.data_pagamento = _para_utc_sem_fuso(
        dados.data_pagamento or datetime.now(timezone.utc)
    )
    # A observação só é sobrescrita quando explicitamente enviada.
    if dados.observacao is not None:
        db_mensalidade.observacao = dados.observacao
    db.commit()
    db.refresh(db_mensalidade)
    return db_mensalidade


def deletar_mensalidade(db: Session, db_mensalidade: MensalidadeCliente) -> None:
    """Remove uma mensalidade do banco.

    Args:
        db: Sessão do SQLAlchemy.
        db_mensalidade: Mensalidade a ser removida.

    Returns:
        ``None``.

    Raises:
        Erros de banco são propagados.
    """
    db.delete(db_mensalidade)
    db.commit()


def resumo(db: Session) -> MensalidadeResumo:
    """Consolida contagens e valores financeiros das mensalidades.

    Args:
        db: Sessão do SQLAlchemy.

    Returns:
        Um ``MensalidadeResumo`` com totais por status e somatórios de valores
        pendentes e recebidos.

    Raises:
        Nenhuma exceção de negócio; erros de banco são propagados.
    """
    # Contagens e somas abaixo usam o status gravado; normalizá-lo antes
    # garante que "atrasadas" e "pendentes" reflitam o vencimento real.
    _sincronizar_status_por_vencimento(db)
    # Total geral de mensalidades.
    total = db.query(func.count(MensalidadeCliente.id)).scalar() or 0
    # Contagens por status de pagamento.
    pendentes = (
        db.query(func.count(MensalidadeCliente.id))
        .filter(MensalidadeCliente.status_pagamento == "PENDENTE")
        .scalar()
        or 0
    )
    pagas = (
        db.query(func.count(MensalidadeCliente.id))
        .filter(MensalidadeCliente.status_pagamento == "PAGO")
        .scalar()
        or 0
    )
    atrasadas = (
        db.query(func.count(MensalidadeCliente.id))
        .filter(MensalidadeCliente.status_pagamento == "ATRASADO")
        .scalar()
        or 0
    )
    # Soma dos valores em aberto (pendentes + atrasados). coalesce evita NULL.
    valor_pendente = (
        db.query(func.coalesce(func.sum(MensalidadeCliente.valor), 0))
        .filter(MensalidadeCliente.status_pagamento.in_(["PENDENTE", "ATRASADO"]))
        .scalar()
        or Decimal("0")
    )
    # Soma dos valores efetivamente pagos.
    valor_recebido = (
        db.query(func.coalesce(func.sum(MensalidadeCliente.valor), 0))
        .filter(MensalidadeCliente.status_pagamento == "PAGO")
        .scalar()
        or Decimal("0")
    )
    return MensalidadeResumo(
        total=total,
        pendentes=pendentes,
        pagas=pagas,
        atrasadas=atrasadas,
        # Decimal -> float para o schema de resposta.
        valor_total_pendente=float(valor_pendente),
        valor_total_recebido=float(valor_recebido),
    )
