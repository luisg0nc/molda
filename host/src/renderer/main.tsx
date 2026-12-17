import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// The three faces of tokens.css, bundled with the window: latin and latin-ext, and no request to another computer.
import '@fontsource/barlow-semi-condensed/latin-600.css'
import '@fontsource/barlow-semi-condensed/latin-ext-600.css'
import '@fontsource/barlow-semi-condensed/latin-700.css'
import '@fontsource/barlow-semi-condensed/latin-ext-700.css'
import '@fontsource/barlow/latin-400.css'
import '@fontsource/barlow/latin-ext-400.css'
import '@fontsource/barlow/latin-500.css'
import '@fontsource/barlow/latin-ext-500.css'
import '@fontsource/barlow/latin-600.css'
import '@fontsource/barlow/latin-ext-600.css'
import '@fontsource/barlow/latin-700.css'
import '@fontsource/barlow/latin-ext-700.css'
import '@fontsource/ibm-plex-mono/latin-400.css'
import '@fontsource/ibm-plex-mono/latin-ext-400.css'
import '@fontsource/ibm-plex-mono/latin-500.css'
import '@fontsource/ibm-plex-mono/latin-ext-500.css'
import './styles/tokens.css'
import './styles/base.css'
import './ui/kit/kit.css'
import './styles/frame.css'
import './styles/chat.css'
import './styles/rooms.css'
import './styles/shelf.css'
import './styles/map.css'
import './styles/item.css'
import './styles/bench.css'
import './styles/brief.css'
import './styles/export.css'
import { App } from './App'
import { setHomes } from './state/home'
import { watchPresses } from './state/press'

// Before anything draws or a toolkit's module loads, so that it hears each press before whatever they listen with.
watchPresses(window)

const draw = (): void =>
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>
  )

// The home is asked for before the first drawing, so that no path is ever shown whole. Without it, paths are.
void window.molda.ready
  .homes()
  .then(setHomes, (e: unknown) => console.error(e))
  .finally(draw)
