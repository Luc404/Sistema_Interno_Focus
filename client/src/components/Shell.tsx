/**
 * Shell
 *
 * Casca da aplicação autenticada: sidebar, busca global, sino de notificações,
 * troca de tema e formulários de perfil/senha. As seções de negócio são
 * delegadas aos componentes filhos e trocadas pelo estado `section`.
 */
import { useEffect, useRef, useState } from 'react'
import type { ComponentType, FormEvent } from 'react'
import { api, ApiError } from '../api/client'
import type {
  Notificacao,
  ResultadoBusca,
  TipoNotificacao,
  Usuario,
} from '../api/types'
import {
  IconBell,
  IconBook,
  IconBot,
  IconCalendar,
  IconCheck,
  IconFolder,
  IconGrid,
  IconLayers,
  IconLogout,
  IconNotebook,
  IconPlus,
  IconRefresh,
  IconSearch,
  IconTrash,
  IconUsers,
  IconX,
} from './icons'
import Dashboard from './Dashboard'
import Librarium from './Librarium'
import CalendarView from './CalendarView'
import Backlogs from './Backlogs'
import Chatbots from './Chatbots'
import Modal from './Modal'
import Notebooks from './Notebooks'
import Team from './Team'
import ThemePicker from './ThemePicker'

export type Section =
  | 'home'
  | 'files'
  | 'calendar'
  | 'backlogs'
  | 'chatbots'
  | 'notebooks'
  | 'team'

interface ShellProps {
  /** Usuário autenticado, usado no cabeçalho e no controle de permissões. */
  usuario: Usuario
  /** Atualiza o usuário na raiz após editar o próprio perfil. */
  onUsuarioAtualizado: (usuario: Usuario) => void
  onLogout: () => void
}

/** Itens fixos da navegação lateral. */
const nav: {
  id: Section
  label: string
  icon: ComponentType<{ size?: number }>
  adminOnly?: boolean
}[] = [
  { id: 'home', label: 'Início', icon: IconGrid },
  { id: 'files', label: 'Arquivos', icon: IconFolder },
  { id: 'calendar', label: 'Agenda', icon: IconCalendar },
  { id: 'backlogs', label: 'Backlog', icon: IconLayers },
  { id: 'chatbots', label: 'Chatbots', icon: IconBot },
  { id: 'notebooks', label: 'Notebooks', icon: IconNotebook },
  { id: 'team', label: 'Equipe', icon: IconUsers, adminOnly: true },
]

/** Título, subtítulo e placeholder de busca de cada seção. */
const meta: Record<Section, { title: string; subtitle: string; placeholder: string }> = {
  home: {
    title: 'Painel',
    subtitle: 'Visão geral do sistema interno',
    placeholder: 'Pesquisar em todo o sistema',
  },
  files: {
    title: 'Librarium',
    subtitle: 'Biblioteca de arquivos e links',
    placeholder: 'Pesquisar arquivos e links',
  },
  calendar: {
    title: 'Agenda',
    subtitle: 'Reuniões, tarefas e mensalidades',
    placeholder: 'Pesquisar compromissos',
  },
  backlogs: {
    title: 'Backlog',
    subtitle: 'Demandas, melhorias e correções',
    placeholder: 'Pesquisar itens do backlog',
  },
  chatbots: {
    title: 'Assistente IA',
    subtitle: 'Bots ativos do Focus',
    placeholder: 'Pesquisar bots',
  },
  notebooks: {
    title: 'Notebooks',
    subtitle: 'Documentação interna',
    placeholder: 'Pesquisar notebooks',
  },
  team: {
    title: 'Equipe',
    subtitle: 'Usuários, setores e permissões',
    placeholder: 'Pesquisar usuários e setores',
  },
}

/** Tipos aceitos pelo backend ao criar uma notificação. */
const tiposNotificacao: TipoNotificacao[] = [
  'INFO',
  'ALERTA',
  'SUCESSO',
  'REUNIAO',
  'TAREFA',
  'FINANCEIRO',
]

  /** Converte o tipo retornado pela busca global para a seção correspondente. */
  function secaoDoResultado(tipo: string): Section {
    switch (tipo) {
      case 'arquivo':
      case 'link':
      case 'categoria':
      case 'pasta':
        return 'files'
      case 'backlog':
        return 'backlogs'
      case 'reuniao':
      case 'tarefa':
      case 'mensalidade':
        return 'calendar'
      case 'notebook':
        return 'notebooks'
      case 'usuario':
      case 'setor':
        return 'team'
      case 'notificacao':
        return 'home'
      default:
        return 'home'
    }
  }

/** Converte o link de uma notificação em uma seção interna. */
function secaoDoLink(link: string | null): Section | null {
  if (!link) return null
  if (link.includes('agenda') || link.includes('reuniao')) return 'calendar'
  if (link.includes('backlog')) return 'backlogs'
  if (link.includes('arquivo') || link.includes('biblioteca')) return 'files'
  if (link.includes('notebook')) return 'notebooks'
  if (link.includes('chat')) return 'chatbots'
  if (link.includes('equipe') || link.includes('usuario')) return 'team'
  return null
}

/** Formata a data de uma notificação de forma curta. */
function dataCurta(iso: string): string {
  return new Date(iso).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export default function Shell({
  usuario,
  onUsuarioAtualizado,
  onLogout,
}: ShellProps) {
  const [section, setSection] = useState<Section>('home')
  const [dashboardVersao, setDashboardVersao] = useState(0)

  // Busca global
  const [termo, setTermo] = useState('')
  const [resultados, setResultados] = useState<ResultadoBusca[]>([])
  const [buscando, setBuscando] = useState(false)
  const [buscaAberta, setBuscaAberta] = useState(false)
  const [erroBusca, setErroBusca] = useState<string | null>(null)
  const buscaInputRef = useRef<HTMLInputElement>(null)

  // Notificações
  const [notificacoes, setNotificacoes] = useState<Notificacao[]>([])
  const [notificacoesNaoLidas, setNotificacoesNaoLidas] = useState(0)
  const [notificacoesAbertas, setNotificacoesAbertas] = useState(false)
  const [carregandoNotificacoes, setCarregandoNotificacoes] = useState(false)

  // Criação administrativa: o backend exige um destinatário por requisição.
  const [modalNotificacao, setModalNotificacao] = useState(false)
  const [usuariosNotificacao, setUsuariosNotificacao] = useState<Usuario[]>([])
  const [notifUsuarioId, setNotifUsuarioId] = useState('')
  const [notifTitulo, setNotifTitulo] = useState('')
  const [notifMensagem, setNotifMensagem] = useState('')
  const [notifTipo, setNotifTipo] = useState<TipoNotificacao>('INFO')
  const [notifLink, setNotifLink] = useState('')
  const [salvandoNotificacao, setSalvandoNotificacao] = useState(false)
  const [erroNotificacao, setErroNotificacao] = useState<string | null>(null)

  // Edição do próprio perfil
  const [perfilAberto, setPerfilAberto] = useState(false)
  const [perfilNome, setPerfilNome] = useState('')
  const [perfilCargo, setPerfilCargo] = useState('')
  const [salvandoPerfil, setSalvandoPerfil] = useState(false)
  const [erroPerfil, setErroPerfil] = useState<string | null>(null)

  // Alteração de senha dentro do modal de perfil
  const [senhaAtual, setSenhaAtual] = useState('')
  const [novaSenha, setNovaSenha] = useState('')
  const [confirmarSenha, setConfirmarSenha] = useState('')
  const [alterandoSenha, setAlterandoSenha] = useState(false)
  const [erroSenha, setErroSenha] = useState<string | null>(null)
  const [sucessoSenha, setSucessoSenha] = useState<string | null>(null)

  const buscaRef = useRef<HTMLDivElement>(null)
  const notificacoesRef = useRef<HTMLDivElement>(null)

  const inicial = usuario.nome_completo.charAt(0).toUpperCase()

  /** Abre o modal de perfil com os dados atuais. */
  function abrirPerfil() {
    setPerfilNome(usuario.nome_completo)
    setPerfilCargo(usuario.cargo ?? '')
    setErroPerfil(null)
    setSenhaAtual('')
    setNovaSenha('')
    setConfirmarSenha('')
    setErroSenha(null)
    setSucessoSenha(null)
    setPerfilAberto(true)
  }

  /** Salva nome e cargo do próprio usuário. */
  async function salvarPerfil(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    const nomeLimpo = perfilNome.trim()

    if (nomeLimpo.length < 2) {
      setErroPerfil('Informe seu nome completo.')
      return
    }

    setSalvandoPerfil(true)
    setErroPerfil(null)

    try {
      const atualizado = await api.usuarios.updateMe({
        nome_completo: nomeLimpo,
        cargo: perfilCargo.trim() || null,
      })
      onUsuarioAtualizado(atualizado)
      setPerfilAberto(false)
    } catch (falha) {
      setErroPerfil(
        falha instanceof Error ? falha.message : 'Não foi possível salvar o perfil.',
      )
    } finally {
      setSalvandoPerfil(false)
    }
  }

  /** Altera a senha do usuário autenticado. */
  async function alterarSenha(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    setErroSenha(null)
    setSucessoSenha(null)

    if (!senhaAtual) {
      setErroSenha('Informe a senha atual.')
      return
    }

    if (novaSenha.length < 8 || !/[a-zA-Z]/.test(novaSenha) || !/\d/.test(novaSenha)) {
      setErroSenha('A nova senha deve ter ao menos 8 caracteres, com letras e números.')
      return
    }

    if (novaSenha !== confirmarSenha) {
      setErroSenha('A confirmação não corresponde à nova senha.')
      return
    }

    setAlterandoSenha(true)

    try {
      await api.auth.alterarSenha(senhaAtual, novaSenha)
      setSenhaAtual('')
      setNovaSenha('')
      setConfirmarSenha('')
      setSucessoSenha('Senha alterada com sucesso. Faça login novamente.')
      window.setTimeout(() => onLogout(), 1200)
    } catch (falha) {
      setErroSenha(
        falha instanceof Error ? falha.message : 'Não foi possível alterar a senha.',
      )
    } finally {
      setAlterandoSenha(false)
    }
  }

  const naoLidas = notificacoesNaoLidas

  // Fecha os popovers ao clicar fora ou pressionar Escape.
  useEffect(() => {
    function aoClicar(evento: MouseEvent) {
      const alvo = evento.target as Node
      if (buscaRef.current && !buscaRef.current.contains(alvo)) setBuscaAberta(false)
      if (notificacoesRef.current && !notificacoesRef.current.contains(alvo)) {
        setNotificacoesAbertas(false)
      }
    }

    function aoPressionar(evento: KeyboardEvent) {
      if ((evento.ctrlKey || evento.metaKey) && evento.key.toLowerCase() === 'k') {
        evento.preventDefault()
        buscaInputRef.current?.focus()
        if (termo.trim()) setBuscaAberta(true)
        return
      }
      if (evento.key === 'Escape') {
        setBuscaAberta(false)
        setNotificacoesAbertas(false)
      }
    }

    document.addEventListener('mousedown', aoClicar)
    document.addEventListener('keydown', aoPressionar)
    return () => {
      document.removeEventListener('mousedown', aoClicar)
      document.removeEventListener('keydown', aoPressionar)
    }
  }, [termo])

  // Carrega as notificações do usuário ao montar o shell.
  useEffect(() => {
    let ativo = true

    async function carregar() {
      setCarregandoNotificacoes(true)
      try {
        const [pagina, contador] = await Promise.all([
          api.notificacoes.minhas({ limit: 500 }),
          api.notificacoes.contador(),
        ])
        if (ativo) {
          setNotificacoes(pagina.items)
          setNotificacoesNaoLidas(contador.nao_lidas)
        }
      } catch {
        // Falha silenciosa: o sino simplesmente fica sem itens.
      } finally {
        if (ativo) setCarregandoNotificacoes(false)
      }
    }

    void carregar()
    return () => {
      ativo = false
    }
  }, [])

  // Busca com debounce para não disparar uma requisição a cada tecla.
  useEffect(() => {
    const limpo = termo.trim()
    if (limpo.length < 2) return

    let cancelado = false
    const timer = window.setTimeout(async () => {
      setBuscando(true)
      setErroBusca(null)
      setBuscaAberta(true)

      try {
        const resposta = await api.busca(limpo)
        if (!cancelado) setResultados(resposta.resultados)
      } catch {
        if (!cancelado) {
          setResultados([])
          setErroBusca('Não foi possível realizar a busca.')
        }
      } finally {
        if (!cancelado) setBuscando(false)
      }
    }, 350)

    return () => {
      cancelado = true
      window.clearTimeout(timer)
    }
  }, [termo])

  /** Impede o recarregamento da página ao submeter a busca. */
  function submeterBusca(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    setBuscaAberta(true)
  }

  /** Navega para a seção correspondente ao resultado da busca. */
  function abrirResultado(resultado: ResultadoBusca) {
    const destino = secaoDoResultado(resultado.tipo)
    setSection(destino)
    if (destino === 'home') setDashboardVersao((valor) => valor + 1)
    setBuscaAberta(false)
    setTermo('')
    setResultados([])
  }

  /** Marca uma notificação como lida e navega para o link, se houver. */
  async function abrirNotificacao(notificacao: Notificacao) {
    if (!notificacao.lida) {
      try {
        await api.notificacoes.ler(notificacao.id)
        setNotificacoes((itens) =>
          itens.map((item) =>
            item.id === notificacao.id ? { ...item, lida: true } : item,
          ),
        )
        setNotificacoesNaoLidas((valor) => Math.max(0, valor - 1))
      } catch {
        // Mesmo se falhar, permitimos a navegação.
      }
    }

    const destino = secaoDoLink(notificacao.link)
    if (destino) setSection(destino)
    setNotificacoesAbertas(false)
  }

  /** Marca todas as notificações como lidas. */
  async function marcarTodasComoLidas() {
    try {
      await api.notificacoes.lerTodas()
      setNotificacoes((itens) => itens.map((item) => ({ ...item, lida: true })))
      setNotificacoesNaoLidas(0)
    } catch {
      // Mantém o estado atual em caso de falha.
    }
  }

  /** Remove uma notificação da lista. */
  async function excluirNotificacao(id: number) {
    try {
      const removida = notificacoes.find((item) => item.id === id)
      await api.notificacoes.remove(id)
      setNotificacoes((itens) => itens.filter((item) => item.id !== id))
      if (removida && !removida.lida) {
        setNotificacoesNaoLidas((valor) => Math.max(0, valor - 1))
      }
    } catch {
      // Mantém o item se a exclusão falhar.
    }
  }

  /**
   * Abre o formulário administrativo de notificação e carrega os destinatários.
   * A lista é buscada sob demanda para não pesar a abertura do Shell.
   */
  async function abrirNovaNotificacao() {
    setModalNotificacao(true)
    setErroNotificacao(null)
    setNotifTitulo('')
    setNotifMensagem('')
    setNotifTipo('INFO')
    setNotifLink('')

    try {
      const pagina = await api.usuarios.list({ limit: 200 })
      setUsuariosNotificacao(pagina.items)
      setNotifUsuarioId(pagina.items[0] ? String(pagina.items[0].id) : '')
    } catch (falha) {
      setErroNotificacao(
        falha instanceof ApiError
          ? falha.message
          : 'Não foi possível carregar os destinatários.',
      )
    }
  }

  /**
   * Envia a notificação para um único destinatário.
   * Recarregamos a lista do sino porque o administrador pode enviar para si.
   *
   * @param evento Evento de submit do formulário.
   */
  async function criarNotificacao(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    const titulo = notifTitulo.trim()
    const mensagem = notifMensagem.trim()
    const link = notifLink.trim()

    if (!notifUsuarioId || titulo.length < 2 || mensagem.length < 2) {
      setErroNotificacao('Informe destinatário e use título/mensagem com pelo menos 2 caracteres.')
      return
    }
    if (titulo.length > 150) {
      setErroNotificacao('O título deve ter no máximo 150 caracteres.')
      return
    }
    if (mensagem.length > 500) {
      setErroNotificacao('A mensagem deve ter no máximo 500 caracteres.')
      return
    }
    if (link.length > 255) {
      setErroNotificacao('O link deve ter no máximo 255 caracteres.')
      return
    }

    setSalvandoNotificacao(true)
    setErroNotificacao(null)

    try {
      await api.notificacoes.create({
        usuario_id: Number(notifUsuarioId),
        titulo,
        mensagem,
        tipo: notifTipo,
        link: link || null,
      })

      const [pagina, contador] = await Promise.all([
        api.notificacoes.minhas({ limit: 500 }),
        api.notificacoes.contador(),
      ])
      setNotificacoes(pagina.items)
      setNotificacoesNaoLidas(contador.nao_lidas)
      setModalNotificacao(false)
      setNotificacoesAbertas(true)
    } catch (falha) {
      setErroNotificacao(
        falha instanceof ApiError
          ? falha.message
          : 'Não foi possível enviar a notificação.',
      )
    } finally {
      setSalvandoNotificacao(false)
    }
  }

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="sidebar-brand">
          <div className="logo-mark">
            <IconBook size={22} />
          </div>
          <div className="logo-text">
            <strong>Librarium</strong>
            <span>FOCUS SOLUTIONS</span>
          </div>
        </div>

        <nav className="sidebar-nav">
          <span className="sidebar-label">Módulos</span>
          {nav
            .filter((item) => !item.adminOnly || usuario.perfil === 'ADMIN')
            .map((item) => {
            const Icone = item.icon
            return (
              <button
                key={item.id}
                className={`nav-item${section === item.id ? ' active' : ''}`}
                onClick={() => setSection(item.id)}
              >
                <Icone size={19} />
                <span>{item.label}</span>
              </button>
            )
          })}
        </nav>

        <div className="sidebar-foot">
          <div className="sidebar-user">
            <button
              className="avatar avatar-btn"
              title="Editar meu perfil"
              onClick={abrirPerfil}
            >
              {inicial}
            </button>
            <div className="sidebar-user-info">
              <strong>{usuario.nome_completo}</strong>
              <span>{usuario.perfil === 'ADMIN' ? 'Administrador' : 'Membro'}</span>
            </div>
          </div>
          <button className="logout-btn" onClick={onLogout}>
            <IconLogout size={18} />
            <span>Logout</span>
          </button>
        </div>
      </aside>

      <div className="shell-main">
        <header className="topbar">
          <div className="topbar-title">
            <h1>{meta[section].title}</h1>
            <p>{meta[section].subtitle}</p>
          </div>

          <div className="topbar-actions">
            <div className="search-wrapper" ref={buscaRef}>
              <form className="search-bar" onSubmit={submeterBusca}>
                <IconSearch size={17} />
                <input
                  ref={buscaInputRef}
                  type="search"
                  placeholder={meta[section].placeholder}
                  value={termo}
                  maxLength={100}
                  onChange={(evento) => {
                    const valor = evento.target.value
                    setTermo(valor)
                    const limpo = valor.trim()
                    if (limpo.length < 2) {
                      setResultados([])
                      setBuscaAberta(false)
                      setErroBusca(null)
                      setBuscando(false)
                    }
                  }}
                  onFocus={() => {
                    if (termo.trim().length >= 2) setBuscaAberta(true)
                  }}
                  aria-label="Busca global"
                />
                <kbd>Ctrl K</kbd>
              </form>

              {buscaAberta && (
                <div className="search-results" role="listbox">
                  {buscando && (
                    <div className="search-status">
                      <span className="spinner" /> Buscando...
                    </div>
                  )}
                  {!buscando && erroBusca && (
                    <div className="search-status">{erroBusca}</div>
                  )}
                  {!buscando && !erroBusca && resultados.length === 0 && (
                    <div className="search-status">Nenhum resultado encontrado.</div>
                  )}
                  {!buscando &&
                    resultados.map((resultado) => (
                      <button
                        className="search-result"
                        key={`${resultado.tipo}-${resultado.id}`}
                        onClick={() => abrirResultado(resultado)}
                        role="option"
                      >
                        <span className="search-result-type">{resultado.tipo}</span>
                        <span className="search-result-body">
                          <strong>{resultado.titulo}</strong>
                          {resultado.descricao && <span>{resultado.descricao}</span>}
                        </span>
                      </button>
                    ))}
                </div>
              )}
            </div>

            <div className="notifications-wrapper" ref={notificacoesRef}>
              <button
                className="icon-btn"
                aria-label="Notificações"
                aria-expanded={notificacoesAbertas}
                onClick={() => setNotificacoesAbertas((valor) => !valor)}
              >
                <IconBell size={19} />
                {naoLidas > 0 && <i className="icon-btn-dot" />}
              </button>

              {notificacoesAbertas && (
                <div className="notifications-pop">
                  <div className="notifications-head">
                    <div>
                      <strong>Notificações</strong>
                      <span className="muted">{naoLidas} não lida(s)</span>
                    </div>
                    <div className="notifications-head-actions">
                      {usuario.perfil === 'ADMIN' && (
                        <button
                          className="link"
                          onClick={() => void abrirNovaNotificacao()}
                        >
                          <IconPlus size={14} /> Nova
                        </button>
                      )}
                      {naoLidas > 0 && (
                        <button className="link" onClick={marcarTodasComoLidas}>
                          <IconCheck size={14} /> Marcar todas
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="notifications-list">
                    {carregandoNotificacoes && (
                      <div className="search-status">
                        <span className="spinner" /> Carregando...
                      </div>
                    )}
                    {!carregandoNotificacoes && notificacoes.length === 0 && (
                      <div className="search-status">Nenhuma notificação.</div>
                    )}
                    {!carregandoNotificacoes &&
                      notificacoes.map((notificacao) => (
                        <div
                          className={`notification-item${notificacao.lida ? '' : ' unread'}`}
                          key={notificacao.id}
                        >
                          <button
                            className="notification-body"
                            onClick={() => abrirNotificacao(notificacao)}
                          >
                            <strong>{notificacao.titulo}</strong>
                            <span>{notificacao.mensagem}</span>
                            <em>{dataCurta(notificacao.data_criacao)}</em>
                          </button>
                          <button
                            className="icon-btn sm danger"
                            aria-label="Excluir notificação"
                            onClick={() => excluirNotificacao(notificacao.id)}
                          >
                            <IconTrash size={14} />
                          </button>
                        </div>
                      ))}
                  </div>

                  <div className="notifications-foot">
                    <button
                      className="link"
                      onClick={() => {
                        setNotificacoesAbertas(false)
                        if (section === 'home') {
                          setDashboardVersao((valor) => valor + 1)
                        } else {
                          setSection('home')
                        }
                      }}
                    >
                      <IconRefresh size={14} /> Atualizar painel
                    </button>
                    <button
                      className="icon-btn sm"
                      aria-label="Fechar notificações"
                      onClick={() => setNotificacoesAbertas(false)}
                    >
                      <IconX size={14} />
                    </button>
                  </div>
                </div>
              )}
            </div>

            <ThemePicker />
            <button
              className="avatar avatar-btn"
              title="Editar meu perfil"
              onClick={abrirPerfil}
            >
              {inicial}
            </button>
          </div>
        </header>

        <main className="content">
          {section === 'home' && (
            <Dashboard
              key={dashboardVersao}
              usuario={usuario}
              onNavigate={setSection}
            />
          )}
          {section === 'files' && <Librarium usuario={usuario} />}
          {section === 'calendar' && <CalendarView usuario={usuario} />}
          {section === 'backlogs' && <Backlogs usuario={usuario} />}
          {section === 'chatbots' && <Chatbots usuario={usuario} />}
          {section === 'notebooks' && <Notebooks usuario={usuario} />}
          {section === 'team' && <Team usuario={usuario} />}
        </main>
      </div>

      {perfilAberto && (
        <Modal titulo="Meu perfil" onClose={() => setPerfilAberto(false)}>
          <form className="form-grid" onSubmit={salvarPerfil}>
            <label className="field">
              <span>Nome completo</span>
              <input
                type="text"
                value={perfilNome}
                onChange={(evento) => setPerfilNome(evento.target.value)}
                placeholder="Seu nome"
                maxLength={150}
              />
            </label>

            <label className="field">
              <span>Cargo</span>
              <input
                type="text"
                value={perfilCargo}
                onChange={(evento) => setPerfilCargo(evento.target.value)}
                placeholder="Opcional"
                maxLength={100}
              />
            </label>

            <label className="field">
              <span>E-mail</span>
              <input type="email" value={usuario.email} disabled />
            </label>

            <label className="field">
              <span>Perfil de acesso</span>
              <input
                type="text"
                value={usuario.perfil === 'ADMIN' ? 'Administrador' : 'Membro'}
                disabled
              />
            </label>

            {erroPerfil && <div className="form-error">{erroPerfil}</div>}

            <div className="form-actions">
              <button
                type="button"
                className="btn-ghost"
                onClick={() => setPerfilAberto(false)}
              >
                Cancelar
              </button>
              <button type="submit" className="btn-primary" disabled={salvandoPerfil}>
                {salvandoPerfil ? 'Salvando...' : 'Salvar alterações'}
              </button>
            </div>
          </form>

          <div className="form-divider">
            <span>Alterar senha</span>
          </div>

          <form className="form-grid" onSubmit={alterarSenha}>
            <label className="field">
              <span>Senha atual</span>
              <input
                type="password"
                value={senhaAtual}
                onChange={(evento) => setSenhaAtual(evento.target.value)}
                placeholder="Sua senha atual"
              />
            </label>

            <div className="form-row">
              <label className="field">
                <span>Nova senha</span>
                <input
                  type="password"
                  value={novaSenha}
                  onChange={(evento) => setNovaSenha(evento.target.value)}
                  placeholder="Mínimo 8 caracteres"
                  maxLength={128}
                />
              </label>

              <label className="field">
                <span>Confirmar nova senha</span>
                <input
                  type="password"
                  value={confirmarSenha}
                  onChange={(evento) => setConfirmarSenha(evento.target.value)}
                  placeholder="Repita a nova senha"
                />
              </label>
            </div>

            {erroSenha && <div className="form-error">{erroSenha}</div>}
            {sucessoSenha && <div className="form-success">{sucessoSenha}</div>}

            <div className="form-actions">
              <button
                type="submit"
                className="btn-primary"
                disabled={alterandoSenha}
              >
                {alterandoSenha ? 'Alterando...' : 'Alterar senha'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {modalNotificacao && (
        <Modal titulo="Nova notificação" onClose={() => setModalNotificacao(false)}>
          <form className="form-grid" onSubmit={criarNotificacao}>
            <label className="field">
              <span>Destinatário</span>
              <select
                value={notifUsuarioId}
                onChange={(evento) => setNotifUsuarioId(evento.target.value)}
              >
                {usuariosNotificacao.length === 0 && (
                  <option value="">Nenhum usuário disponível</option>
                )}
                {usuariosNotificacao.map((destinatario) => (
                  <option key={destinatario.id} value={destinatario.id}>
                    {destinatario.nome_completo} ({destinatario.email})
                  </option>
                ))}
              </select>
            </label>

            <label className="field">
              <span>Título</span>
              <input
                value={notifTitulo}
                minLength={2}
                maxLength={150}
                required
                onChange={(evento) => setNotifTitulo(evento.target.value)}
                placeholder="Ex.: Reunião confirmada"
              />
            </label>

            <label className="field">
              <span>Mensagem</span>
              <textarea
                rows={3}
                value={notifMensagem}
                minLength={2}
                maxLength={500}
                required
                onChange={(evento) => setNotifMensagem(evento.target.value)}
                placeholder="Texto exibido no sino de notificações"
              />
            </label>

            <div className="form-row">
              <label className="field">
                <span>Tipo</span>
                <select
                  value={notifTipo}
                  onChange={(evento) =>
                    setNotifTipo(evento.target.value as TipoNotificacao)
                  }
                >
                  {tiposNotificacao.map((tipo) => (
                    <option key={tipo} value={tipo}>
                      {tipo}
                    </option>
                  ))}
                </select>
              </label>

              <label className="field">
                <span>Link interno (opcional)</span>
                <input
                  value={notifLink}
                  maxLength={255}
                  onChange={(evento) => setNotifLink(evento.target.value)}
                  placeholder="Ex.: /agenda"
                />
              </label>
            </div>

            {erroNotificacao && <div className="form-error">{erroNotificacao}</div>}

            <div className="form-actions">
              <button
                type="button"
                className="btn-ghost"
                onClick={() => setModalNotificacao(false)}
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="btn-primary"
                disabled={salvandoNotificacao}
              >
                {salvandoNotificacao ? 'Enviando...' : 'Enviar notificação'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  )
}
