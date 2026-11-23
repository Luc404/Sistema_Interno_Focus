# Guia de correção — erro de autenticação do PostgreSQL no terminal

Este arquivo substitui a antiga "análise e pendências". Todas as pendências de código já foram implementadas, testadas e commitadas. A única pendência restante é operacional: o `DATABASE_URL` configurado no `.env` está com uma senha que o PostgreSQL local não reconhece.

Erro confirmado ao rodar a aplicação:

```text
sqlalchemy.exc.OperationalError:
connection to server at "localhost" (127.0.0.1), port 5432 failed:
FATAL:  password authentication failed for user "postgres"
```

Quando isso acontece em uma requisição da API, o tratador global de erros de banco devolve:

```json
{"detail": "Erro interno ao acessar o banco de dados"}
```

E o endpoint `/health` passa a responder HTTP `503` com `"banco": "erro"`.

---

## 1. Causa raiz

- O serviço PostgreSQL está rodando em `localhost:5432` (`systemctl is-active postgresql` retorna `active`).
- O arquivo `.env` aponta para `postgresql://postgres:***@localhost:5432/sistema_focus_db`.
- A senha embutida nessa URL não é a senha atual do role `postgres`.
- O `docker-compose.yml` contém a mesma senha antiga, mas o banco que está ativo no momento é o serviço systemd local, não um container Docker.
- Como `FIRST_ADMIN_EMAIL`/`FIRST_ADMIN_PASSWORD` não estão configurados, a API até sobe: o `lifespan` não toca no banco nesse caso. O erro aparece só quando uma rota consulta o banco, por exemplo login, cadastro de usuário ou `/health`.

Importante: `Base.metadata.create_all()` (usado por `AUTO_CREATE_TABLES=true` em desenvolvimento) cria tabelas que não existem, mas **não altera tabelas existentes**. Por isso a coluna `token_version`, adicionada ao modelo `Usuario`, precisa ser aplicada com Alembic.

---

## 2. O que você precisa fazer

Execute os comandos abaixo **no seu terminal**, de dentro da pasta do projeto. A senha nova é gerada automaticamente e não aparece na tela.

```bash
cd "/home/lucas/Documentos/Programação/Focus Projetos/Back_Sistema_Focus"

NOVA_SENHA=$(python -c 'import secrets; print(secrets.token_urlsafe(32))')

sudo -u postgres psql -v senha="$NOVA_SENHA" -c "ALTER USER postgres WITH PASSWORD :'senha';"

python - "$NOVA_SENHA" <<'PY'
from pathlib import Path
from sqlalchemy.engine import make_url
import sys

senha = sys.argv[1]
arquivo = Path('.env')
linhas = arquivo.read_text(encoding='utf-8').splitlines()

for i, linha in enumerate(linhas):
    if linha.startswith('DATABASE_URL='):
        valor = linha.split('=', 1)[1].strip().strip('"\'')
        linhas[i] = (
            'DATABASE_URL='
            + make_url(valor).set(password=senha).render_as_string(hide_password=False)
        )

arquivo.write_text('\n'.join(linhas) + '\n', encoding='utf-8')
PY

unset NOVA_SENHA

alembic upgrade head
```

Quando o `sudo` pedir a senha, digite a **sua senha de usuário do sistema** (a mesma que o `sudo` sempre pede). Ela não é exibida e não é salva neste arquivo.

---

## 3. O que cada linha faz

### 3.1 Geração da senha

```bash
NOVA_SENHA=$(python -c 'import secrets; print(secrets.token_urlsafe(32))')
```

Cria uma senha aleatória de 32 bytes codificada em Base64 URL-safe. Ela fica apenas na variável de ambiente `NOVA_SENHA` da sessão atual do terminal.

### 3.2 Redefinição da senha do role no PostgreSQL

```bash
sudo -u postgres psql -v senha="$NOVA_SENHA" -c "ALTER USER postgres WITH PASSWORD :'senha';"
```

- `sudo -u postgres` executa `psql` como o usuário administrador do banco.
- `-v senha="$NOVA_SENHA"` passa a senha como variável interna do `psql`.
- `:'senha'` faz o `psql` inserir o valor como literal SQL corretamente escapado.
- O comando altera a senha do role `postgres` no servidor local.

Se aparecer `ALTER ROLE`, deu certo.

### 3.3 Atualização automática do `.env`

O bloco Python:

1. Lê o `.env`.
2. Encontra somente a linha que começa com `DATABASE_URL=`.
3. Usa `make_url()` do SQLAlchemy para separar usuário, senha, host, porta e nome do banco.
4. Troca apenas a senha, preservando todo o resto.
5. Grava o arquivo sem imprimir a nova senha.

O `.env` está no `.gitignore`, então essa senha nunca deve entrar em commit.

### 3.4 Limpeza da variável

```bash
unset NOVA_SENHA
```

Remove a senha da memória da sessão do terminal.

### 3.5 Aplicação da migração

```bash
alembic upgrade head
```

Aplica a revisão `c7a9f2e4b1d3`, que executa:

```sql
ALTER TABLE usuarios
ADD COLUMN token_version INTEGER DEFAULT '0' NOT NULL;
```

Sem essa etapa, o código de revogação de tokens quebra ao consultar `Usuario.token_version`, mesmo depois de corrigida a senha.

---

## 4. Como confirmar que resolveu

### 4.1 Teste direto de conexão e schema

```bash
python - <<'PY'
from sqlalchemy import inspect, text
from app.database import engine

with engine.connect() as conn:
    print('SELECT 1:', conn.execute(text('select 1')).scalar())
    colunas = [c['name'] for c in inspect(conn).get_columns('usuarios')]
    print('token_version:', 'token_version' in colunas)
    try:
        versoes = conn.execute(text('select version_num from alembic_version')).scalars().all()
        print('alembic:', versoes)
    except Exception:
        print('alembic: tabela alembic_version ainda nao existe')
PY
```

Resultado esperado:

```text
SELECT 1: 1
token_version: True
alembic: ['42f6057dee67', 'c7a9f2e4b1d3']
```

### 4.2 Suba a API e consulte o healthcheck

```bash
uvicorn app.main:app --reload
```

Em outro terminal:

```bash
curl http://localhost:8000/health
curl http://localhost:8000/test-db
```

Resposta esperada de `/health`:

```json
{
  "status": "ok",
  "ambiente": "development",
  "versao": "0.1.0",
  "banco": "ok"
}
```

Com `DEBUG=true`, `/test-db` também devolve `"status": "sucesso"`.

### 4.3 Suite completa

```bash
python -m pytest -q
cd client && npm run build && npm run lint
```

Resultado esperado: `35 passed` e build/lint sem erros.

---

## 5. Se ainda der erro

| Mensagem | Causa provável | Ação |
| --- | --- | --- |
| `password authentication failed for user "postgres"` | A senha do `.env` ainda não bate com a do role | Refaça o bloco do item 2 e confirme que editou o `.env` da raiz do projeto, não um `.env.example` |
| `role "postgres" does not exist` | O role foi renomeado | Ajuste o usuário na `DATABASE_URL` ou recrie o role com `sudo -u postgres createuser -s postgres` |
| `database "sistema_focus_db" does not exist` | O banco ainda não foi criado | `sudo -u postgres createdb sistema_focus_db` |
| `connection refused` | O serviço está parado | `sudo systemctl start postgresql` |
| `relation "usuarios" does not exist` | O schema inicial não foi aplicado | Rode `alembic upgrade head` |
| `column token_version does not exist` | A migração não rodou | Rode `alembic upgrade head` novamente |
| `sudo: uma senha é necessária` | Você executou o comando em terminal não interativo | Rode diretamente no seu terminal, onde o `sudo` possa pedir a senha |

---

## 6. Conta de teste

A conta criada durante a investigação:

```text
E-mail: teste@focus.com
Senha:  Teste123!
```

Ela existe **somente no banco SQLite temporário** configurado em `/tmp/opencode/focus_test_env.sh`, usado porque o Postgres estava inacessível. Depois de corrigir o Postgres, essa conta não estará lá. Para recriá-la no Postgres:

```bash
python - <<'PY'
from app.database import SessionLocal
from app.model.usuario import Usuario
from app.schemas.usuario_schema import UsuarioCreate
from app.services import usuario_service

email = 'teste@focus.com'
with SessionLocal() as db:
    if db.query(Usuario).filter(Usuario.email == email).first():
        print('Conta ja existe:', email)
    else:
        usuario_service.criar_usuario(
            db,
            UsuarioCreate(
                nome_completo='Usuario Teste',
                email=email,
                senha='Teste123!',
                cargo='Conta de teste',
                perfil='MEMBRO',
            ),
        )
        print('Conta criada:', email)
PY
```

---

## 7. Boas práticas depois da correção

- Nunca commite `.env`, tokens ou senhas.
- Se a senha gerada foi colada em algum lugar visível, rode o bloco do item 2 novamente para girá-la.
- Em produção, mantenha `ENVIRONMENT=production`, `DEBUG=false` e `AUTO_CREATE_TABLES=false`.
- Sempre rode `alembic upgrade head` antes de subir uma versão nova da API que altere modelos.
- O frontend continua sendo publicado com `npm run build`; o `docker-compose.yml` atualmente sobe apenas o backend.

---

## 8. Resumo do estado do código

Pendências de código: **todas resolvidas e commitadas**.
Pendência operacional: **redefinir a senha do Postgres e aplicar a migração**, conforme o item 2.
Não é necessário alterar mais nenhum arquivo Python ou TypeScript para esse erro desaparecer.
