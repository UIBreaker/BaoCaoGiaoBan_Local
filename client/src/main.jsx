import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import './index.css'
import { initLoremShortcuts } from './utils/loremHelper'
import { applyVisualEffectsMode, getVisualEffectsMode } from './utils/visualEffects'

// Apply saved visual effects preference (full / reduced / off) before first paint
applyVisualEffectsMode(getVisualEffectsMode())

// Enable 'lorem + Enter' dummy text generator across all forms & inputs
initLoremShortcuts()

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)

