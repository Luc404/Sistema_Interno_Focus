/**
 * Ponto de entrada do frontend.
 *
 * Responsabilidades:
 * - importar os estilos globais (index.css) antes de montar a aplicação;
 * - localizar o elemento `#root` definido no index.html;
 * - montar o componente raiz `App` dentro do `StrictMode` do React.
 *
 * Este arquivo não contém regra de negócio: apenas inicializa o React no DOM.
 */
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

// `createRoot` cria a raiz React sobre o nó #root; o `!` garante ao TypeScript
// que o elemento existe (o index.html sempre fornece esse container).
createRoot(document.getElementById('root')!).render(
  // StrictMode ativa verificações extras em desenvolvimento (sem efeito em produção).
  <StrictMode>
    <App />
  </StrictMode>,
)
