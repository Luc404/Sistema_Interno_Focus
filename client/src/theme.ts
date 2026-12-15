/**
 * Gerenciamento do tema visual da aplicação.
 *
 * O tema é representado por dois eixos independentes: a paleta (cor de
 * destaque) e o modo (claro/escuro). Eles são aplicados como atributos
 * `data-theme` e `data-mode` no `<html>`, e os arquivos CSS leem esses
 * atributos para trocar as variáveis customizadas sem recarregar a página.
 *
 * A persistência usa localStorage para que a escolha sobreviva ao
 * recarregamento; qualquer falha de leitura/escrita (modo privado, cota
 * cheia, JSON corrompido) cai silenciosamente para o tema padrão, evitando
 * quebrar a renderização por causa de uma preferência inválida.
 */

/** Identificadores das paletas disponíveis; precisam casar com o CSS. */
export type ThemeName = 'violet' | 'blue' | 'green' | 'amber' | 'rose' | 'cyan'

/** Modo de exibição; o CSS redefine as cores de fundo/texto conforme ele. */
export type Mode = 'dark' | 'light'

/**
 * Opção de paleta exibida no seletor de tema.
 * `brand` e `brandDeep` também são usados pelo ThemePicker para pintar as
 * amostras, sem precisar importar CSS.
 */
export interface ThemeOption {
  /** Valor gravado em `data-theme` e no localStorage. */
  id: ThemeName
  /** Nome legível mostrado como título da amostra. */
  label: string
  /** Cor principal da paleta. */
  brand: string
  /** Cor mais escura usada em gradientes e estados ativos. */
  brandDeep: string
}

/** Tema completo persistido: paleta + modo. */
export interface StoredTheme {
  name: ThemeName
  mode: Mode
}

/** Chave única usada no localStorage; mudá-la descarta temas salvos antigos. */
export const THEME_STORAGE_KEY = 'focus-theme'

/**
 * Catálogo das paletas. A ordem aqui é a ordem das amostras no popover,
 * então a primeira (`violet`) também é o padrão do sistema.
 */
export const THEMES: ThemeOption[] = [
  { id: 'violet', label: 'Violeta', brand: '#863bff', brandDeep: '#7e14ff' },
  { id: 'blue', label: 'Azul', brand: '#3b82f6', brandDeep: '#1d4ed8' },
  { id: 'green', label: 'Verde', brand: '#10b981', brandDeep: '#047857' },
  { id: 'amber', label: 'Âmbar', brand: '#f59e0b', brandDeep: '#d97706' },
  { id: 'rose', label: 'Rosa', brand: '#ec4899', brandDeep: '#db2777' },
  { id: 'cyan', label: 'Ciano', brand: '#06b6d4', brandDeep: '#0891b2' },
]

/** Tema usado quando não há preferência salva ou o valor salvo é inválido. */
const DEFAULT_THEME: StoredTheme = { name: 'violet', mode: 'dark' }

/**
 * Type guard que valida uma string contra as paletas cadastradas.
 * Sem essa checagem, um valor arbitrário do localStorage poderia gerar um
 * `data-theme` sem regra CSS correspondente e a interface ficaria sem cor.
 *
 * @param value Valor desconhecido lido do armazenamento.
 * @returns `true` quando o valor é um `ThemeName` conhecido.
 */
function isThemeName(value: unknown): value is ThemeName {
  return typeof value === 'string' && THEMES.some((t) => t.id === value)
}

/**
 * Lê o tema persistido e valida cada campo isoladamente.
 *
 * Se a paleta estiver corrompida mas o modo for válido, aproveitamos o modo;
 * isso evita perder a preferência de claro/escuro por causa de um valor
 * inválido na outra metade do objeto.
 *
 * @returns Tema seguro para aplicar, sempre com campos válidos.
 */
export function readStoredTheme(): StoredTheme {
  try {
    const raw = localStorage.getItem(THEME_STORAGE_KEY)
    // Primeira execução: ainda não existe preferência salva.
    if (!raw) return DEFAULT_THEME
    const parsed: unknown = JSON.parse(raw)
    // JSON válido pode representar número/string; só objetos interessam aqui.
    if (typeof parsed !== 'object' || parsed === null) return DEFAULT_THEME
    const name = isThemeName((parsed as { name?: unknown }).name)
      ? (parsed as { name: ThemeName }).name
      : DEFAULT_THEME.name
    // Qualquer valor diferente de 'light' é tratado como escuro por segurança.
    const mode: Mode = (parsed as { mode?: unknown }).mode === 'light' ? 'light' : 'dark'
    return { name, mode }
  } catch {
    // JSON inválido ou localStorage indisponível: usa o tema padrão.
    return DEFAULT_THEME
  }
}

/**
 * Aplica o tema ao documento e o persiste para a próxima sessão.
 *
 * Os atributos são escritos no elemento raiz antes de qualquer pintura
 * relevante (ver `useLayoutEffect` em App.tsx), o que evita o "flash" de tema
 * errado durante a hidratação.
 *
 * @param theme Tema completo já validado.
 * @returns Nada; os efeitos são os atributos do `<html>` e o localStorage.
 */
export function applyTheme(theme: StoredTheme): void {
  document.documentElement.dataset.theme = theme.name
  document.documentElement.dataset.mode = theme.mode
  try {
    localStorage.setItem(THEME_STORAGE_KEY, JSON.stringify(theme))
  } catch {
    // storage indisponível: o tema ainda é aplicado nesta sessão; apenas a
    // persistência falha, o que é aceitável em navegadores restritivos.
  }
}
