import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import Landing from './Landing';
import Auth from './Auth';
import Dashboard from './Dashboard';
import './index.css';

function App() {
  const [page, setPage] = useState(location.hash.slice(1));
  const [token, setToken] = useState(localStorage.getItem('token'));

  useEffect(() => {
    const onChange = () => setPage(location.hash.slice(1));
    addEventListener('hashchange', onChange);
    return () => removeEventListener('hashchange', onChange);
  }, []);

  const signIn = (value) => {
    localStorage.setItem('token', value);
    setToken(value);
    location.hash = 'dashboard';
  };
  const signOut = (next = '') => {
    localStorage.removeItem('token');
    setToken(null);
    location.hash = next;
  };

  if (page === 'dashboard' && token) return <Dashboard token={token} signOut={signOut} />;
  if (['login', 'signup', 'dashboard'].includes(page)) {
    return <Auth key={page} mode={page === 'signup' ? 'signup' : 'login'} signIn={signIn} />;
  }
  return <Landing signedIn={Boolean(token)} />;
}

createRoot(document.getElementById('root')).render(<App />);
