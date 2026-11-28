import { useEffect, useLayoutEffect, useState } from 'react'
import './App.css'
import { api, clearTokens, getAccessToken, getRefreshToken, renovarToken } from './api/client'
import type { Usuario } from './api/types'
import Login from './components/Login'
import Shell from './components/Shell'
import { applyTheme, readStoredTheme } from './theme'

/**
 * Raiz da aplicação.
 * Controla a sessão: restaura o usuário a partir do token salvo, exibe o login
 * quando não há sessão válida e delega o restante para o Shell.
 *
 * @returns O loader de sessão, a tela de login ou o Shell autenticado.
 */
function App() {
  // Usuário autenticado; `null` significa que ninguém está logado.
  const [usuario, setUsuario] = useState<Usuario | null>(null)
  // Indica que a validação inicial da sessão ainda está em andamento.
  const [carregando, setCarregando] = useState(true)

  // Aplica o tema salvo antes da primeira pintura para evitar "flash" de cor.
  // useLayoutEffect roda de forma síncrona após o DOM ser montado, antes do navegador pintar.
  useLayoutEffect(() => {
    applyTheme(readStoredTheme())
  }, [])

  useEffect(() => {
    // Flag de controle para evitar atualizar estado após o componente desmontar.
    let ativo = true

    /**
     * Restaura a sessão consultando /auth/me quando existe token local.
     * Se o token estiver inválido/expirado, limpa os tokens salvos.
     *
     * @returns Promise resolvida ao final da tentativa de restauração.
     */
    async function restaurarSessao() {
      if (!getAccessToken()) {
        if (!getRefreshToken()) {
          setCarregando(false)
          return
        }

        const renovado = await renovarToken()
        if (!renovado) {
          if (ativo) setCarregando(false)
          return
        }

        try {
          const tokens = await api.auth.me()
          if (ativo) setUsuario(tokens)
        } catch {
          clearTokens()
        } finally {
          if (ativo) setCarregando(false)
        }
        return
      }

      try {
        const atual = await api.auth.me()
        if (ativo) setUsuario(atual)
      } catch {
        clearTokens()
      } finally {
        if (ativo) setCarregando(false)
      }
    }

    void restaurarSessao()
    return () => {
      // Marca como inativo ao desmontar para ignorar respostas atrasadas.
      ativo = false
    }
  }, [])

  // Enquanto a sessão é validada, mostra um indicador de carregamento.
  if (carregando) {
    return (
      <div className="app-loading">
        <span className="spinner" />
        Carregando sessão...
      </div>
    )
  }

  // Sem usuário autenticado, renderiza a tela de login.
  if (!usuario) {
    return <Login onLogin={setUsuario} />
  }

  return (
    <Shell
      // Dados do usuário logado repassados ao layout principal.
      usuario={usuario}
      // Permite que telas internas atualizem os dados do usuário (ex.: editar perfil).
      onUsuarioAtualizado={setUsuario}
      // Encerra a sessão local e devolve o usuário para a tela de login.
      onLogout={() => {
        clearTokens()
        setUsuario(null)
      }}
    />
  )
}

export default App
