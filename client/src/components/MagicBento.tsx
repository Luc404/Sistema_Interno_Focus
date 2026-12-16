import { useRef, useState } from 'react'
import type { PointerEvent, ReactNode } from 'react'

interface Onda {
  id: number
  x: number
  y: number
}

interface MagicBentoCardProps {
  children: ReactNode
  className?: string
  onClick?: () => void
}

/**
 * Cartão do bento com luz de borda que segue o ponteiro e onda no clique.
 * A posição do ponteiro vira `--px`/`--py`, consumidas pelo CSS.
 */
export function MagicBentoCard({
  children,
  className = '',
  onClick,
}: MagicBentoCardProps) {
  const [ondas, setOndas] = useState<Onda[]>([])
  const proxima = useRef(1)

  function mover(evento: PointerEvent<HTMLButtonElement>) {
    if (evento.pointerType !== 'mouse') return
    const caixa = evento.currentTarget.getBoundingClientRect()
    evento.currentTarget.style.setProperty(
      '--px',
      `${((evento.clientX - caixa.left) / caixa.width) * 100}%`,
    )
    evento.currentTarget.style.setProperty(
      '--py',
      `${((evento.clientY - caixa.top) / caixa.height) * 100}%`,
    )
  }

  function sair(evento: PointerEvent<HTMLButtonElement>) {
    evento.currentTarget.style.setProperty('--px', '50%')
    evento.currentTarget.style.setProperty('--py', '50%')
  }

  function pressionar(evento: PointerEvent<HTMLButtonElement>) {
    const caixa = evento.currentTarget.getBoundingClientRect()
    const id = proxima.current
    proxima.current += 1
    setOndas((atuais) => [
      ...atuais,
      { id, x: evento.clientX - caixa.left, y: evento.clientY - caixa.top },
    ])
    window.setTimeout(() => {
      setOndas((atuais) => atuais.filter((onda) => onda.id !== id))
    }, 650)
  }

  return (
    <button
      type="button"
      className={`bento-card${className ? ` ${className}` : ''}`}
      onClick={onClick}
      onPointerMove={mover}
      onPointerLeave={sair}
      onPointerDown={pressionar}
    >
      {children}
      {ondas.map((onda) => (
        <span
          key={onda.id}
          className="bento-wave"
          style={{ left: onda.x, top: onda.y }}
          aria-hidden="true"
        />
      ))}
    </button>
  )
}
