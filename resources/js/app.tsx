import '../css/app.css';
import { createRoot } from 'react-dom/client';

import DesktopApp from './DesktopApp';

const rootElement = document.getElementById('root');

if (!rootElement) {
    throw new Error('The application root element was not found.');
}

createRoot(rootElement).render(<DesktopApp />);
