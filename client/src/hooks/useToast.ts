/**
 * Store global de toast notifications.
 *
 * Qualquer componente pode disparar um toast através do hook useToast(),
 * e o componente <Toast /> (renderizado uma única vez, normalmente no Shell)
 * exibe as notificações no topo da tela.
 */

import { useSyncExternalStore, useCallback } from 'react'

type ToastTipo = 'sucesso' | 'erro' | 'info'

export type { ToastTipo }

interface ToastItem {
  id: number
  tipo: ToastTipo
  mensagem: string
  /** Marcado quando o toast entra em saída; some após a transição. */
  saindo?: boolean
}

let itens: ToastItem[] = []
let ouvintes: Array<() => void> = []
let proximoId = 1

const DURACAO_MS = 5000
const SAIDA_MS = 180

function notificar() {
  const snapshot = itens
  ouvintes.forEach((ouvinte) => ouvinte())
  return snapshot
}

function adicionar(tipo: ToastTipo, mensagem: string): number {
  const id = (proximoId += 1)
  itens = [...itens, { id, tipo, mensagem }]
  notificar()
  window.setTimeout(() => {
    remover(id)
  }, DURACAO_MS)
  return id
}

function remover(id: number) {
  removerItem(id)
}

/**
 * Hook que permite adicionar toasts de qualquer componente e ler a lista atual.
 */
export function useToast() {
  const lista = useSyncExternalStore(
    (callback) => {
      ouvintes.push(callback)
      return () => {
        ouvintes = ouvintes.filter((ouvinte) => ouvinte !== callback)
      }
    },
    () => itens,
    () => itens,
  )

  const mostrar = useCallback(
    (tipo: ToastTipo, mensagem: string) => adicionar(tipo, mensagem),
    [],
  )

  const remover = useCallback((id: number) => {
    removerItem(id)
  }, [])

  return { mostrar, lista, remover }
}

/** Função global para disparar toasts fora de componentes (ex.: callbacks). */
export function mostrarToast(tipo: ToastTipo, mensagem: string): number {
  return adicionar(tipo, mensagem)
}

function removerItem(id: number) {
  // Primeiro marca a saída para a transição CSS, depois remove de fato.
  if (!itens.some((item) => item.id === id && !item.saindo)) return

  itens = itens.map((item) => (item.id === id ? { ...item, saindo: true } : item))
  notificar()

  window.setTimeout(() => {
    itens = itens.filter((item) => item.id !== id)
    notificar()
  }, SAIDA_MS)
}
