import { useEffect, useState } from 'react';
import { api, download, today } from './api.js';

const currencies = ['INR', 'USD', 'EUR', 'GBP', 'CAD', 'AUD'];
const initialSettings = (user) => ({ name: user.name, email: user.email, currency: 'INR', date_format: 'DMY' });

export default function Settings({ user, onProfileUpdate, onPreferencesUpdate }) {
  const [settings, setSettings] = useState(() => initialSettings(user));
  const [password, setPassword] = useState({ current_password: '', new_password: '', confirm: '' });
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api('/settings').then((current) => {
      setSettings(current);
      onPreferencesUpdate(current);
    }).catch((e) => setError(e.message)).finally(() => setLoading(false));
  }, [onPreferencesUpdate]);

  const saveSettings = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const saved = await api('/settings', 'PUT', settings);
      setSettings((current) => ({ ...current, ...saved }));
      onProfileUpdate(saved.name);
      onPreferencesUpdate(saved);
      setMessage('Your profile and preferences have been saved.');
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };

  const changePassword = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    try {
      if (password.new_password !== password.confirm) throw new Error('The new passwords do not match.');
      await api('/auth/password', 'POST', password);
      setPassword({ current_password: '', new_password: '', confirm: '' });
      setMessage('Password updated.');
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };

  const restore = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > 900000) {
      setError('Choose a backup smaller than 900 KB.');
      event.target.value = '';
      return;
    }
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const backup = JSON.parse(await file.text());
      if (!window.confirm('Merge this backup into your account? Matching transactions will be skipped; existing data will not be deleted.')) return;
      const result = await api('/data/restore', 'POST', backup);
      const current = await api('/settings');
      setSettings(current);
      onPreferencesUpdate(current);
      setMessage(`Restore complete: ${result.importedTransactions} new transactions, ${result.restoredBudgets} budgets, and ${result.restoredRecurrences} recurring schedules.`);
    } catch (e) { setError(e instanceof SyntaxError ? 'The selected file is not valid JSON.' : e.message); }
    finally {
      event.target.value = '';
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <header>
        <p className="text-sm font-semibold uppercase tracking-wide text-blue-600">Account</p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight">Settings</h1>
        <p className="mt-1 text-sm text-slate-500">Manage your profile, display preferences, and personal data backups.</p>
      </header>
      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-800" role="alert">{error}</p>}
      {message && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800" role="status">{message}</p>}

      <form onSubmit={saveSettings} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="mb-4 font-semibold">Profile and preferences</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-sm font-medium" htmlFor="settings-name">Display name</label>
            <input id="settings-name" className="input" value={settings.name} onChange={(event) => setSettings({ ...settings, name: event.target.value })} maxLength={80} required />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium" htmlFor="settings-email">Email</label>
            <input id="settings-email" className="input bg-slate-50" value={settings.email} readOnly />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium" htmlFor="settings-currency">Currency</label>
            <select id="settings-currency" className="input" value={settings.currency} onChange={(event) => setSettings({ ...settings, currency: event.target.value })}>
              {currencies.map((currency) => <option key={currency} value={currency}>{currency}</option>)}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium" htmlFor="settings-date-format">Date format</label>
            <select id="settings-date-format" className="input" value={settings.date_format} onChange={(event) => setSettings({ ...settings, date_format: event.target.value })}>
              <option value="DMY">DD/MM/YYYY</option><option value="MDY">MM/DD/YYYY</option><option value="YMD">YYYY-MM-DD</option>
            </select>
          </div>
        </div>
        <button className="btn mt-4" disabled={busy || loading}>{loading ? 'Loading…' : 'Save preferences'}</button>
      </form>

      <form onSubmit={changePassword} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="mb-4 font-semibold">Change password</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="mb-1 block text-sm font-medium" htmlFor="current-password">Current password</label>
            <input id="current-password" className="input" type="password" autoComplete="current-password" value={password.current_password} onChange={(event) => setPassword({ ...password, current_password: event.target.value })} required />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium" htmlFor="new-password">New password</label>
            <input id="new-password" className="input" type="password" autoComplete="new-password" minLength={8} maxLength={72} value={password.new_password} onChange={(event) => setPassword({ ...password, new_password: event.target.value })} required />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium" htmlFor="confirm-password">Confirm new password</label>
            <input id="confirm-password" className="input" type="password" autoComplete="new-password" minLength={8} maxLength={72} value={password.confirm} onChange={(event) => setPassword({ ...password, confirm: event.target.value })} required />
          </div>
        </div>
        <button className="btn mt-4" disabled={busy}>Update password</button>
        <p className="mt-2 text-xs text-slate-500">Forgot-password email recovery is not available until an email delivery service is configured.</p>
      </form>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="font-semibold">Personal backup</h2>
        <p className="mt-1 text-sm text-slate-500">Backups contain your transactions, budgets, schedules, and display preferences, but not your password.</p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button className="btn-secondary" onClick={() => download('/data/backup', `expense-tracker-${today()}.json`)} disabled={busy}>Download backup</button>
          <div>
            <label className="mb-1 block text-sm font-medium" htmlFor="restore-backup">Restore from backup</label>
            <input id="restore-backup" className="input max-w-sm" type="file" accept=".json,application/json" onChange={restore} disabled={busy} />
          </div>
        </div>
        <p className="mt-2 text-xs text-slate-500">Restore merges data into this account. Existing records are preserved; matching transactions are skipped.</p>
      </section>
    </div>
  );
}
