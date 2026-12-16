import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { api, ApiError } from '../api/client'
import type {
  Mensalidade,
  MensalidadeResumo,
  StatusMensalidade,
  Usuario,
} from '../api/types'
import Modal from './Modal'
import ConfirmModal from './ConfirmModal'
import Skeleton from './Skeleton'
import { IconCheck, IconEdit, IconPlus, IconSearch, IconTrash } from './icons'

interface MensalidadesProps {
  usuario: Usuario
}

function formatarMoeda(valor: number): string {
  return valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

function extrairParteData(iso: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso)
  return match ? `${match[1]}-${match[2]}-${match[3]}` : null
}

function formatarData(iso: string): string {
  const parteData = extrairParteData(iso)
  if (parteData) {
    const [ano, mes, dia] = parteData.split('-')
    return `${dia}/${mes}/${ano}`
  }
  return new Date(iso).toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  })
}

function hojeInput(): string {
  const d = new Date()
  const ano = d.getFullYear()
  const mes = String(d.getMonth() + 1).padStart(2, '0')
  const dia = String(d.getDate()).padStart(2, '0')
  return `${ano}-${mes}-${dia}`
}

function paraInputData(iso: string): string {
  const parteData = extrairParteData(iso)
  if (parteData) return parteData
  const d = new Date(iso)
  const ano = d.getFullYear()
  const mes = String(d.getMonth() + 1).padStart(2, '0')
  const dia = String(d.getDate()).padStart(2, '0')
  return `${ano}-${mes}-${dia}`
}

function mensagemDeErro(erro: unknown, padrao: string): string {
  return erro instanceof ApiError ? erro.message : padrao
}

const FILTROS: { id: 'TODOS' | StatusMensalidade; label: string }[] = [
  { id: 'TODOS', label: 'Todas' },
  { id: 'ATRASADO', label: 'Atrasadas' },
  { id: 'PENDENTE', label: 'Pendentes' },
  { id: 'PAGO', label: 'Pagas' },
]

export default function Mensalidades({ usuario }: MensalidadesProps) {
  const [itens, setItens] = useState<Mensalidade[]>([])
  const [resumo, setResumo] = useState<MensalidadeResumo | null>(null)
  const [filtro, setFiltro] = useState<'TODOS' | StatusMensalidade>('TODOS')
  const [busca, setBusca] = useState('')
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState<string | null>(null)
  const [versao, setVersao] = useState(0)

  // Modal nova mensalidade
  const [modalNovo, setModalNovo] = useState(false)
  const [editando, setEditando] = useState<Mensalidade | null>(null)
  const [cliente, setCliente] = useState('')
  const [valor, setValor] = useState('')
  const [vencimento, setVencimento] = useState(hojeInput)
  const [observacao, setObservacao] = useState('')
  const [salvando, setSalvando] = useState(false)
  const [erroForm, setErroForm] = useState<string | null>(null)

  // Modal registrar pagamento
  const [pagando, setPagando] = useState<Mensalidade | null>(null)
  const [pagarData, setPagarData] = useState(hojeInput)
  const [pagarObs, setPagarObs] = useState('')
  const [salvandoPagar, setSalvandoPagar] = useState(false)
  const [erroPagar, setErroPagar] = useState<string | null>(null)

  // Modal confirmação de exclusão
  const [excluindo, setExcluindo] = useState<Mensalidade | null>(null)

  const ehAdmin = usuario.perfil === 'ADMIN'

  useEffect(() => {
    let ativo = true

    async function carregar() {
      if (!ehAdmin) {
        setErro('Apenas administradores podem acessar as mensalidades.')
        setCarregando(false)
        return
      }

      setCarregando(true)
      setErro(null)

      try {
        const [pagina, dadosResumo] = await Promise.all([
          api.mensalidades.list({ limit: 200 }),
          ehAdmin ? api.mensalidades.resumo().catch(() => null) : Promise.resolve(null),
        ])

        if (!ativo) return
        setItens(pagina.items)
        setResumo(dadosResumo)
      } catch (falha) {
        if (ativo) {
          setErro(mensagemDeErro(falha, 'Não foi possível carregar as mensalidades.'))
        }
      } finally {
        if (ativo) setCarregando(false)
      }
    }

    void carregar()
    return () => {
      ativo = false
    }
  }, [ehAdmin, versao])

  const termo = busca.trim().toLowerCase()
  const filtradas = itens
    .filter((item) => {
      if (filtro !== 'TODOS' && item.status_pagamento !== filtro) return false
      if (termo && !item.nome_cliente.toLowerCase().includes(termo)) return false
      return true
    })
    .sort((a, b) => {
      const peso = { ATRASADO: 0, PENDENTE: 1, PAGO: 2 }
      const diff = peso[a.status_pagamento] - peso[b.status_pagamento]
      if (diff !== 0) return diff
      return new Date(a.data_vencimento).getTime() - new Date(b.data_vencimento).getTime()
    })

  function abrirNovo() {
    setEditando(null)
    setCliente('')
    setValor('')
    setVencimento(hojeInput())
    setObservacao('')
    setErroForm(null)
    setModalNovo(true)
  }

  // Abre o modal preenchido para editar uma mensalidade existente.
  function abrirEdicao(item: Mensalidade) {
    setEditando(item)
    setCliente(item.nome_cliente)
    setValor(String(item.valor))
    setVencimento(paraInputData(item.data_vencimento))
    setObservacao(item.observacao ?? '')
    setErroForm(null)
    setModalNovo(true)
  }

  async function salvar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    const nome = cliente.trim()
    const valorTexto = valor.trim()
    const valorNum = Number(valorTexto)

    if (!nome && !valorTexto) {
      setErroForm('Informe o cliente e o valor.')
      return
    }
    if (!nome) {
      setErroForm('Informe o nome do cliente.')
      return
    }
    if (!valorTexto || Number.isNaN(valorNum) || valorNum <= 0) {
      setErroForm('O valor deve ser maior que zero.')
      return
    }
    if (!vencimento) {
      setErroForm('Informe a data de vencimento.')
      return
    }

    setSalvando(true)
    setErroForm(null)

    try {
      const payload = {
        nome_cliente: nome,
        valor: valorNum,
        data_vencimento: `${vencimento}T12:00:00Z`,
        observacao: observacao.trim() || null,
      }

      if (editando) {
        await api.mensalidades.update(editando.id, payload)
      } else {
        await api.mensalidades.create(payload)
      }

      setModalNovo(false)
      setEditando(null)
      setVersao((v) => v + 1)
    } catch (falha) {
      setErroForm(
        mensagemDeErro(
          falha,
          editando
            ? 'Não foi possível atualizar a mensalidade.'
            : 'Não foi possível criar a mensalidade.',
        ),
      )
    } finally {
      setSalvando(false)
    }
  }

  function abrirPagamento(item: Mensalidade) {
    setPagando(item)
    setPagarData(hojeInput())
    setPagarObs(item.observacao ?? '')
    setErroPagar(null)
  }

  async function confirmarPagamento(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    if (!pagando) return

    if (!pagarData) {
      setErroPagar('Informe a data do pagamento.')
      return
    }

    setSalvandoPagar(true)
    setErroPagar(null)

    try {
      await api.mensalidades.pagar(
        pagando.id,
        pagarData ? `${pagarData}T12:00:00Z` : undefined,
        pagarObs.trim() || null,
      )
      setPagando(null)
      setVersao((v) => v + 1)
    } catch (falha) {
      setErroPagar(mensagemDeErro(falha, 'Não foi possível registrar o pagamento.'))
    } finally {
      setSalvandoPagar(false)
    }
  }

  async function confirmarExclusao() {
    if (!excluindo) return
    try {
      await api.mensalidades.remove(excluindo.id)
      setExcluindo(null)
      setVersao((v) => v + 1)
    } catch (falha) {
      setErro(mensagemDeErro(falha, 'Não foi possível excluir a mensalidade.'))
      setExcluindo(null)
    }
  }

  return (
    <div className="page billing-page">
      {ehAdmin && resumo && (
        <section className="billing-summary" aria-label="Resumo financeiro">
          <div className="billing-stat">
            <span>A receber</span>
            <strong>{formatarMoeda(resumo.valor_total_pendente)}</strong>
          </div>
          <div className="billing-stat">
            <span>Recebido</span>
            <strong>{formatarMoeda(resumo.valor_total_recebido)}</strong>
          </div>
          <div className="billing-stat">
            <span>Atrasadas</span>
            <strong className={resumo.atrasadas > 0 ? 'tone-danger' : ''}>
              {resumo.atrasadas}
            </strong>
          </div>
          <div className="billing-stat">
            <span>Pendentes</span>
            <strong>{resumo.pendentes}</strong>
          </div>
        </section>
      )}

      <div className="toolbar">
        <div className="tabs" role="tablist" aria-label="Filtrar por status">
          {FILTROS.map((f) => (
            <button
              type="button"
              key={f.id}
              role="tab"
              aria-selected={filtro === f.id}
              className={`tab${filtro === f.id ? ' active' : ''}`}
              onClick={() => setFiltro(f.id)}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="toolbar-right">
          <div className="search-inline">
            <IconSearch size={15} />
            <input
              type="search"
              placeholder="Filtrar por cliente"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
            />
          </div>
          {ehAdmin && (
            <button type="button" className="btn-primary" onClick={abrirNovo}>
              <IconPlus size={16} /> Nova mensalidade
            </button>
          )}
        </div>
      </div>

      {erro && (
        <div className="form-error" role="alert">
          {erro}
        </div>
      )}

      {carregando ? (
        <div className="skeleton-list" aria-hidden="true">
          {Array.from({ length: 5 }, (_, indice) => (
            <Skeleton key={indice} largura={indice % 2 === 0 ? 'longa' : 'media'} />
          ))}
        </div>
      ) : filtradas.length === 0 ? (
        <div className="empty-state">
          Nenhuma mensalidade encontrada para o filtro atual.
        </div>
      ) : (
        <div className="billing-table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Cliente</th>
                <th>Vencimento</th>
                <th>Pagamento</th>
                <th>Valor</th>
                <th>Status</th>
                {ehAdmin && <th className="col-actions">Ações</th>}
              </tr>
            </thead>
            <tbody>
              {filtradas.map((item) => (
                <tr key={item.id}>
                  <td>
                    <div className="table-primary">{item.nome_cliente}</div>
                    {item.observacao && (
                      <div className="table-sub">{item.observacao}</div>
                    )}
                  </td>
                  <td className="tabular">{formatarData(item.data_vencimento)}</td>
                  <td className="tabular muted">
                    {item.data_pagamento ? formatarData(item.data_pagamento) : '—'}
                  </td>
                  <td className="tabular table-value">{formatarMoeda(item.valor)}</td>
                  <td>
                    <span
                      className={`pill pill-${
                        item.status_pagamento === 'PAGO'
                          ? 'green'
                          : item.status_pagamento === 'ATRASADO'
                            ? 'red'
                            : 'amber'
                      }`}
                    >
                      {item.status_pagamento === 'PAGO' ? 'PAGA' : item.status_pagamento}
                    </span>
                  </td>
                  {ehAdmin && (
                    <td className="col-actions">
                      <div className="row-actions">
                        {item.status_pagamento !== 'PAGO' && (
                          <button
                            type="button"
                            className="btn-ghost sm"
                            onClick={() => abrirPagamento(item)}
                          >
                            <IconCheck size={14} /> Pagar
                          </button>
                        )}
                        <button
                          type="button"
                          className="icon-btn sm"
                          aria-label={`Editar mensalidade de ${item.nome_cliente}`}
                          onClick={() => abrirEdicao(item)}
                        >
                          <IconEdit size={14} />
                        </button>
                        <button
                          type="button"
                          className="icon-btn sm danger"
                          aria-label={`Excluir mensalidade de ${item.nome_cliente}`}
                          onClick={() => setExcluindo(item)}
                        >
                          <IconTrash size={14} />
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {modalNovo && (
        <Modal
          titulo={editando ? 'Editar mensalidade' : 'Nova mensalidade'}
          onClose={() => {
            setModalNovo(false)
            setEditando(null)
          }}
        >
          <form className="form-grid" onSubmit={salvar} noValidate>
            <label className="field">
              <span>Cliente</span>
              <input
                type="text"
                value={cliente}
                onChange={(e) => setCliente(e.target.value)}
                placeholder="Nome do cliente"
                required
              />
            </label>

            <div className="form-row">
              <label className="field">
                <span>Valor (R$)</span>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={valor}
                  onChange={(e) => setValor(e.target.value)}
                  placeholder="0,00"
                  required
                />
              </label>

              <label className="field">
                <span>Vencimento</span>
                <input
                  type="date"
                  value={vencimento}
                  onChange={(e) => setVencimento(e.target.value)}
                  required
                />
              </label>
            </div>

            <label className="field">
              <span>Observação</span>
              <textarea
                rows={2}
                value={observacao}
                onChange={(e) => setObservacao(e.target.value)}
                placeholder="Opcional"
              />
            </label>

            {erroForm && <div className="form-error">{erroForm}</div>}

            <div className="form-actions">
              <button
                type="button"
                className="btn-ghost"
                onClick={() => {
                  setModalNovo(false)
                  setEditando(null)
                }}
              >
                Cancelar
              </button>
              <button type="submit" className="btn-primary" disabled={salvando}>
                {salvando
                  ? 'Salvando...'
                  : editando
                    ? 'Salvar alterações'
                    : 'Criar mensalidade'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {pagando && (
        <Modal titulo="Registrar pagamento" onClose={() => setPagando(null)}>
          <form className="form-grid" onSubmit={confirmarPagamento} noValidate>
            <p className="muted" style={{ margin: 0 }}>
              {pagando.nome_cliente} — <strong>{formatarMoeda(pagando.valor)}</strong>
            </p>

            <label className="field">
              <span>Data do pagamento</span>
              <input
                type="date"
                value={pagarData}
                onChange={(e) => setPagarData(e.target.value)}
                required
              />
            </label>

            <label className="field">
              <span>Observação</span>
              <textarea
                rows={3}
                value={pagarObs}
                onChange={(e) => setPagarObs(e.target.value)}
                placeholder="Opcional"
              />
            </label>

            {erroPagar && <div className="form-error">{erroPagar}</div>}

            <div className="form-actions">
              <button
                type="button"
                className="btn-ghost"
                onClick={() => setPagando(null)}
              >
                Cancelar
              </button>
              <button type="submit" className="btn-primary" disabled={salvandoPagar}>
                {salvandoPagar ? 'Registrando...' : 'Confirmar pagamento'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {excluindo && (
        <ConfirmModal
          titulo="Excluir mensalidade"
          mensagem={`Deseja excluir a mensalidade de "${excluindo.nome_cliente}" (${formatarMoeda(excluindo.valor)})? Esta ação não pode ser desfeita.`}
          tipo="exclusao"
          textoConfirmar="Excluir"
          onConfirmar={confirmarExclusao}
          onCancelar={() => setExcluindo(null)}
        />
      )}
    </div>
  )
}
