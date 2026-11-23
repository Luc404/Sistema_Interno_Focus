"""Testes das correções de segurança e consistência adicionadas na auditoria.

Cobre validação de configuração em produção, confinement de caminhos de
arquivo, revogação de tokens, status IDLE de chatbot, deriveção de
mensalidades atrasadas e escopo da busca global.
"""

from datetime import datetime, timedelta

import pytest
from pydantic import ValidationError

from app.core.config import Settings


def test_configuracao_de_producao_rejeita_valores_inseguros():
    """Garante que a API não sobe em produção com segredos conhecidos.

    Cenário: instancia ``Settings`` com ambiente de produção usando a chave
    padrão e, em seguida, com uma chave válida mas criação automática de
    tabelas ligada. Esperado: ``ValidationError`` nos dois casos.
    """
    with pytest.raises(ValidationError):
        Settings(
            environment="production",
            secret_key="troque-esta-chave-em-producao",
            auto_create_tables=False,
        )

    with pytest.raises(ValidationError):
        Settings(
            environment="production",
            secret_key="chave-valida-com-mais-de-32-caracteres-123",
            auto_create_tables=True,
        )


def test_upload_rejeita_extensao_perigosa_e_caminho_traversal(client, admin):
    """Impede uploads executáveis e caminhos que escapam do diretório de upload.

    Cenário: envia um arquivo ``.exe`` e tenta cadastrar metadados apontando
    para ``../../etc/passwd``. Esperado: 400 nas duas tentativas.
    """
    perigoso = client.post(
        "/api/arquivos/upload",
        headers=admin["headers"],
        files={"arquivo": ("malware.exe", b"MZ", "application/octet-stream")},
        data={"titulo": "Executável"},
    )
    assert perigoso.status_code == 400, perigoso.text

    traversal = client.post(
        "/api/arquivos/",
        headers=admin["headers"],
        json={
            "titulo": "Arquivo externo",
            "tipo_mime": "text/plain",
            "caminho_arquivo": "../../etc/passwd",
            "tamanho_bytes": 10,
        },
    )
    assert traversal.status_code == 400, traversal.text


def test_desativar_usuario_revoga_tokens_antigos(client, admin):
    """Verifica que desativar/reativar invalida tokens já emitidos.

    Cenário: cria um usuário temporário, faz login, desativa o usuário via
    admin e tenta usar o access token antigo; depois reativa e tenta novamente.
    Esperado: 401 após desativar e também após reativar (a versão do token é
    incrementada nas duas operações).
    """
    email = "revogacao@example.com"
    criado = client.post(
        "/api/usuarios/",
        headers=admin["headers"],
        json={
            "nome_completo": "Usuário Revogação",
            "email": email,
            "senha": "Senha123",
            "perfil": "MEMBRO",
        },
    )
    assert criado.status_code == 201, criado.text
    usuario_id = criado.json()["id"]

    login = client.post(
        "/api/auth/login", json={"email": email, "senha": "Senha123"}
    )
    assert login.status_code == 200
    tokens = login.json()
    headers_antigos = {"Authorization": f"Bearer {tokens['access_token']}"}

    # Usuário ativo: token funciona.
    assert client.get("/api/auth/me", headers=headers_antigos).status_code == 200

    desativado = client.post(
        f"/api/usuarios/{usuario_id}/desativar", headers=admin["headers"]
    )
    assert desativado.status_code == 200
    assert client.get("/api/auth/me", headers=headers_antigos).status_code == 401

    # Refresh antigo também não pode gerar novos tokens.
    refresh = client.post(
        "/api/auth/refresh", json={"refresh_token": tokens["refresh_token"]}
    )
    assert refresh.status_code == 401

    reativado = client.post(
        f"/api/usuarios/{usuario_id}/ativar", headers=admin["headers"]
    )
    assert reativado.status_code == 200
    # Mesmo com a conta ativa novamente, o token antigo continua revogado.
    assert client.get("/api/auth/me", headers=headers_antigos).status_code == 401


def test_chatbot_idle_aceita_mensagens(client, admin, membro):
    """Confirma que IDLE é um estado disponível, não sinônimo de OFFLINE.

    Cenário: admin cria chatbot com status IDLE e membro envia uma mensagem.
    Esperado: criação em 201 e resposta do assistente em 200.
    """
    criado = client.post(
        "/api/chatbots/",
        headers=admin["headers"],
        json={
            "nome": "Bot IDLE",
            "descricao": "Aguardando perguntas",
            "status": "IDLE",
        },
    )
    assert criado.status_code == 201, criado.text
    chatbot_id = criado.json()["id"]

    mensagem = client.post(
        f"/api/chatbots/{chatbot_id}/mensagens",
        headers=membro["headers"],
        json={"conteudo": "Você está disponível?"},
    )
    assert mensagem.status_code == 200, mensagem.text
    assert mensagem.json()["mensagem_usuario"]["conteudo"] == "Você está disponível?"

    removido = client.delete(
        f"/api/chatbots/{chatbot_id}", headers=admin["headers"]
    )
    assert removido.status_code == 200


def test_mensalidade_vencida_e_derivada_atrasada(client, admin):
    """Valida que o status ATRASADO é calculado a partir do vencimento.

    Cenário: admin cadastra mensalidade com vencimento passado e status
    inicial PENDENTE. Esperado: resposta já traz ATRASADO; a limpeza remove
    o registro para não afetar o resumo financeiro dos outros testes.
    """
    vencimento = (datetime.now() - timedelta(days=5)).isoformat()
    criada = client.post(
        "/api/mensalidades/",
        headers=admin["headers"],
        json={
            "nome_cliente": "Cliente Atrasado Auditoria",
            "valor": 99.9,
            "data_vencimento": vencimento,
        },
    )
    assert criada.status_code == 201, criada.text
    mensalidade = criada.json()
    assert mensalidade["status_pagamento"] == "ATRASADO"

    removida = client.delete(
        f"/api/mensalidades/{mensalidade['id']}", headers=admin["headers"]
    )
    assert removida.status_code == 200


def test_busca_global_inclui_notificacoes_do_proprio_usuario(client, admin, membro):
    """Garante que a busca global cobre notificações sem vazar dados de outros.

    Cenário: admin cria uma notificação para o membro com termo exclusivo e o
    membro pesquisa esse termo. Esperado: resultado do tipo ``notificacao``.
    """
    termo = "AuditoriaSegurancaFocus"
    criada = client.post(
        "/api/notificacoes/",
        headers=admin["headers"],
        json={
            "usuario_id": membro["id"],
            "titulo": termo,
            "mensagem": "Notificação criada para validar a busca global.",
            "tipo": "INFO",
        },
    )
    assert criada.status_code == 201, criada.text

    busca = client.get(
        f"/api/busca/?q={termo}", headers=membro["headers"]
    )
    assert busca.status_code == 200, busca.text
    corpo = busca.json()
    assert corpo["total"] == len(corpo["resultados"])
    assert any(item["tipo"] == "notificacao" for item in corpo["resultados"])

    # A remoção de notificações é restrita ao destinatário, mesmo para ADMIN.
    removida = client.delete(
        f"/api/notificacoes/{criada.json()['id']}", headers=membro["headers"]
    )
    assert removida.status_code == 200
