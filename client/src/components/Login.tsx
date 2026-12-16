import { useState } from 'react'
import type { FormEvent, PointerEvent } from 'react'
import { api, ApiError, saveTokens } from '../api/client'
import type { Usuario } from '../api/types'
import {
  BrandMark,
  GeoBacklog,
  GeoBilling,
  GeoCalendar,
  GeoChatbots,
  GeoFiles,
  GeoNotebooks,
  IconEye,
  IconEyeOff,
} from './icons'
import ThemePicker from './ThemePicker'

interface LoginProps {
  /** Chamado após autenticar e carregar os dados do usuário. */
  onLogin: (usuario: Usuario) => void
  /** Dispara a animação de saída antes da troca para o Shell. */
  saindo?: boolean
}

const modules = [
  { icon: GeoFiles, name: 'Arquivos' },
  { icon: GeoCalendar, name: 'Agenda' },
  { icon: GeoBilling, name: 'Mensalidades' },
  { icon: GeoBacklog, name: 'Backlog' },
  { icon: GeoNotebooks, name: 'Notebooks' },
  { icon: GeoChatbots, name: 'Assistente IA' },
]

/** Traduz erros da API em mensagens claras e acionáveis para a tela de login. */
function mensagemErroLogin(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status >= 500) {
      return 'Não foi possível acessar o sistema no momento. Verifique a conexão com o banco de dados ou contate o administrador.'
    }
    return error.message
  }
  return 'Não foi possível acessar o sistema. Tente novamente.'
}

export default function Login({ onLogin, saindo = false }: LoginProps) {
  const [modoRegistro, setModoRegistro] = useState(false)
  const [nome, setNome] = useState('')
  const [email, setEmail] = useState('')
  const [senha, setSenha] = useState('')
  const [mostrarSenha, setMostrarSenha] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [carregando, setCarregando] = useState(false)

  const nomeLimpo = nome.trim()
  const emailLimpo = email.trim()

  // Explica por que o envio está bloqueado (inclusive quando o autofill
  // preenche apenas a senha deixando o e-mail vazio).
  const motivoDesabilitado: string | null = (() => {
    if (modoRegistro) {
      if (!nomeLimpo && !emailLimpo && !senha) {
        return 'Preencha nome completo, e-mail e senha para continuar.'
      }
      if (!nomeLimpo) return 'Informe seu nome completo para continuar.'
      if (!emailLimpo) return 'Informe seu e-mail para continuar.'
      if (!senha) return 'Informe sua senha para continuar.'
      return null
    }

    if (!emailLimpo && senha) return 'Informe seu e-mail para liberar o acesso.'
    if (!emailLimpo && !senha) return 'Informe seu e-mail e senha para acessar.'
    if (!emailLimpo) return 'Informe seu e-mail para acessar.'
    if (!senha) return 'Informe sua senha para acessar.'
    return null
  })()

  // O fundo do plano reage ao mouse via CSS custom properties (parallax).
  function moverPlano(evento: PointerEvent<HTMLElement>) {
    if (evento.pointerType !== 'mouse') return
    const caixa = evento.currentTarget.getBoundingClientRect()
    const x = ((evento.clientX - caixa.left) / caixa.width) * 2 - 1
    const y = ((evento.clientY - caixa.top) / caixa.height) * 2 - 1
    evento.currentTarget.style.setProperty('--mx', x.toFixed(3))
    evento.currentTarget.style.setProperty('--my', y.toFixed(3))
  }

  function sairPlano(evento: PointerEvent<HTMLElement>) {
    evento.currentTarget.style.setProperty('--mx', '0')
    evento.currentTarget.style.setProperty('--my', '0')
  }

  // Botão magnético: desloca alguns pixels na direção do ponteiro.
  function magnetizar(evento: PointerEvent<HTMLButtonElement>) {
    if (evento.pointerType !== 'mouse') return
    const caixa = evento.currentTarget.getBoundingClientRect()
    const dx = (evento.clientX - (caixa.left + caixa.width / 2)) / caixa.width
    const dy = (evento.clientY - (caixa.top + caixa.height / 2)) / caixa.height
    evento.currentTarget.style.setProperty('--dx', `${(dx * 7).toFixed(2)}px`)
    evento.currentTarget.style.setProperty('--dy', `${(dy * 4).toFixed(2)}px`)
  }

  function soltarBotao(evento: PointerEvent<HTMLButtonElement>) {
    evento.currentTarget.style.setProperty('--dx', '0px')
    evento.currentTarget.style.setProperty('--dy', '0px')
  }

  function alternarModo() {
    setModoRegistro((valor) => !valor)
    setErro(null)
    setNome('')
    setEmail('')
    setSenha('')
  }

  async function handleSubmit(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    if (motivoDesabilitado) {
      setErro(motivoDesabilitado)
      return
    }

    setErro(null)
    setCarregando(true)

    try {
      if (modoRegistro) {
        await api.auth.registrar({
          nome_completo: nomeLimpo,
          email: emailLimpo,
          senha,
          perfil: 'ADMIN',
        })
      }

      const tokens = await api.auth.login(emailLimpo, senha)
      saveTokens(tokens)

      const usuario = await api.auth.me()
      onLogin(usuario)
    } catch (error) {
      setErro(mensagemErroLogin(error))
    } finally {
      setCarregando(false)
    }
  }

  return (
    <div className={`login${saindo ? ' login-exit' : ''}`}>
      <div className="login-theme">
        <ThemePicker />
      </div>

      <aside
        className="login-brand"
        onPointerMove={moverPlano}
        onPointerLeave={sairPlano}
      >
        <div className="login-brand-top">
          <div className="logo-mark" aria-hidden="true">
            <BrandMark size={30} />
          </div>
          <div className="logo-text">
            <strong>Librarium</strong>
            <span>Focus Solutions</span>
          </div>
        </div>

        <div className="login-brand-copy">
          <h1>
            O acervo interno
            <br />
            da Focus Solutions.
          </h1>
          <p>
            Arquivos, agenda, mensalidades, backlog, documentação e assistentes
            reunidos em um só ambiente.
          </p>
        </div>

        <ul className="login-modules" aria-label="Módulos disponíveis">
          {modules.map((modulo) => {
            const Icone = modulo.icon
            return (
              <li className="login-module" key={modulo.name}>
                <Icone size={14} />
                <strong>{modulo.name}</strong>
              </li>
            )
          })}
        </ul>
      </aside>

      <main className="login-main">
        <div className="login-panel">
          <div className="login-panel-head">
            <div className="login-mobile-brand">
              <BrandMark size={24} />
              <strong>Librarium</strong>
            </div>
            <h2>{modoRegistro ? 'Primeiro acesso' : 'Entrar'}</h2>
            <p>
              {modoRegistro
                ? 'Cadastre o administrador inicial para iniciar o sistema.'
                : 'Use seu e-mail corporativo e senha para acessar.'}
            </p>
          </div>

          <form className="login-form" onSubmit={handleSubmit}>
            {modoRegistro && (
              <label className="field">
                <span>Nome completo</span>
                <input
                  type="text"
                  placeholder="Seu nome completo"
                  autoComplete="name"
                  value={nome}
                  onChange={(evento) => setNome(evento.target.value)}
                />
              </label>
            )}

            <label className="field">
              <span>E-mail</span>
              <input
                type="email"
                placeholder="voce@focus.com"
                autoComplete="username"
                value={email}
                onChange={(evento) => setEmail(evento.target.value)}
              />
            </label>

            <label className="field">
              <span>Senha</span>
              <div className="field-password">
                <input
                  type={mostrarSenha ? 'text' : 'password'}
                  placeholder="Digite sua senha"
                  autoComplete={modoRegistro ? 'new-password' : 'current-password'}
                  value={senha}
                  onChange={(evento) => setSenha(evento.target.value)}
                />
                <button
                  type="button"
                  className="field-eye"
                  aria-label={mostrarSenha ? 'Ocultar senha' : 'Mostrar senha'}
                  onClick={() => setMostrarSenha((valor) => !valor)}
                >
                  {mostrarSenha ? <IconEyeOff size={18} /> : <IconEye size={18} />}
                </button>
              </div>
            </label>

            {erro && (
              <p className="form-error" role="alert">
                {erro}
              </p>
            )}

            <div className="login-form-row">
              <span
                className="muted login-hint"
                id="login-submit-hint"
                aria-live="polite"
              >
                {motivoDesabilitado ??
                  (modoRegistro
                    ? 'Disponível apenas com o banco vazio.'
                    : 'Acesso restrito a colaboradores.')}
              </span>
              <button type="button" className="link" onClick={alternarModo}>
                {modoRegistro ? 'Já tenho conta' : 'Primeiro acesso'}
              </button>
            </div>

            <button
              type="submit"
              className="btn-primary login-submit"
              aria-describedby="login-submit-hint"
              disabled={carregando || Boolean(motivoDesabilitado)}
              onPointerMove={magnetizar}
              onPointerLeave={soltarBotao}
            >
              {carregando
                ? modoRegistro
                  ? 'Criando administrador...'
                  : 'Entrando...'
                : modoRegistro
                  ? 'Criar administrador'
                  : 'Acessar'}
            </button>
          </form>
        </div>

        <footer className="login-main-foot">
          <span>Uso interno</span>
          <span>Focus Solutions · Librarium</span>
        </footer>
      </main>
    </div>
  )
}
