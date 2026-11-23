# Análise completa e pendências do Sistema Focus — ATUALIZADO

Data da auditoria: 2026-11-23  
Data da correção: 2026-11-23  
Escopo: backend (`app/`, FastAPI/SQLAlchemy) e frontend (`client/`, React/TypeScript/Vite).

> Esta análise foi revisada após a execução das correções. Os problemas abaixo marcados como **RESOLVIDO** foram alterados no código e validados com testes/build/lint. Itens marcados como **RECOMENDAÇÃO** são providências operacionais que dependem do ambiente de deploy.

## 1. Estado do repositório

- Commits anteriores:
  - `4ca06bc docs(backend): adiciona docstrings e comentários explicativos`
  - `507fced docs: adiciona comentários detalhados em todo o código`
  - `2181118 Atualização banco de dados pycache`
- Correções desta rodada (a commitar):
  - segurança de autenticação, upload e healthcheck;
  - consistência de schemas/serviços;
  - comentários e funcionalidades do frontend;
  - novos testes e limpeza de `.pyc` versionados.

### Verificações finais

| Comando | Resultado |
| --- | --- |
| `python -m pytest -q` | 35 testes passaram |
| `python -m py_compile` em todo `app/` | OK |
| `cd client && npm run build` | OK |
| `cd client && npm run lint` | OK |
| Avisos Pydantic `class Config` | 0 (todos migrados para `ConfigDict`) |

## 2. Segurança — RESOLVIDO

### 2.1 Leitura arbitrária de arquivos

- **Antes:** `ArquivoCreate.caminho_arquivo` aceitava qualquer caminho e `FileResponse` o seguia.
- **Agora:** `app/services/arquivo_service.py` possui `_caminho_seguro()`, que resolve o caminho e exige que ele esteja dentro de `UPLOAD_DIR`. Caminhos com `..`, absolutos externos ou symlinks que escapam retornam 400.
- O mesmo helper é usado no cadastro de metadados, no download e na exclusão física.
- Uploads passaram a ter whitelist de extensões (`EXTENSOES_PERMITIDAS`), bloqueando `.exe`, scripts, etc.
- Testes: `test_upload_rejeita_extensao_perigosa_e_caminho_traversal`.

### 2.2 SECRET_KEY e inicialização

- **Antes:** chave JWT padrão e criação de tabelas/admin tolerava falhas silenciosamente.
- **Agora:** `app/core/config.py` valida, via `model_validator`, que em produção a chave tenha ao menos 32 caracteres, não seja o placeholder e que `AUTO_CREATE_TABLES` seja `false`.
- `AUTO_CREATE_TABLES` agora default `false`; migrações Alembic são o caminho recomendado.
- `app/main.py` interrompe o startup se criação de tabelas/admin falhar e `/health` retorna HTTP 503 quando o banco está degradado.
- `/test-db` expõe detalhes apenas com `DEBUG=true`.
- Teste: `test_configuracao_de_producao_rejeita_valores_inseguros`.

### 2.3 Revogação de tokens

- **Antes:** access/refresh tokens continuavam válidos após troca de senha ou desativação.
- **Agora:** `Usuario.token_version` (migração `c7a9f2e4b1d3`) é incluído como claim `ver` nos tokens; `deps.py` e `/auth/refresh` comparam com o valor atual do banco.
- `alterar_senha`, `desativar_usuario` e `reativar_usuario` incrementam a versão.
- Tokens antigos sem claim `ver` são tratados como versão 0 (compatibilidade).
- Testes: `test_desativar_usuario_revoga_tokens_antigos` e teste atualizado `test_alterar_senha`.

### 2.4 Bootstrap do admin

- Race condition no primeiro cadastro tratada com `IntegrityError` + verificação de contagem em `auth_service.py`: requisições concorrentes recebem 409 em vez de 500.

## 3. Backend — RESOLVIDO

- **Pydantic v2:** 16 `class Config` migrados para `model_config = ConfigDict(from_attributes=True)`.
- **PartialUpdate:** aceita `None` explícito somente em `campos_limpaveis` declarados nos 13 schemas de PATCH; payload vazio e campos `NOT NULL` continuam rejeitados.
- **Chatbot:** `StatusChatbot` unificado em criação/atualização/resposta; helper `status_aceita_mensagens()` documenta que somente `OFFLINE` bloqueia. `IDLE` conversa normalmente. Teste: `test_chatbot_idle_aceita_mensagens`.
- **Busca global:** `total` agora reflete resultados após o limite; inclui notificações do próprio usuário, categorias, pastas e setores, sem N+1. Teste: `test_busca_global_inclui_notificacoes_do_proprio_usuario`.
- **Paginação:** `common_service` limita `skip >= 0` e `limit` entre 1 e 500 também na camada de serviço.
- **Reuniões:** validação de `data_hora_fim > data_hora_início`.
- **Mensalidades:** status `ATRASADO` derivado do vencimento em gravação e leitura, com coerência de datas de pagamento. Teste: `test_mensalidade_vencida_e_derivada_atrasada`.
- **Migração:** `app/alembic/versions/c7a9f2e4b1d3_adiciona_token_version.py` adiciona `token_version` com default 0.

## 4. Frontend — RESOLVIDO

- Comentários JSDoc detalhados em todos os arquivos de `client/src/`, incluindo os que antes tinham 0 comentários (`types.ts`, `theme.ts`, `icons.tsx`, CSS, `Dashboard.tsx`, `CalendarView.tsx`, `Chatbots.tsx`, `Notebooks.tsx`, `Team.tsx`, `Shell.tsx`).
- Novos métodos em `client/src/api/client.ts`: `categorias.update/remove`, `pastas.update/remove`, `links.update`, `tarefas.update`, `mensalidades.update`, `health()`.
- Funcionalidades conectadas na UI:
  - edição/exclusão de categorias, pastas, links, tarefas e mensalidades;
  - edição de arquivos e reuniões;
  - exclusão de tarefas, mensalidades e usuários;
  - resumo financeiro;
  - checkbox de tarefas no Dashboard chamando a API;
  - badge de saúde do sistema consultando `/health` (sem prefixo `/api`).
- Validação: `npm run build` e `npm run lint` passaram.

## 5. Testes — RESOLVIDO

- Suite ampliada de 29 para 35 testes.
- Novo arquivo: `app/tests/test_seguranca_e_consistencia.py`.
- `test_auth.py` atualizado para acompanhar a revogação de tokens após troca de senha.

## 6. Higiene do repositório — RESOLVIDO

- `.gitignore` já cobre `__pycache__/`, `*.pyc`, `*.db`, `.env`, `client/dist`.
- Arquivos `.pyc` que estavam rastreados foram removidos do índice com `git rm -r --cached` (os arquivos continuam no disco, apenas deixam de ser versionados).

## 7. Recomendações operacionais restantes

- Configurar `SECRET_KEY` longa e aleatória, `ENVIRONMENT=production`, `AUTO_CREATE_TABLES=false` e `DEBUG=false` no servidor.
- Aplicar `alembic upgrade head` antes de subir a API em produção.
- Publicar o frontend com `npm run build` atrás de proxy reverso ou CDN; `docker-compose.yml` atualmente sobe somente o backend.
- Considerar rate limiting/login e rotação periódica de `SECRET_KEY` em uma próxima iteração.

## 8. Conclusão

Todas as pendências funcionais e de segurança mapeadas na análise original foram implementadas e validadas. Os itens restantes são de configuração/infraestrutura do ambiente de deploy, não de código.
