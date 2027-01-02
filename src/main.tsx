import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import {App} from './App';
import {installClientBugReporter} from './lib/bugReporter';
import './index.css';

installClientBugReporter();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
