/**
 * Librarium
 *
 * Responsabilidade: renderizar a "Biblioteca" da aplicação, permitindo que a
 * equipe consulte e gerencie arquivos e links úteis. A tela é dividida em duas
 * abas (Arquivos e Links), com filtros por categoria/pasta, busca local,
 * upload/download de arquivos, cadastro de links e criação de categorias e
 * pastas (estas últimas restritas a administradores).
 *
 * Observações gerais:
 * - Todas as chamadas de rede passam pelo cliente `api`.
 * - O controle de permissão de exclusão é feito localmente por `podeExcluir`.
 * - A listagem é recarregada através do estado `versao`, incrementado após
 *   cada mutação (upload, exclusão, criação etc.).
 */
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { api, ApiError } from '../api/client'
import type { Arquivo, ArquivoEstatisticas, Categoria, Link, Pasta, Usuario } from '../api/types'
import Modal from './Modal'
import {
  IconCalendar,
  IconChevronRight,
  IconDownload,
  IconEdit,
  IconFile,
  IconFolder,
  IconLink,
  IconPlus,
  IconTag,
  IconTrash,
  IconUpload,
  IconUsers,
} from './icons'

/**
 * Props aceitas pelo componente `Librarium`.
 */
interface LibrariumProps {
  /** Usuário autenticado, usado para exibir ações permitidas. */
  usuario: Usuario
}

/**
 * Converte um erro desconhecido em uma mensagem legível para o usuário.
 *
 * @param erro - Erro capturado (pode ser `ApiError` ou qualquer outro valor).
 * @param padrao - Mensagem de fallback quando o erro não é um `ApiError`.
 * @returns A mensagem do `ApiError` ou a mensagem padrão informada.
 */
function mensagemDeErro(erro: unknown, padrao: string): string {
  return erro instanceof ApiError ? erro.message : padrao
}

/**
 * Extrai uma extensão curta a partir do título ou, como fallback, do MIME type.
 *
 * A extensão é usada para exibir o badge colorido e o rótulo do tipo de arquivo
 * na tabela. Quando não é possível identificar, retorna `"file"`.
 *
 * @param arquivo - Arquivo cujo tipo será inferido.
 * @returns Extensão em minúsculas (ex.: `"pdf"`, `"png"`) ou `"file"`.
 */
function extensaoDoArquivo(arquivo: Arquivo): string {
  const partes = arquivo.titulo.split('.')
  if (partes.length > 1) {
    const extensao = partes.pop()?.toLowerCase()
    if (extensao && extensao.length <= 5) return extensao
  }

  const mime = arquivo.tipo_mime.toLowerCase()
  if (mime.includes('pdf')) return 'pdf'
  if (mime.includes('png')) return 'png'
  if (mime.includes('jpeg') || mime.includes('jpg')) return 'jpg'
  if (mime.includes('svg')) return 'svg'
  if (mime.includes('zip')) return 'zip'
  if (mime.includes('sql')) return 'sql'
  return 'file'
}

/**
 * Define a classe CSS de cor do badge conforme o tipo/extensão do arquivo.
 *
 * @param tipo - Extensão/tipo do arquivo (ex.: `"pdf"`, `"zip"`).
 * @returns Nome da classe CSS de estilo do badge.
 */
function classeDoTipo(tipo: string): string {
  switch (tipo) {
    case 'pdf':
      return 'file-pdf'
    case 'png':
    case 'jpg':
    case 'jpeg':
    case 'svg':
      return 'file-image'
    case 'zip':
      return 'file-zip'
    case 'sql':
      return 'file-sql'
    default:
      return 'file-default'
  }
}

/**
 * Formata uma quantidade de bytes em uma unidade amigável (B, KB, MB, GB, TB).
 *
 * @param bytes - Tamanho em bytes.
 * @returns String formatada em pt-BR com uma casa decimal quando necessário.
 */
function formatarTamanho(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  const unidades = ['KB', 'MB', 'GB', 'TB']
  let valor = bytes / 1024
  let indice = 0

  while (valor >= 1024 && indice < unidades.length - 1) {
    valor /= 1024
    indice += 1
  }

  return `${valor.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} ${unidades[indice]}`
}

/**
 * Formata uma data ISO em formato curto brasileiro (ex.: "04 de nov. de 2026").
 *
 * @param iso - Data em formato ISO 8601.
 * @returns Data formatada para exibição.
 */
function formatarData(iso: string): string {
  return new Date(iso).toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })
}

/**
 * Normaliza uma URL digitada pelo usuário.
 *
 * Remove espaços nas extremidades e adiciona o prefixo `https://` quando o
 * usuário não informa um protocolo `http`/`https`.
 *
 * @param valor - URL bruta digitada no formulário.
 * @returns URL normalizada ou string vazia quando nada foi informado.
 */
function normalizarUrl(valor: string): string {
  const url = valor.trim()
  if (!url) return ''
  if (/^https?:\/\//i.test(url)) return url
  return `https://${url}`
}

export default function Librarium({ usuario }: LibrariumProps) {
  const [aba, setAba] = useState<'arquivos' | 'links'>('arquivos')

  // Dados da biblioteca
  const [arquivos, setArquivos] = useState<Arquivo[]>([])
  const [estatisticasArquivos, setEstatisticasArquivos] = useState<ArquivoEstatisticas | null>(
    null,
  )
  const [totalArquivos, setTotalArquivos] = useState(0)
  const [links, setLinks] = useState<Link[]>([])
  const [categorias, setCategorias] = useState<Categoria[]>([])
  const [pastas, setPastas] = useState<Pasta[]>([])

  // Filtros
  const [filtroCategoria, setFiltroCategoria] = useState<number | null>(null)
  const [filtroPasta, setFiltroPasta] = useState<number | null>(null)
  const [filtroCategoriaLink, setFiltroCategoriaLink] = useState<string | null>(null)
  const [buscaInput, setBuscaInput] = useState('')
  const [busca, setBusca] = useState('')

  // Estados de carregamento
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState<string | null>(null)
  const [versao, setVersao] = useState(0)

  // Formulário de upload
  const [modalUpload, setModalUpload] = useState(false)
  const [arquivoUpload, setArquivoUpload] = useState<File | null>(null)
  const [tituloUpload, setTituloUpload] = useState('')
  const [categoriaUpload, setCategoriaUpload] = useState('')
  const [pastaUpload, setPastaUpload] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [erroUpload, setErroUpload] = useState<string | null>(null)

  // Edição de metadados do arquivo (o conteúdo binário nunca é reenviado).
  const [editandoArquivo, setEditandoArquivo] = useState<Arquivo | null>(null)
  const [tituloArquivoEdicao, setTituloArquivoEdicao] = useState('')
  const [categoriaArquivoEdicao, setCategoriaArquivoEdicao] = useState('')
  const [pastaArquivoEdicao, setPastaArquivoEdicao] = useState('')
  const [salvandoArquivo, setSalvandoArquivo] = useState(false)
  const [erroEdicaoArquivo, setErroEdicaoArquivo] = useState<string | null>(null)

  // Formulário de link
  const [modalLink, setModalLink] = useState(false)
  const [tituloLink, setTituloLink] = useState('')
  const [urlLink, setUrlLink] = useState('')
  const [descricaoLink, setDescricaoLink] = useState('')
  const [categoriaLink, setCategoriaLink] = useState('')
  const [salvandoLink, setSalvandoLink] = useState(false)
  const [erroLink, setErroLink] = useState<string | null>(null)
  // Reaproveita o formulário de criação; `null` significa "novo link".
  const [editandoLink, setEditandoLink] = useState<Link | null>(null)

  // Formulário de categoria
  const [modalCategoria, setModalCategoria] = useState(false)
  const [nomeCategoria, setNomeCategoria] = useState('')
  const [descricaoCategoria, setDescricaoCategoria] = useState('')
  const [salvandoCategoria, setSalvandoCategoria] = useState(false)
  const [erroCategoria, setErroCategoria] = useState<string | null>(null)
  const [editandoCategoria, setEditandoCategoria] = useState<Categoria | null>(null)

  // Formulário de pasta
  const [modalPasta, setModalPasta] = useState(false)
  const [nomePasta, setNomePasta] = useState('')
  const [descricaoPasta, setDescricaoPasta] = useState('')
  const [salvandoPasta, setSalvandoPasta] = useState(false)
  const [erroPasta, setErroPasta] = useState<string | null>(null)
  const [editandoPasta, setEditandoPasta] = useState<Pasta | null>(null)

  const ehAdmin = usuario.perfil === 'ADMIN'
  const mostrarContagens = true

  // Carrega categorias e pastas uma única vez.
  useEffect(() => {
    let ativo = true

    async function carregarMetadados() {
      try {
        const [paginaCategorias, paginaPastas] = await Promise.all([
          api.categorias.list({ limit: 200 }),
          api.pastas.list({ limit: 200 }),
        ])
        if (ativo) {
          setCategorias(paginaCategorias.items)
          setPastas(paginaPastas.items)
        }
      } catch (falha) {
        if (ativo) {
          setErro(mensagemDeErro(falha, 'Não foi possível carregar as categorias.'))
        }
      }
    }

    void carregarMetadados()
    return () => {
      ativo = false
    }
  }, [])

  // Recarrega a listagem sempre que a aba, a busca ou os filtros mudam.
  useEffect(() => {
    let ativo = true

    async function carregarListas() {
      setCarregando(true)
      setErro(null)

      try {
        if (aba === 'arquivos') {
          const pagina = await api.arquivos.list({
            busca: busca || undefined,
            categoria_id: filtroCategoria ?? undefined,
            pasta_id: filtroPasta ?? undefined,
            limit: 200,
          })
          if (ativo) {
            setArquivos(pagina.items)
            setTotalArquivos(pagina.total)
          }
        } else {
          const pagina = await api.links.list({
            busca: busca || undefined,
            limit: 200,
          })
          if (ativo) setLinks(pagina.items)
        }
      } catch (falha) {
        if (ativo) {
          setErro(mensagemDeErro(falha, 'Não foi possível carregar a biblioteca.'))
        }
      } finally {
        if (ativo) setCarregando(false)
      }
    }

    void carregarListas()
    return () => {
      ativo = false
    }
  }, [aba, busca, filtroCategoria, filtroPasta, versao])

  useEffect(() => {
    let ativo = true

    async function carregarEstatisticas() {
      try {
        const dados = await api.arquivos.estatisticas()
        if (ativo) setEstatisticasArquivos(dados)
      } catch {
        if (ativo) setEstatisticasArquivos(null)
      }
    }

    void carregarEstatisticas()
    return () => {
      ativo = false
    }
  }, [versao])

  // Categorias de links são textos livres; derivamos a lista dos próprios links.
  const categoriasLink = Array.from(
    links.reduce((mapa, link) => {
      const nome = link.categoria?.trim()
      if (nome) mapa.set(nome, (mapa.get(nome) ?? 0) + 1)
      return mapa
    }, new Map<string, number>()),
  ).map(([nome, total]) => ({ nome, total }))

  const linksVisiveis = filtroCategoriaLink
    ? links.filter((link) => link.categoria === filtroCategoriaLink)
    : links

  const tamanhoTotal =
    estatisticasArquivos?.tamanho_bytes ??
    arquivos.reduce((total, arquivo) => total + arquivo.tamanho_bytes, 0)
  const totalArquivosContagem = estatisticasArquivos?.total ?? totalArquivos

  function totalPorCategoria(categoriaId: number): number {
    if (estatisticasArquivos) {
      return estatisticasArquivos.por_categoria[String(categoriaId)] ?? 0
    }
    return arquivos.filter((arquivo) => arquivo.categoria_id === categoriaId).length
  }

  function totalPorPasta(pastaId: number): number {
    if (estatisticasArquivos) {
      return estatisticasArquivos.por_pasta[String(pastaId)] ?? 0
    }
    return arquivos.filter((arquivo) => arquivo.pasta_id === pastaId).length
  }

  /** Alterna a aba e limpa filtros para evitar combinações inválidas. */
  function mudarAba(novaAba: 'arquivos' | 'links') {
    setAba(novaAba)
    setFiltroCategoria(null)
    setFiltroPasta(null)
    setFiltroCategoriaLink(null)
    setBuscaInput('')
    setBusca('')
  }

  /** Aplica a busca digitada na barra local. */
  function submeterBusca(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    setBusca(buscaInput.trim())
  }

  /** Atualiza a listagem após uma mutação. */
  function recarregar() {
    setVersao((valor) => valor + 1)
  }

  /** Verifica se o usuário pode excluir um registro. */
  function podeExcluir(donoId: number): boolean {
    return ehAdmin || donoId === usuario.id
  }

  /** Abre o modal de upload com os campos limpos. */
  function abrirUpload() {
    setArquivoUpload(null)
    setTituloUpload('')
    setCategoriaUpload('')
    setPastaUpload('')
    setErroUpload(null)
    setModalUpload(true)
  }

  /** Envia o arquivo selecionado para o backend. */
  async function enviarArquivo(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    if (!arquivoUpload) {
      setErroUpload('Selecione um arquivo para enviar.')
      return
    }

    const titulo = tituloUpload.trim() || arquivoUpload.name
    setEnviando(true)
    setErroUpload(null)

    try {
      await api.arquivos.upload(
        arquivoUpload,
        titulo,
        categoriaUpload ? Number(categoriaUpload) : undefined,
        pastaUpload ? Number(pastaUpload) : undefined,
      )
      setModalUpload(false)
      recarregar()
    } catch (falha) {
      setErroUpload(mensagemDeErro(falha, 'Não foi possível enviar o arquivo.'))
    } finally {
      setEnviando(false)
    }
  }

  /** Baixa o arquivo via blob e dispara o download no navegador. */
  async function baixarArquivo(arquivo: Arquivo) {
    try {
      const blob = await api.arquivos.download(arquivo.id)
      const url = URL.createObjectURL(blob)
      const ancora = document.createElement('a')
      ancora.href = url
      ancora.download = arquivo.titulo
      document.body.appendChild(ancora)
      ancora.click()
      ancora.remove()
      URL.revokeObjectURL(url)
    } catch (falha) {
      setErro(mensagemDeErro(falha, 'Não foi possível baixar o arquivo.'))
    }
  }

  /**
   * Abre o modal de edição de metadados do arquivo.
   * Como o upload binário é caro, alteramos apenas título/categoria/pasta via
   * PATCH; o arquivo em si permanece no servidor.
   *
   * @param arquivo Arquivo selecionado na tabela.
   */
  function abrirEdicaoArquivo(arquivo: Arquivo) {
    setEditandoArquivo(arquivo)
    setTituloArquivoEdicao(arquivo.titulo)
    setCategoriaArquivoEdicao(arquivo.categoria_id ? String(arquivo.categoria_id) : '')
    setPastaArquivoEdicao(arquivo.pasta_id ? String(arquivo.pasta_id) : '')
    setErroEdicaoArquivo(null)
  }

  /** Persiste a edição de metadados usando `PATCH /arquivos/{id}`. */
  async function salvarEdicaoArquivo(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    if (!editandoArquivo) return

    const titulo = tituloArquivoEdicao.trim()
    if (!titulo) {
      setErroEdicaoArquivo('Informe o título do arquivo.')
      return
    }

    setSalvandoArquivo(true)
    setErroEdicaoArquivo(null)
    try {
      await api.arquivos.update(editandoArquivo.id, {
        titulo,
        categoria_id: categoriaArquivoEdicao ? Number(categoriaArquivoEdicao) : null,
        pasta_id: pastaArquivoEdicao ? Number(pastaArquivoEdicao) : null,
      })
      setEditandoArquivo(null)
      recarregar()
    } catch (falha) {
      setErroEdicaoArquivo(mensagemDeErro(falha, 'Não foi possível atualizar o arquivo.'))
    } finally {
      setSalvandoArquivo(false)
    }
  }

  /** Exclui um arquivo após confirmação. */
  async function excluirArquivo(arquivo: Arquivo) {
    if (!window.confirm(`Excluir o arquivo "${arquivo.titulo}"?`)) return
    try {
      await api.arquivos.remove(arquivo.id)
      recarregar()
    } catch (falha) {
      setErro(mensagemDeErro(falha, 'Não foi possível excluir o arquivo.'))
    }
  }

  /**
   * Abre o modal de link. Com argumento, prepara edição; sem argumento, criação.
   *
   * @param link Link existente, quando o usuário clicou em "Editar".
   */
  function abrirLink(link?: Link) {
    setEditandoLink(link ?? null)
    setTituloLink(link?.titulo ?? '')
    setUrlLink(link?.url ?? '')
    setDescricaoLink(link?.descricao ?? '')
    setCategoriaLink(link?.categoria ?? '')
    setErroLink(null)
    setModalLink(true)
  }

  /** Cria ou atualiza um link útil, conforme `editandoLink`. */
  async function criarLink(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    const titulo = tituloLink.trim()
    const url = normalizarUrl(urlLink)

    if (!titulo || !url) {
      setErroLink('Informe o título e a URL do link.')
      return
    }

    setSalvandoLink(true)
    setErroLink(null)

    const dados = {
      titulo,
      url,
      descricao: descricaoLink.trim() || null,
      categoria: categoriaLink.trim() || null,
    }

    try {
      if (editandoLink) {
        await api.links.update(editandoLink.id, dados)
      } else {
        await api.links.create(dados)
      }
      setModalLink(false)
      recarregar()
    } catch (falha) {
      setErroLink(
        mensagemDeErro(
          falha,
          editandoLink ? 'Não foi possível atualizar o link.' : 'Não foi possível criar o link.',
        ),
      )
    } finally {
      setSalvandoLink(false)
    }
  }

  /** Exclui um link após confirmação. */
  async function excluirLink(link: Link) {
    if (!window.confirm(`Excluir o link "${link.titulo}"?`)) return
    try {
      await api.links.remove(link.id)
      recarregar()
    } catch (falha) {
      setErro(mensagemDeErro(falha, 'Não foi possível excluir o link.'))
    }
  }

  /**
   * Abre o modal de categoria em modo criação ou edição.
   *
   * @param categoria Categoria existente, se houver.
   */
  function abrirCategoria(categoria?: Categoria) {
    setEditandoCategoria(categoria ?? null)
    setNomeCategoria(categoria?.nome ?? '')
    setDescricaoCategoria(categoria?.descricao ?? '')
    setErroCategoria(null)
    setModalCategoria(true)
  }

  /** Cria ou atualiza uma categoria (somente administradores). */
  async function criarCategoria(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    const nome = nomeCategoria.trim()
    if (!nome) {
      setErroCategoria('Informe o nome da categoria.')
      return
    }

    const dados = { nome, descricao: descricaoCategoria.trim() || null }
    setSalvandoCategoria(true)
    setErroCategoria(null)

    try {
      if (editandoCategoria) {
        const atualizada = await api.categorias.update(editandoCategoria.id, dados)
        // Substitui em vez de acrescentar para não duplicar a categoria na sidebar.
        setCategorias((itens) =>
          itens.map((item) => (item.id === atualizada.id ? atualizada : item)),
        )
      } else {
        const categoria = await api.categorias.create(dados)
        setCategorias((itens) => [...itens, categoria])
      }
      setModalCategoria(false)
    } catch (falha) {
      setErroCategoria(
        mensagemDeErro(
          falha,
          editandoCategoria
            ? 'Não foi possível atualizar a categoria.'
            : 'Não foi possível criar a categoria.',
        ),
      )
    } finally {
      setSalvandoCategoria(false)
    }
  }

  /** Remove uma categoria administrativa após confirmação. */
  async function excluirCategoria(categoria: Categoria) {
    if (!ehAdmin) return
    if (!window.confirm(`Excluir a categoria "${categoria.nome}"?`)) return

    try {
      await api.categorias.remove(categoria.id)
      setCategorias((itens) => itens.filter((item) => item.id !== categoria.id))
      if (filtroCategoria === categoria.id) setFiltroCategoria(null)
      recarregar()
    } catch (falha) {
      setErro(mensagemDeErro(falha, 'Não foi possível excluir a categoria.'))
    }
  }

  /**
   * Abre o modal de pasta em modo criação ou edição.
   *
   * @param pasta Pasta existente, se houver.
   */
  function abrirPasta(pasta?: Pasta) {
    setEditandoPasta(pasta ?? null)
    setNomePasta(pasta?.nome ?? '')
    setDescricaoPasta(pasta?.descricao ?? '')
    setErroPasta(null)
    setModalPasta(true)
  }

  /** Cria ou atualiza uma pasta (somente administradores). */
  async function criarPasta(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    const nome = nomePasta.trim()
    if (!nome) {
      setErroPasta('Informe o nome da pasta.')
      return
    }

    const dados = { nome, descricao: descricaoPasta.trim() || null }
    setSalvandoPasta(true)
    setErroPasta(null)

    try {
      if (editandoPasta) {
        const atualizada = await api.pastas.update(editandoPasta.id, dados)
        setPastas((itens) =>
          itens.map((item) => (item.id === atualizada.id ? atualizada : item)),
        )
      } else {
        const pasta = await api.pastas.create(dados)
        setPastas((itens) => [...itens, pasta])
      }
      setModalPasta(false)
    } catch (falha) {
      setErroPasta(
        mensagemDeErro(
          falha,
          editandoPasta
            ? 'Não foi possível atualizar a pasta.'
            : 'Não foi possível criar a pasta.',
        ),
      )
    } finally {
      setSalvandoPasta(false)
    }
  }

  /** Remove uma pasta administrativa após confirmação. */
  async function excluirPasta(pasta: Pasta) {
    if (!ehAdmin) return
    if (!window.confirm(`Excluir a pasta "${pasta.nome}"?`)) return

    try {
      await api.pastas.remove(pasta.id)
      setPastas((itens) => itens.filter((item) => item.id !== pasta.id))
      if (filtroPasta === pasta.id) setFiltroPasta(null)
      recarregar()
    } catch (falha) {
      setErro(mensagemDeErro(falha, 'Não foi possível excluir a pasta.'))
    }
  }

  return (
    <div className="page librarium">
      <div className="librarium-top">
        <div className="tabs">
          <button
            className={`tab${aba === 'arquivos' ? ' active' : ''}`}
            onClick={() => mudarAba('arquivos')}
          >
            Arquivos
          </button>
          <button
            className={`tab${aba === 'links' ? ' active' : ''}`}
            onClick={() => mudarAba('links')}
          >
            Links úteis
          </button>
        </div>

        <div className="librarium-top-actions">
          <form className="search-bar sm" onSubmit={submeterBusca}>
            <IconFile size={15} />
            <input
              type="search"
              placeholder={aba === 'arquivos' ? 'Buscar arquivos' : 'Buscar links'}
              value={buscaInput}
              onChange={(evento) => setBuscaInput(evento.target.value)}
              aria-label="Buscar na biblioteca"
            />
          </form>

          {aba === 'arquivos' ? (
            <button className="btn-primary" onClick={abrirUpload}>
              <IconUpload size={16} /> Enviar arquivo
            </button>
          ) : (
            <button className="btn-primary" onClick={() => abrirLink()}>
              <IconPlus size={16} /> Novo link
            </button>
          )}
        </div>
      </div>

      <div className="librarium-grid">
        <aside className="panel librarium-cats">
          {aba === 'arquivos' ? (
            <>
              <div className="librarium-cat-block">
                <h4>
                  CATEGORIAS
                  {ehAdmin && (
                    <button
                      className="cat-add"
                      onClick={() => abrirCategoria()}
                      title="Nova categoria"
                    >
                      <IconPlus size={14} />
                    </button>
                  )}
                </h4>
                <ul>
                  <li
                    className={`cat-row${filtroCategoria === null ? ' active' : ''}`}
                    onClick={() => setFiltroCategoria(null)}
                  >
                    <span>
                      <IconFile size={17} /> Todos os arquivos
                    </span>
                    {mostrarContagens && <b>{totalArquivosContagem}</b>}
                  </li>
                  {categorias.map((categoria) => {
                    const total = totalPorCategoria(categoria.id)
                    return (
                      <li
                        key={categoria.id}
                        className={`cat-row${filtroCategoria === categoria.id ? ' active' : ''}`}
                        onClick={() =>
                          setFiltroCategoria((atual) =>
                            atual === categoria.id ? null : categoria.id,
                          )
                        }
                      >
                        <span>
                          <IconTag size={17} /> {categoria.nome}
                        </span>
                        {mostrarContagens && total > 0 && <b>{total}</b>}
                        {ehAdmin && (
                          <span className="cat-actions">
                            <button
                              className="icon-btn xs"
                              title="Editar categoria"
                              aria-label={`Editar categoria ${categoria.nome}`}
                              onClick={(evento) => {
                                evento.stopPropagation()
                                abrirCategoria(categoria)
                              }}
                            >
                              <IconEdit size={13} />
                            </button>
                            <button
                              className="icon-btn xs danger"
                              title="Excluir categoria"
                              aria-label={`Excluir categoria ${categoria.nome}`}
                              onClick={(evento) => {
                                evento.stopPropagation()
                                void excluirCategoria(categoria)
                              }}
                            >
                              <IconTrash size={13} />
                            </button>
                          </span>
                        )}
                      </li>
                    )
                  })}
                </ul>
              </div>

              <div className="librarium-cat-block">
                <h4>
                  PASTAS
                  {ehAdmin && (
                    <button
                      className="cat-add"
                      onClick={() => abrirPasta()}
                      title="Nova pasta"
                    >
                      <IconPlus size={14} />
                    </button>
                  )}
                </h4>
                <ul>
                  <li
                    className={`cat-row${filtroPasta === null ? ' active' : ''}`}
                    onClick={() => setFiltroPasta(null)}
                  >
                    <span>
                      <IconFolder size={17} /> Todas as pastas
                    </span>
                  </li>
                  {pastas.map((pasta) => {
                    const total = totalPorPasta(pasta.id)
                    return (
                      <li
                        key={pasta.id}
                        className={`cat-row${filtroPasta === pasta.id ? ' active' : ''}`}
                        onClick={() =>
                          setFiltroPasta((atual) =>
                            atual === pasta.id ? null : pasta.id,
                          )
                        }
                      >
                        <span>
                          <IconFolder size={17} /> {pasta.nome}
                        </span>
                        {mostrarContagens && total > 0 && <b>{total}</b>}
                        {ehAdmin && (
                          <span className="cat-actions">
                            <button
                              className="icon-btn xs"
                              title="Editar pasta"
                              aria-label={`Editar pasta ${pasta.nome}`}
                              onClick={(evento) => {
                                evento.stopPropagation()
                                abrirPasta(pasta)
                              }}
                            >
                              <IconEdit size={13} />
                            </button>
                            <button
                              className="icon-btn xs danger"
                              title="Excluir pasta"
                              aria-label={`Excluir pasta ${pasta.nome}`}
                              onClick={(evento) => {
                                evento.stopPropagation()
                                void excluirPasta(pasta)
                              }}
                            >
                              <IconTrash size={13} />
                            </button>
                          </span>
                        )}
                      </li>
                    )
                  })}
                </ul>
              </div>

              <div className="storage-card">
                <div className="storage-head">
                  <span>Biblioteca</span>
                  <strong>{formatarTamanho(tamanhoTotal)}</strong>
                </div>
                <div className="storage-bar">
                  <i style={{ width: `${Math.min(100, (tamanhoTotal / (1024 ** 3)) * 100)}%` }} />
                </div>
                <div className="storage-caption">
                  <span>{totalArquivosContagem} arquivo(s)</span>
                  <span>{categorias.length} categoria(s)</span>
                </div>
              </div>
            </>
          ) : (
            <div className="librarium-cat-block">
              <h4>CATEGORIAS DE LINKS</h4>
              <ul>
                <li
                  className={`cat-row${filtroCategoriaLink === null ? ' active' : ''}`}
                  onClick={() => setFiltroCategoriaLink(null)}
                >
                  <span>
                    <IconLink size={17} /> Todos os links
                  </span>
                  <b>{links.length}</b>
                </li>
                {categoriasLink.map((categoria) => (
                  <li
                    key={categoria.nome}
                    className={`cat-row${
                      filtroCategoriaLink === categoria.nome ? ' active' : ''
                    }`}
                    onClick={() =>
                      setFiltroCategoriaLink((atual) =>
                        atual === categoria.nome ? null : categoria.nome,
                      )
                    }
                  >
                    <span>
                      <IconTag size={17} /> {categoria.nome}
                    </span>
                    <b>{categoria.total}</b>
                  </li>
                ))}
              </ul>

              <div className="storage-card">
                <div className="storage-head">
                  <span>Links salvos</span>
                  <strong>{links.length}</strong>
                </div>
                <div className="storage-caption">
                  <span>{categoriasLink.length} categoria(s)</span>
                  <span>Fonte: equipe Focus</span>
                </div>
              </div>
            </div>
          )}
        </aside>

        <section className="panel file-panel">
          {aba === 'arquivos' ? (
            <>
              <div className="file-toolbar">
                <div className="file-table-title">
                  <h3>ARQUIVOS</h3>
                  <span>
                    {carregando ? 'Carregando...' : `${totalArquivos} item(ns)`}
                  </span>
                </div>
                <div className="file-actions">
                  <button className="btn-ghost" onClick={recarregar}>
                    <IconChevronRight size={16} /> Atualizar
                  </button>
                </div>
              </div>

              {erro && <div className="form-error">{erro}</div>}

              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Nome</th>
                      <th>Enviado por</th>
                      <th>Data</th>
                      <th>Tamanho</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {!carregando &&
                      arquivos.map((arquivo) => {
                        const tipo = extensaoDoArquivo(arquivo)
                        return (
                          <tr key={arquivo.id}>
                            <td>
                              <div className="file-cell">
                                <span className={`file-badge ${classeDoTipo(tipo)}`}>
                                  {tipo.toUpperCase()}
                                </span>
                                <span className="file-name">{arquivo.titulo}</span>
                              </div>
                            </td>
                            <td>
                              <span className="uploader-cell">
                                <IconUsers size={14} />{' '}
                                {arquivo.usuario_id === usuario.id
                                  ? 'Você'
                                  : `Usuário #${arquivo.usuario_id}`}
                              </span>
                            </td>
                            <td>
                              <span className="date-cell">
                                <IconCalendar size={14} /> {formatarData(arquivo.data_upload)}
                              </span>
                            </td>
                            <td className="muted">{formatarTamanho(arquivo.tamanho_bytes)}</td>
                            <td>
                              <div className="row-actions">
                                <button
                                  className="icon-btn sm"
                                  title="Baixar"
                                  onClick={() => baixarArquivo(arquivo)}
                                >
                                  <IconDownload size={15} />
                                </button>
                                {podeExcluir(arquivo.usuario_id) && (
                                  <button
                                    className="icon-btn sm"
                                    title="Editar metadados"
                                    onClick={() => abrirEdicaoArquivo(arquivo)}
                                  >
                                    <IconEdit size={15} />
                                  </button>
                                )}
                                {podeExcluir(arquivo.usuario_id) && (
                                  <button
                                    className="icon-btn sm danger"
                                    title="Excluir"
                                    onClick={() => excluirArquivo(arquivo)}
                                  >
                                    <IconTrash size={15} />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        )
                      })}
                  </tbody>
                </table>

                {!carregando && arquivos.length === 0 && (
                  <div className="empty-inline">
                    Nenhum arquivo encontrado. Envie o primeiro arquivo da biblioteca.
                  </div>
                )}
              </div>

              <div className="file-foot">
                <span>
                  <IconChevronRight size={14} /> Mostrando {arquivos.length} de{' '}
                  {totalArquivos} arquivo(s)
                </span>
                <span className="muted">Fonte: Biblioteca Focus Solutions</span>
              </div>
            </>
          ) : (
            <>
              <div className="file-toolbar">
                <div className="file-table-title">
                  <h3>LINKS ÚTEIS</h3>
                  <span>{carregando ? 'Carregando...' : `${linksVisiveis.length} item(ns)`}</span>
                </div>
                <div className="file-actions">
                  <button className="btn-ghost" onClick={recarregar}>
                    <IconChevronRight size={16} /> Atualizar
                  </button>
                </div>
              </div>

              {erro && <div className="form-error">{erro}</div>}

              <div className="link-list">
                {!carregando &&
                  linksVisiveis.map((link) => (
                    <article className="link-card" key={link.id}>
                      <span className="link-card-icon">
                        <IconLink size={18} />
                      </span>
                      <div className="link-card-body">
                        <a href={link.url} target="_blank" rel="noreferrer">
                          {link.titulo}
                        </a>
                        <span>{link.descricao || link.url}</span>
                        <em>
                          {link.categoria || 'Sem categoria'} · {formatarData(link.data_criacao)}
                        </em>
                      </div>
                      {podeExcluir(link.usuario_id) && (
                        <div className="row-actions">
                          <button
                            className="icon-btn sm"
                            title="Editar link"
                            onClick={() => abrirLink(link)}
                          >
                            <IconEdit size={15} />
                          </button>
                          <button
                            className="icon-btn sm danger"
                            title="Excluir link"
                            onClick={() => excluirLink(link)}
                          >
                            <IconTrash size={15} />
                          </button>
                        </div>
                      )}
                    </article>
                  ))}

                {!carregando && linksVisiveis.length === 0 && (
                  <div className="empty-inline">
                    Nenhum link encontrado. Cadastre um link útil para a equipe.
                  </div>
                )}
              </div>

              <div className="file-foot">
                <span>
                  <IconChevronRight size={14} /> {linksVisiveis.length} link(s) exibido(s)
                </span>
                <span className="muted">Fonte: Biblioteca Focus Solutions</span>
              </div>
            </>
          )}
        </section>
      </div>

      {modalUpload && (
        <Modal titulo="Enviar arquivo" onClose={() => setModalUpload(false)}>
          <form className="form-grid" onSubmit={enviarArquivo}>
            <label className="field">
              <span>Título</span>
              <input
                type="text"
                value={tituloUpload}
                onChange={(evento) => setTituloUpload(evento.target.value)}
                placeholder="Nome exibido na biblioteca"
              />
            </label>

            <label className="field">
              <span>Arquivo</span>
              <input
                type="file"
                onChange={(evento) => setArquivoUpload(evento.target.files?.[0] ?? null)}
              />
            </label>

            <div className="form-row">
              <label className="field">
                <span>Categoria</span>
                <select
                  value={categoriaUpload}
                  onChange={(evento) => setCategoriaUpload(evento.target.value)}
                >
                  <option value="">Sem categoria</option>
                  {categorias.map((categoria) => (
                    <option key={categoria.id} value={categoria.id}>
                      {categoria.nome}
                    </option>
                  ))}
                </select>
              </label>

              <label className="field">
                <span>Pasta</span>
                <select
                  value={pastaUpload}
                  onChange={(evento) => setPastaUpload(evento.target.value)}
                >
                  <option value="">Sem pasta</option>
                  {pastas.map((pasta) => (
                    <option key={pasta.id} value={pasta.id}>
                      {pasta.nome}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {erroUpload && <div className="form-error">{erroUpload}</div>}

            <div className="form-actions">
              <button
                type="button"
                className="btn-ghost"
                onClick={() => setModalUpload(false)}
              >
                Cancelar
              </button>
              <button type="submit" className="btn-primary" disabled={enviando}>
                {enviando ? 'Enviando...' : 'Enviar'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {editandoArquivo && (
        <Modal
          titulo="Editar metadados do arquivo"
          onClose={() => setEditandoArquivo(null)}
        >
          <form className="form-grid" onSubmit={salvarEdicaoArquivo}>
            <label className="field">
              <span>Título</span>
              <input
                value={tituloArquivoEdicao}
                onChange={(evento) => setTituloArquivoEdicao(evento.target.value)}
              />
            </label>
            <div className="form-row">
              <label className="field">
                <span>Categoria</span>
                <select
                  value={categoriaArquivoEdicao}
                  onChange={(evento) => setCategoriaArquivoEdicao(evento.target.value)}
                >
                  <option value="">Sem categoria</option>
                  {categorias.map((categoria) => (
                    <option key={categoria.id} value={categoria.id}>
                      {categoria.nome}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Pasta</span>
                <select
                  value={pastaArquivoEdicao}
                  onChange={(evento) => setPastaArquivoEdicao(evento.target.value)}
                >
                  <option value="">Sem pasta</option>
                  {pastas.map((pasta) => (
                    <option key={pasta.id} value={pasta.id}>
                      {pasta.nome}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {erroEdicaoArquivo && <div className="form-error">{erroEdicaoArquivo}</div>}
            <div className="form-actions">
              <button
                type="button"
                className="btn-ghost"
                onClick={() => setEditandoArquivo(null)}
              >
                Cancelar
              </button>
              <button type="submit" className="btn-primary" disabled={salvandoArquivo}>
                {salvandoArquivo ? 'Salvando...' : 'Salvar alterações'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {modalLink && (
        <Modal
          titulo={editandoLink ? 'Editar link útil' : 'Novo link útil'}
          onClose={() => setModalLink(false)}
        >
          <form className="form-grid" onSubmit={criarLink}>
            <label className="field">
              <span>Título</span>
              <input
                type="text"
                value={tituloLink}
                onChange={(evento) => setTituloLink(evento.target.value)}
                placeholder="Ex.: Documentação da API"
              />
            </label>

            <label className="field">
              <span>URL</span>
              <input
                type="text"
                value={urlLink}
                onChange={(evento) => setUrlLink(evento.target.value)}
                placeholder="https://..."
              />
            </label>

            <label className="field">
              <span>Descrição</span>
              <textarea
                rows={3}
                value={descricaoLink}
                onChange={(evento) => setDescricaoLink(evento.target.value)}
                placeholder="Opcional"
              />
            </label>

            <label className="field">
              <span>Categoria</span>
              <input
                type="text"
                value={categoriaLink}
                onChange={(evento) => setCategoriaLink(evento.target.value)}
                placeholder="Ex.: Desenvolvimento"
              />
            </label>

            {erroLink && <div className="form-error">{erroLink}</div>}

            <div className="form-actions">
              <button type="button" className="btn-ghost" onClick={() => setModalLink(false)}>
                Cancelar
              </button>
              <button type="submit" className="btn-primary" disabled={salvandoLink}>
                {salvandoLink
                  ? 'Salvando...'
                  : editandoLink
                    ? 'Salvar alterações'
                    : 'Salvar link'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {modalCategoria && (
        <Modal
          titulo={editandoCategoria ? 'Editar categoria' : 'Nova categoria'}
          onClose={() => setModalCategoria(false)}
        >
          <form className="form-grid" onSubmit={criarCategoria}>
            <label className="field">
              <span>Nome</span>
              <input
                type="text"
                value={nomeCategoria}
                onChange={(evento) => setNomeCategoria(evento.target.value)}
                placeholder="Ex.: Contratos"
              />
            </label>

            <label className="field">
              <span>Descrição</span>
              <textarea
                rows={3}
                value={descricaoCategoria}
                onChange={(evento) => setDescricaoCategoria(evento.target.value)}
                placeholder="Opcional"
              />
            </label>

            {erroCategoria && <div className="form-error">{erroCategoria}</div>}

            <div className="form-actions">
              <button
                type="button"
                className="btn-ghost"
                onClick={() => setModalCategoria(false)}
              >
                Cancelar
              </button>
              <button type="submit" className="btn-primary" disabled={salvandoCategoria}>
                {salvandoCategoria
                  ? 'Salvando...'
                  : editandoCategoria
                    ? 'Salvar alterações'
                    : 'Criar categoria'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {modalPasta && (
        <Modal
          titulo={editandoPasta ? 'Editar pasta' : 'Nova pasta'}
          onClose={() => setModalPasta(false)}
        >
          <form className="form-grid" onSubmit={criarPasta}>
            <label className="field">
              <span>Nome</span>
              <input
                type="text"
                value={nomePasta}
                onChange={(evento) => setNomePasta(evento.target.value)}
                placeholder="Ex.: Projetos 2026"
              />
            </label>

            <label className="field">
              <span>Descrição</span>
              <textarea
                rows={3}
                value={descricaoPasta}
                onChange={(evento) => setDescricaoPasta(evento.target.value)}
                placeholder="Opcional"
              />
            </label>

            {erroPasta && <div className="form-error">{erroPasta}</div>}

            <div className="form-actions">
              <button type="button" className="btn-ghost" onClick={() => setModalPasta(false)}>
                Cancelar
              </button>
              <button type="submit" className="btn-primary" disabled={salvandoPasta}>
                {salvandoPasta
                  ? 'Salvando...'
                  : editandoPasta
                    ? 'Salvar alterações'
                    : 'Criar pasta'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  )
}
