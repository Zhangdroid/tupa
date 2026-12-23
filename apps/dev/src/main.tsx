import { createRoot } from 'react-dom/client';
import { App } from './App';
import '@tupa/controls/styles.css';
import './style.css';

createRoot(document.getElementById('root')!).render(<App />);
