import type { ReactNode } from 'react'

interface SkeletonProps {
  /** Texto alternativo / título da linha do esqueleto. */
  label?: string
  /** Variantes de largura: 'curta', 'media', 'longa'. */
  largura?: 'curta' | 'media' | 'longa'
  /** Quando true, renderiza um avatar quadrado-arredondado em vez de linha de texto. */
  avatar?: boolean
  children?: ReactNode
}

/**
 * Estado de esqueleto simples usado durante o carregamento de listagens.
 * Mantém o layout da tela estável enquanto os dados chegam.
 */
export default function Skeleton({
  label,
  largura = 'longa',
  avatar = false,
  children,
}: SkeletonProps) {
  if (avatar) {
    return <div className="skeleton skeleton-avatar" />
  }

  return (
    <div className="skeleton">
      <div className={`skeleton-linha ${largura}`} />
      {label && <span className="muted">{label}</span>}
      {children}
    </div>
  )
}
