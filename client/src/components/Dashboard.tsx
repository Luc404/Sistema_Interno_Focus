/**
 * Dashboard
 *
 * Painel inicial do sistema interno. É responsável por apresentar uma visão
 * geral do usuário autenticado: indicadores rápidos, próximas reuniões,
 * tarefas pessoais, resumo da equipe e atalhos para os módulos disponíveis.
 * A navegação entre seções é delegada ao componente pai via `onNavigate`.
 */
import { useEffect, useState } from 'react'
import type { ComponentType } from 'react'
import { api, ApiError } from '../api/client'
import type {
  DashboardResumo,
  SaudeResumo,
  Setor,
  TarefaPessoal,
  Usuario,
} from '../api/types'
import {
  IconAlert,
  IconBot,
  IconCalendar,
  IconChart,
  IconCheck,
  IconChevronRight,
  IconFile,
  IconFolder,
  IconLayers,
  IconNotebook,
  IconRefresh,
  IconUsers,
} from './icons'
import type { Section } from './Shell'

interface DashboardProps {
  /** Usuário autenticado, usado na saudação e no painel de equipe. */
  usuario: Usuario
  /**
   * Navega para outra seção do Shell.
   * O dashboard não conhece o estado do Shell, apenas pede a troca de tela.
   */
  onNavigate: (s: Section) => void
}

/** Módulos exibidos no atalho inferior do painel. */
const modules: {
  id: Section
  label: string
  desc: string
  icon: ComponentType<{ size?: number }>
  adminOnly?: boolean
}[] = [
  { id: 'files', label: 'Arquivos', desc: 'Biblioteca de arquivos e links úteis', icon: IconFolder },
  { id: 'calendar', label: 'Agenda', desc: 'Reuniões, tarefas pessoais e mensalidades', icon: IconCalendar },
  { id: 'backlogs', label: 'Backlog', desc: 'Demandas, melhorias e correções do time', icon: IconLayers },
  { id: 'chatbots', label: 'Chatbots', desc: 'Assistentes de IA e automações ativas', icon: IconBot },
  { id: 'notebooks', label: 'Notebooks', desc: 'Documentação e boas práticas internas', icon: IconNotebook },
  {
    id: 'team',
    label: 'Equipe',
    desc: 'Usuários, setores e permissões de acesso',
    icon: IconUsers,
    adminOnly: true,
  },
]

/**
 * Converte um status técnico em texto amigável para a interface.
 * Mantemos uma função própria (em vez de usar o valor bruto) porque o backend
 * usa underscores, que não devem aparecer na interface.
 *
 * @param status Status persistido na tarefa.
 * @returns Rótulo legível em português.
 */
function labelStatusTarefa(status: TarefaPessoal['status']): string {
  if (status === 'EM_ANDAMENTO') return 'EM ANDAMENTO'
  if (status === 'CONCLUIDA') return 'CONCLUÍDA'
  return 'PENDENTE'
}

/**
 * Formata apenas o horário de uma data ISO.
 *
 * @param iso Data/hora no formato devolvido pela API.
 * @returns Horário no padrão brasileiro (ex.: "09:30").
 */
function hora(iso: string): string {
  return new Date(iso).toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
  })
}

/**
 * Formata dia e mês abreviado de uma data ISO.
 * A abreviatura mantém a linha da reunião curta o suficiente para o painel.
 *
 * @param iso Data/hora no formato devolvido pela API.
 * @returns Data curta (ex.: "23 de nov.").
 */
function diaMes(iso: string): string {
  return new Date(iso).toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: 'short',
  })
}

export default function Dashboard({ usuario, onNavigate }: DashboardProps) {
  // Dados do painel: resumo geral, tarefas do usuário e setores ativos.
  const [resumo, setResumo] = useState<DashboardResumo | null>(null)
  const [tarefas, setTarefas] = useState<TarefaPessoal[]>([])
  const [setores, setSetores] = useState<Setor[]>([])
  const [usuariosAtivos, setUsuariosAtivos] = useState<Usuario[]>([])
  // Saúde do serviço vem de /health, fora do prefixo /api da API de negócio.
  const [saude, setSaude] = useState<SaudeResumo | null>(null)
  // `true` quando nem o healthcheck respondeu: tratamos como banco degradado.
  const [saudeIndisponivel, setSaudeIndisponivel] = useState(false)
  // Identificador da tarefa cujo status está sendo alterado (evita cliques duplos).
  const [tarefaAlterando, setTarefaAlterando] = useState<number | null>(null)
  // Erro de mutação fica separado do erro de carregamento: não apaga o painel.
  const [erroTarefa, setErroTarefa] = useState<string | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [carregando, setCarregando] = useState(true)

  /**
   * Carrega em paralelo os indicadores, as tarefas do usuário, os setores e o
   * healthcheck. O Parallel evita quatro esperas sequenciais na abertura.
   *
   * O healthcheck tem tratamento de erro isolado (`catch => null`) porque uma
   * falha nele não pode impedir o restante do painel de aparecer.
   */
  useEffect(() => {
    let ativo = true

    async function carregar() {
      setCarregando(true)
      setErro(null)

      try {
        const [dadosResumo, paginaTarefas, paginaSetores, dadosSaude, paginaUsuarios] =
          await Promise.all([
            api.dashboard.resumo(),
            api.tarefas.minhas({ limit: 5 }),
            api.setores.list({ limit: 6, status: 'ATIVO' }),
            api.health().catch(() => null),
            api.usuarios.list({ limit: 8, ativo: true }).catch(() => null),
          ])

        if (!ativo) return
        setResumo(dadosResumo)
        setTarefas(paginaTarefas.items)
        setSetores(paginaSetores.items)
        setSaude(dadosSaude)
        setSaudeIndisponivel(dadosSaude === null)
        setUsuariosAtivos(paginaUsuarios?.items ?? [])
      } catch (error) {
        if (!ativo) return
        setErro(
          error instanceof ApiError
            ? error.message
            : 'Não foi possível carregar o painel.',
        )
      } finally {
        if (ativo) setCarregando(false)
      }
    }

    void carregar()
    return () => {
      // Ignora respostas que chegarem depois da troca de seção/desmontagem.
      ativo = false
    }
  }, [])

  async function alterarStatusTarefa(tarefa: TarefaPessoal, novoStatus: TarefaPessoal['status']) {
    if (tarefaAlterando !== null || tarefa.status === novoStatus) return

    setTarefaAlterando(tarefa.id)
    setErroTarefa(null)
    try {
      const atualizada = await api.tarefas.status(tarefa.id, novoStatus)
      setTarefas((itens) =>
        itens.map((item) => (item.id === atualizada.id ? atualizada : item)),
      )
    } catch (error) {
      setErroTarefa(
        error instanceof ApiError
          ? error.message
          : 'Não foi possível atualizar a tarefa.',
      )
    } finally {
      setTarefaAlterando(null)
    }
  }

  function proximoStatusTarefa(status: TarefaPessoal['status']): TarefaPessoal['status'] {
    if (status === 'PENDENTE') return 'EM_ANDAMENTO'
    if (status === 'EM_ANDAMENTO') return 'CONCLUIDA'
    return 'PENDENTE'
  }

  // Usa apenas o primeiro nome na saudação para tornar o texto mais pessoal.
  const primeiroNome = usuario.nome_completo.split(' ')[0]

  // O status do badge depende do banco, não apenas do processo HTTP: uma API
  // online com banco indisponível também precisa ser sinalizada como degradada.
  const bancoOperacional = !saudeIndisponivel && saude?.banco === 'ok'

  // Cards de indicadores montados a partir do resumo carregado da API.
  const stats = [
    {
      icon: IconCalendar,
      label: 'Reuniões hoje',
      value: resumo?.reunioes_hoje ?? 0,
      tone: 'violet',
    },
    {
      icon: IconChart,
      label: 'Mensalidades pendentes',
      value: resumo?.mensalidades_pendentes ?? 0,
      tone: 'amber',
    },
    {
      icon: IconFile,
      label: 'Arquivos na biblioteca',
      value: resumo?.arquivos ?? 0,
      tone: 'blue',
    },
    {
      icon: IconLayers,
      label: 'Itens no backlog',
      value: resumo?.itens_backlog ?? 0,
      tone: 'green',
    },
  ]

  // Estado de carregamento inicial enquanto os dados do painel são buscados.
  if (carregando) {
    return (
      <div className="page home-page">
        <div className="empty-state">
          <span className="spinner" />
          Carregando painel...
        </div>
      </div>
    )
  }

  if (erro) {
    return (
      <div className="page home-page">
        <div className="empty-state">
          <p className="form-error" role="alert">
            {erro}
          </p>
          <button className="btn-ghost" onClick={() => window.location.reload()}>
            <IconRefresh size={16} /> Tentar novamente
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="page home-page">
      <div className="home-hero">
        <div>
          <span className="eyebrow">Sistema Interno</span>
          <h2>Olá, {primeiroNome}.</h2>
          <p>Veja o que está acontecendo hoje na Focus Solutions.</p>
        </div>
        {/*
          Badge de saúde: `aria-live` avisa leitores de tela sobre mudanças.
          O título (tooltip) expõe detalhes do /health sem poluir a interface.
        */}
        <div
          className={`home-hero-badge${bancoOperacional ? '' : ' degraded'}`}
          role="status"
          aria-live="polite"
          title={
            saude
              ? `ambiente: ${saude.ambiente} · versão: ${saude.versao} · banco: ${saude.banco}`
              : 'Não foi possível consultar o healthcheck'
          }
        >
          <span className={`status-dot${bancoOperacional ? ' on' : ' off'}`} />
          {bancoOperacional ? 'Sistemas operando' : 'Banco degradado'}
          {bancoOperacional ? <IconCheck size={14} /> : <IconAlert size={14} />}
        </div>
      </div>

      {/* Indicadores usam valores zerados enquanto o resumo não chega, evitando layout vazio. */}
      <section className="stats-grid">
        {stats.map((stat) => {
          const Icone = stat.icon
          return (
            <div className="stat-card" key={stat.label}>
              <div className={`stat-icon tone-${stat.tone}`}>
                <Icone size={20} />
              </div>
              <div>
                <span>{stat.label}</span>
                <strong>{stat.value}</strong>
              </div>
            </div>
          )
        })}
      </section>

      {/* Três colunas complementares: agenda, execução pessoal e visão de equipe. */}
      <div className="home-columns">
        <section className="panel">
          <div className="panel-head">
            <h3>Próximas reuniões</h3>
            <button className="link" onClick={() => onNavigate('calendar')}>
              Ver agenda <IconChevronRight size={15} />
            </button>
          </div>
          <div className="list">
            {resumo?.proximas_reunioes.length === 0 && (
              <div className="empty-inline">Nenhuma reunião agendada.</div>
            )}
            {resumo?.proximas_reunioes.map((reuniao) => (
              <div className="list-row" key={reuniao.id}>
                <div className="time-chip">{hora(reuniao.data_hora_inicio)}</div>
                <div className="list-row-body">
                  <strong>{reuniao.titulo}</strong>
                  <span>{diaMes(reuniao.data_hora_inicio)} · Reunião</span>
                </div>
                <span className="chip">Reunião</span>
              </div>
            ))}
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <h3>Minhas tarefas</h3>
            <button className="link" onClick={() => onNavigate('calendar')}>
              Ver todas <IconChevronRight size={15} />
            </button>
          </div>
          {erroTarefa && (
            <p className="form-error form-error-inline" role="alert">
              {erroTarefa}
            </p>
          )}
          <div className="list">
            {tarefas.length === 0 && (
              <div className="empty-inline">Nenhuma tarefa cadastrada.</div>
            )}
            {tarefas.map((tarefa) => {
              const proximo = proximoStatusTarefa(tarefa.status)
              return (
                <div className="list-row" key={tarefa.id}>
                  <button
                    type="button"
                    className={`checkbox${tarefa.status === 'CONCLUIDA' ? ' checked' : ''}`}
                    onClick={() => void alterarStatusTarefa(tarefa, proximo)}
                    disabled={tarefaAlterando !== null}
                    aria-label={`Alterar status para ${labelStatusTarefa(proximo).toLowerCase()}`}
                    title={`Alterar para ${labelStatusTarefa(proximo).toLowerCase()}`}
                    aria-pressed={tarefa.status === 'CONCLUIDA'}
                  >
                    {tarefa.status === 'CONCLUIDA' && <IconCheck size={12} />}
                  </button>
                  <div className="list-row-body">
                    <strong className={tarefa.status === 'CONCLUIDA' ? 'strike' : ''}>
                      {tarefa.titulo}
                    </strong>
                  </div>
                  <select
                    className="chip"
                    value={tarefa.status}
                    disabled={tarefaAlterando !== null}
                    onChange={(evento) =>
                      void alterarStatusTarefa(tarefa, evento.target.value as TarefaPessoal['status'])
                    }
                    aria-label={`Status da tarefa ${tarefa.titulo}`}
                  >
                    <option value="PENDENTE">PENDENTE</option>
                    <option value="EM_ANDAMENTO">EM ANDAMENTO</option>
                    <option value="CONCLUIDA">CONCLUÍDA</option>
                  </select>
                </div>
              )
            })}
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <h3>Equipe</h3>
            <button
              className="link"
              onClick={() =>
                onNavigate(usuario.perfil === 'ADMIN' ? 'team' : 'calendar')
              }
            >
              {usuario.perfil === 'ADMIN' ? 'Gerenciar' : 'Ver agenda'}{' '}
              <IconChevronRight size={15} />
            </button>
          </div>
          <div className="team">
            <div className="team-avatars">
              {(usuariosAtivos.length > 0 ? usuariosAtivos : setores).slice(0, 4).map((item) => (
                <span className="avatar" key={`${usuariosAtivos.length > 0 ? 'u' : 's'}-${item.id}`} title={'nome_completo' in item ? item.nome_completo : item.nome}>
                  {('nome_completo' in item ? item.nome_completo : item.nome)
                    .charAt(0)
                    .toUpperCase()}
                </span>
              ))}
              {(usuariosAtivos.length > 0 ? usuariosAtivos.length : setores.length) > 4 && (
                <span className="avatar avatar-more">
                  +{(usuariosAtivos.length > 0 ? usuariosAtivos.length : setores.length) - 4}
                </span>
              )}
            </div>
            <div className="team-meta">
              <strong>{resumo?.usuarios_ativos ?? 0} colaboradores ativos</strong>
              <span>
                <IconUsers size={15} />{' '}
                {usuariosAtivos.length > 0
                  ? 'Amostra de usuários ativos'
                  : `Distribuídos em ${resumo?.setores_ativos ?? 0} setores`}
              </span>
            </div>
          </div>
          <div className="team-setores">
            {setores.length === 0 && (
              <span className="muted">Nenhum setor ativo cadastrado.</span>
            )}
            {setores.map((setor, indice) => (
              <span className="chip" key={setor.id}>
                <i className={`dot-${['violet', 'blue', 'green', 'amber'][indice % 4]}`} />{' '}
                {setor.nome}
              </span>
            ))}
          </div>
        </section>
      </div>

      <section className="panel modules-panel">
        <div className="panel-head">
          <h3>Módulos</h3>
          <span className="muted">Acesse rapidamente</span>
        </div>
        <div className="modules-grid">
          {modules
            .filter((modulo) => !modulo.adminOnly || usuario.perfil === 'ADMIN')
            .map((modulo) => {
            const Icone = modulo.icon
            return (
              <button
                className="module-card"
                key={modulo.id}
                onClick={() => onNavigate(modulo.id)}
              >
                <span className="module-icon">
                  <Icone size={22} />
                </span>
                <strong>{modulo.label}</strong>
                <span>{modulo.desc}</span>
                <IconChevronRight className="module-arrow" size={18} />
              </button>
            )
          })}
        </div>
      </section>
    </div>
  )
}
