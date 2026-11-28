# Análise e pendências — Sistema Focus

Data da auditoria: 2026-11-28
Estado: **todas as correções de código possíveis foram aplicadas**. O que resta depende de ambiente, credenciais ou decisão sua, e está concentrado na seção 1.

Commits desta rodada:

- `bdb96bf` — correção dos erros de lógica auditados no backend e no frontend.
- `1c10ecd` — eliminação dos limites parciais em notificações e biblioteca.
- Commit deste documento — atualização do estado final e do passo a passo do banco.

Validações executadas após as correções:

- `python -m pytest -q` → **40 passed, 2 warnings** (avisos de dependências, não do projeto).
- `npm --prefix client run build` → OK.
- `npm --prefix client run lint` → OK.
- `git diff --check` → limpo.

---

# 1. O que só você pode fazer

Não há mais pendência de código nesta auditoria. Os itens abaixo dependem de senha real, acesso ao serviço do PostgreSQL ou decisão de deploy; por isso ficaram registrados aqui.

## 1.1 Criar o `.env` real e corrigir a senha do PostgreSQL

O repositório **não tem `.env`**. Existe apenas `.env.example`, que foi corrigido e continua versionado como modelo. O `app/core/config.py:17-22` carrega `.env`; sem ele, a API usa o default `postgresql://postgres:postgres@localhost:5432/sistema_focus_db`, e o PostgreSQL local recusa a senha `postgres`:

```text
FATAL: password authentication failed for user "postgres"
```

Execute na raiz do projeto:

```bash
cd "/home/lucas/Documentos/Programação/Focus Projetos/Back_Sistema_Focus"

# Se você já tiver um .env com dados próprios, faça backup antes: cp sobrescreve.
cp .env.example .env

SENHA_DB=$(python -c 'import secrets; print(secrets.token_urlsafe(32))')
CHAVE_JWT=$(python -c 'import secrets; print(secrets.token_urlsafe(48))')

# Para o caso de você ter aberto um terminal novo entre uma etapa e outra.
: "${SENHA_DB:?Rode a linha 41 antes deste bloco}"
: "${CHAVE_JWT:?Rode a linha 42 antes deste bloco}"

# Correção: o `-c` do psql NÃO interpola variáveis `:'senha'`; o servidor recebe
# o dois-pontos literal e responde "syntax error at or near :".
# A senha gerada por token_urlsafe só tem letras, números, "-" e "_", então pode
# entrar direto nas aspas simples da SQL sem risco de quebrar a consulta.
sudo -u postgres psql -c "ALTER USER postgres WITH PASSWORD '${SENHA_DB}';"

python - "$SENHA_DB" "$CHAVE_JWT" <<'PY'
from pathlib import Path
from sqlalchemy.engine import make_url
import sys

senha_db, chave_jwt = sys.argv[1], sys.argv[2]
arquivo = Path('.env')
linhas = arquivo.read_text(encoding='utf-8').splitlines()

for i, linha in enumerate(linhas):
    if linha.startswith('DATABASE_URL='):
        valor = linha.split('=', 1)[1].strip().strip('"\'')
        linhas[i] = (
            'DATABASE_URL='
            + make_url(valor).set(password=senha_db).render_as_string(hide_password=False)
        )
    elif linha.startswith('SECRET_KEY='):
        linhas[i] = f'SECRET_KEY={chave_jwt}'
    elif linha.startswith('FIRST_ADMIN_EMAIL='):
        linhas[i] = 'FIRST_ADMIN_EMAIL=admin@focus.com'
    elif linha.startswith('FIRST_ADMIN_PASSWORD='):
        linhas[i] = 'FIRST_ADMIN_PASSWORD=Admin123'

arquivo.write_text('\n'.join(linhas) + '\n', encoding='utf-8')
PY

unset SENHA_DB CHAVE_JWT
```

Explicação:

1. `cp .env.example .env` cria o arquivo realmente lido pela aplicação.
2. `SENHA_DB` e `CHAVE_JWT` são geradas no terminal e não aparecem na tela. As duas linhas `: "${VAR:?...}"` só conferem se elas ainda existem; se você abriu outro terminal, pare com erro dizendo para rodar as linhas 41 e 42 de novo.
3. `ALTER USER` redefine a senha do role `postgres` no PostgreSQL local. Digite sua senha do sistema quando o `sudo` pedir. A forma com `psql -v senha=... -c "... :'senha'"` estava errada: `-c` envia a string direto ao servidor e não processa variáveis do `psql`, por isso apareceu `syntax error at or near ":"`. A versão corrigida usa `${SENHA_DB}` do próprio shell dentro da SQL.
4. O bloco Python atualiza `DATABASE_URL`, `SECRET_KEY` e as credenciais iniciais de admin no `.env`.
5. `unset` remove as variáveis da sessão.

Se, ao colar o bloco Python, o terminal mostrar linhas estranhas como `PYquivo.write_text...`, isso é artefato de eco/quebra de linha do terminal; o que importa é conferir o resultado sem imprimir os segredos:

```bash
python - <<'PY'
from pathlib import Path

dados = {
    linha.split('=', 1)[0]: linha.split('=', 1)[1]
    for linha in Path('.env').read_text(encoding='utf-8').splitlines()
    if '=' in linha and not linha.startswith('#')
}
print('DATABASE_URL senha preenchida:', 'postgres:@' not in dados.get('DATABASE_URL', ''))
print('SECRET_KEY placeholder:', dados.get('SECRET_KEY') == 'troque-esta-chave-em-producao')
print('SECRET_KEY tamanho:', len(dados.get('SECRET_KEY', '')))
PY
```

Resultado esperado: `True`, `False`, `64`.

Se o banco `sistema_focus_db` não existir:

```bash
sudo -u postgres createdb sistema_focus_db
```

Se o serviço estiver parado:

```bash
sudo systemctl start postgresql
```

## 1.2 Aplicar as migrações no banco real

Em um banco **totalmente vazio**, bastaria:

```bash
alembic upgrade head
```

No banco real deste projeto, porém, já existiam 9 tabelas antigas (`arquivos`, `items_backlog`, `links`, `mensalidades_clientes`, `participantes_reuniao`, `reunioes`, `setores`, `tarefas_pessoais`, `usuarios`) com dados, mas a tabela `alembic_version` não existia. Rodar `alembic upgrade head` direto gerou:

```text
psycopg2.errors.DuplicateTable: relation "mensalidades_clientes" already exists
```

Isso aconteceu porque o Alembic achou que precisava executar a migration inicial do zero. **Não apague as tabelas nem o banco**: há dados nele. Para reconciliar sem perder nada:

```bash
# 1) Cria somente as tabelas que faltam (categorias, pastas, chatbots,
#    notebooks, notificacoes e chat_mensagens). create_all é idempotente:
#    não apaga nem altera tabelas que já existem.
python -c 'from app.database import init_db; init_db()'

# 2) Marca a estrutura antiga como já correspondente à migration inicial.
alembic stamp 42f6057dee67

# 3) Aplica a única migration que ainda faltava: token_version em usuarios.
alembic upgrade head
```

Saída esperada das etapas 2 e 3:

```text
INFO  [alembic.runtime.migration] Running stamp_revision  -> 42f6057dee67
INFO  [alembic.runtime.migration] Running upgrade 42f6057dee67 -> c7a9f2e4b1d3, adiciona token_version em usuarios
```

A revisão `c7a9f2e4b1d3` cria `usuarios.token_version`, marca as linhas antigas com `1` para invalidar JWTs emitidos antes da migração e mantém o padrão `0` para novos registros.

Validação:

```bash
python - <<'PY'
from sqlalchemy import inspect, text
from app.database import engine

with engine.connect() as conn:
    print('SELECT 1:', conn.execute(text('select 1')).scalar())
    colunas = [c['name'] for c in inspect(conn).get_columns('usuarios')]
    print('token_version:', 'token_version' in colunas)
    versoes = conn.execute(text('select version_num from alembic_version')).scalars().all()
    print('alembic:', versoes)
PY
```

Resultado esperado:

```text
SELECT 1: 1
token_version: True
alembic: ['c7a9f2e4b1d3']
```

O `alembic_version` guarda apenas a revisão atual (head), não o histórico inteiro; por isso `['c7a9f2e4b1d3']` é o estado correto.

## 1.3 Validar a API no navegador

Com o banco correto:

```bash
uvicorn app.main:app --reload
cd client && npm run dev
```

Depois:

1. Abrir `http://localhost:5173`.
2. Fazer login com `admin@focus.com` / `Admin123` se o banco estava vazio e o bootstrap criou o admin.
3. Cadastrar um usuário de teste pela tela.
4. Confirmar que `/health` responde 200 com `"banco": "ok"`.
5. Confirmar que o sino de notificações e a biblioteca mostram números coerentes.

Conta de teste usada na auditoria anterior em SQLite temporário: `teste@focus.com` / `Teste123!`. Ela não existe no PostgreSQL real.

## 1.4 Decidir entre PostgreSQL local e Docker Compose

Modo local (systemd): use o item 1.1. A URL usa `localhost`.

Modo Compose:

```bash
docker compose up -d --build
docker compose exec api alembic upgrade head
```

Nesse modo o host no container é `db`, não `localhost`. O Compose já cria o banco com a senha `postgres`, mas você ainda deve trocar `SECRET_KEY` e as credenciais de admin no `.env`. Na máquina da auditoria o comando `docker compose` não estava disponível; se o seu Docker for antigo, use `docker-compose`.

## 1.5 Configuração de produção

Se for publicar, ajuste no `.env` (valores reais, nunca versionados):

- `ENVIRONMENT=production`.
- `SECRET_KEY` com a chave gerada no item 1.1.
- `AUTO_CREATE_TABLES=false` — já é o padrão do exemplo.
- `CORS_ORIGINS` com os domínios reais do frontend.
- `FIRST_ADMIN_EMAIL` e `FIRST_ADMIN_PASSWORD` antes do primeiro start em banco vazio; depois de criado o admin, valores antigos não recriam nem alteram o usuário.
- `DATABASE_URL` apontando para o banco de produção, com senha forte.

`app/core/config.py:53-78` rejeita `SECRET_KEY` placeholder/curta e `AUTO_CREATE_TABLES=true` em produção.

---

# 2. Correções aplicadas no código

## 2.1 Backend — itens B1 a B11

| ID | Item | Correção aplicada |
| --- | --- | --- |
| B1 | Tokens antigos continuavam válidos após a migration | `c7a9f2e4b1d3` agora faz `UPDATE usuarios SET token_version = 1` para linhas existentes. |
| B2 | PATCH podia mudar `ativo` sem revogar tokens | `ativo` removido de `UsuarioUpdate`; ativação passa apenas pelos endpoints `/desativar` e `/ativar`. |
| B3 | Histórico de chatbot vazava entre usuários | Rota passa o usuário autenticado; membros filtram por `usuario_id`, admins veem tudo. |
| B4 | `PartialUpdate` aceitava `null` em campo obrigatório | Validador percorre todos os campos enviados e rejeita `None` fora de `campos_limpaveis`. |
| B5 | `datetime` naive/aware em reuniões | Normalização para UTC em schemas, serviços, filtros e checagem de conflito. |
| B6 | Troca de senha aceitava senha fraca | Validador único de senha forte compartilhado por cadastro e troca. |
| B7 | Metadados de arquivo podiam ser falsos | Serviço exige arquivo dentro de `UPLOAD_DIR`, valida extensão e deriva MIME/tamanho do disco; resposta devolve só o nome do arquivo. |
| B8 | Pastas podiam formar ciclo indireto | `atualizar_pasta` percorre ancestrais e rejeita ciclo com 400. |
| B9 | Admin podia se desativar pelo endpoint POST | Proteção centralizada em `desativar_usuario`. |
| B10 | `.env.example` com e-mail inválido | `admin@focus.local` trocado por `admin@focus.com`. |
| B11 | Placeholder antigo de `SECRET_KEY` passava em produção | Placeholder trocado no exemplo e valor antigo adicionado à blacklist de produção. |

Correções adicionais de backend no commit `1c10ecd`:

- `GET /api/notificacoes/contador` devolve a contagem real de não lidas.
- `GET /api/arquivos/estatisticas` devolve total, tamanho e contagens por categoria/pasta direto do banco.
- `GET /api/tarefas-pessoais/` aceita `data_limite_inicio` e `data_limite_fim`.
- `GET /api/notificacoes/minhas` e `GET /api/arquivos/` mantêm limite máximo de 500 por página.

## 2.2 Frontend — itens F1 a F19

| ID | Item | Correção aplicada |
| --- | --- | --- |
| F1 | Histórico de chat atribuía mensagens alheias ao usuário | API envia `usuario_nome`; UI mostra “Você” apenas para o autor real. |
| F2 | Troca de senha mantinha sessão inválida | Shell avisa e chama logout após a alteração. |
| F3 | `datetime-local` enviado sem fuso | Datas convertidas para ISO UTC antes de criar/editar reunião, tarefa e mensalidade. |
| F4 | Busca chamava API com 1 caractere | Mínimo de 2 caracteres no cliente e `maxLength=100`. |
| F5 | Refresh token era ignorado no startup | `App.tsx` renova access token quando só o refresh existe. |
| F6 | Backlog permitia mover status sem permissão | Drag/drop, edição e select bloqueados quando `podeGerenciar` é falso. |
| F7 | Chatbot `OFFLINE` aceitava envio na UI | Composer desabilitado com aviso. |
| F8 | Race ao trocar chatbot durante envio | `useRef` guarda o destino; mensagens só são aplicadas se o bot atual for o mesmo. |
| F9 | Status `EM_ANDAMENTO` era perdido | Ciclo explícito `PENDENTE → EM_ANDAMENTO → CONCLUIDA → PENDENTE` no Dashboard e Agenda. |
| F10 | Busca global não navegava para todos os tipos | Todos os tipos retornados são mapeados para uma seção existente. |
| F11 | “Atualizar painel” não recarregava o dashboard | Dashboard remontado por `key` incrementado. |
| F12 | Atalho `Ctrl+K` era anunciado mas inexistente | Atalho Ctrl/Cmd+K com foco no input de busca. |
| F13 | Badge de notificações contava só 10 itens | Frontend usa `/notificacoes/contador`. |
| F14 | Alternar login/registro mantinha e-mail | `alternarModo()` limpa nome, e-mail e senha. |
| F15 | Limites de notificação divergentes do backend | Título 150, mensagem 500, link 255 e mínimo 2 caracteres sincronizados. |
| F16 | Formulários sem limites no cliente | `minLength`, `maxLength` e `required` adicionados conforme schemas. |
| F17 | Painel “Equipe” mostrava setores como pessoas | Avatares de usuários ativos carregados da API, com fallback textual honesto. |
| F18 | Biblioteca contava só até 200/5000 arquivos | Frontend usa `/arquivos/estatisticas`. |
| F19 | Agenda filtrava tarefas depois de limitar a 200 | Filtro de intervalo enviado ao backend; filtro local prejudicial removido. |

## 2.3 Testes adicionados

`app/tests/test_correcoes_logica.py` cobre:

- rejeição de `null` em campo não limpável;
- senha forte na troca;
- isolamento do histórico de chatbot e presença de `usuario_nome`;
- PATCH de usuário sem `ativo` e proteção contra auto-desativação;
- reunião com início sem fuso e fim com fuso.

---

# 3. Erro do banco — diagnóstico final

Sintoma:

```text
sqlalchemy.exc.OperationalError:
FATAL: password authentication failed for user "postgres"
```

Causa:

- não existe `.env`;
- `Settings` usa o default `postgresql://postgres:postgres@localhost:5432/sistema_focus_db`;
- o PostgreSQL local não aceita `postgres` como senha do role;
- `docker-compose.yml` usa host `db`, que só existe dentro do Compose;
- `create_all()` não cria nem altera `token_version`, por isso `alembic upgrade head` é necessário.

Por que a API sobe mesmo assim:

- `AUTO_CREATE_TABLES` default é `false`, então nada conecta no startup;
- `FIRST_ADMIN_EMAIL`/`FIRST_ADMIN_PASSWORD` default são vazios, então o bootstrap retorna cedo;
- a primeira rota que consulta o banco devolve `500 "Erro interno ao acessar o banco de dados"`.

Solução: itens 1.1 e 1.2 deste documento. Depois disso, o erro desaparece.

---

# 4. Checklist final

- [ ] `.env` criado e **não versionado**.
- [ ] `DATABASE_URL` com a senha real do PostgreSQL local ou host `db` no Compose.
- [ ] `SECRET_KEY` real gerada, não placeholder.
- [ ] `SELECT 1` OK.
- [ ] `usuarios.token_version` existe.
- [ ] `alembic_version` contém `c7a9f2e4b1d3`.
- [ ] `/health` com `"banco": "ok"`.
- [ ] Login e cadastro funcionando pela interface.
- [ ] Badge de notificações e contagens da biblioteca coerentes.
- [ ] `python -m pytest -q` → 40 passed.
- [ ] `npm --prefix client run build` e `npm --prefix client run lint` → OK.

---

# 5. Observação

As pendências antigas foram resolvidas em `bdb96bf` e `1c10ecd`. A única coisa que ainda bloqueia o uso real do sistema é a configuração de ambiente descrita no item 1. Não é necessário pedir nova análise de código para seguir: basta executar os passos que dependem da sua senha e do seu terminal.
