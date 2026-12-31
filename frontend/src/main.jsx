import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './fonts/fonts.css'
import './index.css'
import { account, loadAbout } from './account.js'
import App from './App.jsx'
import Gate from './Gate.jsx'
import LinkPage from './LinkPage.jsx'
import Login from './Login.jsx'
import './hideScreen.js'

// A link from an email looks like "/#new-password=abc"
const [, kind, secret] = window.location.hash.match(/^#(new-password|check-email)=([\w-]+)$/) ?? []

function pickPage() {
  if (kind) return <LinkPage kind={kind} secret={secret} />
  if (!account) return <Login />
  if (account.has_pin || account.is_locked) return <Gate />
  loadAbout()
  return <App />
}

createRoot(document.getElementById('root')).render(<StrictMode>{pickPage()}</StrictMode>)
