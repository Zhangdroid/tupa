import { createRoot } from 'react-dom/client';
import { Page } from './page';
import '@tupa/controls/styles.css';
import '@tupa/account/styles.css';
import './style.css';

createRoot(document.getElementById('root')!).render(<Page />);
