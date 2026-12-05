import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import '@fontsource-variable/dm-sans/wght.css'
import '@fontsource-variable/manrope/wght.css'
import './styles.css'
import { App } from './App'
import { TeamWorkspaceGate } from './team/TeamWorkspace'
import { startTeamWorkspace } from './team/workspace'

startTeamWorkspace()
createRoot(document.getElementById('root')!).render(<StrictMode><BrowserRouter><TeamWorkspaceGate><App /></TeamWorkspaceGate></BrowserRouter></StrictMode>)
