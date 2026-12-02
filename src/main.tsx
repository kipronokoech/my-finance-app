import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { installBackButton, isNativeApp } from './lib/native';
import { registerPwa } from './lib/pwa';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

registerPwa();
if (isNativeApp()) void installBackButton();
