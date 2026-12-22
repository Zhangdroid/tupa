import { createRoot } from 'react-dom/client';
import { App } from './App';
import '@tupa/controls/styles.css';
import './drawn.css';
import './style.css';

createRoot(document.getElementById('root')!).render(<App />);

// The first picture takes the loading screen away. Without WebGL there is none, so never wait long.
setTimeout(() => document.documentElement.setAttribute('data-drawn', ''), 4000);
