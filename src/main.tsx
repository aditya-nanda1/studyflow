import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { isTauri } from '@tauri-apps/api/core';
import './styles.css';
import './community.css';
async function startApp(){
  if(isTauri()) await import('./tauriBridge');
  createRoot(document.getElementById('root')!).render(<React.StrictMode><App/></React.StrictMode>);
}
void startApp();
