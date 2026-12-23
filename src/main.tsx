import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import '@fontsource-variable/dm-sans/wght.css'
import '@fontsource-variable/manrope/wght.css'
import './styles.css'
import { App } from './App'
import './mobile.css'
import { CloudPersistenceGate } from './team/CloudPersistence'
import { startCloudWorkspace } from './team/workspace'

startCloudWorkspace()
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <CloudPersistenceGate><App /></CloudPersistenceGate>
    </BrowserRouter>
  </StrictMode>,
)
