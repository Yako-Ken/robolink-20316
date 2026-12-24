import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { PrototypeApp } from './App';

/* Isolated prototype entry — mounts only the chat-experience prototype,
   never the production App. Served by the existing Vite dev server at
   /robot-chat-prototype.html */
const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('Prototype root element missing');
}

createRoot(rootEl).render(
  <StrictMode>
    <PrototypeApp />
  </StrictMode>,
);
