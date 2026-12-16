import { useToast } from '../hooks/useToast'
import type { ToastTipo } from '../hooks/useToast'

/**
 * Componente que renderiza a lista de toasts no topo da tela.
 * Deve ser renderizado uma única vez (p. ex. dentro do Shell).
 */
export function Toast() {
  const { lista, remover } = useToast()

  const corDeFundo = (tipo: ToastTipo) => {
    switch (tipo) {
      case 'sucesso':
        return 'rgba(52, 211, 153, 0.14)'
      case 'erro':
        return 'rgba(251, 113, 133, 0.14)'
      case 'info':
        return 'rgba(96, 165, 250, 0.14)'
    }
  }

  const corDoTexto = (tipo: ToastTipo) => {
    switch (tipo) {
      case 'sucesso':
        return 'var(--green)'
      case 'erro':
        return 'var(--red)'
      case 'info':
        return 'var(--blue)'
    }
  }

  const corDaBorda = (tipo: ToastTipo) => {
    switch (tipo) {
      case 'sucesso':
        return 'rgba(52, 211, 153, 0.35)'
      case 'erro':
        return 'rgba(251, 113, 133, 0.35)'
      case 'info':
        return 'rgba(96, 165, 250, 0.35)'
    }
  }

  return (
    <div className="toast-container" role="status" aria-live="polite">
      {lista.map((item) => (
        <div
          key={item.id}
          className={`toast toast-${item.tipo}${item.saindo ? ' is-leaving' : ''}`}
          style={{
            background: corDeFundo(item.tipo),
            borderColor: corDaBorda(item.tipo),
            color: corDoTexto(item.tipo),
          }}
        >
          <span className="toast-mensagem">{item.mensagem}</span>
          <button
            type="button"
            className="toast-fechar"
            aria-label="Fechar notificação"
            onClick={() => remover(item.id)}
          >
            <IconXTamanhoPequeno size={14} />
          </button>
        </div>
      ))}
    </div>
  )
}

function IconXTamanhoPequeno(p: { size?: number }) {
  return (
    <svg
      width={p.size ?? 14}
      height={p.size ?? 14}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M18 6 6 18M6 6l12 12" />
    </svg>
  )
}
