/**
 * Modal
 *
 * Componente de modal genérico e reutilizável pelos formulários de
 * criação/edição do sistema. Fornece o backdrop, o card centralizado, o
 * cabeçalho com título e botão de fechar, além de tratar o fechamento por
 * tecla Escape e por clique fora do conteúdo.
 */
import { useEffect } from 'react'
import type { ReactNode } from 'react'
import { IconX } from './icons'

/**
 * Propriedades aceitas pelo componente `Modal`.
 */
interface ModalProps {
  /** Título exibido no cabeçalho do modal. */
  titulo: string
  /** Fecha o modal ao clicar no X, no backdrop ou pressionar Escape. */
  onClose: () => void
  /** Conteúdo interno renderizado dentro do corpo do modal. */
  children: ReactNode
}

/**
 * Modal genérico usado pelos formulários de criação/edição.
 * O clique no backdrop só fecha quando o alvo é o próprio backdrop, evitando
 * fechar o formulário ao clicar dentro do card.
 *
 * @param props.titulo Texto exibido no cabeçalho e usado como rótulo acessível.
 * @param props.onClose Callback chamado sempre que o modal deve ser fechado.
 * @param props.children Conteúdo do corpo do modal.
 * @returns Elemento JSX com o backdrop e o card do modal.
 */
export default function Modal({ titulo, onClose, children }: ModalProps) {
  // Permite fechar o modal com Escape, mantendo o padrão de acessibilidade.
  // O efeito é re-registrado caso o callback `onClose` mude entre renders.
  useEffect(() => {
    /**
     * Trata o evento de teclado global verificando se a tecla é Escape.
     *
     * @param evento Evento de teclado disparado no documento.
     */
    function aoPressionar(evento: KeyboardEvent) {
      if (evento.key === 'Escape') onClose()
    }

    // Registra o listener ao montar e remove ao desmontar para evitar vazamentos.
    document.addEventListener('keydown', aoPressionar)
    return () => document.removeEventListener('keydown', aoPressionar)
  }, [onClose])

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(evento) => {
        // Só fecha quando o clique atinge o backdrop, e não o card interno.
        if (evento.target === evento.currentTarget) onClose()
      }}
    >
      {/* Card do modal com atributos ARIA de diálogo modal. */}
      <div className="modal-card" role="dialog" aria-modal="true" aria-label={titulo}>
        <header className="modal-head">
          <h3>{titulo}</h3>
          {/* Botão de fechamento explícito no cabeçalho. */}
          <button className="icon-btn sm" aria-label="Fechar" onClick={onClose}>
            <IconX size={15} />
          </button>
        </header>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  )
}
