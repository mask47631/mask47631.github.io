import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import App from './App';
import { setupPWA } from './lib/pwa';
import { restoreRedirect } from './lib/redirect';
import './styles/global.css';

restoreRedirect();
setupPWA();

const base = import.meta.env.BASE_URL;
const basename = base === '/' ? undefined : base.replace(/\/$/, '');

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter basename={basename}>
      <App />
    </BrowserRouter>
  </StrictMode>
);
