# Análise completa de erros de lógica — Sistema Focus

Data da auditoria: 2026-11-28
Escopo: `app/` (FastAPI/SQLAlchemy), `client/src/` (React/TypeScript), configuração, migrações, testes e documentação de ambiente.

Este arquivo substitui a versão anterior. As pendências da rodada passada foram corrigidas e commitadas, mas esta reauditoria encontrou **novos erros de lógica** que ainda podem causar falhas em produção. O erro do banco de dados está detalhado primeiro porque é o que está impedindo o uso do sistema agora.

Legenda de status:

- **PENDENTE**: problema confirmado por leitura de código ou reprodução, sem correção no repositório atual.
- **RESOLVIDO**: correção já presente no código e coberta por teste/build conforme indicado.

---

# 1. ERRO DO BANCO DE DADOS — prioridade máxima

## 1.1 Sintoma exibido no terminal

```text
sqlalchemy.exc.OperationalError:
(ppsycopg2.OperationalError) connection to server at "localhost" (127.0.0.1), port 5432 failed:
FATAL:  password authentication failed for user "postgres"
```

Em uma requisição da API, o erro aparece como:

```json
{"detail": "Erro interno ao acessar o banco de dados"}
```

E `/health` responde HTTP `503` com `"banco": "erro"`.

## 1.2 Causa raiz confirmada

Não existe arquivo `.env` na raiz do projeto neste checkout. Existe apenas `.env.example`. Portanto, `Settings` em `app/core/config.py:17-22` não carrega nenhum arquivo real e usa o valor padrão de `app/core/config.py:30`:

```python
database_url: str = "postgresql://postgres:postgres@localhost:5432/sistema_focus_db"
```

Ou seja: a aplicação tenta entrar no PostgreSQL local com usuário `postgres` e senha `postgres`. O serviço systemd `postgresql` está ativo em `localhost:5432`, mas o role `postgres` **não aceita a senha `postgres`**. Daí o `FATAL: password authentication failed`.

Há uma segunda confusão possível: `docker-compose.yml:21` usa `postgresql://postgres:postgres@db:5432/sistema_focus_db`. Esse host `db` só existe dentro da rede do Compose. Se você roda `uvicorn` direto na máquina, a URL correta é `localhost`, não `db`.

## 1.3 Por que a API sobe mesmo com o banco quebrado

`app/main.py:51-68` executa o `lifespan`:

1. `init_db()` só roda se `AUTO_CREATE_TABLES=true`. Como o default é `false` (`app/core/config.py:46`), ele nem tenta conectar.
2. `auth_service.criar_admin_inicial(db)` abre uma sessão, mas `app/services/auth_service.py:142-143` retorna cedo quando `FIRST_ADMIN_EMAIL`/`FIRST_ADMIN_PASSWORD` estão vazios — também é o default (`app/core/config.py:49-50`).

Resultado: o servidor parece saudável, mas a primeira rota que consulta o banco quebra. No cadastro de usuário, o caminho é:

```text
POST /api/usuarios/
  -> require_perfis("ADMIN") em app/routers/usuario_router.py:42
  -> get_current_user em app/core/deps.py:30
  -> db.get(Usuario, usuario_id) em app/core/deps.py:41
  -> engine.connect()
  -> OperationalError
  -> handler SQLAlchemyError em app/main.py:112
  -> HTTP 500 "Erro interno ao acessar o banco de dados"
```

Se o cadastro for feito pela rota pública `/api/auth/registrar`, a falha acontece em `db.query(Usuario).count()` dentro de `app/services/auth_service.py:100`.

## 1.4 Por que `create_all()` não resolve

`app/database.py:58-68` usa `Base.metadata.create_all()`. Ele cria tabelas que **não existem**, mas não altera tabelas existentes. O modelo `Usuario` tem `token_version` em `app/model/usuario.py:56`; um banco criado antes dessa mudança não tem essa coluna. Por isso `alembic upgrade head` é obrigatório mesmo depois de corrigida a senha.

Sem a migração, o erro muda de senha para algo como:

```text
UndefinedColumn: column usuarios.token_version does not exist
```

## 1.5 Como corrigir — caminho A: PostgreSQL local (systemd)

Execute no seu terminal, na raiz do projeto. A senha gerada não aparece na tela.

```bash
cd "/home/lucas/Documentos/Programação/Focus Projetos/Back_Sistema_Focus"

cp .env.example .env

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
    if linha.startswith('FIRST_ADMIN_EMAIL='):
        linhas[i] = 'FIRST_ADMIN_EMAIL=admin@focus.com'

arquivo.write_text('\n'.join(linhas) + '\n', encoding='utf-8')
PY

unset NOVA_SENHA

alembic upgrade head
```

Explicação:

1. `cp .env.example .env` cria o arquivo realmente lido por `pydantic-settings`.
2. `NOVA_SENHA=...` gera uma senha aleatória forte apenas na memória do terminal.
3. `sudo -u postgres psql ... ALTER USER` redefine a senha do role no PostgreSQL local. Digite sua senha de usuário do sistema quando o `sudo` pedir.
4. O bloco Python troca somente a senha dentro de `DATABASE_URL` e corrige o e-mail de admin inválido do exemplo.
5. `unset` remove a senha da sessão.
6. `alembic upgrade head` aplica a revisão `c7a9f2e4b1d3`, que cria `usuarios.token_version`.

## 1.6 Como corrigir — caminho B: Docker Compose

Se você prefere usar o banco em container:

```bash
docker compose up -d --build
docker compose exec api alembic upgrade head
```

Nesse caso a URL do `api` usa host `db`, não `localhost`. A senha padrão do Compose é `postgres`, então o erro de autenticação desaparece porque o container é criado com essa senha. Ainda assim aplique a migração.

Atenção: na máquina usada para esta auditoria o comando `docker compose` não estava disponível. Se o seu Docker for mais antigo, use `docker-compose`.

## 1.7 Validação obrigatória depois da correção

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
        print('alembic: tabela alembic_version nao existe')
PY
```

Resultado esperado:

```text
SELECT 1: 1
token_version: True
alembic: ['42f6057dee67', 'c7a9f2e4b1d3']
```

Depois:

```bash
uvicorn app.main:app --reload
curl http://localhost:8000/health
curl http://localhost:8000/test-db
python -m pytest -q
cd client && npm run build && npm run lint
```

## 1.8 Problemas que ainda podem aparecer

| Mensagem | Causa | Ação |
| --- | --- | --- |
| `password authentication failed for user "postgres"` | Senha da `DATABASE_URL` diferente da senha do role | Refaça o item 1.5 e confirme que editou `.env`, não `.env.example` |
| `role "postgres" does not exist` | Role local foi renomeado | Ajuste o usuário na URL ou recrie o role |
| `database "sistema_focus_db" does not exist` | Banco não criado | `sudo -u postgres createdb sistema_focus_db` |
| `connection refused` | Serviço parado | `sudo systemctl start postgresql` |
| `relation "usuarios" does not exist` | Schema inicial não aplicado | `alembic upgrade head` |
| `column token_version does not exist` | Migração não aplicada | `alembic upgrade head` |
| `value is not a valid email address` no bootstrap | `.env.example` usa `admin@focus.local`, domínio reservado rejeitado por `EmailStr` | Use `admin@focus.com` como no comando acima |

---

# 2. Erros de lógica no backend

## B1. Tokens antigos permanecem válidos em banco existente

- **Severidade:** ALTA
- **Local:** `app/alembic/versions/c7a9f2e4b1d3_adiciona_token_version.py:24-29`, `app/core/deps.py:44-48`, `app/routers/auth_router.py:110-115`
- **Problema:** a migração cria `token_version` com default `0` e o código trata token sem claim `ver` como versão `0`. Um JWT emitido antes do deploy continua válido depois da migração.
- **Sintoma:** usuário com token antigo consegue chamar `/api/auth/me` e `/api/auth/refresh`.
- **Causa:** compatibilidade implementada como `payload.get("ver", 0)` somada ao default `0`.
- **Correção:** na migração, atualizar todas as linhas existentes para `token_version = 1`, ou girar `SECRET_KEY` no deploy para invalidar todos os JWT antigos.
- **Status:** PENDENTE.

## B2. PATCH de usuário pode alterar `ativo` sem revogar tokens

- **Severidade:** ALTA
- **Local:** `app/schemas/usuario_schema.py:95-110`, `app/routers/usuario_router.py:128-146`, `app/services/usuario_service.py:130-162`
- **Problema:** `UsuarioUpdate` aceita `ativo`, e `atualizar_usuario` faz `setattr` direto. Os endpoints `/desativar` e `/ativar` incrementam `token_version` (`usuario_service.py:181` e `:202`), mas o PATCH não.
- **Sintoma:** admin faz `PATCH {"ativo": false}` e depois `PATCH {"ativo": true}`; um token antigo volta a funcionar.
- **Causa:** dois caminhos diferentes para a mesma mudança de estado.
- **Correção:** remover `ativo` de `UsuarioUpdate` ou detectar a mudança em `atualizar_usuario` e incrementar `token_version`.
- **Status:** PENDENTE.

## B3. Histórico de mensagens de chatbot vaza entre usuários

- **Severidade:** ALTA
- **Local:** `app/routers/chatbot_router.py:128-145`, `app/services/chatbot_service.py:174-202`, `app/schemas/chatbot_schema.py:116-133`
- **Problema:** `GET /api/chatbots/{id}/mensagens` exige apenas autenticação e filtra só por `chatbot_id`. Qualquer usuário lê mensagens de qualquer outro no mesmo bot.
- **Sintoma:** usuário B lê conversa privada do usuário A.
- **Causa:** ausência de `ChatMensagem.usuario_id == usuario.id` na query e de verificação de propriedade na rota.
- **Correção:** passar `usuario` para `listar_mensagens`; para `MEMBRO`, filtrar pelo próprio `usuario_id`; manter visão ampla só para `ADMIN`, se desejado.
- **Status:** PENDENTE.

## B4. `PartialUpdate` aceita `null` em campo obrigatório quando outro campo é válido

- **Severidade:** MÉDIA
- **Local:** `app/schemas/partial.py:91-106`
- **Problema:** o validador retorna no primeiro `any(getattr(self, campo) is not None ...)`. Se o payload tiver `{"titulo": "ok", "status": null}`, ele aceita e deixa `status=None` passar.
- **Sintoma:** erro de integridade é transformado pelo handler global em `409 "Registro duplicado ou referência inválida"`, uma mensagem enganosa.
- **Causa:** condição de “payload útil” misturada com validação de campos proibidos.
- **Correção:** percorrer `model_fields_set` e rejeitar explicitamente todo campo com `None` que não esteja em `campos_limpaveis`, mesmo quando outro campo é válido.
- **Status:** PENDENTE.

## B5. Comparação de datas naive/aware em reuniões

- **Severidade:** MÉDIA
- **Local:** `app/schemas/reuniao_schema.py:34-43`, `app/services/reuniao_service.py:109-133`, `:216-238`, `:255-289`
- **Problema:** Pydantic aceita início sem fuso e fim com `Z`; a comparação direta levanta `TypeError`.
- **Sintoma:** `TypeError: can't compare offset-naive and offset-aware datetimes` em vez de erro de validação amigável.
- **Causa:** falta de normalização de `tzinfo`.
- **Correção:** helper que converte naive para UTC e aware para UTC antes de comparar.
- **Status:** PENDENTE.

## B6. Troca de senha não exige a mesma força do cadastro

- **Severidade:** MÉDIA
- **Local:** `app/schemas/auth_schema.py:40-46`, `app/schemas/usuario_schema.py:40-54`, `app/services/usuario_service.py:230-255`
- **Problema:** `UsuarioCreate.senha` exige letras e números; `AlterarSenhaRequest.nova_senha` valida só tamanho.
- **Sintoma:** `"senhaapenasletras"` é aceita na troca, mas rejeitada no cadastro.
- **Causa:** regra duplicada e incompleta.
- **Correção:** extrair validador compartilhado de senha forte e reutilizar nos dois schemas.
- **Status:** PENDENTE.

## B7. Metadados de arquivo permitem MIME e tamanho falsos

- **Severidade:** BAIXA
- **Local:** `app/schemas/arquivo_schema.py:16-53`, `app/routers/arquivo_router.py:79-90`, `app/services/arquivo_service.py:160-188`
- **Problema:** `POST /api/arquivos/` aceita `caminho_arquivo`, `tipo_mime` e `tamanho_bytes` do cliente. `_caminho_seguro` só garante containment em `UPLOAD_DIR`; não valida extensão, existência nem coerência.
- **Sintoma:** metadados apontam para arquivo existente com MIME inventado; download usa MIME falso; resposta expõe caminho absoluto.
- **Causa:** whitelist de extensão existe só no upload binário (`arquivo_service.py:237-244`).
- **Correção:** derivar MIME/tamanho do disco, validar extensão, exigir existência e devolver apenas nome relativo.
- **Status:** PENDENTE.

## B8. Hierarquia de pastas permite ciclo indireto

- **Severidade:** BAIXA
- **Local:** `app/services/categoria_service.py:207-236`
- **Problema:** `atualizar_pasta` bloqueia só auto-referência direta; não verifica ancestors.
- **Sintoma:** A passa a ter pai B e B passa a ter pai A; árvore fica cíclica.
- **Causa:** validação local em vez de percorrer a cadeia.
- **Correção:** subir pelos pais e rejeitar se o ID da pasta aparecer na cadeia.
- **Status:** PENDENTE.

## B9. Admin pode desativar a própria conta pelo endpoint POST

- **Severidade:** BAIXA
- **Local:** `app/routers/usuario_router.py:149-164` e `:185-208`
- **Problema:** `DELETE` protege auto-desativação em `:199-204`, mas `POST /{id}/desativar` não.
- **Sintoma:** admin perde o próprio acesso.
- **Causa:** proteção implementada só em um caminho.
- **Correção:** centralizar a checagem em `usuario_service.desativar_usuario`.
- **Status:** PENDENTE.

## B10. `.env.example` contém e-mail de admin inválido

- **Severidade:** MÉDIA (configuração)
- **Local:** `.env.example:27`
- **Problema:** `FIRST_ADMIN_EMAIL=admin@focus.local` é rejeitado por `EmailStr` porque `.local` é domínio especial/reservado.
- **Sintoma:** copiar o exemplo e subir a API gera `ValidationError` no bootstrap do admin.
- **Causa:** valor de exemplo inválido.
- **Correção:** trocar para `admin@focus.com` ou deixar vazio.
- **Status:** PENDENTE.

---

# 3. Erros de lógica no frontend e integração com a API

## F1. Histórico de chatbot é exibido como se pertencesse ao usuário atual

- **Severidade:** ALTA
- **Local:** `client/src/components/Chatbots.tsx:438-460` + B3
- **Problema:** todas as mensagens `USER` recebem a inicial do usuário logado, mesmo quando vieram de outro usuário por causa de B3.
- **Correção:** corrigir B3 e incluir `usuario_id`/nome do autor em `ChatMensagemResponse`.
- **Status:** PENDENTE.

## F2. Troca de senha revoga tokens no backend, mas a UI continua “logada”

- **Severidade:** ALTA
- **Local:** `client/src/components/Shell.tsx:285-290`, `app/services/usuario_service.py:251-254`, `app/core/deps.py:44-48`
- **Problema:** após alterar senha, `token_version` incrementa; o Shell só mostra mensagem de sucesso e mantém usuário em memória.
- **Sintoma:** próxima chamada retorna 401 e o refresh também falha; a interface fica inconsistente.
- **Correção:** chamar `onLogout()` após sucesso ou fazer o backend devolver novos tokens e salvá-los.
- **Status:** PENDENTE.

## F3. Datas `datetime-local` sem offset são persistidas como UTC

- **Severidade:** ALTA
- **Local:** `client/src/components/CalendarView.tsx:417-423`, `:431-435`, `:445-450`, `:556-563`, `:571-575`, `:584-589`; `app/schemas/reuniao_schema.py:26-28`; `app/model/agenda.py:25-26`
- **Problema:** o navegador envia `"2026-11-28T14:00"` sem fuso; o backend grava em coluna `timezone=True` e o frontend renderiza com `new Date(...)`.
- **Sintoma:** reunião criada às 14:00 locais aparece 11:00/17:00 em outro fuso.
- **Correção:** enviar `new Date(valorLocal).toISOString()`, normalizar no backend para UTC e fixar fuso de renderização.
- **Status:** PENDENTE.

## F4. Busca global chama API com 1 caractere

- **Severidade:** MÉDIA
- **Local:** `client/src/components/Shell.tsx:349-377`, `client/src/api/client.ts:533-534`, `app/routers/busca_router.py:23-29`
- **Problema:** backend exige `q` com `min_length=2`; frontend dispara para qualquer termo não vazio.
- **Sintoma:** digitar uma letra gera 422 e mensagem de erro.
- **Correção:** só chamar quando `limpo.length >= 2` e adicionar `maxLength={100}`.
- **Status:** PENDENTE.

## F5. Refresh token válido é ignorado ao restaurar sessão

- **Severidade:** MÉDIA
- **Local:** `client/src/App.tsx:38-47`, `client/src/api/client.ts:195-210`, `:264-275`
- **Problema:** `restaurarSessao()` retorna se não houver access token, sem tentar renovar com o refresh salvo.
- **Sintoma:** recarregar página com refresh válido e access ausente leva ao login.
- **Correção:** se houver refresh token, chamar `renovarToken()` antes de desistir.
- **Status:** PENDENTE.

## F6. Backlog permite mudar status sem permissão na UI

- **Severidade:** MÉDIA
- **Local:** `client/src/components/Backlogs.tsx:178-181`, `:255-265`, `:339-345`, `:391-404`; `app/routers/backlog_router.py:123-139`
- **Problema:** `podeGerenciar()` existe, mas drag/drop e `<select>` de status não a usam.
- **Sintoma:** membro altera status de card de outro autor e recebe 403 depois.
- **Correção:** bloquear `draggable`, `onDrop` e `onChange` quando `!podeGerenciar(item)`.
- **Status:** PENDENTE.

## F7. Chatbot `OFFLINE` aceita envio na interface

- **Severidade:** MÉDIA
- **Local:** `client/src/components/Chatbots.tsx:392-394`, `:482-503`; `app/services/chatbot_service.py:265-274`
- **Problema:** backend bloqueia só `OFFLINE`; composer continua habilitado.
- **Sintoma:** mensagem otimista aparece e depois é removida com 409.
- **Correção:** desabilitar textarea/botão quando `status === 'OFFLINE'`; manter `IDLE` permitido.
- **Status:** PENDENTE.

## F8. Race ao trocar de chatbot durante envio

- **Severidade:** MÉDIA
- **Local:** `client/src/components/Chatbots.tsx:158-184`, `:200-226`, `:344-348`
- **Problema:** `enviar()` captura `selecionado`, mas atualiza o estado global `mensagens` sem confirmar que o bot continua selecionado.
- **Sintoma:** resposta do bot A aparece na conversa do bot B.
- **Correção:** guardar `chatbot_id` na mensagem temporária e só atualizar se `selecionadoIdRef.current === chatbotId`.
- **Status:** PENDENTE.

## F9. Checkbox de tarefa perde status `EM_ANDAMENTO`

- **Severidade:** MÉDIA
- **Local:** `client/src/components/Dashboard.tsx:192-203`, `client/src/components/CalendarView.tsx:462-469`, `app/schemas/tarefa_pessoal_schema.py:14-28`
- **Problema:** UI trata status como binário: diferente de `CONCLUIDA` vira `CONCLUIDA`; ao reabrir, vira `PENDENTE`.
- **Sintoma:** tarefa em andamento concluída e reaberta perde o progresso.
- **Correção:** ciclo explícito entre `PENDENTE`, `EM_ANDAMENTO`, `CONCLUIDA` ou ações “Iniciar/Concluir/Reabrir”.
- **Status:** PENDENTE.

## F10. Resultados da busca global não navegam para todos os tipos

- **Severidade:** MÉDIA
- **Local:** `client/src/components/Shell.tsx:127-145`, `:385-392`; `app/services/busca_service.py:175-244`
- **Problema:** `secaoDoResultado()` não cobre `notificacao`, `categoria`, `pasta` e `setor`, que o backend retorna.
- **Sintoma:** clicar nesses resultados apenas fecha a busca.
- **Correção:** mapear todos os tipos para uma seção ou abrir painel/filtro adequado.
- **Status:** PENDENTE.

## F11. “Atualizar painel” não recarrega o Dashboard

- **Severidade:** MÉDIA
- **Local:** `client/src/components/Shell.tsx:688-697`, `client/src/components/Dashboard.tsx:145-183`
- **Problema:** botão só chama `setSection('home')`; se já está em `home`, componente não remonta e `useEffect` não roda.
- **Sintoma:** indicadores ficam congelados.
- **Correção:** expor `recarregar()` no Dashboard ou trocar o `key` do componente.
- **Status:** PENDENTE.

## F12. Atalho `Ctrl+K` é anunciado mas não implementado

- **Severidade:** BAIXA
- **Local:** `client/src/components/Shell.tsx:302-325`, `:582-584`
- **Problema:** handler trata só `Escape`, mas UI mostra `<kbd>Ctrl K</kbd>`.
- **Correção:** adicionar listener para `ctrl/meta + k` com `preventDefault()` e foco no input via `useRef`.
- **Status:** PENDENTE.

## F13. Contador de notificações usa apenas os primeiros 10 itens

- **Severidade:** BAIXA
- **Local:** `client/src/components/Shell.tsx:300`, `:327-347`, `:627-635`; `app/routers/notificacao_router.py:43-62`
- **Problema:** `naoLidas` é calculado sobre `api.notificacoes.minhas({ limit: 10 })`.
- **Sintoma:** com 30 não lidas, badge mostra 10.
- **Correção:** consultar com `limit: 500` ou criar endpoint de contagem.
- **Status:** PENDENTE.

## F14. Alternar login/registro mantém e-mail preenchido

- **Severidade:** BAIXA
- **Local:** `client/src/components/Login.tsx:65-73`
- **Problema:** `alternarModo()` limpa nome e senha, mas não e-mail.
- **Status:** PENDENTE.

## F15. Validação de notificação divergente do backend

- **Severidade:** BAIXA
- **Local:** `client/src/components/Shell.tsx:465-473`, `:863-908`; `app/schemas/notificacao_schema.py:17-29`
- **Problema:** frontend permite título até 200 e link sem limite; backend usa 150 e 255; `min_length=2` não é replicado.
- **Sintoma:** 422 depois do submit.
- **Correção:** sincronizar `maxLength` e validar `trim().length >= 2`.
- **Status:** PENDENTE.

## F16. Limites de formulários existem só no backend

- **Severidade:** BAIXA
- **Local:** `client/src/components/Notebooks.tsx:414-441`, `Backlogs.tsx:439-455`, `Chatbots.tsx:483-496`, `CalendarView.tsx:991-1048` + schemas correspondentes.
- **Problema:** inputs não usam `minLength`, `maxLength` nem `required`.
- **Sintoma:** usuário descobre limite só após submit.
- **Correção:** replicar limites nos inputs ou compartilhar constantes.
- **Status:** PENDENTE.

## F17. Painel “Equipe” mostra setores como avatares de colaboradores

- **Severidade:** BAIXA
- **Local:** `client/src/components/Dashboard.tsx:399-440`, `:153-164`
- **Problema:** círculos usam iniciais de `setores`, enquanto texto fala em `usuarios_ativos`.
- **Correção:** carregar usuários ativos ou renomear bloco.
- **Status:** PENDENTE.

## F18. Contagens da biblioteca usam só os primeiros 200 arquivos

- **Severidade:** BAIXA
- **Local:** `client/src/components/Librarium.tsx:251-291`, `:306`, `:712-729`, `:784-801`, `:834-845`
- **Problema:** agregação feita no cliente sobre `limit: 200`.
- **Sintoma:** com mais de 200 arquivos, contagens e `tamanhoTotal` ficam parciais.
- **Correção:** endpoint de estatísticas no backend ou paginação completa no cliente.
- **Status:** PENDENTE.

## F19. Agenda filtra tarefas depois de limitar a 200

- **Severidade:** BAIXA
- **Local:** `client/src/components/CalendarView.tsx:281`, `:311-318`; `app/routers/tarefa_pessoal_router.py:50-74`
- **Problema:** API não aceita filtro por intervalo de `data_limite`; frontend filtra o array já limitado.
- **Sintoma:** tarefas do mês fora da primeira página não aparecem.
- **Correção:** filtros `data_limite_inicio`/`data_limite_fim` no backend.
- **Status:** PENDENTE.

---

# 4. Correções já confirmadas na auditoria anterior

Estas não precisam ser refeitas:

| Item | Evidência |
| --- | --- |
| Validação de produção de `SECRET_KEY` e `AUTO_CREATE_TABLES` | `app/core/config.py:53-78`; `test_seguranca_e_consistencia.py:16-35` |
| Path traversal e extensões perigosas no upload | `app/services/arquivo_service.py:25-61`; `test_seguranca_e_consistencia.py:38-62` |
| Revogação de token em troca de senha/desativação/reativação | `app/services/usuario_service.py:165-205`, `:251-255` |
| Chatbot `IDLE` aceita mensagens; só `OFFLINE` bloqueia | `app/schemas/chatbot_schema.py:7-10`; `chatbot_service.py:265-270` |
| Mensalidade atrasada derivada do vencimento | `app/services/mensalidade_cliente_service.py:30-110` |
| Busca global com `total` correto e notificações do próprio usuário | `app/services/busca_service.py:141-282` |
| Pydantic v2: `class Config` migrado para `ConfigDict` | 0 avisos em `python -m pytest -q` |
| Botão “Voltar para login” no primeiro acesso | `client/src/components/Login.tsx`; commits `4ab1cec` e `8baef5f` |
| Suite completa | `python -m pytest -q` → 35 passed; `npm run build`/`npm run lint` OK |

---

# 5. Ordem recomendada de correção

1. **Corrigir o banco** conforme item 1 e validar com `SELECT 1` + `alembic_version`.
2. **Invalidar tokens antigos** do banco existente (B1).
3. **Fechar o bypass de `ativo` no PATCH** (B2) e a auto-desativação (B9).
4. **Restringir histórico de chatbot** no backend e frontend (B3/F1).
5. **Encerra sessão após troca de senha** (F2) e corrigir restauração com refresh (F5).
6. **Normalizar datas** (B5/F3) antes de mexer em calendário.
7. **Corrigir `PartialUpdate`**, força de senha e `.env.example` (B4/B6/B10).
8. **Ajustar UX e validações** (F4, F6 a F19).
9. **Tratar arquivos, pastas e agregações** (B7, B8, F18, F19).

---

# 6. Checklist final antes de considerar o sistema estável

- [ ] `.env` existe e não é versionado.
- [ ] `DATABASE_URL` autentica com `SELECT 1`.
- [ ] `alembic_version` contém `c7a9f2e4b1d3`.
- [ ] `usuarios.token_version` existe e linhas antigas foram incrementadas.
- [ ] `/health` responde 200 com `"banco": "ok"`.
- [ ] Cadastro de usuário pela UI funciona sem 500.
- [ ] Troca de senha força novo login no frontend.
- [ ] Dois usuários não leem mensagens um do outro.
- [ ] Reuniões criadas às 14:00 aparecem às 14:00 no fuso esperado.
- [ ] Busca com 1 caractere não gera 422.
- [ ] `python -m pytest -q` → 35 passed.
- [ ] `cd client && npm run build && npm run lint` → OK.

---

# 7. Observação final

O erro do terminal não era erro de lógica Python: era configuração de conexão. O repositório nunca teve `.env`, então a aplicação usou a senha padrão `postgres`, que o PostgreSQL local não aceita. A lógica de cadastro em si já funciona — foi validada em SQLite temporário com HTTP 201 e login HTTP 200 —, mas ela depende de um banco acessível e com a migração aplicada.

Depois do item 1.5 ou 1.6, o erro `password authentication failed` desaparece. Os demais itens deste documento são melhorias de correção e endurecimento que devem ser tratadas na ordem do item 5.
