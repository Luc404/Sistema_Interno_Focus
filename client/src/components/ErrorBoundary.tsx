import { Component, type ErrorInfo, type ReactNode } from 'react'

interface ErrorBoundaryProps {
  /** Conteúdo protegido pelo boundary. */
  children: ReactNode
  /** UI exibida quando ocorre um erro (opcional). */
  fallback?: ReactNode
}

interface ErrorBoundaryState {
  /** Indica se um erro foi capturado. */
  temErro: boolean
  /** Erro capturado, se houver. */
  erro: Error | null
}

/**
 * Error Boundary simples. Impede que um erro em um módulo da página
 * derrube toda a aplicação, exibindo um fallback em vez do conteúdo com falha.
 */
export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { temErro: false, erro: null }

  static getDerivedStateFromError(erro: Error): ErrorBoundaryState {
    return { temErro: true, erro }
  }

  componentDidCatch(erro: Error, info: ErrorInfo): void {
    console.error('[ErrorBoundary] Erro capturado:', erro, info)
  }

  render(): ReactNode {
    if (this.state.temErro) {
      return (
        <div className="panel error-boundary" role="alert">
          <div className="error-boundary-body">
            <p className="error-boundary-titulo">
              Ocorreu um erro neste módulo
            </p>
            <p className="error-boundary-mensagem">
              {this.state.erro?.message ?? 'Erro desconhecido.'}
            </p>
            <button
              type="button"
              className="btn-ghost"
              onClick={() => this.setState({ temErro: false, erro: null })}
            >
              Tentar novamente
            </button>
          </div>
        </div>
      )
    }

    return this.props.children
  }
}

/** Fallback padrão exibido quando um módulo falha e nenhum fallback foi informado. */
export function ErroModulo({
  mensagem,
}: {
  mensagem?: string
}): ReactNode {
  return (
    <div className="panel error-boundary" role="alert">
      <div className="error-boundary-body">
        <p className="error-boundary-titulo">
          Ocorreu um erro neste módulo
        </p>
        <p className="error-boundary-mensagem">
          {mensagem ?? 'Erro inesperado.'}
        </p>
      </div>
    </div>
  )
}
