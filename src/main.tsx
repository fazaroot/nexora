import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles.css';

const preventGestureZoom = (event: Event) => event.preventDefault();
document.addEventListener('gesturestart', preventGestureZoom, { passive: false });
document.addEventListener('gesturechange', preventGestureZoom, { passive: false });
window.addEventListener('resize', () => { if (window.scrollX !== 0) window.scrollTo(0, window.scrollY); });

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
