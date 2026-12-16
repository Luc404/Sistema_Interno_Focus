import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { CSSProperties } from 'react'
import {
  CURSOR_PRESETS,
  getCursorSettings,
  resolveCursorColors,
  setCursorSettings,
  subscribeCursor,
} from '../cursor'
import { getTheme, setTheme, subscribeTheme, THEMES } from '../theme'
import type { Mode, ThemeName } from '../theme'
import { IconCheck, IconMoon, IconPalette, IconSun } from './icons'

export default function ThemePicker() {
  const theme = useSyncExternalStore(subscribeTheme, getTheme, getTheme)
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const cursor = useSyncExternalStore(
    subscribeCursor,
    getCursorSettings,
    getCursorSettings,
  )

  useEffect(() => {
    function onPointerDown(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [])

  function select(name: ThemeName) {
    setTheme({ ...theme, name })
  }

  function setMode(mode: Mode) {
    setTheme({ ...theme, mode })
  }

  return (
    <div className="theme-picker" ref={rootRef}>
      <button type="button" className="icon-btn" aria-label="Tema" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <IconPalette size={19} />
      </button>
      {open && (
        <div className="theme-picker-pop" role="menu">
          <p className="theme-picker-label">Cor de destaque</p>
          <div className="theme-swatches">
            {THEMES.map((t) => (
              <button
                key={t.id}
                type="button"
                className={`theme-swatch${theme.name === t.id ? ' active' : ''}`}
                style={{ '--swatch': t.brand, '--swatch-ink': t.onAccent } as CSSProperties}
                title={t.label}
                aria-label={t.label}
                onClick={() => select(t.id)}
              >
                {theme.name === t.id && <IconCheck size={14} />}
              </button>
            ))}
          </div>
          <div className="theme-picker-divider" />
          <div className="theme-mode-row">
            <span>Modo</span>
            <div className="theme-mode-toggle">
              <button
                type="button"
                className={theme.mode === 'light' ? 'active' : ''}
                onClick={() => setMode('light')}
              >
                <IconSun size={15} />
                Claro
              </button>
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

          <div className="theme-picker-divider" />
          <p className="theme-picker-label">Cursor</p>
          <div className="cursor-row">
            <span>Rastro luminoso</span>
            <button
              type="button"
              role="switch"
              aria-checked={cursor.enabled}
              aria-label="Ativar rastro luminoso"
              className={`switch${cursor.enabled ? ' on' : ''}`}
              onClick={() => setCursorSettings({ enabled: !cursor.enabled })}
            >
              <i />
            </button>
          </div>
          <div className="cursor-swatches" role="group" aria-label="Cor do cursor">
            {CURSOR_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                className={`cursor-swatch${cursor.preset === preset.id ? ' active' : ''}`}
                style={{ '--swatch-hot': resolveCursorColors(preset.id)[0] } as CSSProperties}
                title={preset.label}
                aria-label={preset.label}
                aria-pressed={cursor.preset === preset.id}
                onClick={() => setCursorSettings({ preset: preset.id })}
              >
                {cursor.preset === preset.id && <IconCheck size={12} />}
              </button>
            ))}
          </div>
          <label className="cursor-intensity">
            <span>Intensidade</span>
            <input
              type="range"
              min="0.5"
              max="1.8"
              step="0.1"
              value={cursor.intensity}
              onChange={(evento) =>
                setCursorSettings({ intensity: Number(evento.target.value) })
              }
            />
          </label>
        </div>
      )}
    </div>
  )
}
