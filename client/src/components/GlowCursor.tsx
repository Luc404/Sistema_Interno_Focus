import { useEffect, useRef, useSyncExternalStore } from 'react'
import { getCursorSettings, resolveCursorColors, subscribeCursor } from '../cursor'

interface Ponto {
  x: number
  y: number
  t: number
}

interface Faisca {
  x: number
  y: number
  vx: number
  vy: number
  t: number
}

/** Converte #rgb/#rrggbb em componentes. Qualquer valor inesperado cai no âmbar. */
function hexParaRgb(hex: string): [number, number, number] {
  const limpo = hex.replace('#', '').trim()
  const cheio =
    limpo.length === 3
      ? limpo
          .split('')
          .map((c) => c + c)
          .join('')
      : limpo
  if (!/^[0-9a-f]{6}$/i.test(cheio)) return [255, 179, 71]
  const n = parseInt(cheio, 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

/** Interpola duas cores hex: 0 = quente, 1 = fria. */
function misturar(a: string, b: string, t: number): string {
  const [r1, g1, b1] = hexParaRgb(a)
  const [r2, g2, b2] = hexParaRgb(b)
  const r = Math.round(r1 + (r2 - r1) * t)
  const g = Math.round(g1 + (g2 - g1) * t)
  const bl = Math.round(b1 + (b2 - b1) * t)
  return `rgb(${r} ${g} ${bl})`
}

/**
 * Rastro luminoso que segue o ponteiro e esfria ao apagar.
 * Canvas puro, sem dependências; desligado em toque e em reduced motion.
 */
export default function GlowCursor() {
  const settings = useSyncExternalStore(
    subscribeCursor,
    getCursorSettings,
    getCursorSettings,
  )
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const configRef = useRef(settings)

  useEffect(() => {
    configRef.current = settings
  }, [settings])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const c = ctx
    const tela = canvas

    if (!settings.enabled) {
      c.clearRect(0, 0, tela.width, tela.height)
      return
    }
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    if (!window.matchMedia('(pointer: fine)').matches) return

    const [quente, frio] = resolveCursorColors(settings.preset)
    const pontos: Ponto[] = []
    const faiscas: Faisca[] = []
    const LINGER = 720

    let raf = 0
    let rodando = false
    let ultimo = 0

    function redimensionar() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      tela.width = Math.floor(window.innerWidth * dpr)
      tela.height = Math.floor(window.innerHeight * dpr)
      tela.style.width = `${window.innerWidth}px`
      tela.style.height = `${window.innerHeight}px`
      c.setTransform(dpr, 0, 0, dpr, 0, 0)
    }

    function iniciar() {
      if (rodando) return
      rodando = true
      ultimo = performance.now()
      raf = requestAnimationFrame(quadro)
    }

    function quadro(agora: number) {
      const dt = Math.min(agora - ultimo, 40)
      ultimo = agora
      const intensidade = configRef.current.intensity

      c.clearRect(0, 0, window.innerWidth, window.innerHeight)
      while (pontos.length > 0 && agora - pontos[0].t > LINGER) pontos.shift()

      c.lineCap = 'round'
      c.lineJoin = 'round'

      for (let i = 1; i < pontos.length; i += 1) {
        const a = pontos[i - 1]
        const b = pontos[i]
        const r = Math.min((agora - b.t) / LINGER, 1)
        const cor = misturar(quente, frio, r)
        const alfa = Math.pow(1 - r, 2) * 0.5 * intensidade

        c.strokeStyle = cor

        // halo largo e fraco
        c.globalAlpha = alfa * 0.4
        c.lineWidth = (16 - r * 10) * intensidade
        c.beginPath()
        c.moveTo(a.x, a.y)
        c.lineTo(b.x, b.y)
        c.stroke()

        // núcleo fino e quente
        c.globalAlpha = alfa
        c.lineWidth = (4.5 - r * 3) * intensidade
        c.beginPath()
        c.moveTo(a.x, a.y)
        c.lineTo(b.x, b.y)
        c.stroke()
      }

      if (pontos.length > 0) {
        const p = pontos[pontos.length - 1]
        c.fillStyle = quente
        for (const [raio, alfa] of [
          [18, 0.05],
          [10, 0.08],
          [4, 0.14],
        ] as const) {
          c.globalAlpha = alfa * intensidade
          c.beginPath()
          c.arc(p.x, p.y, raio * intensidade, 0, Math.PI * 2)
          c.fill()
        }
      }

      for (let i = faiscas.length - 1; i >= 0; i -= 1) {
        const f = faiscas[i]
        const vida = agora - f.t
        if (vida > 480) {
          faiscas.splice(i, 1)
          continue
        }
        const avanco = dt / 1000
        f.x += f.vx * avanco
        f.y += f.vy * avanco
        f.vx *= 0.94
        f.vy *= 0.94
        c.globalAlpha = (1 - vida / 480) * 0.5
        c.fillStyle = quente
        c.beginPath()
        c.arc(f.x, f.y, 1.6, 0, Math.PI * 2)
        c.fill()
      }

      c.globalAlpha = 1

      if (pontos.length > 0 || faiscas.length > 0) {
        raf = requestAnimationFrame(quadro)
      } else {
        rodando = false
        ultimo = 0
      }
    }

    function aoMover(evento: PointerEvent) {
      if (evento.pointerType !== 'mouse') return
      const anterior = pontos[pontos.length - 1]
      if (
        anterior &&
        Math.hypot(evento.clientX - anterior.x, evento.clientY - anterior.y) < 2
      ) {
        return
      }
      pontos.push({ x: evento.clientX, y: evento.clientY, t: performance.now() })
      if (pontos.length > 90) pontos.shift()
      iniciar()
    }

    function aoPressionar(evento: PointerEvent) {
      if (evento.pointerType !== 'mouse') return
      const agora = performance.now()
      for (let i = 0; i < 8; i += 1) {
        const angulo = Math.random() * Math.PI * 2
        const velocidade = 50 + Math.random() * 110
        faiscas.push({
          x: evento.clientX,
          y: evento.clientY,
          vx: Math.cos(angulo) * velocidade,
          vy: Math.sin(angulo) * velocidade,
          t: agora,
        })
      }
      iniciar()
    }

    redimensionar()
    window.addEventListener('pointermove', aoMover, { passive: true })
    window.addEventListener('pointerdown', aoPressionar, { passive: true })
    window.addEventListener('resize', redimensionar)

    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('pointermove', aoMover)
      window.removeEventListener('pointerdown', aoPressionar)
      window.removeEventListener('resize', redimensionar)
      c.clearRect(0, 0, window.innerWidth, window.innerHeight)
    }
  }, [settings.enabled, settings.preset])

  return <canvas ref={canvasRef} className="glow-cursor" aria-hidden="true" />
}
