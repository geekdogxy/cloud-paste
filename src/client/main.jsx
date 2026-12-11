import { createRoot } from 'react-dom/client';
import { normPath } from '../shared.js';
import Create from './Create.jsx';
import View from './View.jsx';
import Admin from './Admin.jsx';
import './index.css';

const path = normPath(location.pathname);
const Page = path === '' ? Create : path === 'admin' ? Admin : View;

createRoot(document.getElementById('root')).render(<Page path={path} />);
