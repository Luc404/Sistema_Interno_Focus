import type { ReactNode } from 'react'

/**
 * Renderizador de Markdown básico, sem dependências externas.
 * Suporta títulos, listas, citações, blocos de código, linhas horizontais,
 * parágrafos e formatação inline (`código`, **negrito**, *itálico*, [links](url)).
 */
function inline(texto: string, prefixo: string): ReactNode[] {
  const partes: ReactNode[] = []
  const regex = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|\[[^\]]+\]\([^)]+\))/g
  let ultimo = 0
  let indice = 0

  for (const match of texto.matchAll(regex)) {
    const inicio = match.index ?? 0
    if (inicio > ultimo) partes.push(texto.slice(ultimo, inicio))

    const token = match[0]
    const chave = `${prefixo}-${indice++}`

    if (token.startsWith('`')) {
      partes.push(<code key={chave}>{token.slice(1, -1)}</code>)
    } else if (token.startsWith('**')) {
      partes.push(<strong key={chave}>{token.slice(2, -2)}</strong>)
    } else if (token.startsWith('*')) {
      partes.push(<em key={chave}>{token.slice(1, -1)}</em>)
    } else {
      const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token)
      if (link) {
        partes.push(
          <a key={chave} href={link[2]} target="_blank" rel="noreferrer">
            {link[1]}
          </a>,
        )
      } else {
        partes.push(token)
      }
    }

    ultimo = inicio + token.length
  }

  if (ultimo < texto.length) partes.push(texto.slice(ultimo))
  return partes
}

const REGRA_DE_BLOCO = /^(#{1,4}\s|>|(-{3,}|\*{3,})$|\s*([-*]|\d+\.)\s+|```)/

export default function Markdown({ texto }: { texto: string }) {
  const linhas = texto.split('\n')
  const blocos: ReactNode[] = []
  let i = 0
  let chave = 0

  while (i < linhas.length) {
    const linha = linhas[i]

    // Bloco de código cercado por ```
    if (linha.trimStart().startsWith('```')) {
      const lingua = linha.trim().slice(3)
      const codigo: string[] = []
      i += 1
      while (i < linhas.length && !linhas[i].trimStart().startsWith('```')) {
        codigo.push(linhas[i])
        i += 1
      }
      i += 1 // consome o fechamento
      blocos.push(
        <pre key={chave++} className="md-code" data-lingua={lingua || undefined}>
          <code>{codigo.join('\n')}</code>
        </pre>,
      )
      continue
    }

    if (!linha.trim()) {
      i += 1
      continue
    }

    // Títulos # a ####
    const titulo = /^(#{1,4})\s+(.*)$/.exec(linha)
    if (titulo) {
      const conteudo = inline(titulo[2], `h${chave}`)
      const nivel = titulo[1].length
      if (nivel === 1) blocos.push(<h1 key={chave++}>{conteudo}</h1>)
      else if (nivel === 2) blocos.push(<h2 key={chave++}>{conteudo}</h2>)
      else if (nivel === 3) blocos.push(<h3 key={chave++}>{conteudo}</h3>)
      else blocos.push(<h4 key={chave++}>{conteudo}</h4>)
      i += 1
      continue
    }

    // Linha horizontal
    if (/^(-{3,}|\*{3,})$/.test(linha.trim())) {
      blocos.push(<hr key={chave++} />)
      i += 1
      continue
    }

    // Citação
    if (linha.trimStart().startsWith('>')) {
      const citacao: string[] = []
      while (i < linhas.length && linhas[i].trimStart().startsWith('>')) {
        citacao.push(linhas[i].replace(/^\s*>\s?/, ''))
        i += 1
      }
      blocos.push(
        <blockquote key={chave++}>{inline(citacao.join(' '), `q${chave}`)}</blockquote>,
      )
      continue
    }

    // Listas ordenadas e não ordenadas
    if (/^\s*([-*]|\d+\.)\s+/.test(linha)) {
      const ordenada = /^\s*\d+\./.test(linha)
      const itens: string[] = []
      while (i < linhas.length && /^\s*([-*]|\d+\.)\s+/.test(linhas[i])) {
        itens.push(linhas[i].replace(/^\s*([-*]|\d+\.)\s+/, ''))
        i += 1
      }
      const filhos = itens.map((item, n) => (
        <li key={n}>{inline(item, `l${chave}-${n}`)}</li>
      ))
      blocos.push(
        ordenada ? <ol key={chave++}>{filhos}</ol> : <ul key={chave++}>{filhos}</ul>,
      )
      continue
    }

    // Parágrafo: junta linhas até um bloco novo ou linha vazia
    const paragrafo: string[] = []
    while (
      i < linhas.length &&
      linhas[i].trim() &&
      !REGRA_DE_BLOCO.test(linhas[i].trimStart())
    ) {
      paragrafo.push(linhas[i])
      i += 1
    }
    // Segurança: nunca deixa de consumir ao menos uma linha
    if (paragrafo.length === 0) {
      paragrafo.push(linhas[i])
      i += 1
    }
    blocos.push(<p key={chave++}>{inline(paragrafo.join(' '), `p${chave}`)}</p>)
  }

  return <div className="md-content">{blocos}</div>
}
