import { createRoot } from 'react-dom/client';
import { App } from './App';
import '@tupa/controls/styles.css';
import './drawn.css';
import './style.css';

createRoot(document.getElementById('root')!).render(<App />);

// The first picture takes the loading screen away. Without WebGL there is none.
const { classList } = document.documentElement;
const show = () => document.documentElement.setAttribute('data-drawn', '');
setTimeout(() => classList.contains('t-gl') || show(), 500);
setTimeout(show, 9000);
