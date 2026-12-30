import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { inject } from '@vercel/analytics';
import { App } from './ui/App';
import { Failed } from './ui/Failed';
import './ui/global.css';

// Offline play after the first visit (production only; dev serves fresh files).
if (import.meta.env.PROD && 'serviceWorker' in navigator) navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Failed>
      <App />
    </Failed>
  </StrictMode>,
);

// Visitor counts, on Vercel only (other hosts have no counter). Share links carry player names and scenarios after the #,
// so only the plain address is sent.
if (location.hostname.endsWith('.vercel.app')) inject({ beforeSend: (e) => ({ ...e, url: e.url.split(/[?#]/)[0]! }) });
