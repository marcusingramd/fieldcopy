import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { keepUpdated } from './lib/update'
import '@fontsource-variable/national-park'
import '@fontsource/ibm-plex-mono/500.css'
import './index.css'
import './ui/ui.css'

keepUpdated()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
