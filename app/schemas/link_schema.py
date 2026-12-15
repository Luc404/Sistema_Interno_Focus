from datetime import datetime
import ipaddress
import re
from typing import Optional

from pydantic import BaseModel, Field, HttpUrl, field_validator

from app.schemas.partial import PartialUpdate

_TLD_RE = re.compile(r"^[a-zA-Z]{2,}$")


def _validar_url_com_dominio(valor: HttpUrl | None) -> HttpUrl | None:
    if valor is None:
        return None
    host = (valor.host or "").strip().lower()
    if not host:
        raise ValueError("Informe uma URL válida (ex.: https://exemplo.com)")
    if host == "localhost":
        return valor
    try:
        ipaddress.ip_address(host)
        return valor
    except ValueError:
        pass
    partes = host.split(".")
    if len(partes) < 2 or any(not p for p in partes) or not _TLD_RE.match(partes[-1]):
        raise ValueError("Informe uma URL válida com domínio (ex.: https://exemplo.com)")
    return valor


class LinkCreate(BaseModel):
    titulo: str = Field(min_length=2, max_length=160)
    url: HttpUrl
    descricao: Optional[str] = Field(default=None, max_length=255)
    categoria: Optional[str] = Field(default=None, max_length=100)

    @field_validator("url")
    @classmethod
    def validar_url(cls, valor: HttpUrl) -> HttpUrl:
        return _validar_url_com_dominio(valor)  # type: ignore[return-value]


class LinkResponse(BaseModel):
    id: int
    titulo: str
    url: HttpUrl
    descricao: Optional[str] = None
    categoria: Optional[str] = None
    data_criacao: datetime
    usuario_id: int

    class Config:
        from_attributes = True


class LinkUpdate(PartialUpdate):
    titulo: Optional[str] = Field(default=None, min_length=2, max_length=160)
    url: Optional[HttpUrl] = None
    descricao: Optional[str] = Field(default=None, max_length=255)
    categoria: Optional[str] = Field(default=None, max_length=100)

    @field_validator("url")
    @classmethod
    def validar_url(cls, valor: Optional[HttpUrl]) -> Optional[HttpUrl]:
        return _validar_url_com_dominio(valor)
