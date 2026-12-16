import type { ReactNode } from 'react'
import { IconAlert, IconCheck } from './icons'
import Modal from './Modal'

interface ConfirmModalProps {
  /** Título exibido no cabeçalho do modal. */
  titulo: string
  /** Mensagem de confirmação exibida no corpo. */
  mensagem: ReactNode
  /** Disparado quando o usuário confirma a ação. */
  onConfirmar: () => void
  /** Disparado quando o usuário cancela (ou fecha o modal). */
  onCancelar: () => void
  /** Rótulo do botão de confirmação. Padrão: "Confirmar". */
  textoConfirmar?: string
  /** Rótulo do botão de cancelar. Padrão: "Cancelar". */
  textoCancelar?: string
  /** Quando true, desabilita os botões enquanto a ação está em andamento. */
  carregando?: boolean
  /** Tipo visual da confirmação: 'exclusao' (destrutiva) ou 'confirmacao' (neutra). */
  tipo?: 'exclusao' | 'confirmacao'
}

/**
 * Modal de confirmação reutilizável. Substitui o window.confirm() nativo
 * por um diálogo customizado, consistente com o restante da UI.
 */
export default function ConfirmModal({
  titulo,
  mensagem,
  onConfirmar,
  onCancelar,
  textoConfirmar = 'Confirmar',
  textoCancelar = 'Cancelar',
  carregando = false,
  tipo = 'confirmacao',
}: ConfirmModalProps) {
  const destrutivo = tipo === 'exclusao'

  return (
    <Modal
      titulo={titulo}
      onClose={onCancelar}
    >
      <div className="form-grid">
        <div className="confirm-modal-body">
          {destrutivo ? (
            <IconAlert size={20} className="confirm-modal-icon alert" />
          ) : (
            <IconCheck size={20} className="confirm-modal-icon" />
          )}
          <p className="confirm-modal-mensagem">{mensagem}</p>
        </div>

        <div className="form-actions">
          <button
            type="button"
            className="btn-ghost"
            disabled={carregando}
            onClick={onCancelar}
          >
            {textoCancelar}
          </button>
          <button
            type="button"
            className="btn-primary"
            disabled={carregando}
            onClick={onConfirmar}
          >
            {carregando ? 'Processando...' : textoConfirmar}
          </button>
        </div>
      </div>
    </Modal>
  )
}
