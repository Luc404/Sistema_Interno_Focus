/**
 * Preferências do cursor luminoso.
 *
 * Pequeno store externo (mesmo padrão de useToast) para que o ThemePicker
 * controle o efeito e o canvas reaja, mesmo estando em ramos diferentes da árvore.
 */

export type CursorPresetId = 'ember' | 'menta' | 'gelo' | 'rosa' | 'tema'

export interface CursorPreset {
  id: CursorPresetId
  label: string
  hot: string
  cool: string
}

export interface CursorSettings {
  enabled: boolean
  preset: CursorPresetId
  intensity: number
}

export const CURSOR_STORAGE_KEY = 'focus-cursor'

export const CURSOR_PRESETS: CursorPreset[] = [
  { id: 'ember', label: 'Brasa', hot: '#ffb347', cool: '#ff3b1a' },
  { id: 'menta', label: 'Menta', hot: '#9df5cf', cool: '#12b274' },
  { id: 'gelo', label: 'Gelo', hot: '#bfe3ff', cool: '#3b82f6' },
  { id: 'rosa', label: 'Rosa', hot: '#ffc1d9', cool: '#d61f69' },
  { id: 'tema', label: 'Tema', hot: '', cool: '' },
]

const PADRAO: CursorSettings = { enabled: true, preset: 'ember', intensity: 1 }

let atual: CursorSettings = carregar()
const ouvintes = new Set<() => void>()

function carregar(): CursorSettings {
  try {
    const bruto = localStorage.getItem(CURSOR_STORAGE_KEY)
    if (!bruto) return PADRAO
    const dado = JSON.parse(bruto) as Partial<CursorSettings>
    const preset = CURSOR_PRESETS.some((item) => item.id === dado.preset)
      ? (dado.preset as CursorPresetId)
      : PADRAO.preset
    const intensity =
      typeof dado.intensity === 'number'
        ? Math.min(1.8, Math.max(0.5, dado.intensity))
        : PADRAO.intensity
    return {
      enabled: typeof dado.enabled === 'boolean' ? dado.enabled : PADRAO.enabled,
      preset,
      intensity,
    }
  } catch {
    return PADRAO
  }
}

function notificar() {
  ouvintes.forEach((ouvinte) => ouvinte())
}

export function getCursorSettings(): CursorSettings {
  return atual
}

export function setCursorSettings(patch: Partial<CursorSettings>): void {
  atual = { ...atual, ...patch }
  try {
    localStorage.setItem(CURSOR_STORAGE_KEY, JSON.stringify(atual))
  } catch {
    // mantém em memória se o storage falhar
  }
  notificar()
}

export function subscribeCursor(ouvinte: () => void): () => void {
  ouvintes.add(ouvinte)
  return () => {
    ouvintes.delete(ouvinte)
  }
}

/** Resolve a dupla quente/fria de um preset (o preset "tema" lê os tokens atuais). */
export function resolveCursorColors(id: CursorPresetId): [string, string] {
  const preset = CURSOR_PRESETS.find((item) => item.id === id) ?? CURSOR_PRESETS[0]
  if (preset.hot && preset.cool) return [preset.hot, preset.cool]

  const estilo = getComputedStyle(document.documentElement)
  const quente = estilo.getPropertyValue('--brand').trim() || '#5e22d4'
  const frio = estilo.getPropertyValue('--brand-deep').trim() || '#4715a8'
  return [quente, frio]
}
