/**
 * ThemePicker
 *
 * Seletor de tema da interface. Permite escolher a cor de destaque (paleta)
 * e alternar entre os modos claro e escuro. O tema escolhido é persistido e
 * aplicado globalmente pelos helpers do módulo `../theme`.
 */
import { useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { applyTheme, readStoredTheme, THEMES } from '../theme'
import type { Mode, StoredTheme, ThemeName } from '../theme'
import { IconCheck, IconMoon, IconPalette, IconSun } from './icons'

/**
 * Botão/popover de configuração de tema.
 *
 * @returns Elemento JSX com o botão de tema e o painel de opções quando aberto.
 */
export default function ThemePicker() {
  // Inicializa o estado com o tema salvo (localStorage) por meio de lazy initializer.
  const [theme, setTheme] = useState<StoredTheme>(() => readStoredTheme())
  // Controla a visibilidade do popover de opções.
  const [open, setOpen] = useState(false)
  // Referência ao container para detectar cliques fora do popover.
  const rootRef = useRef<HTMLDivElement>(null)

  // Fecha o popover ao clicar fora dele ou ao pressionar Escape.
  useEffect(() => {
    /**
     * Detecta cliques no documento e fecha o popover se o alvo estiver fora
     * do container do seletor de tema.
     *
     * @param e Evento de mouse disparado no documento.
     */
    function onPointerDown(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    /**
     * Fecha o popover quando a tecla Escape é pressionada.
     *
     * @param e Evento de teclado disparado no documento.
     */
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false)
    }
    // Listeners globais registrados ao montar e removidos ao desmontar.
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [])

  /**
   * Aplica uma nova paleta de cores mantendo o modo atual.
   *
   * @param name Identificador do tema (paleta) selecionado.
   */
  function select(name: ThemeName) {
    const next = { ...theme, name }
    setTheme(next)
    applyTheme(next)
  }

  /**
   * Alterna o modo claro/escuro mantendo a paleta atual.
   *
   * @param mode Modo de exibição desejado (`light` ou `dark`).
   */
  function setMode(mode: Mode) {
    const next = { ...theme, mode }
    setTheme(next)
    applyTheme(next)
  }

  return (
    <div className="theme-picker" ref={rootRef}>
      {/* Botão que abre/fecha o popover; aria-expanded reflete o estado. */}
      <button className="icon-btn" aria-label="Tema" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <IconPalette size={19} />
      </button>
      {open && (
        // Popover com as opções de paleta e modo de exibição.
        <div className="theme-picker-pop" role="menu">
          <p className="theme-picker-label">Cor de destaque</p>
          <div className="theme-swatches">
            {THEMES.map((t) => (
              <button
                key={t.id}
                // Destaca visualmente a paleta atualmente ativa.
                className={`theme-swatch${theme.name === t.id ? ' active' : ''}`}
                // Define a cor da amostra via variável CSS customizada.
                style={{ '--swatch': t.brand } as CSSProperties}
                title={t.label}
                aria-label={t.label}
                onClick={() => select(t.id)}
              >
                {/* Ícone de confirmação apenas na paleta selecionada. */}
                {theme.name === t.id && <IconCheck size={14} />}
              </button>
            ))}
          </div>
          <div className="theme-picker-divider" />
          <div className="theme-mode-row">
            <span>Modo</span>
            <div className="theme-mode-toggle">
              {/* Alterna para o modo claro. */}
              <button
                type="button"
                className={theme.mode === 'light' ? 'active' : ''}
                onClick={() => setMode('light')}
              >
                <IconSun size={15} />
                Claro
              </button>
              {/* Alterna para o modo escuro. */}
              <button
                type="button"
                className={theme.mode === 'dark' ? 'active' : ''}
                onClick={() => setMode('dark')}
              >
                <IconMoon size={15} />
                Escuro
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}