"""Schemas Pydantic relacionados a arquivos do sistema.

Define os modelos de entrada (criação), saída (resposta) e atualização
parcial de arquivos, incluindo metadados como tipo MIME, caminho de
armazenamento, tamanho e vínculos com categoria, pasta e usuário.
"""

from datetime import datetime
from typing import Optional

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.partial import PartialUpdate


class ArquivoCreate(BaseModel):
    """Payload de entrada para cadastro de um novo arquivo."""

    # Título exibido do arquivo. Obrigatório, entre 1 e 100 caracteres.
    titulo: str = Field(min_length=1, max_length=100)
    # Nome/descrição textual da categoria; opcional.
    categoria: Optional[str] = Field(default=None, max_length=100)
    # Referência à categoria persistida (chave estrangeira); opcional.
    categoria_id: Optional[int] = None
    # Referência à pasta onde o arquivo está organizado; opcional.
    pasta_id: Optional[int] = None
    # Tipo MIME do arquivo (ex.: "application/pdf"); obrigatório.
    tipo_mime: str = Field(max_length=100)
    # Caminho/local de armazenamento do arquivo; obrigatório.
    caminho_arquivo: str = Field(max_length=500)
    # Tamanho em bytes; não pode ser negativo (ge=0).
    tamanho_bytes: int = Field(ge=0)
    # Usuário responsável pelo upload; opcional na entrada.
    usuario_id: Optional[int] = None


class ArquivoResponse(BaseModel):
    """Modelo de saída com os dados completos de um arquivo."""

    # Identificador gerado pelo banco.
    id: int
    titulo: str
    caminho_arquivo: str
    tipo_mime: str
    # Campos opcionais podem vir nulos.
    categoria: Optional[str] = None
    categoria_id: Optional[int] = None
    pasta_id: Optional[int] = None
    tamanho_bytes: int
    # Data/hora em que o upload foi realizado.
    data_upload: datetime
    # Usuário que fez o upload (obrigatório na resposta).
    usuario_id: int

    # MIGRAÇÃO PYDANTIC V2: ``class Config`` foi trocado por ``model_config``.
    # ``from_attributes=True`` continua permitindo ler os atributos do ORM via
    # ``getattr`` (por exemplo, em respostas montadas direto do SQLAlchemy),
    # agora sem avisos de depreciação.
    model_config = ConfigDict(from_attributes=True)


class ArquivoUpdate(PartialUpdate):
    """Payload de atualização parcial de um arquivo.

    Todos os campos são opcionais para que apenas o que foi enviado seja
    alterado; a validação de "ao menos um campo" vem de ``PartialUpdate``.
    """

    # Somente estas colunas aceitam NULL no modelo Arquivo; ``titulo`` é
    # obrigatório e, por isso, não pode ser "limpo" com None.
    campos_limpaveis = frozenset({"categoria", "categoria_id", "pasta_id"})

    titulo: Optional[str] = Field(default=None, min_length=1, max_length=100)
    categoria: Optional[str] = Field(default=None, max_length=100)
    categoria_id: Optional[int] = None
    pasta_id: Optional[int] = None
