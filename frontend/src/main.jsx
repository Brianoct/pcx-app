import { StrictMode, Suspense, lazy } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import { OutboxProvider } from './OutboxProvider'
import { AuthProvider } from './AuthProvider'
import { ToastProvider } from './ui/ToastProvider'
import { watchInstall } from './installApp'
import { installNumberInputSelectAll } from './numberInputUX'

// Vista previa del sitio dentro del editor: solo la página, sin la app.
const Preview = lazy(() => import('./site/Preview'))
const isPreview = window.parent !== window && window.location.hash === '#/vista-previa'

if (!isPreview) {
  installNumberInputSelectAll()
  watchInstall()
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    {isPreview ? <Suspense fallback={null}><Preview /></Suspense> : (
      <OutboxProvider>
        <AuthProvider>
          <ToastProvider>
            <App />
          </ToastProvider>
        </AuthProvider>
      </OutboxProvider>
    )}
  </StrictMode>,
)
