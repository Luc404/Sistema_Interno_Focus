"""Base compartilhada para os schemas de atualização parcial (PATCH).

Este módulo define a classe :class:`PartialUpdate`, usada como classe-mãe
por todos os schemas ``*Update`` do sistema. Ela centraliza duas regras
comuns a qualquer edição parcial:

1. Strings vazias (ou apenas com espaços) são convertidas em ``None``,
   permitindo que o cliente "limpe" um campo opcional enviando ``""``.
2. Ao menos um campo precisa ser informado na requisição; caso contrário
   a validação falha com erro, evitando atualizações vazias.

Campo "limpável" x campo apenas opcional
----------------------------------------
Nem todo campo opcional do Pydantic pode ser gravado como NULL no banco.
Por exemplo, ``status`` e ``tipo`` são opcionais no payload de PATCH apenas
porque não precisam ser reenviados, mas as colunas são ``NOT NULL``. Para
evitar que ``{"status": null}` gere um erro de integridade no banco, cada
schema declara em ``campos_limpaveis`` somente os campos que realmente
aceitam NULL. O validador abaixo usa essa lista para aceitar um ``None``
explícito como uma edição válida e, ao mesmo tempo, continuar rejeitando
payloads vazios ou a limpeza de campos obrigatórios.
"""

from typing import ClassVar

from pydantic import BaseModel, field_validator, model_validator


class PartialUpdate(BaseModel):
    """Classe-base para atualizações parciais de recursos.

    O objetivo é permitir que os schemas de ``Update`` tenham todos os
    campos opcionais (com ``default=None``) sem que isso torne possível
    enviar um corpo vazio. As subclasses herdam automaticamente:

    - a conversão de string vazia em ``None``;
    - a exigência de ao menos um campo preenchido.

    Por que todos os campos viram opcionais? Em uma atualização parcial
    (PATCH) o cliente envia somente o que deseja alterar. Se os campos
    continuassem obrigatórios, seria necessário reenviar todo o recurso.
    Tornando-os ``Optional`` com valor padrão ``None``, o Pydantic passa a
    distinguir "campo não enviado" de "campo enviado com valor", e a lógica
    de persistência pode aplicar apenas os campos realmente presentes.
    """

    # Conjunto de nomes de campos que podem ser explicitamente "limpos"
    # (definidos como ``None``) sem que isso conte como ausência de dados.
    # É uma ClassVar porque pertence à classe, não a cada instância, e não
    # deve fazer parte do schema de entrada/saída. O padrão vazio preserva a
    # regra antiga: nenhum campo é limpável até a subclasse optar por isso.
    # Cada schema ``*Update`` declara aqui só as colunas nullable do modelo,
    # por exemplo: ``campos_limpaveis = frozenset({"descricao"})``.
    campos_limpaveis: ClassVar[frozenset[str]] = frozenset()

    @field_validator("*", mode="before")
    @classmethod
    def vazio_para_none(cls, value):
        """Converte strings vazias ou só com espaços em ``None``.

        O validador roda no modo ``before`` (antes da coerção de tipos de
        cada campo) e para todos os campos (``"*"``). Assim, enviar
        ``""`` equivale a enviar ``null``, o que facilita limpar campos
        opcionais em uma atualização parcial.
        """
        # Se o valor recebido é texto e, removendo os espaços, fica vazio,
        # tratamos como "sem valor".
        if isinstance(value, str) and value.strip() == "":
            return None
        return value

    @model_validator(mode="after")
    def ao_menos_um_campo(self):
        """Garante que ao menos uma edição útil foi enviada.

        Roda após a validação dos campos e usa ``model_fields_set`` (somente
        os nomes que vieram no JSON) em vez de ``model_dump()`` (que traz
        também os defaults). São considerados válidos:

        - um campo enviado com valor diferente de ``None`` — inclusive um
          campo limpável preenchido, que nada mais é que uma edição normal;
        - um campo declarado em ``campos_limpaveis`` enviado como ``None`` —
          seja literalmente ``null``, seja ``""`` após a conversão feita por
          ``vazio_para_none``.

        Campos opcionais que não estão em ``campos_limpaveis`` (por exemplo
        ``status``) continuam sem poder ser limpos: enviá-los como ``None``
        não conta como edição e o payload é rejeitado por aqui, antes de
        chegar ao banco e violar um ``NOT NULL``.
        """
        campos_enviados = self.model_fields_set

        # Primeiro caso: algum campo foi preenchido com um valor efetivo.
        # Lemos o atributo validado para não confundir "não enviado" com
        # "enviado com valor".
        if any(getattr(self, campo) is not None for campo in campos_enviados):
            return self

        # Segundo caso: ao menos um campo limpável foi enviado vazio. A
        # interseção garante que o campo veio na requisição e que o valor
        # final é None; campos não limpáveis não são aceitos aqui.
        if any(
            campo in self.campos_limpaveis and getattr(self, campo) is None
            for campo in campos_enviados
        ):
            return self

        # Nenhum campo útil foi enviado: rejeita o payload vazio (ou um
        # payload que só tenta anular campos obrigatórios).
        raise ValueError("Envie ao menos um campo para editar")
