import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { ImagePreview } from './components/ImagePreview'
import App from './App'
import './styles/app.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ImagePreview><App /></ImagePreview>
  </StrictMode>,
)
