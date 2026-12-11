import { useEffect, useState } from 'react';
import { api } from './api';

export default function Dashboard({ token, signOut }) {
  const [user, setUser] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api('me', { token })
      .then((data) => setUser(data.user))
      .catch((err) => (err.status === 401 ? signOut('login') : setError(err.message)));
  }, [token]);

  return (
    <main className="mx-auto max-w-3xl px-6 py-10">
      <div className="flex justify-end"><button className="btn" onClick={() => signOut()}>Log out</button></div>
      {error && <p role="alert" className="mt-10 text-red-400">{error}</p>}
      {!user && !error && <p className="mt-10">Loading…</p>}
      {user && (
        <>
          <h1 className="mt-16 text-5xl font-extrabold">Welcome, <span className="text-saffron">{user.name}</span></h1>
          <p className="mt-4 text-neutral-400">You are signed in as {user.email}.</p>
        </>
      )}
    </main>
  );
}
