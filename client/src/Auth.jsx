import { useState } from 'react';
import { api } from './api.js';

export default function Auth({ onLogin }) {
  const [mode, setMode] = useState(() => new URLSearchParams(window.location.search).has('reset') ? 'reset' : 'login');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);
  async function submit(e) {
    e.preventDefault();
    setError('');
    setNotice('');
    setLoading(true);
    const values = Object.fromEntries(new FormData(e.target));
    try {
      if (mode === 'forgot') {
        const result = await api('/auth/forgot-password', 'POST', values);
        setNotice(result.message);
        setMode('login');
        return;
      }
      if (mode === 'reset') {
        if (values.password !== values.confirm_password) throw new Error('Passwords do not match');
        const token = new URLSearchParams(window.location.search).get('reset');
        await api('/auth/reset-password', 'POST', { token, password: values.password });
        const url = new URL(window.location.href);
        url.searchParams.delete('reset');
        window.history.replaceState({}, '', url);
        setMode('login');
        setNotice('Password reset successfully. Log in with your new password.');
        return;
      }
      onLogin(await api(`/auth/${mode === 'register' ? 'register' : 'login'}`, 'POST', values));
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }
  const signup = mode === 'register';
  const resetting = mode === 'reset';
  const forgot = mode === 'forgot';
  return (
    <main className="app-background flex min-h-screen items-center justify-center p-4">
      <form onSubmit={submit} className="w-full max-w-sm space-y-4 rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl shadow-slate-300/50 sm:p-8">
        <div className="flex items-center gap-3">
          <div className="grid h-11 w-11 place-items-center rounded-xl bg-blue-600 text-lg font-bold text-white">S</div>
          <div><p className="text-xs font-semibold uppercase tracking-wide text-blue-600">Welcome to</p><h1 className="text-xl font-bold">Spendwise</h1></div>
        </div>
        <p className="text-sm text-slate-500">{resetting ? 'Choose a new password for your account.' : forgot ? 'Enter your account email and we’ll send a reset link if it’s registered.' : 'Track spending, see where it goes, and stay within budget.'}</p>
        {signup && <div>
          <label className="mb-1 block text-sm font-medium" htmlFor="auth-name">Name</label>
          <input id="auth-name" className="input" name="name" autoComplete="name" required />
        </div>}
        <div>
          <label className="mb-1 block text-sm font-medium" htmlFor="auth-email">Email</label>
          <input id="auth-email" className="input" name="email" type="email" autoComplete="email" required disabled={resetting} />
        </div>
        {!forgot && <div>
          <label className="mb-1 block text-sm font-medium" htmlFor="auth-password">{resetting ? 'New password' : 'Password'}</label>
          <input id="auth-password" className="input" name="password" type="password" autoComplete={signup || resetting ? 'new-password' : 'current-password'} minLength={signup || resetting ? 8 : undefined} required />
        </div>}
        {resetting && <div>
          <label className="mb-1 block text-sm font-medium" htmlFor="auth-confirm-password">Confirm new password</label>
          <input id="auth-confirm-password" className="input" name="confirm_password" type="password" autoComplete="new-password" minLength={8} required />
        </div>}
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        {notice && <p role="status" className="text-sm text-emerald-700">{notice}</p>}
        <button className="btn w-full" disabled={loading}>{loading ? 'Please wait…' : signup ? 'Create account' : resetting ? 'Reset password' : forgot ? 'Send reset link' : 'Log in'}</button>
        {!resetting && !forgot && <div className="flex flex-col items-start gap-3">
          {mode === 'login' && <button type="button" className="link" onClick={() => { setMode('forgot'); setError(''); setNotice(''); }} disabled={loading}>Forgot password?</button>}
          <button type="button" className="link" onClick={() => { setMode(signup ? 'login' : 'register'); setError(''); setNotice(''); }} disabled={loading}>
            {signup ? 'I already have an account' : 'New here? Register'}
          </button>
        </div>}
        {(resetting || forgot) && <button type="button" className="link" onClick={() => { setMode('login'); setError(''); setNotice(''); }} disabled={loading}>Back to log in</button>}
      </form>
    </main>
  );
}
