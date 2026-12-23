import { createRoot, hydrateRoot } from 'react-dom/client';
import { App } from './App';
import { arrive } from './arrive';
import { countHere } from './count';
import '@tupa/controls/styles.css';
import '@tupa/controls/site.css';
import './drawn.css';
import './style.css';
import './sections/model.css';
import './door.css';

countHere();
const root = document.getElementById('root')!;
// The file holds the English page, as in pages/main.tsx.
if (root.firstElementChild) hydrateRoot(root, <App first={() => 'en'} />);
else createRoot(root).render(<App />);
requestAnimationFrame(() => document.documentElement.setAttribute('data-ready', ''));

// The first picture takes the loading screen away. Without WebGL there is none.
const { documentElement: html } = document;
const show = () => html.setAttribute('data-drawn', '');
new MutationObserver((_, watch) => {
  watch.disconnect();
  arrive();
}).observe(html, { attributeFilter: ['data-drawn'] });
setTimeout(() => html.classList.contains('t-gl') || show(), 500);
setTimeout(show, 9000);
