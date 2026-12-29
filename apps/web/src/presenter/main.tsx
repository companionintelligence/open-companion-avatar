// This separate entry keeps the public app, Three and the room out of the
// microphone startup path. The loopback server injects the routing markers.
import { createRoot } from 'react-dom/client'
import '@fontsource/manrope/400.css'
import '@fontsource/manrope/600.css'
import '@fontsource/manrope/700.css'
import { Presenter } from './Presenter'

const root = document.getElementById('root')!
if (
  location.hostname === '127.0.0.1' &&
  document.head.querySelector('meta[name="avatar-live-presenter"][content="enabled"]')
) {
  const actor = new URLSearchParams(location.search).get('presenter') || 'john'
  createRoot(root).render(<Presenter actor={actor} />)
} else {
  root.textContent = 'Open this presenter from the private studio.'
}
