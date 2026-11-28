/**
 * Tipos compartilhados entre a interface e a API.
 *
 * Mantemos os nomes dos campos iguais aos schemas do backend para evitar
 * conversões desnecessárias e deixar o contrato explícito. Como o projeto não
 * usa geração automática de clientes, este arquivo é a "fonte da verdade" do
 * TypeScript: quando o backend mudar, o tipo correspondente precisa mudar aqui
 * junto, e o compilador aponta os componentes que precisam ser ajustados.
 *
 * Convenções adotadas:
 * - sufixo `Payload` para dados enviados ao servidor (POST/PATCH);
 * - sufixo `Resumo` para agregados e projeções parciais;
 * - campos opcionais (`?`) apenas em payloads parciais, nunca em respostas.
 */

/**
 * Nível de acesso do usuário. Define quais rotas administrativas a interface
 * pode exibir; a autoridade real, porém, é sempre validada no backend.
 */
export type Perfil = 'ADMIN' | 'MEMBRO'

/**
 * Ciclo de vida de um item do backlog.
 * A ordem aqui é a mesma das colunas do kanban (pendente → andamento → pronto).
 */
export type StatusBacklog = 'PENDENTE' | 'EM_ANDAMENTO' | 'CONCLUIDO'

/** Criticidade de um item do backlog; usada para cor e ordenação visual. */
export type PrioridadeBacklog = 'BAIXA' | 'MEDIA' | 'ALTA'

/** Classificação do item do backlog, exibida como chip nos cartões. */
export type TipoBacklog = 'FEATURE' | 'BUG' | 'MELHORIA' | 'INFRA' | 'OUTRO'

/**
 * Status de uma tarefa pessoal.
 * Diferente do backlog, a conclusão é alternada por um checkbox na interface.
 */
export type StatusTarefa = 'PENDENTE' | 'EM_ANDAMENTO' | 'CONCLUIDA'

/** Situação financeira de uma mensalidade calculada pelo backend. */
export type StatusMensalidade = 'PENDENTE' | 'PAGO' | 'ATRASADO'

/**
 * Estados possíveis de um chatbot.
 * Há quatro valores porque o backend distingue "cadastrado" (ACTIVE) de
 * "conectado" (ONLINE) e "disponível, mas ocioso" (IDLE).
 */
export type StatusChatbot = 'ACTIVE' | 'ONLINE' | 'IDLE' | 'OFFLINE'

/** Autor de uma mensagem no histórico do chat: usuário humano ou assistente. */
export type PapelMensagem = 'USER' | 'ASSISTANT'

/** Categoria visual/semântica de uma notificação. */
export type TipoNotificacao = 'INFO' | 'ALERTA' | 'SUCESSO' | 'REUNIAO' | 'TAREFA' | 'FINANCEIRO'

/**
 * Envelope padrão das listagens paginadas do backend.
 *
 * O parâmetro `T` permite reutilizar o mesmo contrato para qualquer entidade.
 * `total` é a contagem global (ignorando `skip`/`limit`), usada para exibir
 * "mostrando X de Y" sem precisar de uma segunda requisição.
 */
export interface Page<T> {
  /** Página atual de resultados já convertidos para o tipo `T`. */
  items: T[]
  /** Quantidade total de registros que correspondem aos filtros. */
  total: number
  /** Deslocamento aplicado na consulta (índice do primeiro item). */
  skip: number
  /** Tamanho máximo da página solicitada. */
  limit: number
}

/**
 * Resposta do login/refresh com os dois tokens JWT.
 *
 * O access token é curto (60 min) e vai em toda requisição; o refresh token
 * dura 7 dias e só é usado em `/auth/refresh` quando o primeiro expira.
 */
export interface TokenResponse {
  /** Token usado no cabeçalho `Authorization: Bearer ...`. */
  access_token: string
  /** Token de renovação da sessão; nunca deve ser enviado nas outras rotas. */
  refresh_token: string
  /** Tipo do token, normalmente `bearer`. */
  token_type: string
  /** Validade do access token em segundos. */
  expires_in: number
}

/**
 * Usuário completo retornado por `/auth/me` e `/usuarios/`.
 * Espelha a tabela `usuarios` sem incluir o hash da senha.
 */
export interface Usuario {
  /** Chave primária; usada nas comparações de autoria/permissão na UI. */
  id: number
  /** Nome exibido na saudação, avatar e listagens. */
  nome_completo: string
  /** E-mail de login (imutável na edição do próprio perfil). */
  email: string
  /** Cargo opcional exibido sob o nome na equipe. */
  cargo: string | null
  /** Perfil de acesso; controla a exibição de ações administrativas. */
  perfil: Perfil
  /** `false` indica acesso suspenso (a exclusão também é lógica no backend). */
  ativo: boolean
  /** Data de cadastro em ISO 8601. */
  data_cadastro: string
  /** Setor vinculado, ou `null` quando o usuário não pertence a nenhum. */
  setor_id: number | null
}

/**
 * Versão reduzida do usuário, usada em listas de participantes de reunião.
 * Evita trazer dados sensíveis/bloqueados em relações aninhadas.
 */
export interface UsuarioResumo {
  id: number
  nome_completo: string
  email: string
  perfil: Perfil
}

/** Payload de criação de usuário (também usado no primeiro registro ADMIN). */
export interface UsuarioCreatePayload {
  nome_completo: string
  email: string
  /** Senha inicial; o backend exige letras, números e no mínimo 8 caracteres. */
  senha: string
  cargo?: string | null
  perfil?: Perfil
  setor_id?: number | null
}

/**
 * Payload de edição administrativa.
 * Todos os campos são opcionais porque a rota é PATCH; `ativo` permite
 * reativar um usuário suspenso sem precisar da rota específica de ativação.
 */
export interface UsuarioUpdatePayload {
  nome_completo?: string
  email?: string
  cargo?: string | null
  perfil?: Perfil
  setor_id?: number | null
  ativo?: boolean
}

/**
 * Campos que o próprio usuário pode alterar no modal de perfil.
 * Perfil e e-mail ficam de fora de propósito: só um ADMIN pode mudá-los.
 */
export interface UsuarioSelfUpdatePayload {
  nome_completo?: string
  cargo?: string | null
}

/** Setor organizacional usado para agrupar usuários e itens de backlog. */
export interface Setor {
  id: number
  nome: string
  descricao: string | null
  /** Setores inativos continuam no banco para preservar vínculos antigos. */
  status: 'ATIVO' | 'INATIVO'
  data_criacao: string
}

/** Payload de criação/edição de setor. */
export interface SetorPayload {
  nome: string
  descricao?: string | null
  status?: 'ATIVO' | 'INATIVO'
}

/** Item do backlog exibido como cartão no kanban. */
export interface BacklogItem {
  id: number
  titulo: string
  descricao: string | null
  tipo: TipoBacklog
  prioridade: PrioridadeBacklog
  status: StatusBacklog
  data_criacao: string
  setor_id: number | null
  /** Autor do item; a UI compara com `usuario.id` para liberar edição/exclusão. */
  autor_id: number
}

/** Payload de criação/edição de item do backlog. */
export interface BacklogPayload {
  titulo: string
  descricao?: string | null
  tipo: TipoBacklog
  prioridade?: PrioridadeBacklog
  status?: StatusBacklog
  setor_id?: number | null
}

/**
 * Metadado de um arquivo enviado.
 * O conteúdo binário não vem nesta resposta: é buscado por `/download`.
 */
export interface Arquivo {
  id: number
  /** Título amigável exibido na tabela (pode conter a extensão). */
  titulo: string
  /** Caminho no servidor; a UI não monta URLs diretas com ele, usa o endpoint. */
  caminho_arquivo: string
  tipo_mime: string
  /** Categoria legada em texto livre, mantida para compatibilidade. */
  categoria: string | null
  categoria_id: number | null
  pasta_id: number | null
  tamanho_bytes: number
  data_upload: string
  /** Identificador de quem fez o upload; base da regra "dono ou ADMIN". */
  usuario_id: number
}

export interface ArquivoEstatisticas {
  total: number
  tamanho_bytes: number
  por_categoria: Record<string, number>
  por_pasta: Record<string, number>
}

/** Categoria usada para filtrar arquivos na biblioteca. */
export interface Categoria {
  id: number
  nome: string
  descricao: string | null
  data_criacao: string
}

/** Pasta hierárquica; `pasta_pai_id` permite subpastas. */
export interface Pasta {
  id: number
  nome: string
  descricao: string | null
  /** `null` indica uma pasta na raiz da biblioteca. */
  pasta_pai_id: number | null
  data_criacao: string
}

/** Link útil compartilhado pela equipe. */
export interface Link {
  id: number
  titulo: string
  url: string
  descricao: string | null
  /** Categoria em texto livre (diferente de `Categoria`, que tem id próprio). */
  categoria: string | null
  data_criacao: string
  usuario_id: number
}

/** Payload de criação/edição de link. */
export interface LinkPayload {
  titulo: string
  url: string
  descricao?: string | null
  categoria?: string | null
}

/** Reunião da agenda com horário e participantes já resolvidos. */
export interface Reuniao {
  id: number
  titulo: string
  descricao: string | null
  /** ISO 8601 com fuso horário; o calendário converte para a data local. */
  data_hora_inicio: string
  data_hora_fim: string
  /** Link externo (Meet/Zoom), exibido como ícone de abrir. */
  link_reuniao: string | null
  criador_id: number
  participantes: UsuarioResumo[]
}

/** Payload de criação/edição de reunião. */
export interface ReuniaoPayload {
  titulo: string
  descricao?: string | null
  data_hora_inicio: string
  data_hora_fim: string
  link_reuniao?: string | null
  /** Ao editar, basta enviar a lista completa de participantes desejada. */
  participantes_ids?: number[]
}

/** Tarefa pessoal do usuário autenticado. */
export interface TarefaPessoal {
  id: number
  titulo: string
  descricao: string | null
  /** `null` significa tarefa sem prazo; ela não aparece no calendário. */
  data_limite: string | null
  status: StatusTarefa
  usuario_id: number
}

/** Payload de criação/edição de tarefa pessoal. */
export interface TarefaPayload {
  titulo: string
  descricao?: string | null
  data_limite?: string | null
  status?: StatusTarefa
}

/** Mensalidade de cliente acompanhada na agenda financeira. */
export interface Mensalidade {
  id: number
  nome_cliente: string
  /** Número convertido de `Decimal` pelo serializador do backend. */
  valor: number
  data_vencimento: string
  /** Preenchido somente depois que o pagamento é registrado. */
  data_pagamento: string | null
  status_pagamento: StatusMensalidade
  observacao: string | null
}

/** Payload de criação/edição de mensalidade. */
export interface MensalidadePayload {
  nome_cliente: string
  valor: number
  data_vencimento: string
  /** O backend usa `PENDENTE` como padrão quando omitido. */
  status_pagamento?: StatusMensalidade
  observacao?: string | null
}

/** Agregado financeiro exibido no painel da agenda. */
export interface MensalidadeResumo {
  total: number
  pendentes: number
  pagas: number
  atrasadas: number
  valor_total_pendente: number
  valor_total_recebido: number
}

/** Assistente de IA configurado no módulo de chatbots. */
export interface Chatbot {
  id: number
  nome: string
  descricao: string | null
  versao: string
  status: StatusChatbot
  /** Nome do modelo usado pelo serviço (ex.: `gpt-4o`). */
  modelo: string
  data_criacao: string
  criador_id: number
}

/** Payload de criação/edição de chatbot. */
export interface ChatbotPayload {
  nome: string
  descricao?: string | null
  versao?: string
  status?: StatusChatbot
  modelo?: string
}

/** Uma linha do histórico de conversa com um bot. */
export interface ChatMensagem {
  id: number
  chatbot_id: number
  usuario_id: number
  usuario_nome: string | null
  papel: PapelMensagem
  conteudo: string
  criado_em: string
}

/** Retorno do envio de mensagem: a pergunta persistida e a resposta do bot. */
export interface ChatResposta {
  mensagem_usuario: ChatMensagem
  resposta: ChatMensagem
}

/** Documento interno organizado por grupo (tema) e tags. */
export interface Notebook {
  id: number
  /** Grupo livre; a UI traduz apenas dois valores padrão para rótulos amigáveis. */
  grupo: string
  titulo: string
  subtitulo: string | null
  /** Texto simples renderizado como parágrafos separados por linha em branco. */
  conteudo: string
  /** Tags separadas por vírgula em uma única string. */
  tags: string | null
  data_criacao: string
  data_atualizacao: string
  /** Dono do documento; ADMIN ou autor podem editar/excluir. */
  autor_id: number
}

/** Payload de criação/edição de notebook. */
export interface NotebookPayload {
  grupo?: string
  titulo: string
  subtitulo?: string | null
  conteudo: string
  tags?: string | null
}

/** Notificação destinada a um único usuário. */
export interface Notificacao {
  id: number
  titulo: string
  mensagem: string
  tipo: TipoNotificacao
  /** Link opcional convertido pela UI em navegação entre seções. */
  link: string | null
  lida: boolean
  data_criacao: string
  usuario_id: number
}

/** Payload usado por administradores para criar notificações. */
export interface NotificacaoPayload {
  /** Destinatário; o backend não possui "enviar para todos" em uma só chamada. */
  usuario_id: number
  titulo: string
  mensagem: string
  tipo?: TipoNotificacao
  link?: string | null
}

/** Prévia de reunião devolvida pelo resumo do dashboard. */
export interface ReuniaoResumo {
  id: number
  titulo: string
  data_hora_inicio: string
}

/** Indicadores consolidados exibidos na tela inicial. */
export interface DashboardResumo {
  usuarios_ativos: number
  setores_ativos: number
  arquivos: number
  itens_backlog: number
  itens_backlog_pendentes: number
  mensalidades_pendentes: number
  mensalidades_valor_pendente: number
  tarefas_pendentes: number
  reunioes_hoje: number
  chatbots_ativos: number
  notebooks: number
  notificacoes_nao_lidas: number
  proximas_reunioes: ReuniaoResumo[]
}

/** Resultado individual da busca global, já normalizado pelo backend. */
export interface ResultadoBusca {
  /** Tipo textual do recurso (arquivo, link, backlog, ...). */
  tipo: string
  id: number
  titulo: string
  descricao: string | null
  extra: string | null
}

/** Resposta da busca global com o termo original e os resultados encontrados. */
export interface RespostaBusca {
  termo: string
  total: number
  resultados: ResultadoBusca[]
}

/**
 * Resposta do healthcheck público (`GET /health`).
 *
 * Fica fora do prefixo `/api`, por isso o cliente monta a URL separadamente.
 * O campo `banco` é o que realmente interessa para o badge do dashboard: o
 * backend pode responder 200 com `status: degradado` quando o banco falha.
 */
export interface SaudeResumo {
  /** `ok` quando tudo responde, `degradado` quando o banco falha. */
  status: 'ok' | 'degradado'
  ambiente: string
  versao: string
  /** `ok` ou `erro`; usado para escolher a mensagem exibida. */
  banco: 'ok' | 'erro'
}
