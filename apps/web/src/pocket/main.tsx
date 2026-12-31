import { createRoot } from 'react-dom/client'
import { Studio } from './Studio'
import { studioEnabled } from './policy'

createRoot(document.getElementById('root')!).render(
  studioEnabled ? <Studio /> : <a href="/">Return to Companion Avatar</a>
)
