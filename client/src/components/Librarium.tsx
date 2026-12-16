import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { api, ApiError } from '../api/client'
import type { Arquivo, ArquivoEstatisticas, Categoria, Link, Pasta, Usuario } from '../api/types'
import Modal from './Modal'
import ConfirmModal from './ConfirmModal'
import { useToast } from '../hooks/useToast'
import Skeleton from './Skeleton'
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

interface LibrariumProps {
  /** Usuário autenticado, usado para exibir ações permitidas. */
  usuario: Usuario
}

/** Converte um erro desconhecido em uma mensagem legível. */
function mensagemDeErro(erro: unknown, padrao: string): string {
  return erro instanceof ApiError ? erro.message : padrao
}

/** Extrai uma extensão curta a partir do título ou do MIME type. */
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

/** Classe de cor do badge conforme o tipo do arquivo. */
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

/** Formata bytes em uma unidade amigável. */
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

/** Formata datas ISO em formato curto brasileiro. */
function formatarData(iso: string): string {
  return new Date(iso).toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })
}

/** Valida e normaliza uma URL digitada pelo usuário. Retorna null se for inválida. */
function validarENormalizarUrl(valor: string): string | null {
  const bruto = valor.trim()
  if (!bruto || /\s/.test(bruto)) return null

  const candidata = /^https?:\/\//i.test(bruto) ? bruto : `https://${bruto}`
  let parsed: URL
  try {
    parsed = new URL(candidata)
  } catch {
    return null
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null
  }

  const host = parsed.hostname.toLowerCase()
  if (!host) return null
  if (host === 'localhost') return parsed.toString()

  const ehIpv4 = /^(\d{1,3}\.){3}\d{1,3}$/.test(host)
  if (ehIpv4) return parsed.toString()

  const partes = host.split('.')
  if (partes.length < 2 || partes.some((p) => !p) || !/^[a-z]{2,}$/i.test(partes[partes.length - 1])) {
    return null
  }

  return parsed.toString()
}

export default function Librarium({ usuario }: LibrariumProps) {
  const [aba, setAba] = useState<'arquivos' | 'links'>('arquivos')
  const { mostrar } = useToast()

  // Dados da biblioteca
  const [arquivos, setArquivos] = useState<Arquivo[]>([])
  const [estatisticasArquivos, setEstatisticasArquivos] = useState<ArquivoEstatisticas | null>(
    null,
  )
  const [totalArquivos, setTotalArquivos] = useState(0)
  const [links, setLinks] = useState<Link[]>([])
  const [totalLinks, setTotalLinks] = useState(0)
  const [categorias, setCategorias] = useState<Categoria[]>([])
  const [pastas, setPastas] = useState<Pasta[]>([])

  // Paginação (skip/limit)
  const LIMITE = 10
  const [pagina, setPagina] = useState(1)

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
  const [arrastandoArquivo, setArrastandoArquivo] = useState(false)
  const [tituloUpload, setTituloUpload] = useState('')
  const [categoriaUpload, setCategoriaUpload] = useState('')
  const [pastaUpload, setPastaUpload] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [erroUpload, setErroUpload] = useState<string | null>(null)

  // Formulário de link (criação)
  const [modalLink, setModalLink] = useState(false)
  const [tituloLink, setTituloLink] = useState('')
  const [urlLink, setUrlLink] = useState('')
  const [descricaoLink, setDescricaoLink] = useState('')
  const [categoriaLink, setCategoriaLink] = useState('')
  const [salvandoLink, setSalvandoLink] = useState(false)
  const [erroLink, setErroLink] = useState<string | null>(null)

  // Formulário de categoria (criação)
  const [modalCategoria, setModalCategoria] = useState(false)
  const [nomeCategoria, setNomeCategoria] = useState('')
  const [descricaoCategoria, setDescricaoCategoria] = useState('')
  const [salvandoCategoria, setSalvandoCategoria] = useState(false)
  const [erroCategoria, setErroCategoria] = useState<string | null>(null)

  // Formulário de categoria (edição)
  const [modalCategoriaEdicao, setModalCategoriaEdicao] = useState(false)
  const [categoriaEditando, setCategoriaEditando] = useState<Categoria | null>(null)
  const [nomeCategoriaEdicao, setNomeCategoriaEdicao] = useState('')
  const [descricaoCategoriaEdicao, setDescricaoCategoriaEdicao] = useState('')
  const [salvandoCategoriaEdicao, setSalvandoCategoriaEdicao] = useState(false)
  const [erroCategoriaEdicao, setErroCategoriaEdicao] = useState<string | null>(null)

  // Formulário de pasta (criação)
  const [modalPasta, setModalPasta] = useState(false)
  const [nomePasta, setNomePasta] = useState('')
  const [descricaoPasta, setDescricaoPasta] = useState('')
  const [salvandoPasta, setSalvandoPasta] = useState(false)
  const [erroPasta, setErroPasta] = useState<string | null>(null)

  // Formulário de pasta (edição)
  const [modalPastaEdicao, setModalPastaEdicao] = useState(false)
  const [pastaEditando, setPastaEditando] = useState<Pasta | null>(null)
  const [nomePastaEdicao, setNomePastaEdicao] = useState('')
  const [descricaoPastaEdicao, setDescricaoPastaEdicao] = useState('')
  const [pastaPaiEdicao, setPastaPaiEdicao] = useState<number | null>(null)
  const [salvandoPastaEdicao, setSalvandoPastaEdicao] = useState(false)
  const [erroPastaEdicao, setErroPastaEdicao] = useState<string | null>(null)

  // Confirmação única de exclusão (substitui o window.confirm() nativo)
  const [confirmacao, setConfirmacao] = useState<{
    tipo: 'arquivo' | 'link' | 'categoria' | 'pasta'
    id: number
    titulo: string
  } | null>(null)

  // Formulário de link (edição)
  const [modalLinkEdicao, setModalLinkEdicao] = useState(false)
  const [linkEditando, setLinkEditando] = useState<Link | null>(null)
  const [tituloLinkEdicao, setTituloLinkEdicao] = useState('')
  const [urlLinkEdicao, setUrlLinkEdicao] = useState('')
  const [descricaoLinkEdicao, setDescricaoLinkEdicao] = useState('')
  const [categoriaLinkEdicao, setCategoriaLinkEdicao] = useState('')
  const [salvandoLinkEdicao, setSalvandoLinkEdicao] = useState(false)
  const [erroLinkEdicao, setErroLinkEdicao] = useState<string | null>(null)

  // Formulário de edição de metadados de arquivo
  const [modalArquivoEdicao, setModalArquivoEdicao] = useState(false)
  const [arquivoEditando, setArquivoEditando] = useState<Arquivo | null>(null)
  const [tituloArquivoEdicao, setTituloArquivoEdicao] = useState('')
  const [categoriaArquivoEdicao, setCategoriaArquivoEdicao] = useState<number | null>(null)
  const [pastaArquivoEdicao, setPastaArquivoEdicao] = useState<number | null>(null)
  const [salvandoArquivoEdicao, setSalvandoArquivoEdicao] = useState(false)
  const [erroArquivoEdicao, setErroArquivoEdicao] = useState<string | null>(null)

  const ehAdmin = usuario.perfil === 'ADMIN'
  const podeEditarLink = (link: Link) => ehAdmin || link.usuario_id === usuario.id
  const podeEditarArquivo = (arquivo: Arquivo) =>
    ehAdmin || arquivo.usuario_id === usuario.id
  const mostrarContagens = !busca && filtroCategoria === null && filtroPasta === null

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
        const skip = (pagina - 1) * LIMITE

        if (aba === 'arquivos') {
          const paginaArquivos = await api.arquivos.list({
            busca: busca || undefined,
            categoria_id: filtroCategoria ?? undefined,
            pasta_id: filtroPasta ?? undefined,
            skip,
            limit: LIMITE,
          })
          if (ativo) {
            setArquivos(paginaArquivos.items)
            setTotalArquivos(paginaArquivos.total)
          }
        } else {
          const paginaLinks = await api.links.list({
            busca: busca || undefined,
            skip,
            limit: LIMITE,
          })
          if (ativo) {
            setLinks(paginaLinks.items)
            setTotalLinks(paginaLinks.total)
          }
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
  }, [aba, busca, filtroCategoria, filtroPasta, pagina, LIMITE, versao])

  // Carrega estatísticas agregadas de arquivos para contagens e uso de armazenamento.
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
    setPagina(1)
  }

  /** Aplica a busca digitada na barra local. */
  function submeterBusca(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    setPagina(1)
    setBusca(buscaInput.trim())
  }

  /** Atualiza a listagem após uma mutação, voltando para a primeira página. */
  function recarregar() {
    setPagina(1)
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

  /** Abre o modal de upload já com o arquivo solto via drag-and-drop. */
  function abrirUploadComArquivo(arquivo: File) {
    setArquivoUpload(arquivo)
    setTituloUpload(arquivo.name)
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

  /** Exclui um arquivo após confirmação (modal customizado). */
  async function excluirArquivo(arquivo: Arquivo) {
    setConfirmacao({
      tipo: 'arquivo',
      id: arquivo.id,
      titulo: arquivo.titulo,
    })
  }

  /** Executa a exclusão confirmada de arquivo/link/categoria/pasta. */
  async function executarConfirmacao() {
    if (!confirmacao) return

    try {
      if (confirmacao.tipo === 'arquivo') {
        await api.arquivos.remove(confirmacao.id)
        mostrar('sucesso', 'Arquivo excluído com sucesso.')
      } else if (confirmacao.tipo === 'link') {
        await api.links.remove(confirmacao.id)
        mostrar('sucesso', 'Link excluído com sucesso.')
      } else if (confirmacao.tipo === 'categoria') {
        await api.categorias.remove(confirmacao.id)
        setCategorias((itens) => itens.filter((c) => c.id !== confirmacao.id))
        mostrar('sucesso', 'Categoria excluída com sucesso.')
      } else if (confirmacao.tipo === 'pasta') {
        await api.pastas.remove(confirmacao.id)
        setPastas((itens) => itens.filter((p) => p.id !== confirmacao.id))
        mostrar('sucesso', 'Pasta excluída com sucesso.')
      }
      setConfirmacao(null)
      recarregar()
    } catch (falha) {
      setErro(mensagemDeErro(falha, 'Não foi possível excluir o item.'))
      setConfirmacao(null)
    }
  }

  /** Cancela a confirmação de exclusão aberta. */
  function cancelarConfirmacao() {
    setConfirmacao(null)
  }

  /** Edita os metadados de um arquivo (título, categoria e pasta). */
  function abrirEdicaoArquivo(arquivo: Arquivo) {
    if (!podeEditarArquivo(arquivo)) return
    setArquivoEditando(arquivo)
    setTituloArquivoEdicao(arquivo.titulo)
    setCategoriaArquivoEdicao(arquivo.categoria_id ?? null)
    setPastaArquivoEdicao(arquivo.pasta_id ?? null)
    setErroArquivoEdicao(null)
    setModalArquivoEdicao(true)
  }

  /** Salva a edição dos metadados do arquivo. */
  async function salvarArquivoEdicao(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    if (!arquivoEditando) return

    setSalvandoArquivoEdicao(true)
    setErroArquivoEdicao(null)

    try {
      await api.arquivos.update(arquivoEditando.id, {
        titulo: tituloArquivoEdicao.trim() || undefined,
        categoria_id: categoriaArquivoEdicao,
        pasta_id: pastaArquivoEdicao,
      })
      setModalArquivoEdicao(false)
      recarregar()
      mostrar('sucesso', 'Metadados do arquivo atualizados.')
    } catch (falha) {
      setErroArquivoEdicao(
        mensagemDeErro(falha, 'Não foi possível atualizar o arquivo.'),
      )
    } finally {
      setSalvandoArquivoEdicao(false)
    }
  }

  /** Abre o modal de criação de link com os campos limpos. */
  function abrirLink() {
    setTituloLink('')
    setUrlLink('')
    setDescricaoLink('')
    setCategoriaLink('')
    setErroLink(null)
    setModalLink(true)
  }

  /** Cria um link útil. */
  async function criarLink(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    const titulo = tituloLink.trim()
    const urlBruta = urlLink.trim()

    if (!titulo || !urlBruta) {
      setErroLink('Informe o título e a URL do link.')
      return
    }

    const url = validarENormalizarUrl(urlBruta)
    if (!url) {
      setErroLink('Informe uma URL válida (ex.: https://exemplo.com).')
      return
    }

    setSalvandoLink(true)
    setErroLink(null)

    try {
      await api.links.create({
        titulo,
        url,
        descricao: descricaoLink.trim() || null,
        categoria: categoriaLink.trim() || null,
      })
      setModalLink(false)
      recarregar()
    } catch (falha) {
      setErroLink(mensagemDeErro(falha, 'Não foi possível criar o link.'))
    } finally {
      setSalvandoLink(false)
    }
  }

  /** Exclui um link após confirmação (modal customizado). */
  async function excluirLink(link: Link) {
    if (!podeEditarLink(link)) return
    setConfirmacao({
      tipo: 'link',
      id: link.id,
      titulo: link.titulo,
    })
  }

  /** Abre o modal de edição de categoria (somente administradores). */
  function abrirEdicaoCategoria(categoria: Categoria) {
    if (!ehAdmin) return
    setCategoriaEditando(categoria)
    setNomeCategoriaEdicao(categoria.nome)
    setDescricaoCategoriaEdicao(categoria.descricao ?? '')
    setErroCategoriaEdicao(null)
    setModalCategoriaEdicao(true)
  }

  /** Salva a edição de uma categoria. */
  async function salvarCategoriaEdicao(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    if (!categoriaEditando) return

    const nome = nomeCategoriaEdicao.trim()
    if (!nome) {
      setErroCategoriaEdicao('Informe o nome da categoria.')
      return
    }

    setSalvandoCategoriaEdicao(true)
    setErroCategoriaEdicao(null)

    try {
      const atualizada = await api.categorias.update(categoriaEditando.id, {
        nome,
        descricao: descricaoCategoriaEdicao.trim() || null,
      })
      setCategorias((itens) =>
        itens.map((c) => (c.id === categoriaEditando!.id ? atualizada : c)),
      )
      setModalCategoriaEdicao(false)
      mostrar('sucesso', 'Categoria atualizada com sucesso.')
    } catch (falha) {
      setErroCategoriaEdicao(
        mensagemDeErro(falha, 'Não foi possível atualizar a categoria.'),
      )
    } finally {
      setSalvandoCategoriaEdicao(false)
    }
  }

  /** Exclui uma categoria após confirmação (somente administradores). */
  function excluirCategoria(categoria: Categoria) {
    if (!ehAdmin) return
    setConfirmacao({
      tipo: 'categoria',
      id: categoria.id,
      titulo: categoria.nome,
    })
  }

  /** Abre o modal de edição de pasta (somente administradores). */
  function abrirEdicaoPasta(pasta: Pasta) {
    if (!ehAdmin) return
    setPastaEditando(pasta)
    setNomePastaEdicao(pasta.nome)
    setDescricaoPastaEdicao(pasta.descricao ?? '')
    setPastaPaiEdicao(pasta.pasta_pai_id ?? null)
    setErroPastaEdicao(null)
    setModalPastaEdicao(true)
  }

  /** Salva a edição de uma pasta. */
  async function salvarPastaEdicao(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    if (!pastaEditando) return

    const nome = nomePastaEdicao.trim()
    if (!nome) {
      setErroPastaEdicao('Informe o nome da pasta.')
      return
    }

    setSalvandoPastaEdicao(true)
    setErroPastaEdicao(null)

    try {
      const atualizada = await api.pastas.update(pastaEditando.id, {
        nome,
        descricao: descricaoPastaEdicao.trim() || null,
        pasta_pai_id: pastaPaiEdicao,
      })
      setPastas((itens) =>
        itens.map((p) => (p.id === pastaEditando!.id ? atualizada : p)),
      )
      setModalPastaEdicao(false)
      mostrar('sucesso', 'Pasta atualizada com sucesso.')
    } catch (falha) {
      setErroPastaEdicao(
        mensagemDeErro(falha, 'Não foi possível atualizar a pasta.'),
      )
    } finally {
      setSalvandoPastaEdicao(false)
    }
  }

  /** Exclui uma pasta após confirmação (somente administradores). */
  function excluirPasta(pasta: Pasta) {
    if (!ehAdmin) return
    setConfirmacao({
      tipo: 'pasta',
      id: pasta.id,
      titulo: pasta.nome,
    })
  }

  /** Abre o modal de edição de link (quem criou ou administrador). */
  function abrirEdicaoLink(link: Link) {
    if (!podeEditarLink(link)) return
    setLinkEditando(link)
    setTituloLinkEdicao(link.titulo)
    setUrlLinkEdicao(link.url)
    setDescricaoLinkEdicao(link.descricao ?? '')
    setCategoriaLinkEdicao(link.categoria ?? '')
    setErroLinkEdicao(null)
    setModalLinkEdicao(true)
  }

  /** Salva a edição de um link. */
  async function salvarLinkEdicao(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    if (!linkEditando) return

    const titulo = tituloLinkEdicao.trim()
    const urlBruta = urlLinkEdicao.trim()

    if (!titulo || !urlBruta) {
      setErroLinkEdicao('Informe o título e a URL do link.')
      return
    }

    const url = validarENormalizarUrl(urlBruta)
    if (!url) {
      setErroLinkEdicao('Informe uma URL válida (ex.: https://exemplo.com).')
      return
    }

    setSalvandoLinkEdicao(true)
    setErroLinkEdicao(null)

    try {
      const atualizado = await api.links.update(linkEditando.id, {
        titulo,
        url,
        descricao: descricaoLinkEdicao.trim() || null,
        categoria: categoriaLinkEdicao.trim() || null,
      })
      setLinks((itens) =>
        itens.map((l) => (l.id === linkEditando!.id ? atualizado : l)),
      )
      setModalLinkEdicao(false)
      mostrar('sucesso', 'Link atualizado com sucesso.')
    } catch (falha) {
      setErroLinkEdicao(
        mensagemDeErro(falha, 'Não foi possível atualizar o link.'),
      )
    } finally {
      setSalvandoLinkEdicao(false)
    }
  }

  /** Cria uma nova categoria (somente administradores). */
  async function criarCategoria(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    const nome = nomeCategoria.trim()
    if (!nome) {
      setErroCategoria('Informe o nome da categoria.')
      return
    }

    setSalvandoCategoria(true)
    setErroCategoria(null)

    try {
      const categoria = await api.categorias.create({
        nome,
        descricao: descricaoCategoria.trim() || null,
      })
      setCategorias((itens) => [...itens, categoria])
      setModalCategoria(false)
      setNomeCategoria('')
      setDescricaoCategoria('')
    } catch (falha) {
      setErroCategoria(mensagemDeErro(falha, 'Não foi possível criar a categoria.'))
    } finally {
      setSalvandoCategoria(false)
    }
  }

  /** Cria uma nova pasta (somente administradores). */
  async function criarPasta(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    const nome = nomePasta.trim()
    if (!nome) {
      setErroPasta('Informe o nome da pasta.')
      return
    }

    setSalvandoPasta(true)
    setErroPasta(null)

    try {
      const pasta = await api.pastas.create({
        nome,
        descricao: descricaoPasta.trim() || null,
      })
      setPastas((itens) => [...itens, pasta])
      setModalPasta(false)
      setNomePasta('')
      setDescricaoPasta('')
    } catch (falha) {
      setErroPasta(mensagemDeErro(falha, 'Não foi possível criar a pasta.'))
    } finally {
      setSalvandoPasta(false)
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
            <button className="btn-primary" onClick={abrirLink}>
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
                      onClick={() => {
                        setNomeCategoria('')
                        setDescricaoCategoria('')
                        setErroCategoria(null)
                        setModalCategoria(true)
                      }}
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
                          <div className="row-actions" style={{ marginLeft: 10 }}>
                            <button
                              className="icon-btn sm"
                              title="Editar categoria"
                              onClick={(evento) => {
                                evento.stopPropagation()
                                abrirEdicaoCategoria(categoria)
                              }}
                            >
                              <IconEdit size={15} />
                            </button>
                            <button
                              className="icon-btn sm danger"
                              title="Excluir categoria"
                              onClick={(evento) => {
                                evento.stopPropagation()
                                excluirCategoria(categoria)
                              }}
                            >
                              <IconTrash size={15} />
                            </button>
                          </div>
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
                      onClick={() => {
                        setNomePasta('')
                        setDescricaoPasta('')
                        setErroPasta(null)
                        setModalPasta(true)
                      }}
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
                          <div className="row-actions" style={{ marginLeft: 10 }}>
                            <button
                              className="icon-btn sm"
                              title="Editar pasta"
                              onClick={(evento) => {
                                evento.stopPropagation()
                                abrirEdicaoPasta(pasta)
                              }}
                            >
                              <IconEdit size={15} />
                            </button>
                            <button
                              className="icon-btn sm danger"
                              title="Excluir pasta"
                              onClick={(evento) => {
                                evento.stopPropagation()
                                excluirPasta(pasta)
                              }}
                            >
                              <IconTrash size={15} />
                            </button>
                          </div>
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

        <section
          className={`panel file-panel${arrastandoArquivo ? ' drag-over' : ''}`}
          onDragOver={(evento) => {
            if (aba !== 'arquivos') return
            if (!evento.dataTransfer.types.includes('Files')) return
            evento.preventDefault()
            setArrastandoArquivo(true)
          }}
          onDragLeave={(evento) => {
            if (evento.currentTarget.contains(evento.relatedTarget as Node)) return
            setArrastandoArquivo(false)
          }}
          onDrop={(evento) => {
            if (aba !== 'arquivos') return
            evento.preventDefault()
            setArrastandoArquivo(false)
            const solto = evento.dataTransfer.files?.[0]
            if (solto) abrirUploadComArquivo(solto)
          }}
        >
          {arrastandoArquivo && (
            <div className="dropzone-overlay" aria-hidden="true">
              <IconUpload size={30} />
              <strong>Solte o arquivo para enviar</strong>
              <span>Ele será anexado ao formulário de upload</span>
            </div>
          )}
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
                    {carregando ? (
                      Array.from({ length: 5 }).map((_, indice) => (
                        <tr key={`esqueleto-arquivo-${indice}`}>
                          <td>
                            <div className="file-cell">
                              <span className="file-badge file-default">ARQ</span>
                              <span className="file-name">
                                <Skeleton largura="longa" />
                              </span>
                            </div>
                          </td>
                          <td>
                            <span className="uploader-cell">
                              <Skeleton largura="curta" />
                            </span>
                          </td>
                          <td>
                            <span className="date-cell">
                              <Skeleton largura="curta" />
                            </span>
                          </td>
                          <td className="muted">
                            <Skeleton largura="curta" />
                          </td>
                          <td />
                        </tr>
                      ))
                    ) : (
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
                                {podeEditarArquivo(arquivo) && (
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
                      })
                    )}
                  </tbody>
                </table>

                {!carregando && arquivos.length === 0 && (
                  <div className="empty-inline">
                    {busca
                      ? 'Nenhum arquivo encontrado para a busca.'
                      : filtroCategoria !== null || filtroPasta !== null
                        ? 'Nenhum arquivo encontrado para os filtros selecionados.'
                        : 'Nenhum arquivo encontrado. Envie o primeiro arquivo da biblioteca.'}
                  </div>
                )}
              </div>

              <div className="file-foot">
                <div className="pagination">
                  <button
                    className="btn-ghost sm"
                    disabled={pagina === 1 || carregando}
                    onClick={() => setPagina((atual) => atual - 1)}
                  >
                    <IconChevronRight size={14} style={{ transform: 'rotate(180deg)' }} />
                    Anterior
                  </button>
                  <span>
                    {carregando
                      ? 'Carregando...'
                      : `Exibindo ${arquivos.length > 0 ? (pagina - 1) * LIMITE + 1 : 0} a ${
                          Math.min(pagina * LIMITE, totalArquivos)
                        } de ${totalArquivos} arquivo(s)`}
                  </span>
                  <button
                    className="btn-ghost sm"
                    disabled={
                      pagina * LIMITE >= totalArquivos || carregando
                    }
                    onClick={() => setPagina((atual) => atual + 1)}
                  >
                    Próximo
                    <IconChevronRight size={14} />
                  </button>
                </div>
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
                {carregando ? (
                  Array.from({ length: 5 }).map((_, indice) => (
                    <article className="link-card" key={`esqueleto-link-${indice}`}>
                      <span className="link-card-icon">
                        <Skeleton avatar />
                      </span>
                      <div className="link-card-body">
                        <Skeleton largura="longa" />
                        <Skeleton largura="media" />
                        <Skeleton largura="curta" />
                      </div>
                    </article>
                  ))
                ) : (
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
                        <button
                          className="icon-btn sm danger"
                          title="Excluir link"
                          onClick={() => excluirLink(link)}
                        >
                          <IconTrash size={15} />
                        </button>
                      )}
                      {podeEditarLink(link) && (
                        <button
                          className="icon-btn sm"
                          title="Editar link"
                          onClick={() => abrirEdicaoLink(link)}
                        >
                          <IconEdit size={15} />
                        </button>
                      )}
                    </article>
                  ))
                )}

                {!carregando && linksVisiveis.length === 0 && (
                  <div className="empty-inline">
                    Nenhum link encontrado. Cadastre um link útil para a equipe.
                  </div>
                )}
              </div>

              <div className="file-foot">
                <div className="pagination">
                  <button
                    className="btn-ghost sm"
                    disabled={pagina === 1 || carregando}
                    onClick={() => setPagina((atual) => atual - 1)}
                  >
                    <IconChevronRight size={14} style={{ transform: 'rotate(180deg)' }} />
                    Anterior
                  </button>
                  <span>
                    {carregando
                      ? 'Carregando...'
                      : `Exibindo ${linksVisiveis.length > 0 ? (pagina - 1) * LIMITE + 1 : 0} a ${
                          Math.min(pagina * LIMITE, totalLinks)
                        } de ${totalLinks} link(s)`}
                  </span>
                  <button
                    className="btn-ghost sm"
                    disabled={pagina * LIMITE >= totalLinks || carregando}
                    onClick={() => setPagina((atual) => atual + 1)}
                  >
                    Próximo
                    <IconChevronRight size={14} />
                  </button>
                </div>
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

      {modalLink && (
        <Modal titulo="Novo link útil" onClose={() => setModalLink(false)}>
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
                {salvandoLink ? 'Salvando...' : 'Salvar link'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Confirmação de exclusão (substitui o window.confirm) */}
      {confirmacao && (
        <ConfirmModal
          titulo={
            confirmacao.tipo === 'arquivo'
              ? 'Excluir arquivo'
              : confirmacao.tipo === 'link'
                ? 'Excluir link'
                : confirmacao.tipo === 'categoria'
                  ? 'Excluir categoria'
                  : 'Excluir pasta'
          }
          mensagem={`Tem certeza que deseja excluir "${
            confirmacao.titulo
          }"? Esta ação não pode ser desfeita.`}
          tipo="exclusao"
          textoConfirmar="Excluir"
          onConfirmar={executarConfirmacao}
          onCancelar={cancelarConfirmacao}
        />
      )}

      {/* Modal de edição de categoria (somente administradores) */}
      {modalCategoriaEdicao && (
        <Modal
          titulo="Editar categoria"
          onClose={() => setModalCategoriaEdicao(false)}
        >
          <form className="form-grid" onSubmit={salvarCategoriaEdicao}>
            <label className="field">
              <span>Nome</span>
              <input
                type="text"
                value={nomeCategoriaEdicao}
                onChange={(evento) => setNomeCategoriaEdicao(evento.target.value)}
                placeholder="Ex.: Contratos"
              />
            </label>

            <label className="field">
              <span>Descrição</span>
              <textarea
                rows={3}
                value={descricaoCategoriaEdicao}
                onChange={(evento) =>
                  setDescricaoCategoriaEdicao(evento.target.value)
                }
                placeholder="Opcional"
              />
            </label>

            {erroCategoriaEdicao && <div className="form-error">{erroCategoriaEdicao}</div>}

            <div className="form-actions">
              <button
                type="button"
                className="btn-ghost"
                onClick={() => setModalCategoriaEdicao(false)}
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="btn-primary"
                disabled={salvandoCategoriaEdicao}
              >
                {salvandoCategoriaEdicao ? 'Salvando...' : 'Salvar categoria'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Modal de edição de pasta (somente administradores) */}
      {modalPastaEdicao && (
        <Modal titulo="Editar pasta" onClose={() => setModalPastaEdicao(false)}>
          <form className="form-grid" onSubmit={salvarPastaEdicao}>
            <label className="field">
              <span>Nome</span>
              <input
                type="text"
                value={nomePastaEdicao}
                onChange={(evento) => setNomePastaEdicao(evento.target.value)}
                placeholder="Ex.: Projetos 2026"
              />
            </label>

            <label className="field">
              <span>Descrição</span>
              <textarea
                rows={3}
                value={descricaoPastaEdicao}
                onChange={(evento) =>
                  setDescricaoPastaEdicao(evento.target.value)
                }
                placeholder="Opcional"
              />
            </label>

            <label className="field">
              <span>Pasta pai</span>
              <select
                value={pastaPaiEdicao ?? ''}
                onChange={(evento) =>
                  setPastaPaiEdicao(
                    evento.target.value === ''
                      ? null
                      : Number(evento.target.value),
                  )
                }
              >
                <option value="">Sem pasta pai (raiz)</option>
                {pastas
                  .filter((pasta) => pastaEditando?.id !== pasta.id)
                  .map((pasta) => (
                    <option key={pasta.id} value={pasta.id}>
                      {pasta.nome}
                    </option>
                  ))}
              </select>
            </label>

            {erroPastaEdicao && <div className="form-error">{erroPastaEdicao}</div>}

            <div className="form-actions">
              <button
                type="button"
                className="btn-ghost"
                onClick={() => setModalPastaEdicao(false)}
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="btn-primary"
                disabled={salvandoPastaEdicao}
              >
                {salvandoPastaEdicao ? 'Salvando...' : 'Salvar pasta'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Modal de edição de link (quem criou ou administrador) */}
      {modalLinkEdicao && (
        <Modal titulo="Editar link" onClose={() => setModalLinkEdicao(false)}>
          <form className="form-grid" onSubmit={salvarLinkEdicao}>
            <label className="field">
              <span>Título</span>
              <input
                type="text"
                value={tituloLinkEdicao}
                onChange={(evento) => setTituloLinkEdicao(evento.target.value)}
                placeholder="Ex.: Documentação da API"
              />
            </label>

            <label className="field">
              <span>URL</span>
              <input
                type="text"
                value={urlLinkEdicao}
                onChange={(evento) => setUrlLinkEdicao(evento.target.value)}
                placeholder="https://..."
              />
            </label>

            <label className="field">
              <span>Descrição</span>
              <textarea
                rows={3}
                value={descricaoLinkEdicao}
                onChange={(evento) => setDescricaoLinkEdicao(evento.target.value)}
                placeholder="Opcional"
              />
            </label>

            <label className="field">
              <span>Categoria</span>
              <input
                type="text"
                value={categoriaLinkEdicao}
                onChange={(evento) => setCategoriaLinkEdicao(evento.target.value)}
                placeholder="Ex.: Desenvolvimento"
              />
            </label>

            {erroLinkEdicao && <div className="form-error">{erroLinkEdicao}</div>}

            <div className="form-actions">
              <button
                type="button"
                className="btn-ghost"
                onClick={() => setModalLinkEdicao(false)}
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="btn-primary"
                disabled={salvandoLinkEdicao}
              >
                {salvandoLinkEdicao ? 'Salvando...' : 'Salvar link'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Modal de edição de metadados do arquivo */}
      {modalArquivoEdicao && (
        <Modal
          titulo="Editar metadados do arquivo"
          onClose={() => setModalArquivoEdicao(false)}
        >
          <form className="form-grid" onSubmit={salvarArquivoEdicao}>
            <label className="field">
              <span>Título</span>
              <input
                type="text"
                value={tituloArquivoEdicao}
                onChange={(evento) => setTituloArquivoEdicao(evento.target.value)}
                placeholder="Nome exibido na biblioteca"
              />
            </label>

            <div className="form-row">
              <label className="field">
                <span>Categoria</span>
                <select
                  value={categoriaArquivoEdicao ?? ''}
                  onChange={(evento) =>
                    setCategoriaArquivoEdicao(
                      evento.target.value === ''
                        ? null
                        : Number(evento.target.value),
                    )
                  }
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
                  value={pastaArquivoEdicao ?? ''}
                  onChange={(evento) =>
                    setPastaArquivoEdicao(
                      evento.target.value === ''
                        ? null
                        : Number(evento.target.value),
                    )
                  }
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

            {erroArquivoEdicao && (
              <div className="form-error">{erroArquivoEdicao}</div>
            )}

            <div className="form-actions">
              <button
                type="button"
                className="btn-ghost"
                onClick={() => setModalArquivoEdicao(false)}
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="btn-primary"
                disabled={salvandoArquivoEdicao}
              >
                {salvandoArquivoEdicao ? 'Salvando...' : 'Salvar'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {modalCategoria && (
        <Modal titulo="Nova categoria" onClose={() => setModalCategoria(false)}>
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
                {salvandoCategoria ? 'Salvando...' : 'Criar categoria'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {modalPasta && (
        <Modal titulo="Nova pasta" onClose={() => setModalPasta(false)}>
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
                {salvandoPasta ? 'Salvando...' : 'Criar pasta'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  )
}
