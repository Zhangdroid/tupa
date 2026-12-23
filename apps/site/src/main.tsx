import { createRoot } from 'react-dom/client';
import { App } from './App';
import { arrive } from './arrive';
import '@tupa/controls/styles.css';
import '@tupa/controls/site.css';
import './drawn.css';
import './style.css';

createRoot(document.getElementById('root')!).render(<App />);

// The first picture takes the loading screen away. Without WebGL there is none.
const { documentElement: html } = document;
const show = () => html.setAttribute('data-drawn', '');
new MutationObserver((_, watch) => {
  watch.disconnect();
  arrive();
}).observe(html, { attributeFilter: ['data-drawn'] });
setTimeout(() => html.classList.contains('t-gl') || show(), 500);
setTimeout(show, 9000);
