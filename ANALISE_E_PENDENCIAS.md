# Análise e pendências — Sistema Focus

Data: 2026-12-09

Estado atual: **código, banco e ambiente local configurados e validados**. Administrador definido, senha do admin trocada novamente ao final, logins e endpoints usados pela interface respondendo `200`. Backend e frontend ficaram rodando localmente. Não há pendência local; produção só precisa de ajuste se for publicar.

---

# 1. Estado confirmado

## 1.1 Código

Correções auditadas já commitadas:

- `bdb96bf` — erros de lógica no backend e no frontend.
- `1c10ecd` — contadores de notificações e estatísticas da biblioteca passaram a vir do backend.
- `275bc2a`, `f650fb2`, `f3f324c` — documentação do diagnóstico, da correção do comando `psql` e da recuperação do banco legado.
- `eada6d2` — documento atualizado com o estado real do ambiente e das contas.
- `24ae2c0` — `senha_hash` ampliado para `VARCHAR(255)`; admin e senhas finalizados.
- `9721faf` — colunas ausentes do banco legado; dashboard e setores voltaram a responder.
- Commit deste documento — consolidação final do estado e das validações.

Validações executadas nesta data:

| Verificação | Resultado |
| --- | --- |
| `python -m pytest -q` | **40 passed, 2 warnings** (avisos de dependências, não do projeto) |
| `npm --prefix client run build` | OK |
| `npm --prefix client run lint` | OK |
| `git diff --check` | limpo |
| Colunas de `Base.metadata` presentes no banco | nenhuma ausente |
| `GET /health` via `TestClient` e HTTP real | `200 {"status":"ok","ambiente":"development","versao":"1.0.0","banco":"ok"}` |
| `GET /api/dashboard/resumo` com JWT real | `200` |
| `GET /api/setores/?limit=6&status=ATIVO` com JWT real | `200` |
| `GET /api/notificacoes/contador` (sino) | `200 {"nao_lidas":0}` |
| `GET /api/arquivos/estatisticas` (biblioteca) | `200`, total/tamanho/categorias/pastas |
| Frontend Vite em `http://127.0.0.1:5173` | `200` |

Os 2 warnings são de `anyio`/`starlette` com versões novas de pytest/httpx; não indicam falha da aplicação.

## 1.2 Ambiente local

Confirmado:

- `.env` existe, está preenchido e é **ignorado** pelo Git (`.gitignore:14`).
- `DATABASE_URL` aponta para `postgresql://postgres:***@localhost:5432/sistema_focus_db` com senha real.
- `SECRET_KEY` não é mais placeholder; tem 64 caracteres.
- `AUTO_CREATE_TABLES=false`.
- Role `postgres` teve a senha redefinida com sucesso (`ALTER ROLE`).
- PostgreSQL local responde `SELECT 1 = 1`.
- Banco tem **16 tabelas**.
- `usuarios.token_version` existe.
- `alembic_version` contém apenas a revisão atual: `['d8f4a1c6b2e9']`. Isso é correto: a tabela guarda o head, não o histórico completo.
- `usuarios.senha_hash` foi ampliado para `VARCHAR(255)`, comportando hashes bcrypt de 60 caracteres.
- Todas as colunas declaradas em `Base.metadata` existem nas 16 tabelas do banco.
- `setores.status` foi adicionado com `ATIVO` para as linhas antigas.
- `app/main.py:127-150` responde `/health` com `"banco": "ok"`.

Comandos de conferência sem expor segredos:

```bash
python - <<'PY'
from pathlib import Path
from sqlalchemy import inspect, text
from app.database import Base, engine
import app.model

dados = {
    linha.split('=', 1)[0]: linha.split('=', 1)[1]
    for linha in Path('.env').read_text(encoding='utf-8').splitlines()
    if '=' in linha and not linha.startswith('#')
}
print('DATABASE_URL senha preenchida:', 'postgres:@' not in dados.get('DATABASE_URL', ''))
print('SECRET_KEY placeholder:', dados.get('SECRET_KEY') == 'troque-esta-chave-em-producao')
print('SECRET_KEY tamanho:', len(dados.get('SECRET_KEY', '')))

with engine.connect() as conn:
    inspetor = inspect(conn)
    print('SELECT 1:', conn.execute(text('select 1')).scalar())
    print('tabelas:', len(inspetor.get_table_names()))
    print('token_version:', 'token_version' in [c['name'] for c in inspetor.get_columns('usuarios')])
    print('alembic:', [r[0] for r in conn.execute(text('select version_num from alembic_version'))])

    faltando = []
    for nome, tabela in sorted(Base.metadata.tables.items()):
        colunas_db = {c['name'] for c in inspetor.get_columns(nome)}
        ausentes = [c.name for c in tabela.columns if c.name not in colunas_db]
        if ausentes:
            faltando.append(f'{nome}: {", ".join(ausentes)}')
    print('colunas faltantes:', faltando or 'nenhuma')
PY
```

Saída esperada: senha preenchida `True`, placeholder `False`, tamanho `64`, `SELECT 1: 1`, `tabelas: 16`, `token_version: True`, `alembic: ['d8f4a1c6b2e9']`, `colunas faltantes: nenhuma`.

---

# 2. O que falta fazer

## 2.1 Administrador e senhas — resolvido

- `lucas@example.com` foi promovido a `ADMIN`.
- `lucas2@example.com` permanece como `MEMBRO`.
- As duas senhas foram redefinidas e entregues ao usuário fora deste documento. Por segurança, **não são registradas aqui nem no Git**.
- Ao final da validação, a senha do admin foi trocada novamente e `token_version` foi para `3`, revogando qualquer sessão antiga.
- `token_version` da conta membro permanece em `2`; `ativo` foi garantido como `TRUE` nas duas contas.

Validação já executada pela API:

```text
lucas@example.com: perfil=ADMIN, ativo=True, token_version=3
lucas2@example.com: perfil=MEMBRO, ativo=True, token_version=2
login lucas@example.com: HTTP 200; /me: HTTP 200, perfil=ADMIN
login lucas2@example.com: HTTP 200; /me: HTTP 200, perfil=MEMBRO
```

Não tente usar `admin@focus.com` / `Admin123`: esse usuário não existe no banco. O bootstrap não o cria porque `app/services/auth_service.py:144-146` só cria o administrador quando a tabela `usuarios` está vazia.

## 2.2 Aplicação local e validação — resolvido

Nesta validação, backend e frontend foram iniciados e ficaram rodando:

- API: `http://127.0.0.1:8000`
- Frontend: `http://127.0.0.1:5173`
- Logs: `/tmp/focus-api.log` e `/tmp/focus-web.log`
- `GET /health`, login real, `/api/auth/me`, `/api/dashboard/resumo`, `/api/setores/`, `/api/notificacoes/contador` e `/api/arquivos/estatisticas` responderam `200`.

Se precisar reiniciar manualmente:

Terminal 1:

```bash
cd "/home/lucas/Documentos/Programação/Focus Projetos/Back_Sistema_Focus"
uvicorn app.main:app --reload
```

Terminal 2:

```bash
cd "/home/lucas/Documentos/Programação/Focus Projetos/Back_Sistema_Focus/client"
npm run dev
```

Para conferência visual:

1. Abrir `http://127.0.0.1:5173`.
2. Fazer login com `lucas@example.com` e a senha atual do admin.
3. Conferir dashboard, setores, sino de notificações e biblioteca.
4. Opcional: testar criação de notificação e upload de arquivo pequeno.

Conta SQLite temporária usada na auditoria: `teste@focus.com` / `Teste123!`. Ela não existe no PostgreSQL real.

## 2.3 Decisão: local ou Docker

O ambiente local já está funcionando com `localhost`; não é preciso usar Docker.

Se optar por Docker Compose:

```bash
docker compose up -d --build
docker compose exec api alembic upgrade head
```

Atenção:

- Dentro do Compose o host do banco é `db`, não `localhost`.
- O Compose cria o banco com senha `postgres`; se você quiser reaproveitar a senha real gerada, precisa alterar `POSTGRES_PASSWORD` no Compose.
- Troque `SECRET_KEY` e as credenciais de admin no `.env`.
- Na máquina da auditoria, `docker compose` não estava disponível; se o Docker for antigo, use `docker-compose`.

## 2.4 Produção — somente se for publicar

Ajustar no `.env` de produção, nunca versionado:

- `ENVIRONMENT=production`.
- `SECRET_KEY` real e longa.
- `AUTO_CREATE_TABLES=false` — padrão do exemplo.
- `CORS_ORIGINS` com os domínios reais do frontend.
- `DATABASE_URL` apontando para o banco de produção, com senha forte.
- `FIRST_ADMIN_EMAIL` e `FIRST_ADMIN_PASSWORD` definidos **antes** do primeiro start em banco vazio; depois que qualquer usuário existe, o bootstrap não cria nem altera admin.
- HTTPS e firewall do banco configurados fora da aplicação.

`app/core/config.py` rejeita `SECRET_KEY` placeholder/curta e `AUTO_CREATE_TABLES=true` em produção.

## 2.5 Limpeza opcional

`git status --short` mostra `.vscode/` como untracked. Decide se quer versionar, ignorar ou apagar; isso não afeta a API.

---

# 3. Correções já aplicadas

## 3.1 Backend

| ID | Problema | Correção |
| --- | --- | --- |
| B1 | Tokens antigos continuavam válidos | `c7a9f2e4b1d3` marca `token_version = 1` para linhas existentes. |
| B2 | `PATCH` podia mudar `ativo` sem revogar tokens | `ativo` removido de `UsuarioUpdate`; uso restrito a `/desativar` e `/ativar`. |
| B3 | Histórico de chatbot vazava entre usuários | Membros filtram por `usuario_id`; resposta inclui `usuario_nome`. |
| B4 | `PartialUpdate` aceitava `null` indevido | Todos os campos enviados são validados; `None` só é permitido em campos limpáveis. |
| B5 | Reuniões misturavam datas naive/aware | Normalização para UTC em schemas, serviços, filtros e checagem de conflito. |
| B6 | Troca de senha aceitava senha fraca | Validador compartilhado com cadastro. |
| B7 | Arquivo podia mentir metadados | MIME/tamanho derivados do disco; extensão validada; caminho absoluto não vazado. |
| B8 | Pastas podiam formar ciclo | `atualizar_pasta` percorre ancestrais e rejeita ciclo. |
| B9 | Admin podia se desativar | Proteção centralizada em `desativar_usuario`. |
| B10 | `.env.example` com e-mail inválido | `admin@focus.local` → `admin@focus.com`. |
| B11 | Placeholder antigo de `SECRET_KEY` passava em produção | Placeholder trocado e antigo valor colocado na blacklist. |

Adicionais:

- `GET /api/notificacoes/contador` — contagem real de não lidas.
- `GET /api/arquivos/estatisticas` — total, tamanho e contagens por categoria/pasta.
- `GET /api/tarefas-pessoais/` — aceita `data_limite_inicio` e `data_limite_fim`.
- Limite máximo de paginação mantido em 500; os agregados não dependem mais de paginar tudo.

## 3.2 Frontend

| ID | Problema | Correção |
| --- | --- | --- |
| F1 | Chat atribuía mensagens alheias ao usuário | “Você” só aparece para o autor real. |
| F2 | Troca de senha mantinha sessão inválida | Aviso + logout. |
| F3 | `datetime-local` sem fuso | ISO UTC antes de enviar. |
| F4 | Busca chamava API com 1 caractere | Mínimo 2 e `maxLength=100`. |
| F5 | Refresh token ignorado no startup | `App.tsx` renova access token. |
| F6 | Backlog permitia ação sem permissão | Ações bloqueadas quando `podeGerenciar` é falso. |
| F7 | Chatbot `OFFLINE` aceitava envio | Composer desabilitado. |
| F8 | Race ao trocar chatbot | `useRef` impede mensagens de bot antigo. |
| F9 | Status `EM_ANDAMENTO` perdido | Ciclo explícito no Dashboard e Agenda. |
| F10 | Busca global não navegava para todos os tipos | Todos os tipos mapeados para seções reais. |
| F11 | “Atualizar painel” não recarregava | Dashboard remontado por `key`. |
| F12 | `Ctrl+K` anunciado mas inexistente | Atalho implementado. |
| F13 | Badge contava só a página atual | Usa `/notificacoes/contador`. |
| F14 | Login/registro mantinha e-mail | `alternarModo()` limpa os campos. |
| F15 | Limites de notificação divergentes | 150/500/255 e mínimo 2 sincronizados. |
| F16 | Formulários sem limites | `minLength`, `maxLength`, `required`. |
| F17 | Equipe mostrava setores como pessoas | Avatares de usuários ativos da API. |
| F18 | Biblioteca contava até 200/5000 | Usa `/arquivos/estatisticas`. |
| F19 | Agenda filtrava após limitar a 200 | Filtro enviado ao backend. |

## 3.3 Testes

`app/tests/test_correcoes_logica.py` cobre:

- `null` em campo não limpável;
- senha forte na troca;
- isolamento do histórico de chatbot e `usuario_nome`;
- PATCH sem `ativo` e auto-desativação;
- reunião com início sem fuso e fim com fuso.

---

# 4. Histórico do erro do banco

## 4.1 Falha original

```text
FATAL: password authentication failed for user "postgres"
```

Causa: não existia `.env`; o default era `postgresql://postgres:postgres@localhost:5432/sistema_focus_db`; o PostgreSQL local recusava `postgres` como senha. O `docker-compose.yml` usa host `db`, que só existe dentro do Compose.

Correção executada:

- `.env` criado a partir de `.env.example`.
- Senha do role `postgres` redefinida.
- `DATABASE_URL` e `SECRET_KEY` preenchidas com valores gerados localmente.
- Variáveis temporárias removidas do shell.

Erro encontrado no meio do processo:

```text
ERROR: syntax error at or near ":"
LINE 1: ALTER USER postgres WITH PASSWORD :'senha';
```

Motivo: o `-c` do `psql` envia a SQL direto ao servidor e **não interpola** variáveis do `psql` como `:'senha'`. Comando correto:

```bash
sudo -u postgres psql -c "ALTER USER postgres WITH PASSWORD '${SENHA_DB}';"
```

## 4.2 Migrations em banco legado

O banco real já tinha 9 tabelas com dados, mas sem `alembic_version`. `alembic upgrade head` direto falhou:

```text
psycopg2.errors.DuplicateTable: relation "mensalidades_clientes" already exists
```

Procedimento executado, **sem apagar dados**:

```bash
python -c 'from app.database import init_db; init_db()'
alembic stamp 42f6057dee67
alembic upgrade head
```

- `init_db()` criou somente as 6 tabelas faltantes: `categorias`, `pastas`, `chatbots`, `notebooks`, `notificacoes`, `chat_mensagens`.
- `stamp` marcou a estrutura antiga como equivalente à migration inicial.
- `upgrade head` adicionou `token_version` e invalidou JWTs antigos.

Ao redefinir as senhas, apareceu um segundo desvio do banco legado:

```text
psycopg2.errors.StringDataRightTruncation: value too long for type character varying(50)
```

`usuarios.senha_hash` estava `VARCHAR(50)` no banco antigo, mas o modelo e a migration inicial usam `VARCHAR(255)`; um hash bcrypt tem 60 caracteres. Criada a revisão `e5b7c9d1f2a4_amplia_senha_hash.py` e aplicada com `alembic upgrade head`.

Ao navegar pela interface, apareceu um terceiro desvio:

```text
psycopg2.errors.UndefinedColumn: column setores.status does not exist
```

A comparação entre `Base.metadata` e o banco mostrou colunas faltantes em quatro tabelas legadas:

- `setores.status`
- `arquivos.categoria_id`
- `arquivos.pasta_id`
- `links.categoria`
- `mensalidades_clientes.data_pagamento`

Criada a revisão `d8f4a1c6b2e9_adiciona_colunas_legado.py`, aplicada com `alembic upgrade head`. Linhas antigas de `setores` receberam `status = 'ATIVO'`; o `server_default` foi removido depois do preenchimento para manter o modelo.

Validação final: nenhuma coluna faltante; `GET /api/dashboard/resumo` e `GET /api/setores/?limit=6&status=ATIVO` respondem `200`.

Resultado final: 16 tabelas, `senha_hash VARCHAR(255)`, `token_version: True`, `alembic: ['d8f4a1c6b2e9']`, `/health` com `"banco": "ok"`.

---

# 5. Checklist final

## Concluído

- [x] `.env` criado, preenchido e ignorado pelo Git.
- [x] Senha real do PostgreSQL aplicada.
- [x] `SECRET_KEY` real gerada.
- [x] `SELECT 1` OK.
- [x] 16 tabelas presentes.
- [x] `usuarios.token_version` existe.
- [x] `usuarios.senha_hash` é `VARCHAR(255)`.
- [x] Todas as colunas dos modelos existem no banco.
- [x] `alembic_version = ['d8f4a1c6b2e9']`.
- [x] `/health` responde 200 com `"banco": "ok"`.
- [x] `/api/dashboard/resumo` e `/api/setores/?limit=6&status=ATIVO` respondem 200.
- [x] Administrador definido: `lucas@example.com`.
- [x] Senhas dos dois usuários redefinidas, com login validado via API (`HTTP 200`).
- [x] Senha do admin trocada novamente ao final; `token_version = 3`.
- [x] Backend e frontend iniciados localmente (`8000` e `5173`).
- [x] Login real e `/api/auth/me` validados por HTTP.
- [x] Dashboard, setores, contador de notificações e estatísticas da biblioteca respondem `200`.
- [x] 40 testes backend passando.
- [x] Build e lint do frontend passando.

## Pendente (condicional/opcional)

- [ ] Ajustar `.env` de produção, somente se for publicar.
- [ ] Conferência visual no navegador e teste manual de upload/notificação, se desejar.

---

# 6. Observação

Não é necessário refazer a auditoria de código: os 30 itens B1-B11/F1-F19, os ajustes de contadores e as três migrações de recuperação do banco legado estão resolvidos. O último desvio encontrado (`setores.status` e outras colunas ausentes) foi corrigido em `d8f4a1c6b2e9` e commitado em `9721faf`. Backend e frontend foram iniciados, o login real foi validado e todos os endpoints usados pela dashboard, pelo sino e pela biblioteca responderam `200`. As senhas não estão neste arquivo nem no Git; foram entregues diretamente ao usuário. Não há pendência local obrigatória; resta apenas configuração de produção se houver publicação.
