import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { api, ApiError } from '../api/client'
import type {
  Reuniao,
  StatusTarefa,
  TarefaPessoal,
  Usuario,
} from '../api/types'
import Modal from './Modal'
import ConfirmModal from './ConfirmModal'
import Skeleton from './Skeleton'
import {
  IconCalendar,
  IconCheck,
  IconChevronRight,
  IconClock,
  IconEdit,
  IconExternal,
  IconPlus,
  IconTrash,
  IconUsers,
} from './icons'

interface CalendarViewProps {
  /** Usuário autenticado, usado para permissões de criação/exclusão. */
  usuario: Usuario
}

const diasDaSemana = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']

function mensagemDeErro(erro: unknown, padrao: string): string {
  return erro instanceof ApiError ? erro.message : padrao
}

function chaveDoDia(data: Date): string {
  const ano = data.getFullYear()
  const mes = String(data.getMonth() + 1).padStart(2, '0')
  const dia = String(data.getDate()).padStart(2, '0')
  return `${ano}-${mes}-${dia}`
}

function inicioDoMes(referencia: Date): Date {
  return new Date(referencia.getFullYear(), referencia.getMonth(), 1)
}

function fimDoMes(referencia: Date): Date {
  return new Date(referencia.getFullYear(), referencia.getMonth() + 1, 0, 23, 59, 59)
}

function montarCelulas(referencia: Date): (Date | null)[] {
  const primeiro = inicioDoMes(referencia)
  const totalDias = new Date(
    referencia.getFullYear(),
    referencia.getMonth() + 1,
    0,
  ).getDate()
  const deslocamento = primeiro.getDay()
  const celulas: (Date | null)[] = []

  for (let i = 0; i < deslocamento; i += 1) celulas.push(null)
  for (let dia = 1; dia <= totalDias; dia += 1) {
    celulas.push(new Date(referencia.getFullYear(), referencia.getMonth(), dia))
  }
  return celulas
}

function formatarDia(data: Date): string {
  return data.toLocaleDateString('pt-BR', { day: '2-digit', month: 'long' })
}

function formatarHora(iso: string): string {
  return new Date(iso).toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
  })
}

function paraInputDataHora(data: Date): string {
  const ano = data.getFullYear()
  const mes = String(data.getMonth() + 1).padStart(2, '0')
  const dia = String(data.getDate()).padStart(2, '0')
  const hora = String(data.getHours()).padStart(2, '0')
  const minuto = String(data.getMinutes()).padStart(2, '0')
  return `${ano}-${mes}-${dia}T${hora}:${minuto}`
}

function paraInputData(data: Date): string {
  return chaveDoDia(data)
}

function rotuloTarefa(status: StatusTarefa): string {
  switch (status) {
    case 'EM_ANDAMENTO':
      return 'EM ANDAMENTO'
    case 'CONCLUIDA':
      return 'CONCLUÍDA'
    default:
      return 'PENDENTE'
  }
}

export default function CalendarView({ usuario }: CalendarViewProps) {
  const hoje = new Date()
  const [mesReferencia, setMesReferencia] = useState(() => inicioDoMes(hoje))
  const [diaSelecionado, setDiaSelecionado] = useState(() => chaveDoDia(hoje))

  const [reunioes, setReunioes] = useState<Reuniao[]>([])
  const [tarefas, setTarefas] = useState<TarefaPessoal[]>([])

  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState<string | null>(null)
  const [versao, setVersao] = useState(0)

  // Formulário de novo evento (Reunião ou Tarefa pessoal)
  const [modalNovo, setModalNovo] = useState(false)
  const [tipoNovo, setTipoNovo] = useState<'reuniao' | 'tarefa'>('reuniao')
  const [novoTitulo, setNovoTitulo] = useState('')
  const [novaDescricao, setNovaDescricao] = useState('')
  const [novoInicio, setNovoInicio] = useState('')
  const [novoFim, setNovoFim] = useState('')
  const [novoLink, setNovoLink] = useState('')
  const [novaDataLimite, setNovaDataLimite] = useState('')
  const [salvando, setSalvando] = useState(false)
  const [erroFormulario, setErroFormulario] = useState<string | null>(null)

  const [reuniaoExcluindo, setReuniaoExcluindo] = useState<Reuniao | null>(null)
  const [tarefaExcluindo, setTarefaExcluindo] = useState<TarefaPessoal | null>(null)

  // Edição reaproveita o mesmo modal de criação (reunião ou tarefa).
  const [editandoReuniao, setEditandoReuniao] = useState<Reuniao | null>(null)
  const [editandoTarefa, setEditandoTarefa] = useState<TarefaPessoal | null>(null)
  const [novoStatus, setNovoStatus] = useState<StatusTarefa>('PENDENTE')

  // Participantes: somente ADMIN consegue listar usuários na API.
  const [usuariosDisponiveis, setUsuariosDisponiveis] = useState<Usuario[]>([])
  const [participantesSelecionados, setParticipantesSelecionados] = useState<number[]>([])

  const ehAdmin = usuario.perfil === 'ADMIN'
  const celulas = montarCelulas(mesReferencia)
  const nomeMes = mesReferencia.toLocaleDateString('pt-BR', {
    month: 'long',
    year: 'numeric',
  })

  useEffect(() => {
    let ativo = true
    const inicio = inicioDoMes(mesReferencia)
    const fim = fimDoMes(mesReferencia)

    async function carregar() {
      setCarregando(true)
      setErro(null)

      try {
        const [paginaReunioes, paginaTarefas] = await Promise.all([
          api.reunioes.list({
            data_inicio: inicio.toISOString(),
            data_fim: fim.toISOString(),
            limit: 200,
          }),
          api.tarefas.minhas({ limit: 200 }),
        ])

        if (ativo) {
          setReunioes(paginaReunioes.items)
          setTarefas(paginaTarefas.items)
        }
      } catch (falha) {
        if (ativo) {
          setErro(mensagemDeErro(falha, 'Não foi possível carregar a agenda.'))
        }
      } finally {
        if (ativo) setCarregando(false)
      }
    }

    void carregar()
    return () => {
      ativo = false
    }
  }, [mesReferencia, versao])

  // Carrega a lista de usuários para o seletor de participantes (apenas ADMIN).
  useEffect(() => {
    if (!ehAdmin) return
    let ativo = true

    api.usuarios
      .list({ limit: 500, ativo: true })
      .then((pagina) => {
        if (ativo) setUsuariosDisponiveis(pagina.items)
      })
      .catch(() => {
        // Sem a lista, o seletor de participantes simplesmente não aparece.
      })

    return () => {
      ativo = false
    }
  }, [ehAdmin])

  const tarefasDoMes = tarefas.filter((tarefa) => {
    if (!tarefa.data_limite) return false
    const data = new Date(tarefa.data_limite)
    return (
      data.getFullYear() === mesReferencia.getFullYear() &&
      data.getMonth() === mesReferencia.getMonth()
    )
  })

  const eventosPorDia = new Map<string, { reunioes: number; tarefas: number }>()

  function adicionarEvento(chave: string, tipo: 'reunioes' | 'tarefas') {
    const atual = eventosPorDia.get(chave) ?? { reunioes: 0, tarefas: 0 }
    atual[tipo] += 1
    eventosPorDia.set(chave, atual)
  }

  reunioes.forEach((reuniao) =>
    adicionarEvento(chaveDoDia(new Date(reuniao.data_hora_inicio)), 'reunioes'),
  )
  tarefasDoMes.forEach((tarefa) => {
    if (tarefa.data_limite) {
      adicionarEvento(chaveDoDia(new Date(tarefa.data_limite)), 'tarefas')
    }
  })

  const reunioesDoDia = reunioes
    .filter((reuniao) => chaveDoDia(new Date(reuniao.data_hora_inicio)) === diaSelecionado)
    .sort(
      (a, b) =>
        new Date(a.data_hora_inicio).getTime() - new Date(b.data_hora_inicio).getTime(),
    )

  const tarefasDoDia = tarefasDoMes.filter(
    (tarefa) => tarefa.data_limite && chaveDoDia(new Date(tarefa.data_limite)) === diaSelecionado,
  )

  const dataSelecionada = new Date(`${diaSelecionado}T12:00:00`)

  function mudarMes(delta: number) {
    const novoMes = new Date(
      mesReferencia.getFullYear(),
      mesReferencia.getMonth() + delta,
      1,
    )
    setMesReferencia(novoMes)
    setDiaSelecionado(paraInputData(novoMes))
  }

  function irParaHoje() {
    const agora = new Date()
    setMesReferencia(inicioDoMes(agora))
    setDiaSelecionado(chaveDoDia(agora))
  }

  function abrirNovo(tipo: 'reuniao' | 'tarefa' = 'reuniao') {
    const base = new Date(`${diaSelecionado}T09:00:00`)
    const fim = new Date(base.getTime() + 60 * 60 * 1000)

    setEditandoReuniao(null)
    setEditandoTarefa(null)
    setTipoNovo(tipo)
    setNovoTitulo('')
    setNovaDescricao('')
    setNovoInicio(paraInputDataHora(base))
    setNovoFim(paraInputDataHora(fim))
    setNovoLink('')
    setNovaDataLimite(diaSelecionado)
    setNovoStatus('PENDENTE')
    setParticipantesSelecionados([])
    setErroFormulario(null)
    setModalNovo(true)
  }

  // Abre o modal preenchido para editar uma reunião existente.
  function abrirEdicaoReuniao(reuniao: Reuniao) {
    setEditandoReuniao(reuniao)
    setEditandoTarefa(null)
    setTipoNovo('reuniao')
    setNovoTitulo(reuniao.titulo)
    setNovaDescricao(reuniao.descricao ?? '')
    setNovoInicio(paraInputDataHora(new Date(reuniao.data_hora_inicio)))
    setNovoFim(paraInputDataHora(new Date(reuniao.data_hora_fim)))
    setNovoLink(reuniao.link_reuniao ?? '')
    setParticipantesSelecionados(reuniao.participantes.map((p) => p.id))
    setErroFormulario(null)
    setModalNovo(true)
  }

  // Abre o modal preenchido para editar uma tarefa existente.
  function abrirEdicaoTarefa(tarefa: TarefaPessoal) {
    setEditandoTarefa(tarefa)
    setEditandoReuniao(null)
    setTipoNovo('tarefa')
    setNovoTitulo(tarefa.titulo)
    setNovaDescricao(tarefa.descricao ?? '')
    setNovaDataLimite(
      tarefa.data_limite ? chaveDoDia(new Date(tarefa.data_limite)) : diaSelecionado,
    )
    setNovoStatus(tarefa.status)
    setErroFormulario(null)
    setModalNovo(true)
  }

  async function salvarEvento(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    setSalvando(true)
    setErroFormulario(null)

    try {
      if (tipoNovo === 'reuniao') {
        const titulo = novoTitulo.trim()
        if (!titulo || !novoInicio || !novoFim) {
          setErroFormulario('Informe título, início e fim da reunião.')
          return
        }

        const inicioDate = new Date(novoInicio)
        const fimDate = new Date(novoFim)
        if (Number.isNaN(inicioDate.getTime()) || Number.isNaN(fimDate.getTime())) {
          setErroFormulario('Informe datas e horários válidos para a reunião.')
          return
        }
        if (fimDate <= inicioDate) {
          setErroFormulario('O horário de fim deve ser posterior ao horário de início.')
          return
        }

        const payload = {
          titulo,
          descricao: novaDescricao.trim() || null,
          data_hora_inicio: inicioDate.toISOString(),
          data_hora_fim: fimDate.toISOString(),
          link_reuniao: novoLink.trim() || null,
          // Só envia participantes quando o seletor está disponível (ADMIN),
          // para não zerar a lista de um membro ao editar a própria reunião.
          ...(ehAdmin ? { participantes_ids: participantesSelecionados } : {}),
        }

        if (editandoReuniao) {
          await api.reunioes.update(editandoReuniao.id, payload)
        } else {
          await api.reunioes.create(payload)
        }
      } else {
        const titulo = novoTitulo.trim()
        if (!titulo) {
          setErroFormulario('Informe o título da tarefa.')
          return
        }

        const payload = {
          titulo,
          descricao: novaDescricao.trim() || null,
          data_limite: novaDataLimite
            ? new Date(`${novaDataLimite}T23:59:00`).toISOString()
            : null,
          status: novoStatus,
        }

        if (editandoTarefa) {
          await api.tarefas.update(editandoTarefa.id, payload)
        } else {
          await api.tarefas.create(payload)
        }
      }

      setModalNovo(false)
      setEditandoReuniao(null)
      setEditandoTarefa(null)
      setVersao((valor) => valor + 1)
    } catch (falha) {
      setErroFormulario(mensagemDeErro(falha, 'Não foi possível salvar o evento.'))
    } finally {
      setSalvando(false)
    }
  }

  async function alternarTarefa(tarefa: TarefaPessoal) {
    const novoStatus: StatusTarefa =
      tarefa.status === 'CONCLUIDA' ? 'PENDENTE' : 'CONCLUIDA'

    try {
      await api.tarefas.status(tarefa.id, novoStatus)
      setVersao((valor) => valor + 1)
    } catch (falha) {
      setErro(mensagemDeErro(falha, 'Não foi possível atualizar a tarefa.'))
    }
  }

  async function confirmarExclusaoReuniao() {
    if (!reuniaoExcluindo) return

    try {
      await api.reunioes.remove(reuniaoExcluindo.id)
      setReuniaoExcluindo(null)
      setVersao((valor) => valor + 1)
    } catch (falha) {
      setErro(mensagemDeErro(falha, 'Não foi possível excluir a reunião.'))
      setReuniaoExcluindo(null)
    }
  }

  async function confirmarExclusaoTarefa() {
    if (!tarefaExcluindo) return

    try {
      await api.tarefas.remove(tarefaExcluindo.id)
      setTarefaExcluindo(null)
      setVersao((valor) => valor + 1)
    } catch (falha) {
      setErro(mensagemDeErro(falha, 'Não foi possível excluir a tarefa.'))
      setTarefaExcluindo(null)
    }
  }

  return (
    <div className="page agenda">
      <div className="agenda-grid">
        <section className="panel calendar-panel">
          <div className="calendar-head">
            <h3>{nomeMes}</h3>
            <div className="calendar-nav">
              <button
                type="button"
                className="btn-ghost sm"
                aria-label="Mês anterior"
                onClick={() => mudarMes(-1)}
              >
                <IconChevronRight size={15} style={{ transform: 'rotate(180deg)' }} />
              </button>
              <button type="button" className="btn-ghost sm" onClick={irParaHoje}>
                <IconCalendar size={15} /> Hoje
              </button>
              <button
                type="button"
                className="btn-ghost sm"
                aria-label="Próximo mês"
                onClick={() => mudarMes(1)}
              >
                <IconChevronRight size={15} />
              </button>
              <button
                type="button"
                className="btn-primary sm"
                onClick={() => abrirNovo('reuniao')}
              >
                <IconPlus size={15} /> Novo
              </button>
            </div>
          </div>

          <div className="calendar-week">
            {diasDaSemana.map((dia) => (
              <span key={dia}>{dia}</span>
            ))}
          </div>

          <div className="calendar-grid">
            {celulas.map((data, indice) => {
              if (!data) return <div className="day empty" key={`vazio-${indice}`} />

              const chave = chaveDoDia(data)
              const eventos = eventosPorDia.get(chave)
              const ehHoje = chave === chaveDoDia(new Date())
              const selecionado = chave === diaSelecionado

              return (
                <button
                  type="button"
                  className={`day${ehHoje ? ' today' : ''}${eventos ? ' has-events' : ''}${
                    selecionado ? ' selected' : ''
                  }`}
                  key={chave}
                  onClick={() => setDiaSelecionado(chave)}
                >
                  <span className="day-num">{data.getDate()}</span>
                  {eventos && (
                    <span className="day-dots">
                      {eventos.reunioes > 0 && <i className="dot-green" />}
                      {eventos.tarefas > 0 && <i className="dot-brand" />}
                    </span>
                  )}
                </button>
              )
            })}
          </div>

          <div className="calendar-legend">
            <span>
              <i className="dot-green" /> Reuniões
            </span>
            <span>
              <i className="dot-brand" /> Tarefas pessoais
            </span>
          </div>
        </section>

        <div className="agenda-side">
          {erro && <div className="form-error">{erro}</div>}

          <section className="panel">
            <div className="panel-head">
              <h3>Reuniões</h3>
              <span className="chip">{formatarDia(dataSelecionada)}</span>
            </div>
            <div className="list">
              {carregando && (
                <div className="skeleton-list" aria-hidden="true">
                  {Array.from({ length: 3 }, (_, indice) => (
                    <Skeleton key={indice} largura="longa" />
                  ))}
                </div>
              )}
              {!carregando && reunioesDoDia.length === 0 && (
                <div className="empty-inline">Nenhuma reunião neste dia.</div>
              )}
              {!carregando &&
                reunioesDoDia.map((reuniao) => (
                  <div className="list-row" key={reuniao.id}>
                    <div className="time-chip">
                      {formatarHora(reuniao.data_hora_inicio)}
                    </div>
                    <div className="list-row-body">
                      <strong>{reuniao.titulo}</strong>
                      <span
                        title={
                          reuniao.participantes.length > 0
                            ? reuniao.participantes.map((p) => p.nome_completo).join(', ')
                            : undefined
                        }
                      >
                        <IconUsers size={13} /> {reuniao.participantes.length} participante(s)
                      </span>
                    </div>
                    {reuniao.link_reuniao && (
                      <a
                        className="icon-btn sm"
                        href={reuniao.link_reuniao}
                        target="_blank"
                        rel="noreferrer"
                        title="Abrir link da reunião"
                      >
                        <IconExternal size={15} />
                      </a>
                    )}
                    {(ehAdmin || reuniao.criador_id === usuario.id) && (
                      <>
                        <button
                          type="button"
                          className="icon-btn sm"
                          title="Editar reunião"
                          onClick={() => abrirEdicaoReuniao(reuniao)}
                        >
                          <IconEdit size={15} />
                        </button>
                        <button
                          type="button"
                          className="icon-btn sm danger"
                          title="Excluir reunião"
                          onClick={() => setReuniaoExcluindo(reuniao)}
                        >
                          <IconTrash size={15} />
                        </button>
                      </>
                    )}
                  </div>
                ))}
            </div>
          </section>

          <section className="panel">
            <div className="panel-head">
              <h3>Tarefas pessoais</h3>
              <button
                type="button"
                className="link"
                onClick={() => abrirNovo('tarefa')}
              >
                <IconPlus size={14} /> Nova tarefa
              </button>
            </div>
            <div className="list">
              {!carregando && tarefasDoDia.length === 0 && (
                <div className="empty-inline">Nenhuma tarefa para este dia.</div>
              )}
              {tarefasDoDia.map((tarefa) => (
                <div className="list-row" key={tarefa.id}>
                  <button
                    type="button"
                    className={`checkbox${tarefa.status === 'CONCLUIDA' ? ' checked' : ''}`}
                    onClick={() => alternarTarefa(tarefa)}
                    aria-label={
                      tarefa.status === 'CONCLUIDA'
                        ? 'Reabrir tarefa'
                        : 'Concluir tarefa'
                    }
                  >
                    {tarefa.status === 'CONCLUIDA' && <IconCheck size={12} />}
                  </button>
                  <div className="list-row-body">
                    <strong className={tarefa.status === 'CONCLUIDA' ? 'strike' : ''}>
                      {tarefa.titulo}
                    </strong>
                    <span>
                      <IconClock size={13} /> vence{' '}
                      {formatarDia(new Date(`${diaSelecionado}T12:00:00`))}
                    </span>
                  </div>
                  <span
                    className={`pill pill-${
                      tarefa.status === 'CONCLUIDA'
                        ? 'green'
                        : tarefa.status === 'EM_ANDAMENTO'
                          ? 'blue'
                          : 'amber'
                    }`}
                  >
                    {rotuloTarefa(tarefa.status)}
                  </span>
                  <button
                    type="button"
                    className="icon-btn sm"
                    title="Editar tarefa"
                    onClick={() => abrirEdicaoTarefa(tarefa)}
                  >
                    <IconEdit size={14} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn sm danger"
                    title="Excluir tarefa"
                    onClick={() => setTarefaExcluindo(tarefa)}
                  >
                    <IconTrash size={14} />
                  </button>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>

      {modalNovo && (
        <Modal
          titulo={
            editandoReuniao
              ? 'Editar reunião'
              : editandoTarefa
                ? 'Editar tarefa'
                : 'Novo compromisso'
          }
          onClose={() => {
            setModalNovo(false)
            setEditandoReuniao(null)
            setEditandoTarefa(null)
          }}
        >
          <form className="form-grid" onSubmit={salvarEvento}>
            {!editandoReuniao && !editandoTarefa && (
              <label className="field">
                <span>Tipo</span>
                <select
                  value={tipoNovo}
                  onChange={(evento) =>
                    setTipoNovo(evento.target.value as 'reuniao' | 'tarefa')
                  }
                >
                  <option value="reuniao">Reunião</option>
                  <option value="tarefa">Tarefa pessoal</option>
                </select>
              </label>
            )}

            <label className="field">
              <span>Título</span>
              <input
                type="text"
                value={novoTitulo}
                onChange={(evento) => setNovoTitulo(evento.target.value)}
                placeholder={
                  tipoNovo === 'reuniao'
                    ? 'Ex.: Planejamento semanal'
                    : 'Ex.: Revisar relatório'
                }
              />
            </label>

            <label className="field">
              <span>Descrição</span>
              <textarea
                rows={2}
                value={novaDescricao}
                onChange={(evento) => setNovaDescricao(evento.target.value)}
                placeholder="Opcional"
              />
            </label>

            {tipoNovo === 'reuniao' ? (
              <>
                <div className="form-row">
                  <label className="field">
                    <span>Início</span>
                    <input
                      type="datetime-local"
                      value={novoInicio}
                      onChange={(evento) => setNovoInicio(evento.target.value)}
                    />
                  </label>

                  <label className="field">
                    <span>Fim</span>
                    <input
                      type="datetime-local"
                      value={novoFim}
                      onChange={(evento) => setNovoFim(evento.target.value)}
                    />
                  </label>
                </div>

                <label className="field">
                  <span>Link da reunião</span>
                  <input
                    type="text"
                    value={novoLink}
                    onChange={(evento) => setNovoLink(evento.target.value)}
                    placeholder="https://..."
                  />
                </label>

                {ehAdmin && usuariosDisponiveis.length > 0 && (
                  <div className="field">
                    <span>Participantes</span>
                    <div className="participantes-grid">
                      {usuariosDisponiveis.map((membro) => {
                        const marcado = participantesSelecionados.includes(membro.id)
                        return (
                          <label
                            key={membro.id}
                            className={`participante-chip${marcado ? ' active' : ''}`}
                          >
                            <input
                              type="checkbox"
                              checked={marcado}
                              onChange={() =>
                                setParticipantesSelecionados((atuais) =>
                                  marcado
                                    ? atuais.filter((id) => id !== membro.id)
                                    : [...atuais, membro.id],
                                )
                              }
                            />
                            {membro.nome_completo}
                          </label>
                        )
                      })}
                    </div>
                  </div>
                )}
              </>
            ) : (
              <>
                <label className="field">
                  <span>Data limite</span>
                  <input
                    type="date"
                    value={novaDataLimite}
                    onChange={(evento) => setNovaDataLimite(evento.target.value)}
                  />
                </label>

                {editandoTarefa && (
                  <label className="field">
                    <span>Status</span>
                    <select
                      value={novoStatus}
                      onChange={(evento) =>
                        setNovoStatus(evento.target.value as StatusTarefa)
                      }
                    >
                      <option value="PENDENTE">Pendente</option>
                      <option value="EM_ANDAMENTO">Em andamento</option>
                      <option value="CONCLUIDA">Concluída</option>
                    </select>
                  </label>
                )}
              </>
            )}

            {erroFormulario && <div className="form-error">{erroFormulario}</div>}

            <div className="form-actions">
              <button
                type="button"
                className="btn-ghost"
                onClick={() => setModalNovo(false)}
              >
                Cancelar
              </button>
              <button type="submit" className="btn-primary" disabled={salvando}>
                {salvando
                  ? 'Salvando...'
                  : editandoReuniao || editandoTarefa
                    ? 'Salvar alterações'
                    : 'Criar'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {reuniaoExcluindo && (
        <ConfirmModal
          titulo="Excluir reunião"
          mensagem={`Tem certeza que deseja excluir a reunião "${reuniaoExcluindo.titulo}"? Esta ação não pode ser desfeita.`}
          tipo="exclusao"
          textoConfirmar="Excluir"
          onConfirmar={confirmarExclusaoReuniao}
          onCancelar={() => setReuniaoExcluindo(null)}
        />
      )}

      {tarefaExcluindo && (
        <ConfirmModal
          titulo="Excluir tarefa"
          mensagem={`Tem certeza que deseja excluir a tarefa "${tarefaExcluindo.titulo}"? Esta ação não pode ser desfeita.`}
          tipo="exclusao"
          textoConfirmar="Excluir"
          onConfirmar={confirmarExclusaoTarefa}
          onCancelar={() => setTarefaExcluindo(null)}
        />
      )}
    </div>
  )
}
