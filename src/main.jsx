import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.jsx';

// Note: no <StrictMode> wrapper on purpose — StrictMode double-invokes effects
// in development, which would open/close the microphone stream twice on mount.
createRoot(document.getElementById('root')).render(<App />);
