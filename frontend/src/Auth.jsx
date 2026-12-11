import { useState } from 'react';
import { api } from './api';

export default function Auth({ mode, signIn }) {
  const signup = mode === 'signup';
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const session = await api(mode, { body: Object.fromEntries(new FormData(e.target)) });
      signIn(session);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  const field = (label, props) => (
    <label className="block text-sm">
      {label}
      <input required {...props} className="mt-1 w-full rounded-md border border-neutral-700 bg-neutral-950 p-3 text-base focus:border-saffron focus:outline-none" />
    </label>
  );

  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center px-6">
      <a href="#" className="mb-8 text-saffron">Back to home</a>
      <h1 className="mb-6 text-4xl font-extrabold">{signup ? 'Create your account' : 'Log in'}</h1>
      <form onSubmit={submit} className="space-y-4">
        {signup && field('Name', { name: 'name', minLength: 2, maxLength: 60, autoComplete: 'name' })}
        {signup && (
          <label className="block text-sm">
            Account type
            <select name="account_role" defaultValue="CUSTOMER" className="mt-1 w-full rounded-md border border-neutral-700 bg-neutral-950 p-3 text-base focus:border-saffron focus:outline-none">
              <option value="CUSTOMER">Customer — browse stores and buy products</option>
              <option value="BUSINESS">Business — register and manage a store</option>
            </select>
          </label>
        )}
        {field('Email', { name: 'email', type: 'email', autoComplete: 'email' })}
        {field(signup ? 'Password (8+ characters, a letter and a number)' : 'Password', {
          name: 'password', type: 'password', minLength: signup ? 8 : 1, maxLength: 72,
          autoComplete: signup ? 'new-password' : 'current-password',
        })}
        {error && <p role="alert" className="text-red-400">{error}</p>}
        <button className="btn w-full" disabled={busy}>{busy ? 'Please wait…' : signup ? 'Sign up' : 'Log in'}</button>
      </form>
      <p className="mt-6 text-neutral-400">
        {signup ? 'Already registered? ' : 'New here? '}
        <a className="text-saffron underline" href={signup ? '#login' : '#signup'}>{signup ? 'Log in' : 'Sign up'}</a>
      </p>
    </main>
  );
}
