/**
 * Cliente HTTP central da aplicação.
 *
 * Responsabilidades:
 * - montar a URL base da API;
 * - anexar o token JWT em todas as requisições autenticadas;
 * - renovar o access token automaticamente usando o refresh token;
 * - padronizar erros da API em uma única classe (ApiError);
 * - expor métodos tipados por recurso para os componentes.
 */
import type {
  Arquivo,
  ArquivoEstatisticas,
  BacklogItem,
  BacklogPayload,
  Categoria,
  Chatbot,
  ChatbotPayload,
  ChatMensagem,
  ChatResposta,
  DashboardResumo,
  Link,
  LinkPayload,
  Mensalidade,
  MensalidadePayload,
  MensalidadeResumo,
  Notebook,
  NotebookPayload,
  Notificacao,
  NotificacaoPayload,
  Page,
  Pasta,
  Reuniao,
  ReuniaoPayload,
  RespostaBusca,
  SaudeResumo,
  Setor,
  SetorPayload,
  TarefaPessoal,
  TarefaPayload,
  TokenResponse,
  Usuario,
  UsuarioCreatePayload,
  UsuarioSelfUpdatePayload,
  UsuarioUpdatePayload,
} from './types'

/**
 * URL da API. Pode ser trocada por variável de ambiente no build.
 * O `??` aplica o fallback local e o `.replace(/\/$/, '')` remove a barra
 * final para evitar URLs com `//` ao concatenar os caminhos.
 */
const API_URL = (
  (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:8000/api'
).replace(/\/$/, '')

/**
 * URL raiz do servidor sem o sufixo `/api`.
 *
 * Rotas de infraestrutura (`/health`, `/test-db`) vivem fora do prefixo da
 * API de negócio. Derivar a base a partir de `API_URL` evita configurar duas
 * variáveis de ambiente e mantém o healthcheck funcionando tanto no localhost
 * quanto em um deploy com `VITE_API_URL` customizado. O regex só remove o
 * sufixo final, preservando barras em caminhos proxyados.
 */
const API_BASE = API_URL.replace(/\/api$/, '')

/**
 * Chaves usadas no localStorage para persistir a sessão entre recarregamentos.
 * Ficam separadas para facilitar leitura e remoção independente dos tokens.
 */
const ACCESS_TOKEN_KEY = 'focus-access-token'
const REFRESH_TOKEN_KEY = 'focus-refresh-token'

/**
 * Erro padronizado para que a interface consiga exibir mensagens amigáveis.
 * Herda de `Error` e carrega o status HTTP para diferenciação (ex.: 401/404).
 */
export class ApiError extends Error {
  /** Código de status HTTP devolvido pela API. */
  status: number

  /**
   * Cria o erro com status e mensagem.
   *
   * @param status Código HTTP da resposta.
   * @param message Mensagem legível para o usuário.
   */
  constructor(status: number, message: string) {
    super(message)
    // Ajusta o nome para facilitar inspeção em logs e DevTools.
    this.name = 'ApiError'
    this.status = status
  }
}

/**
 * Recupera o access token salvo, se existir.
 *
 * @returns O token JWT de acesso ou `null` quando não há sessão salva.
 */
export function getAccessToken(): string | null {
  return localStorage.getItem(ACCESS_TOKEN_KEY)
}

/**
 * Recupera o refresh token salvo, se existir.
 *
 * @returns O token JWT de renovação ou `null` quando não há sessão salva.
 */
export function getRefreshToken(): string | null {
  return localStorage.getItem(REFRESH_TOKEN_KEY)
}

/**
 * Salva os dois tokens após login ou renovação.
 *
 * @param tokens Par de tokens devolvido pela API.
 * @returns Nada; a persistência é feita no localStorage.
 */
export function saveTokens(tokens: TokenResponse): void {
  localStorage.setItem(ACCESS_TOKEN_KEY, tokens.access_token)
  localStorage.setItem(REFRESH_TOKEN_KEY, tokens.refresh_token)
}

/**
 * Remove a sessão local.
 *
 * @returns Nada; apaga access e refresh tokens do localStorage.
 */
export function clearTokens(): void {
  localStorage.removeItem(ACCESS_TOKEN_KEY)
  localStorage.removeItem(REFRESH_TOKEN_KEY)
}

/**
 * Extrai a mensagem mais útil possível de um corpo de erro da API.
 * O backend pode devolver texto puro, `{ detail: string }` ou
 * `{ detail: [{ msg: string }] }` (formato de validação do FastAPI).
 *
 * @param payload Corpo já parseado da resposta de erro.
 * @param fallback Mensagem usada quando nenhum detalhe é encontrado.
 * @returns Uma mensagem de erro legível.
 */
function extrairDetalhe(payload: unknown, fallback: string): string {
  // Texto puro: usa diretamente quando não está vazio.
  if (typeof payload === 'string' && payload.trim()) return payload
  if (payload && typeof payload === 'object') {
    const detail = (payload as { detail?: unknown }).detail
    if (typeof detail === 'string') return detail
    if (Array.isArray(detail)) {
      // Lista de erros de validação: concatena todas as mensagens.
      return detail
        .map((item) => {
          if (item && typeof item === 'object' && 'msg' in item) {
            return String((item as { msg: unknown }).msg)
          }
          return String(item)
        })
        .join('; ')
    }
  }
  return fallback
}

/**
 * Monta query strings ignorando valores vazios.
 * Campos `undefined`, `null` ou string vazia não são enviados, evitando
 * filtros indesejados no backend.
 *
 * @param params Mapa de parâmetros de consulta.
 * @returns A query string começando com `?` ou uma string vazia.
 */
function queryString(params?: Record<string, string | number | boolean | null | undefined>): string {
  if (!params) return ''
  const search = new URLSearchParams()
  Object.entries(params).forEach(([chave, valor]) => {
    if (valor !== undefined && valor !== null && valor !== '') {
      search.append(chave, String(valor))
    }
  })
  const texto = search.toString()
  return texto ? `?${texto}` : ''
}

/** Evita disparar várias renovações simultâneas quando o token expira. */
let renovacaoEmAndamento: Promise<boolean> | null = null

/**
 * Tenta renovar o access token com o refresh token salvo.
 * Chamadas concorrentes reaproveitam a mesma Promise para não gerar
 * múltiplas requisições de refresh.
 *
 * @returns `true` se a renovação foi concluída, `false` caso contrário.
 */
export async function renovarToken(): Promise<boolean> {
  // Se já existe uma renovação em andamento, aguarda o mesmo resultado.
  if (renovacaoEmAndamento) return renovacaoEmAndamento

  renovacaoEmAndamento = (async () => {
    const refreshToken = getRefreshToken()
    // Sem refresh token não há como renovar a sessão.
    if (!refreshToken) return false

    try {
      // Envia o refresh token diretamente para a rota de renovação.
      const resposta = await fetch(`${API_URL}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: refreshToken }),
      })

      if (!resposta.ok) {
        // Refresh inválido/expirado: descarta a sessão local.
        clearTokens()
        return false
      }

      // Substitui os tokens antigos pelos recém-emitidos.
      const tokens = (await resposta.json()) as TokenResponse
      saveTokens(tokens)
      return true
    } catch {
      // Falha de rede ou JSON inválido: limpa a sessão por segurança.
      clearTokens()
      return false
    } finally {
      // Libera a trava para permitir futuras renovações.
      renovacaoEmAndamento = null
    }
  })()

  return renovacaoEmAndamento
}

/**
 * Executa uma requisição já com autenticação e renovação automática.
 * O retry acontece apenas uma vez para evitar loops infinitos.
 *
 * @param path Caminho relativo da API (ex.: `/auth/me`).
 * @param options Opções do `fetch` (método, corpo, cabeçalhos etc.).
 * @param tentarRenovar Controla se um 401 pode disparar renovação do token.
 * @param baseUrl Base usada na URL; `API_BASE` para rotas fora de `/api`.
 * @returns A resposta bruta do `fetch` (inclusive respostas de erro).
 */
async function executarFetch(
  path: string,
  options: RequestInit = {},
  tentarRenovar = true,
  baseUrl: string = API_URL,
): Promise<Response> {
  const headers = new Headers(options.headers)
  const token = getAccessToken()
  const body = options.body

  // Anexa o JWT quando há sessão ativa.
  if (token) headers.set('Authorization', `Bearer ${token}`)
  // Define JSON como padrão, exceto para uploads multipart (FormData).
  if (body && !(body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }

  const resposta = await fetch(`${baseUrl}${path}`, { ...options, headers })

  // Em caso de 401, tenta renovar e repetir a requisição uma única vez.
  // Rotas de autenticação ficam de fora para não provocar loops.
  if (
    resposta.status === 401 &&
    tentarRenovar &&
    getRefreshToken() &&
    !path.startsWith('/auth/login') &&
    !path.startsWith('/auth/refresh') &&
    !path.startsWith('/auth/registrar')
  ) {
    const renovado = await renovarToken()
    if (renovado) return executarFetch(path, options, false, baseUrl)
  }

  return resposta
}

/**
 * Faz uma requisição e devolve o JSON tipado, lançando ApiError em falhas.
 *
 * @param path Caminho relativo da API.
 * @param options Opções do `fetch`.
 * @param baseUrl Base da URL; informe `API_BASE` para rotas sem `/api`.
 * @returns O corpo da resposta convertido para o tipo `T`.
 * @throws {ApiError} Quando a resposta HTTP não é bem-sucedida.
 */
async function request<T>(
  path: string,
  options: RequestInit = {},
  baseUrl: string = API_URL,
): Promise<T> {
  const resposta = await executarFetch(path, options, true, baseUrl)
  // Lê como texto primeiro para lidar com respostas vazias ou não-JSON.
  const texto = await resposta.text()

  let payload: unknown = null
  if (texto) {
    try {
      payload = JSON.parse(texto)
    } catch {
      // Corpo não-JSON: mantém o texto cru como payload.
      payload = texto
    }
  }

  if (!resposta.ok) {
    throw new ApiError(
      resposta.status,
      extrairDetalhe(payload, `Falha na requisição (${resposta.status})`),
    )
  }

  return payload as T
}

/**
 * Faz uma requisição binária (download de arquivo).
 *
 * @param path Caminho relativo do arquivo na API.
 * @returns O conteúdo do arquivo como `Blob`.
 * @throws {ApiError} Quando o download falha.
 */
async function requestBlob(path: string): Promise<Blob> {
  const resposta = await executarFetch(path)
  if (!resposta.ok) {
    throw new ApiError(resposta.status, 'Não foi possível baixar o arquivo')
  }
  return resposta.blob()
}

/**
 * Fachada tipada da API.
 * Os componentes importam apenas `api` e não precisam montar URLs manualmente.
 * Cada recurso agrupa operações CRUD e ações específicas, todas delegando para
 * `request` (JSON) ou `requestBlob` (binário).
 */
export const api = {
  /** Autenticação: login, cadastro inicial, dados do usuário logado e troca de senha. */
  auth: {
    /**
     * Autentica com e-mail/senha e devolve o par de tokens JWT.
     *
     * @param email E-mail cadastrado do usuário.
     * @param senha Senha em texto puro (trafega apenas via HTTPS).
     * @returns Tokens de acesso e renovação para a sessão.
     */
    login: (email: string, senha: string) =>
      request<TokenResponse>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, senha }),
      }),

    /**
     * Cadastra o primeiro administrador (permitido apenas com o banco vazio).
     *
     * @param dados Nome, e-mail e senha do administrador inicial.
     * @returns O usuário criado com perfil ADMIN.
     */
    registrar: (dados: UsuarioCreatePayload) =>
      request<Usuario>('/auth/registrar', {
        method: 'POST',
        body: JSON.stringify(dados),
      }),

    /**
     * Retorna o usuário autenticado a partir do token atual.
     *
     * @returns Perfil completo do usuário da sessão.
     */
    me: () => request<Usuario>('/auth/me'),

    /**
     * Troca a senha do usuário logado informando a senha atual.
     *
     * @param senha_atual Senha vigente, usada como confirmação de identidade.
     * @param nova_senha Nova senha validada no backend.
     * @returns Mensagem de confirmação do backend.
     */
    alterarSenha: (senha_atual: string, nova_senha: string) =>
      request<{ mensagem: string }>('/auth/alterar-senha', {
        method: 'POST',
        body: JSON.stringify({ senha_atual, nova_senha }),
      }),
  },

  /** Gerenciamento de usuários (listagem paginada, CRUD e ativação/desativação). */
  usuarios: {
    /**
     * Lista usuários com filtros e paginação opcionais.
     *
     * @param params Filtros como `busca`, `perfil` e `skip/limit`.
     * @returns Página de usuários; exige perfil ADMIN no backend.
     */
    list: (params?: Record<string, string | number | boolean | null | undefined>) =>
      request<Page<Usuario>>(`/usuarios/${queryString(params)}`),
    /**
     * Retorna o próprio usuário logado via rota de usuários.
     *
     * @returns Dados do usuário autenticado.
     */
    me: () => request<Usuario>('/usuarios/me'),
    /**
     * Atualiza os campos que o próprio usuário pode editar.
     *
     * @param dados Apenas nome e cargo são aceitos pelo backend nesta rota.
     * @returns Usuário com os dados atualizados.
     */
    updateMe: (dados: UsuarioSelfUpdatePayload) =>
      request<Usuario>('/usuarios/me', {
        method: 'PATCH',
        body: JSON.stringify(dados),
      }),
    /**
     * Cria um novo usuário (ação administrativa).
     *
     * @param dados Dados completos, incluindo senha inicial.
     * @returns Usuário recém-criado.
     */
    create: (dados: UsuarioCreatePayload) =>
      request<Usuario>('/usuarios/', {
        method: 'POST',
        body: JSON.stringify(dados),
      }),
    /**
     * Atualiza um usuário pelo identificador.
     *
     * @param id Identificador do usuário alterado.
     * @param dados Campos parciais a aplicar (nome, perfil, ativo etc.).
     * @returns Usuário atualizado.
     */
    update: (id: number, dados: UsuarioUpdatePayload) =>
      request<Usuario>(`/usuarios/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(dados),
      }),
    /**
     * Reativa o acesso de um usuário.
     *
     * @param id Identificador do usuário.
     * @returns Usuário com `ativo = true`.
     */
    ativar: (id: number) =>
      request<Usuario>(`/usuarios/${id}/ativar`, { method: 'POST' }),
    /**
     * Suspende o acesso de um usuário sem excluí-lo.
     *
     * @param id Identificador do usuário.
     * @returns Usuário com `ativo = false`.
     */
    desativar: (id: number) =>
      request<Usuario>(`/usuarios/${id}/desativar`, { method: 'POST' }),
    /**
     * Remove um usuário. No backend a exclusão é lógica: o registro fica com
     * `ativo = false` para preservar vínculos históricos (autoria, reuniões).
     *
     * @param id Identificador do usuário.
     * @returns Mensagem de confirmação.
     */
    remove: (id: number) =>
      request<{ mensagem: string }>(`/usuarios/${id}`, { method: 'DELETE' }),
  },

  /** Setores da empresa usados para organizar usuários e itens. */
  setores: {
    /**
     * Lista setores com filtros e paginação opcionais.
     *
     * @param params Filtros como `status`, `busca` e `skip/limit`.
     * @returns Página de setores.
     */
    list: (params?: Record<string, string | number | boolean | null | undefined>) =>
      request<Page<Setor>>(`/setores/${queryString(params)}`),
    /**
     * Cria um novo setor.
     *
     * @param dados Nome e descrição; o status inicial é ATIVO.
     * @returns Setor criado.
     */
    create: (dados: SetorPayload) =>
      request<Setor>('/setores/', {
        method: 'POST',
        body: JSON.stringify(dados),
      }),
    /**
     * Atualiza parcialmente um setor.
     *
     * @param id Identificador do setor.
     * @param dados Campos a alterar (nome, descrição ou status).
     * @returns Setor atualizado.
     */
    update: (id: number, dados: Partial<SetorPayload>) =>
      request<Setor>(`/setores/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(dados),
      }),
    /**
     * Remove um setor.
     *
     * @param id Identificador do setor.
     * @returns Mensagem de confirmação.
     */
    remove: (id: number) =>
      request<{ mensagem: string }>(`/setores/${id}`, { method: 'DELETE' }),
  },

  /** Indicadores consolidados exibidos na tela inicial. */
  dashboard: {
    /**
     * Busca o resumo com contadores e próximas reuniões.
     *
     * @returns Agregados calculados pelo dashboard_service.
     */
    resumo: () => request<DashboardResumo>('/dashboard/resumo'),
  },

  /**
   * Healthcheck da aplicação. Roda fora do prefixo `/api`, por isso usa
   * `API_BASE`; falhas de rede também são convertidas em `ApiError`.
   *
   * @returns Estado do serviço e, principalmente, da conexão com o banco.
   */
  health: () => request<SaudeResumo>('/health', {}, API_BASE),

  /**
   * Busca global por termo em todos os recursos indexados.
   *
   * @param termo Texto digitado na barra de busca do Shell.
   * @returns Resultados já normalizados e limitados pelo backend.
   */
  busca: (termo: string) =>
    request<RespostaBusca>(`/busca/${queryString({ q: termo })}`),

  /** Arquivos enviados, incluindo upload multipart e download binário. */
  arquivos: {
    /**
     * Lista arquivos com filtros e paginação opcionais.
     *
     * @param params Filtros como `busca`, `categoria_id`, `pasta_id` e paginação.
     * @returns Página de metadados de arquivos.
     */
    list: (params?: Record<string, string | number | boolean | null | undefined>) =>
      request<Page<Arquivo>>(`/arquivos/${queryString(params)}`),

    estatisticas: () => request<ArquivoEstatisticas>('/arquivos/estatisticas'),

    /**
     * Envia um arquivo via FormData, associando categoria e pasta opcionais.
     *
     * @param arquivo Arquivo selecionado no input do navegador.
     * @param titulo Nome amigável exibido na biblioteca.
     * @param categoriaId Categoria existente, quando selecionada.
     * @param pastaId Pasta existente, quando selecionada.
     * @returns Metadado do arquivo criado no servidor.
     */
    upload: (arquivo: File, titulo: string, categoriaId?: number, pastaId?: number) => {
      const form = new FormData()
      form.append('arquivo', arquivo)
      form.append('titulo', titulo)
      if (categoriaId) form.append('categoria_id', String(categoriaId))
      if (pastaId) form.append('pasta_id', String(pastaId))
      return request<Arquivo>('/arquivos/upload', { method: 'POST', body: form })
    },

    /**
     * Baixa o conteúdo binário do arquivo.
     *
     * @param id Identificador do arquivo.
     * @returns Blob usado pelo componente para montar uma URL temporária.
     */
    download: (id: number) => requestBlob(`/arquivos/${id}/download`),

    /**
     * Atualiza metadados do arquivo (título, categoria e pasta).
     *
     * @param id Identificador do arquivo.
     * @param dados Campos parciais; `null` desassocia categoria/pasta.
     * @returns Arquivo com os metadados atualizados.
     */
    update: (id: number, dados: { titulo?: string; categoria_id?: number | null; pasta_id?: number | null }) =>
      request<Arquivo>(`/arquivos/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(dados),
      }),

    /**
     * Remove um arquivo e seu conteúdo do servidor.
     *
     * @param id Identificador do arquivo.
     * @returns Mensagem de confirmação.
     */
    remove: (id: number) =>
      request<{ mensagem: string }>(`/arquivos/${id}`, { method: 'DELETE' }),
  },

  /** Categorias usadas para classificar arquivos. */
  categorias: {
    /**
     * Lista categorias com filtros e paginação opcionais.
     *
     * @param params Filtros e paginação da listagem.
     * @returns Página de categorias.
     */
    list: (params?: Record<string, string | number | boolean | null | undefined>) =>
      request<Page<Categoria>>(`/categorias/${queryString(params)}`),
    /**
     * Cria uma nova categoria.
     *
     * @param dados Nome e descrição opcional.
     * @returns Categoria criada.
     */
    create: (dados: { nome: string; descricao?: string | null }) =>
      request<Categoria>('/categorias/', {
        method: 'POST',
        body: JSON.stringify(dados),
      }),
    /**
     * Atualiza nome/descrição de uma categoria (ação administrativa).
     *
     * @param id Identificador da categoria.
     * @param dados Campos parciais a alterar.
     * @returns Categoria atualizada.
     */
    update: (id: number, dados: { nome?: string; descricao?: string | null }) =>
      request<Categoria>(`/categorias/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(dados),
      }),
    /**
     * Remove uma categoria (ação administrativa).
     *
     * @param id Identificador da categoria.
     * @returns Mensagem de confirmação.
     */
    remove: (id: number) =>
      request<{ mensagem: string }>(`/categorias/${id}`, { method: 'DELETE' }),
  },

  /** Pastas hierárquicas usadas para organizar arquivos. */
  pastas: {
    /**
     * Lista pastas com filtros e paginação opcionais.
     *
     * @param params Filtros e paginação da listagem.
     * @returns Página de pastas.
     */
    list: (params?: Record<string, string | number | boolean | null | undefined>) =>
      request<Page<Pasta>>(`/pastas/${queryString(params)}`),
    /**
     * Cria uma pasta, opcionalmente vinculada a uma pasta pai.
     *
     * @param dados Nome, descrição e, se houver, ID da pasta pai.
     * @returns Pasta criada.
     */
    create: (dados: { nome: string; descricao?: string | null; pasta_pai_id?: number | null }) =>
      request<Pasta>('/pastas/', {
        method: 'POST',
        body: JSON.stringify(dados),
      }),
    /**
     * Atualiza uma pasta; `pasta_pai_id: null` a move para a raiz.
     *
     * @param id Identificador da pasta.
     * @param dados Campos parciais a alterar.
     * @returns Pasta atualizada.
     */
    update: (id: number, dados: { nome?: string; descricao?: string | null; pasta_pai_id?: number | null }) =>
      request<Pasta>(`/pastas/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(dados),
      }),
    /**
     * Remove uma pasta (ação administrativa).
     *
     * @param id Identificador da pasta.
     * @returns Mensagem de confirmação.
     */
    remove: (id: number) =>
      request<{ mensagem: string }>(`/pastas/${id}`, { method: 'DELETE' }),
  },

  /** Links úteis compartilhados pela equipe. */
  links: {
    /**
     * Lista links com filtros e paginação opcionais.
     *
     * @param params Filtros e paginação da listagem.
     * @returns Página de links.
     */
    list: (params?: Record<string, string | number | boolean | null | undefined>) =>
      request<Page<Link>>(`/links/${queryString(params)}`),
    /**
     * Cria um novo link.
     *
     * @param dados Título, URL e metadados opcionais.
     * @returns Link criado.
     */
    create: (dados: LinkPayload) =>
      request<Link>('/links/', {
        method: 'POST',
        body: JSON.stringify(dados),
      }),
    /**
     * Atualiza um link; o dono ou um ADMIN pode alterá-lo.
     *
     * @param id Identificador do link.
     * @param dados Campos parciais a alterar.
     * @returns Link atualizado.
     */
    update: (id: number, dados: Partial<LinkPayload>) =>
      request<Link>(`/links/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(dados),
      }),
    /**
     * Remove um link.
     *
     * @param id Identificador do link.
     * @returns Mensagem de confirmação.
     */
    remove: (id: number) =>
      request<{ mensagem: string }>(`/links/${id}`, { method: 'DELETE' }),
  },

  /** Itens de backlog (features, bugs, melhorias etc.). */
  backlog: {
    /**
     * Lista itens com filtros e paginação opcionais.
     *
     * @param params Filtros de tipo/status e paginação.
     * @returns Página de itens do backlog.
     */
    list: (params?: Record<string, string | number | boolean | null | undefined>) =>
      request<Page<BacklogItem>>(`/backlog/${queryString(params)}`),
    /**
     * Cria um item de backlog.
     *
     * @param dados Título, tipo e demais campos opcionais.
     * @returns Item criado.
     */
    create: (dados: BacklogPayload) =>
      request<BacklogItem>('/backlog/', {
        method: 'POST',
        body: JSON.stringify(dados),
      }),
    /**
     * Atualiza parcialmente um item de backlog.
     *
     * @param id Identificador do item.
     * @param dados Campos parciais a alterar.
     * @returns Item atualizado.
     */
    update: (id: number, dados: Partial<BacklogPayload>) =>
      request<BacklogItem>(`/backlog/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(dados),
      }),
    /**
     * Altera somente o status do item (atalho para kanban/listas).
     *
     * @param id Identificador do item.
     * @param status Novo status da coluna de destino.
     * @returns Item com o status alterado.
     */
    status: (id: number, status: BacklogItem['status']) =>
      request<BacklogItem>(`/backlog/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }),
    /**
     * Remove um item de backlog.
     *
     * @param id Identificador do item.
     * @returns Mensagem de confirmação.
     */
    remove: (id: number) =>
      request<{ mensagem: string }>(`/backlog/${id}`, { method: 'DELETE' }),
  },

  /** Reuniões da agenda, incluindo participantes. */
  reunioes: {
    /**
     * Lista reuniões com filtros e paginação opcionais.
     *
     * @param params Intervalo `data_inicio`/`data_fim` e paginação.
     * @returns Página de reuniões do intervalo.
     */
    list: (params?: Record<string, string | number | boolean | null | undefined>) =>
      request<Page<Reuniao>>(`/reunioes/${queryString(params)}`),
    /**
     * Cria uma reunião com horário e participantes.
     *
     * @param dados Título, horários e IDs dos participantes.
     * @returns Reunião criada.
     */
    create: (dados: ReuniaoPayload) =>
      request<Reuniao>('/reunioes/', {
        method: 'POST',
        body: JSON.stringify(dados),
      }),
    /**
     * Atualiza parcialmente uma reunião.
     *
     * @param id Identificador da reunião.
     * @param dados Campos a alterar (horários, título, link, participantes).
     * @returns Reunião atualizada.
     */
    update: (id: number, dados: Partial<ReuniaoPayload>) =>
      request<Reuniao>(`/reunioes/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(dados),
      }),
    /**
     * Remove uma reunião.
     *
     * @param id Identificador da reunião.
     * @returns Mensagem de confirmação.
     */
    remove: (id: number) =>
      request<{ mensagem: string }>(`/reunioes/${id}`, { method: 'DELETE' }),
  },

  /** Tarefas pessoais do usuário logado. */
  tarefas: {
    /**
     * Lista as tarefas do próprio usuário.
     *
     * @param params Paginação e filtros (por exemplo `status`).
     * @returns Página de tarefas do usuário da sessão.
     */
    minhas: (params?: Record<string, string | number | boolean | null | undefined>) =>
      request<Page<TarefaPessoal>>(`/tarefas-pessoais/minhas${queryString(params)}`),
    /**
     * Cria uma tarefa pessoal.
     *
     * @param dados Título e, opcionalmente, descrição, prazo e status.
     * @returns Tarefa criada.
     */
    create: (dados: TarefaPayload) =>
      request<TarefaPessoal>('/tarefas-pessoais/', {
        method: 'POST',
        body: JSON.stringify(dados),
      }),
    /**
     * Atualiza título/descrição/prazo de uma tarefa.
     *
     * @param id Identificador da tarefa.
     * @param dados Campos parciais a alterar.
     * @returns Tarefa atualizada.
     */
    update: (id: number, dados: Partial<TarefaPayload>) =>
      request<TarefaPessoal>(`/tarefas-pessoais/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(dados),
      }),
    /**
     * Altera somente o status da tarefa (usado pelo checkbox do dashboard).
     *
     * @param id Identificador da tarefa.
     * @param status Novo status da tarefa.
     * @returns Tarefa com o status alterado.
     */
    status: (id: number, status: TarefaPessoal['status']) =>
      request<TarefaPessoal>(`/tarefas-pessoais/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }),
    /**
     * Remove uma tarefa pessoal.
     *
     * @param id Identificador da tarefa.
     * @returns Mensagem de confirmação.
     */
    remove: (id: number) =>
      request<{ mensagem: string }>(`/tarefas-pessoais/${id}`, { method: 'DELETE' }),
  },

  /** Mensalidades de clientes e seus indicadores financeiros. */
  mensalidades: {
    /**
     * Lista mensalidades com filtros e paginação opcionais.
     *
     * @param params Filtros de status/vencimento e paginação.
     * @returns Página de mensalidades.
     */
    list: (params?: Record<string, string | number | boolean | null | undefined>) =>
      request<Page<Mensalidade>>(`/mensalidades/${queryString(params)}`),
    /**
     * Cria uma nova mensalidade.
     *
     * @param dados Cliente, valor, vencimento e observação.
     * @returns Mensalidade criada.
     */
    create: (dados: MensalidadePayload) =>
      request<Mensalidade>('/mensalidades/', {
        method: 'POST',
        body: JSON.stringify(dados),
      }),
    /**
     * Atualiza os dados cadastrais da mensalidade (ação administrativa).
     *
     * @param id Identificador da mensalidade.
     * @param dados Campos parciais; não altera a data do pagamento.
     * @returns Mensalidade atualizada.
     */
    update: (id: number, dados: Partial<MensalidadePayload>) =>
      request<Mensalidade>(`/mensalidades/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(dados),
      }),
    /**
     * Marca a mensalidade como paga, aceitando uma data opcional.
     *
     * @param id Identificador da mensalidade.
     * @param data_pagamento Data do pagamento; `null` deixa o backend assumir "agora".
     * @returns Mensalidade com status PAGO.
     */
    pagar: (id: number, data_pagamento?: string | null) =>
      request<Mensalidade>(`/mensalidades/${id}/pagar`, {
        method: 'PATCH',
        body: JSON.stringify({ data_pagamento: data_pagamento ?? null }),
      }),
    /**
     * Busca o resumo financeiro (pendentes, pagas, atrasadas e valores).
     *
     * @returns Agregado global calculado pelo serviço de mensalidades.
     */
    resumo: () => request<MensalidadeResumo>('/mensalidades/resumo'),
    /**
     * Remove uma mensalidade (ação administrativa).
     *
     * @param id Identificador da mensalidade.
     * @returns Mensagem de confirmação.
     */
    remove: (id: number) =>
      request<{ mensagem: string }>(`/mensalidades/${id}`, { method: 'DELETE' }),
  },

  /** Chatbots de IA, incluindo histórico e envio de mensagens. */
  chatbots: {
    /**
     * Lista chatbots com filtros e paginação opcionais.
     *
     * @param params Filtros e paginação da listagem.
     * @returns Página de chatbots.
     */
    list: (params?: Record<string, string | number | boolean | null | undefined>) =>
      request<Page<Chatbot>>(`/chatbots/${queryString(params)}`),
    /**
     * Cria um novo chatbot.
     *
     * @param dados Nome, modelo e status inicial do bot.
     * @returns Chatbot criado.
     */
    create: (dados: ChatbotPayload) =>
      request<Chatbot>('/chatbots/', {
        method: 'POST',
        body: JSON.stringify(dados),
      }),
    /**
     * Atualiza parcialmente um chatbot (edição restrita a ADMIN na UI).
     *
     * @param id Identificador do bot.
     * @param dados Campos a alterar (nome, versão, modelo ou status).
     * @returns Chatbot atualizado.
     */
    update: (id: number, dados: Partial<ChatbotPayload>) =>
      request<Chatbot>(`/chatbots/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(dados),
      }),
    /**
     * Remove um chatbot.
     *
     * @param id Identificador do bot.
     * @returns Mensagem de confirmação.
     */
    remove: (id: number) =>
      request<{ mensagem: string }>(`/chatbots/${id}`, { method: 'DELETE' }),
    /**
     * Lista o histórico de mensagens de um chatbot.
     *
     * @param id Identificador do bot.
     * @param params Paginação do histórico.
     * @returns Página de mensagens em ordem cronológica.
     */
    mensagens: (id: number, params?: Record<string, string | number | boolean | null | undefined>) =>
      request<Page<ChatMensagem>>(`/chatbots/${id}/mensagens${queryString(params)}`),
    /**
     * Envia uma mensagem e devolve a resposta gerada pelo chatbot.
     *
     * @param id Identificador do bot selecionado.
     * @param conteudo Texto digitado pelo usuário.
     * @returns Par pergunta/resposta já persistido no histórico.
     */
    enviar: (id: number, conteudo: string) =>
      request<ChatResposta>(`/chatbots/${id}/mensagens`, {
        method: 'POST',
        body: JSON.stringify({ conteudo }),
      }),
  },

  /** Notebooks/documentação interna organizados por grupo. */
  notebooks: {
    /**
     * Lista notebooks com filtros e paginação opcionais.
     *
     * @param params Filtros e paginação da listagem.
     * @returns Página de notebooks.
     */
    list: (params?: Record<string, string | number | boolean | null | undefined>) =>
      request<Page<Notebook>>(`/notebooks/${queryString(params)}`),
    /**
     * Cria um novo notebook.
     *
     * @param dados Grupo, título, conteúdo e tags.
     * @returns Notebook criado.
     */
    create: (dados: NotebookPayload) =>
      request<Notebook>('/notebooks/', {
        method: 'POST',
        body: JSON.stringify(dados),
      }),
    /**
     * Atualiza parcialmente um notebook (dono ou ADMIN).
     *
     * @param id Identificador do notebook.
     * @param dados Campos a alterar.
     * @returns Notebook atualizado.
     */
    update: (id: number, dados: Partial<NotebookPayload>) =>
      request<Notebook>(`/notebooks/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(dados),
      }),
    /**
     * Remove um notebook (dono ou ADMIN).
     *
     * @param id Identificador do notebook.
     * @returns Mensagem de confirmação.
     */
    remove: (id: number) =>
      request<{ mensagem: string }>(`/notebooks/${id}`, { method: 'DELETE' }),
  },

  /** Notificações do usuário logado e criação administrativa. */
  notificacoes: {
    /**
     * Lista as notificações do próprio usuário.
     *
     * @param params Paginação e filtro `lida`.
     * @returns Página de notificações do usuário da sessão.
     */
    minhas: (params?: Record<string, string | number | boolean | null | undefined>) =>
      request<Page<Notificacao>>(`/notificacoes/minhas${queryString(params)}`),
    contador: () => request<{ nao_lidas: number }>('/notificacoes/contador'),
    /**
     * Cria uma notificação para um destinatário (somente ADMIN no backend).
     *
     * @param dados Destinatário, título, mensagem e metadados opcionais.
     * @returns Notificação criada.
     */
    create: (dados: NotificacaoPayload) =>
      request<Notificacao>('/notificacoes/', {
        method: 'POST',
        body: JSON.stringify(dados),
      }),
    /**
     * Marca uma notificação como lida.
     *
     * @param id Identificador da notificação.
     * @returns Notificação atualizada.
     */
    ler: (id: number) =>
      request<Notificacao>(`/notificacoes/${id}/ler`, { method: 'PATCH' }),
    /**
     * Marca todas as notificações como lidas.
     *
     * @returns Mensagem com a quantidade atualizada.
     */
    lerTodas: () =>
      request<{ mensagem: string }>('/notificacoes/ler-todas', { method: 'PATCH' }),
    /**
     * Remove uma notificação.
     *
     * @param id Identificador da notificação.
     * @returns Mensagem de confirmação.
     */
    remove: (id: number) =>
      request<{ mensagem: string }>(`/notificacoes/${id}`, { method: 'DELETE' }),
  },
}
