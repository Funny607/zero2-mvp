import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import Zero2Dashboard from './Zero2Dashboard';
import './globals.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Zero2Dashboard />
  </StrictMode>,
);
