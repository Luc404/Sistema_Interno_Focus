from datetime import datetime, timedelta, timezone

import pytest
from pydantic import ValidationError

from app.schemas.auth_schema import AlterarSenhaRequest
from app.schemas.partial import PartialUpdate


class _EdicaoTeste(PartialUpdate):
    campos_limpaveis = frozenset({"descricao"})
    titulo: str | None = None
    status: str | None = None
    descricao: str | None = None


def test_partial_update_rejeita_nulo_em_campo_nao_limpavel():
    with pytest.raises(ValidationError):
        _EdicaoTeste(titulo="Título", status=None)

    valido = _EdicaoTeste(titulo="Título", descricao=None)
    assert valido.titulo == "Título"
    assert valido.descricao is None


def test_nova_senha_exige_letras_e_numeros():
    with pytest.raises(ValidationError):
        AlterarSenhaRequest(senha_atual="Senha123", nova_senha="senhaapenasletras")

    valido = AlterarSenhaRequest(senha_atual="Senha123", nova_senha="Senha456")
    assert valido.nova_senha == "Senha456"


def test_historico_do_chatbot_nao_vaza_para_outro_usuario(client, admin, membro):
    bot = client.post(
        "/api/chatbots/",
        headers=admin["headers"],
        json={
            "nome": "Bot privacidade",
            "descricao": "Teste de isolamento",
            "versao": "v1.0",
            "status": "ACTIVE",
            "modelo": "gpt-4o",
        },
    )
    assert bot.status_code == 201, bot.text
    chatbot_id = bot.json()["id"]

    secreto = client.post(
        f"/api/chatbots/{chatbot_id}/mensagens",
        headers=admin["headers"],
        json={"conteudo": "Mensagem secreta do administrador"},
    )
    assert secreto.status_code == 200, secreto.text

    própria = client.post(
        f"/api/chatbots/{chatbot_id}/mensagens",
        headers=membro["headers"],
        json={"conteudo": "Mensagem do membro"},
    )
    assert própria.status_code == 200, própria.text
    assert própria.json()["mensagem_usuario"]["usuario_nome"] == "Membro Teste"

    visao_admin = client.get(
        f"/api/chatbots/{chatbot_id}/mensagens", headers=admin["headers"]
    )
    assert visao_admin.status_code == 200
    assert any(
        item["conteudo"] == "Mensagem secreta do administrador"
        for item in visao_admin.json()["items"]
    )

    visao_membro = client.get(
        f"/api/chatbots/{chatbot_id}/mensagens", headers=membro["headers"]
    )
    assert visao_membro.status_code == 200
    itens = visao_membro.json()["items"]
    assert itens
    assert all(item["usuario_id"] == membro["id"] for item in itens)
    assert all(item["conteudo"] != "Mensagem secreta do administrador" for item in itens)

    client.delete(f"/api/chatbots/{chatbot_id}", headers=admin["headers"])


def test_patch_de_usuario_nao_altera_ativo_e_admin_nao_se_desativa(client, admin):
    criado = client.post(
        "/api/usuarios/",
        headers=admin["headers"],
        json={
            "nome_completo": "Usuário Temporário",
            "email": "correcoes-temporario@example.com",
            "senha": "Senha123",
            "perfil": "MEMBRO",
        },
    )
    assert criado.status_code == 201, criado.text
    usuario_id = criado.json()["id"]

    patch = client.patch(
        f"/api/usuarios/{usuario_id}",
        headers=admin["headers"],
        json={"ativo": False},
    )
    assert patch.status_code == 422, patch.text

    desativar = client.post(
        f"/api/usuarios/{usuario_id}/desativar", headers=admin["headers"]
    )
    assert desativar.status_code == 200, desativar.text

    reativar = client.post(
        f"/api/usuarios/{usuario_id}/ativar", headers=admin["headers"]
    )
    assert reativar.status_code == 200, reativar.text

    próprio = client.post(
        f"/api/usuarios/{admin['id']}/desativar", headers=admin["headers"]
    )
    assert próprio.status_code == 400, próprio.text

    client.delete(f"/api/usuarios/{usuario_id}", headers=admin["headers"])


def test_reuniao_aceita_inicio_sem_fuso_e_fim_com_fuso(client, admin):
    inicio = datetime.now(timezone.utc) + timedelta(days=30)
    fim = inicio + timedelta(hours=1)
    criada = client.post(
        "/api/reunioes/",
        headers=admin["headers"],
        json={
            "titulo": "Reunião com fusos mistos",
            "descricao": "Valida normalização UTC",
            "data_hora_inicio": inicio.replace(tzinfo=None).isoformat(),
            "data_hora_fim": fim.isoformat(),
            "participantes_ids": [],
        },
    )
    assert criada.status_code == 201, criada.text
    datetime.fromisoformat(criada.json()["data_hora_inicio"])

    client.delete(f"/api/reunioes/{criada.json()['id']}", headers=admin["headers"])
