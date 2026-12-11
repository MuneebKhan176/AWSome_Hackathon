import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import Landing from './Landing';
import Auth from './Auth';
import Dashboard from './Dashboard';
import { api } from './api';
import CustomerDashboard from './CustomerDashboard';
import './index.css';

function App() {
  const [page, setPage] = useState(location.hash.slice(1));
  const [token, setToken] = useState(localStorage.getItem('token'));
  const [accountRole, setAccountRole] = useState(null);
  const [authReady, setAuthReady] = useState(!token);

  useEffect(() => {
    const onChange = () => setPage(location.hash.slice(1));
    addEventListener('hashchange', onChange);
    return () => removeEventListener('hashchange', onChange);
  }, []);

  // Always derive the role from the signed-in account, never from editable browser state.
  useEffect(() => {
    if (!token) {
      setAccountRole(null);
      setAuthReady(true);
      return undefined;
    }
    let active = true;
    setAuthReady(false);
    api('me', { token })
      .then((session) => {
        if (active) setAccountRole(session.user?.account_role === 'CUSTOMER' ? 'CUSTOMER' : 'BUSINESS');
      })
      .catch(() => {
        if (!active) return;
        localStorage.removeItem('token');
        localStorage.removeItem('accountRole');
        setToken(null);
        setAccountRole(null);
        if (location.hash === '#dashboard') location.hash = 'login';
      })
      .finally(() => {
        if (active) setAuthReady(true);
      });
    return () => { active = false; };
  }, [token]);

  const signIn = (session) => {
    const value = session.token;
    const role = session.user?.account_role || 'BUSINESS';
    localStorage.setItem('token', value);
    localStorage.removeItem('accountRole');
    setAccountRole(role);
    setAuthReady(false);
    setToken(value);
    location.hash = 'dashboard';
  };
  const signOut = (next = '') => {
    localStorage.removeItem('token');
    localStorage.removeItem('accountRole');
    setAccountRole(null);
    setToken(null);
    location.hash = next;
  };

  if (page === 'dashboard' && token && !authReady) return <div className="flex min-h-screen items-center justify-center bg-black text-neutral-400">Verifying your account…</div>;
  if (page === 'dashboard' && token && accountRole === 'CUSTOMER') return <CustomerDashboard token={token} signOut={signOut} />;
  if (page === 'dashboard' && token) return <Dashboard token={token} signOut={signOut} />;
  if (['login', 'signup', 'dashboard'].includes(page)) {
    return <Auth key={page} mode={page === 'signup' ? 'signup' : 'login'} signIn={signIn} />;
  }
  return <Landing signedIn={Boolean(token)} />;
}

createRoot(document.getElementById('root')).render(<App />);
