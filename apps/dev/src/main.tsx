import { RouterProvider } from '@tanstack/react-router';
import { createRoot } from 'react-dom/client';
import { router } from './router';
import '@tupa/controls/styles.css';
import '@tupa/controls/site.css';
import './style.css';

createRoot(document.getElementById('root')!).render(<RouterProvider router={router} />);
