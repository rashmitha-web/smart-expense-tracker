import { useCallback, useEffect, useState } from 'react';
import { api, formatDate, money, today } from './api.js';

export default function Recurrences({ currency, dateFormat }) {
  const [categories, setCategories] = useState([]);
  const [schedules, setSchedules] = useState([]);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [type, setType] = useState('EXPENSE');
  const [categoryId, setCategoryId] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [nextCategories, nextSchedules] = await Promise.all([api('/categories'), api('/recurrences')]);
      setCategories(nextCategories);
      setSchedules(nextSchedules);
      setError('');
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const save = async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await api('/recurrences', 'POST', Object.fromEntries(new FormData(form)));
      form.reset();
      setType('EXPENSE');
      setCategoryId('');
      setMessage('Recurring schedule saved. Entries are recorded automatically when they become due.');
      await load();
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };
  const toggle = async (schedule) => {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await api(`/recurrences/${schedule.recurrence_id}`, 'PATCH', { active: !schedule.active });
      setMessage(schedule.active ? 'Schedule paused.' : 'Schedule resumed.');
      await load();
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };

  const options = (type) => categories.filter((category) => category.type === type)
    .map((category) => <option key={category.category_id} value={category.category_id}>{category.name}</option>);

  return (
    <div className="space-y-5">
      <header>
        <p className="text-sm font-semibold uppercase tracking-wide text-blue-600">Automation</p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight">Recurring transactions</h1>
        <p className="mt-1 text-sm text-slate-500">Schedules are recorded automatically the next time you use the app on or after their due date.</p>
      </header>

      {error && <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800" role="alert">{error}</p>}
      {message && <p className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800" role="status">{message}</p>}

      <form onSubmit={save} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="mb-4 font-semibold">Create a schedule</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label className="mb-1 block text-sm font-medium" htmlFor="recurrence-type">Type</label>
            <select id="recurrence-type" name="type" className="input" value={type} onChange={(event) => { setType(event.target.value); setCategoryId(''); }} required>
              <option value="EXPENSE">Expense</option><option value="INCOME">Income</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium" htmlFor="recurrence-category">Category</label>
            <select id="recurrence-category" name="category_id" className="input" value={categoryId} onChange={(event) => setCategoryId(event.target.value)} required>
              <option value="" disabled>Choose a category</option>{options(type)}
            </select>
            <p className="mt-1 text-xs text-slate-500">Choose a category matching the selected type.</p>
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium" htmlFor="recurrence-amount">Amount ({currency})</label>
            <input id="recurrence-amount" name="amount" className="input" type="number" step="0.01" min="0.01" required />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium" htmlFor="recurrence-note">Description</label>
            <input id="recurrence-note" name="note" className="input" maxLength={200} placeholder="e.g. Monthly rent" />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium" htmlFor="recurrence-frequency">Repeats</label>
            <select id="recurrence-frequency" name="frequency" className="input" defaultValue="MONTHLY">
              <option value="MONTHLY">Monthly</option><option value="WEEKLY">Weekly</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium" htmlFor="recurrence-start">First due date</label>
            <input id="recurrence-start" name="start_date" className="input" type="date" defaultValue={today()} required />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium" htmlFor="recurrence-end">End date (optional)</label>
            <input id="recurrence-end" name="end_date" className="input" type="date" />
          </div>
        </div>
        <button className="btn mt-4" disabled={busy}>{busy ? 'Saving…' : 'Save schedule'}</button>
      </form>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div><h2 className="font-semibold">Your schedules</h2><p className="text-sm text-slate-500">{schedules.filter((row) => row.active).length} active</p></div>
          {loading && <span className="text-sm text-slate-500" role="status">Refreshing…</span>}
        </div>
        {!schedules.length && !loading && <p className="p-5 text-sm text-slate-500">No recurring transactions yet.</p>}
        {schedules.map((schedule) => (
          <div key={schedule.recurrence_id} className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4 last:border-0">
            <div className="min-w-0">
              <p className="font-medium">{schedule.note || schedule.category}</p>
              <p className="text-sm text-slate-500">
                {schedule.category} · {schedule.frequency.toLowerCase()} · Next {formatDate(schedule.next_date, dateFormat)}
                {schedule.end_date ? ` · Ends ${formatDate(schedule.end_date, dateFormat)}` : ''}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <span className={`font-semibold ${schedule.type === 'INCOME' ? 'text-emerald-700' : 'text-slate-900'}`}>
                {schedule.type === 'INCOME' ? '+' : '−'}{money(schedule.amount, currency)}
              </span>
              <button className="link" onClick={() => toggle(schedule)} disabled={busy}>
                {schedule.active ? 'Pause' : 'Resume'}
              </button>
            </div>
          </div>
        ))}
      </section>
    </div>
  );
}
