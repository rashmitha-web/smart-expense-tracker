import { useEffect, useState } from 'react';
import { api, formatDate, money, today } from './api.js';

const tabs = ['Goals', 'Shared budgets', 'Predictions', 'Reminders', 'Subscriptions', 'Currencies', 'Accountability'];

export default function Advanced({ currency = 'INR', dateFormat = 'DMY', userRole = 'USER' }) {
  const [tab, setTab] = useState('Goals');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [goals, setGoals] = useState([]);
  const [shared, setShared] = useState([]);
  const [reminders, setReminders] = useState([]);
  const [subscriptions, setSubscriptions] = useState([]);
  const [rates, setRates] = useState([]);
  const [prediction, setPrediction] = useState(null);
  const [accountability, setAccountability] = useState(null);
  const [goalForm, setGoalForm] = useState({ name: '', target_amt: '', saved_amt: '', target_date: '' });
  const [sharedForm, setSharedForm] = useState({ name: '', month: today().slice(0, 7), limit_amt: '' });
  const [memberForm, setMemberForm] = useState({ shared_budget_id: '', member_name: '', email: '', share_percent: '' });
  const [sharedExpenseForm, setSharedExpenseForm] = useState({ shared_budget_id: '', member_email: '', amount: '', note: '', expense_date: today() });
  const [reminderForm, setReminderForm] = useState({ name: '', amount: '', due_date: today(), recurrence: 'MONTHLY' });
  const [subscriptionForm, setSubscriptionForm] = useState({ name: '', amount: '', cycle: 'MONTHLY', next_date: today() });

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const [goalRows, sharedRows, reminderRows, subscriptionRows, rateRows, predictionRow, accountRow] =
        await Promise.all([
          api('/goals'), api('/shared-budgets'), api('/reminders'), api('/subscriptions'),
          api('/currency-rates'), api('/predictions'), api('/accountability'),
        ]);
      setGoals(goalRows); setShared(sharedRows); setReminders(reminderRows);
      setSubscriptions(subscriptionRows); setRates(rateRows); setPrediction(predictionRow);
      setAccountability(accountRow);
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
  };

  useEffect(() => { load(); }, []);

  const run = async (operation, successMessage) => {
    setBusy(true); setError(''); setMessage('');
    try { await operation(); await load(); setMessage(successMessage); }
    catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };

  const saveGoal = (event) => {
    event.preventDefault();
    run(() => api('/goals', 'POST', goalForm), 'Savings goal created.');
  };
  const saveShared = (event) => {
    event.preventDefault();
    run(() => api('/shared-budgets', 'POST', sharedForm), 'Shared budget created.');
  };
  const enableNotifications = async () => {
    if (!('Notification' in window)) { setError('Browser notifications are not supported.'); return; }
    const permission = await Notification.requestPermission();
    setMessage(permission === 'granted' ? 'Browser reminders enabled.' : 'Notification permission was not granted.');
  };

  useEffect(() => {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const due = reminders.find((item) => item.active && !item.paid && item.due_date <= today());
    if (due) new Notification('Bill reminder', { body: `${due.name} is due ${formatDate(due.due_date, dateFormat)}` });
  }, [reminders, dateFormat]);

  const goalProgress = (goal) => goal.target_amt ? Math.min(100, Math.round(goal.saved_amt / goal.target_amt * 100)) : 0;
  const sharedSpent = (budget) => budget.expenses.reduce((sum, expense) => sum + Number(expense.amount), 0);

  return (
    <div className="space-y-5">
      <header>
        <p className="text-sm font-semibold uppercase tracking-wide text-blue-600">Planning tools</p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight">Goals and insights</h1>
        <p className="mt-1 text-sm text-slate-500">Plan savings, share expenses, forecast spending, and stay accountable.</p>
      </header>
      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-800" role="alert">{error}</p>}
      {message && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800" role="status">{message}</p>}
      <nav className="flex gap-2 overflow-x-auto pb-1" aria-label="Planning sections">
        {tabs.map((name) => (
          <button key={name} type="button" onClick={() => setTab(name)}
            className={`whitespace-nowrap rounded-full px-4 py-2 text-sm font-medium ${tab === name ? 'bg-blue-600 text-white' : 'border border-slate-200 bg-white text-slate-600'}`}>
            {name}
          </button>
        ))}
      </nav>

      {loading ? <p className="card text-sm text-slate-500">Loading planning data…</p> : (
        <>
          {tab === 'Goals' && (
            <div className="grid gap-4 lg:grid-cols-3">
              <form className="card lg:col-span-1" onSubmit={saveGoal}>
                <h2 className="mb-4 font-semibold">Create savings goal</h2>
                <div className="space-y-3">
                  <input className="input" placeholder="Goal name" value={goalForm.name} onChange={(e) => setGoalForm({ ...goalForm, name: e.target.value })} required />
                  <input className="input" type="number" min="0.01" step="0.01" placeholder="Target amount" value={goalForm.target_amt} onChange={(e) => setGoalForm({ ...goalForm, target_amt: e.target.value })} required />
                  <input className="input" type="number" min="0" step="0.01" placeholder="Already saved" value={goalForm.saved_amt} onChange={(e) => setGoalForm({ ...goalForm, saved_amt: e.target.value })} />
                  <input className="input" type="date" value={goalForm.target_date} onChange={(e) => setGoalForm({ ...goalForm, target_date: e.target.value })} />
                  <button className="btn w-full" disabled={busy}>Create goal</button>
                </div>
              </form>
              <div className="space-y-3 lg:col-span-2">
                {goals.length === 0 && <p className="card text-sm text-slate-500">No savings goals yet.</p>}
                {goals.map((goal) => (
                  <article key={goal.goal_id} className="card">
                    <div className="flex items-start justify-between gap-3">
                      <div><h3 className="font-semibold">{goal.name}</h3><p className="text-sm text-slate-500">{money(goal.saved_amt, currency)} of {money(goal.target_amt, currency)}{goal.target_date ? ` · Target ${formatDate(goal.target_date, dateFormat)}` : ''}</p></div>
                      <button className="link" onClick={() => run(() => api(`/goals/${goal.goal_id}`, 'DELETE'), 'Goal deleted.')}>Delete</button>
                    </div>
                    <div className="mt-3 h-2 rounded-full bg-slate-100"><div className="h-2 rounded-full bg-blue-600" style={{ width: `${goalProgress(goal)}%` }} /></div>
                  </article>
                ))}
              </div>
            </div>
          )}

          {tab === 'Shared budgets' && (
            <div className="grid gap-4 lg:grid-cols-3">
              <div className="card space-y-4 lg:col-span-1">
                <form onSubmit={saveShared}>
                  <h2 className="mb-3 font-semibold">New shared budget</h2>
                  <div className="space-y-3">
                    <input className="input" placeholder="Budget name" value={sharedForm.name} onChange={(e) => setSharedForm({ ...sharedForm, name: e.target.value })} required />
                    <input className="input" type="month" value={sharedForm.month} onChange={(e) => setSharedForm({ ...sharedForm, month: e.target.value })} required />
                    <input className="input" type="number" min="0.01" step="0.01" placeholder="Monthly limit" value={sharedForm.limit_amt} onChange={(e) => setSharedForm({ ...sharedForm, limit_amt: e.target.value })} required />
                    <button className="btn w-full" disabled={busy}>Create</button>
                  </div>
                </form>
              </div>
              <div className="space-y-3 lg:col-span-2">
                {shared.map((budget) => (
                  <article key={budget.shared_budget_id} className="card">
                    <div className="flex justify-between gap-3"><div><h3 className="font-semibold">{budget.name}</h3><p className="text-sm text-slate-500">{budget.month} · {money(sharedSpent(budget), currency)} of {money(budget.limit_amt, currency)}</p></div>
                      <button className="link" onClick={() => run(() => api(`/shared-budgets/${budget.shared_budget_id}`, 'DELETE'), 'Shared budget deleted.')}>Delete</button></div>
                    <div className="mt-3 flex flex-wrap gap-2 text-xs">{budget.members.map((member) => <span key={member.member_id} className="rounded-full bg-slate-100 px-3 py-1">{member.member_name || member.email}: {member.share_percent}%</span>)}</div>
                    <div className="mt-3 grid gap-2 sm:grid-cols-4">
                      <input className="input" placeholder="Name" value={memberForm.member_name} onChange={(e) => setMemberForm({ ...memberForm, member_name: e.target.value })} />
                      <input className="input" type="email" placeholder="Email" value={memberForm.email} onChange={(e) => setMemberForm({ ...memberForm, email: e.target.value })} />
                      <input className="input" type="number" min="0" max="100" placeholder="Share %" value={memberForm.share_percent} onChange={(e) => setMemberForm({ ...memberForm, share_percent: e.target.value })} />
                      <button className="btn-secondary" onClick={() => run(() => api(`/shared-budgets/${budget.shared_budget_id}/members`, 'POST', memberForm), 'Member added.')}>Add member</button>
                    </div>
                    <div className="mt-3 grid gap-2 sm:grid-cols-4">
                      <input className="input" type="email" placeholder="Paid by email" value={sharedExpenseForm.member_email} onChange={(e) => setSharedExpenseForm({ ...sharedExpenseForm, member_email: e.target.value })} />
                      <input className="input" type="number" min="0.01" step="0.01" placeholder="Amount" value={sharedExpenseForm.amount} onChange={(e) => setSharedExpenseForm({ ...sharedExpenseForm, amount: e.target.value })} />
                      <input className="input" placeholder="Expense note" value={sharedExpenseForm.note} onChange={(e) => setSharedExpenseForm({ ...sharedExpenseForm, note: e.target.value })} />
                      <button className="btn-secondary" onClick={() => run(() => api(`/shared-budgets/${budget.shared_budget_id}/expenses`, 'POST', { ...sharedExpenseForm, expense_date: sharedExpenseForm.expense_date || today() }), 'Shared expense added.')}>Add expense</button>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          )}

          {tab === 'Predictions' && prediction && (
            <div className="grid gap-4 sm:grid-cols-3">
              <article className="card"><p className="text-sm text-slate-500">Spent this month</p><p className="mt-2 text-2xl font-bold">{money(prediction.spent, currency)}</p></article>
              <article className="card"><p className="text-sm text-slate-500">Predicted spending</p><p className="mt-2 text-2xl font-bold">{money(prediction.forecast, currency)}</p></article>
              <article className="card"><p className="text-sm text-slate-500">Predicted remaining</p><p className="mt-2 text-2xl font-bold">{money(prediction.remaining, currency)}</p></article>
            </div>
          )}

          {tab === 'Reminders' && (
            <div className="grid gap-4 lg:grid-cols-3">
              <form className="card space-y-3" onSubmit={(event) => { event.preventDefault(); run(() => api('/reminders', 'POST', reminderForm), 'Bill reminder added.'); }}>
                <h2 className="font-semibold">Add bill reminder</h2>
                <input className="input" placeholder="Bill name" value={reminderForm.name} onChange={(e) => setReminderForm({ ...reminderForm, name: e.target.value })} required />
                <input className="input" type="number" min="0" step="0.01" placeholder="Amount" value={reminderForm.amount} onChange={(e) => setReminderForm({ ...reminderForm, amount: e.target.value })} />
                <input className="input" type="date" value={reminderForm.due_date} onChange={(e) => setReminderForm({ ...reminderForm, due_date: e.target.value })} required />
                <select className="input" value={reminderForm.recurrence} onChange={(e) => setReminderForm({ ...reminderForm, recurrence: e.target.value })}><option>NONE</option><option>MONTHLY</option><option>QUARTERLY</option><option>YEARLY</option></select>
                <button className="btn w-full" disabled={busy}>Add reminder</button>
                <button type="button" className="btn-secondary w-full" onClick={enableNotifications}>Enable browser alerts</button>
              </form>
              <div className="space-y-3 lg:col-span-2">{reminders.map((item) => (
                <article key={item.reminder_id} className="card flex items-center justify-between gap-3"><div><p className="font-semibold">{item.name}</p><p className="text-sm text-slate-500">{formatDate(item.due_date, dateFormat)} · {item.recurrence} · {money(item.amount, currency)} · {item.paid ? 'Paid' : 'Unpaid'}</p></div><div className="flex gap-2"><button className="link" onClick={() => run(() => api(`/reminders/${item.reminder_id}`, 'PATCH', { paid: !item.paid, active: item.active }), item.paid ? 'Marked unpaid.' : 'Marked paid.')}>{item.paid ? 'Unpay' : 'Mark paid'}</button><button className="link" onClick={() => run(() => api(`/reminders/${item.reminder_id}`, 'DELETE'), 'Reminder deleted.')}>Delete</button></div></article>
              ))}</div>
            </div>
          )}

          {tab === 'Subscriptions' && (
            <div className="grid gap-4 lg:grid-cols-3">
              <form className="card space-y-3" onSubmit={(event) => { event.preventDefault(); run(() => api('/subscriptions', 'POST', subscriptionForm), 'Subscription added.'); }}>
                <h2 className="font-semibold">Track subscription</h2>
                <input className="input" placeholder="Netflix, Spotify..." value={subscriptionForm.name} onChange={(e) => setSubscriptionForm({ ...subscriptionForm, name: e.target.value })} required />
                <input className="input" type="number" min="0.01" step="0.01" placeholder="Amount" value={subscriptionForm.amount} onChange={(e) => setSubscriptionForm({ ...subscriptionForm, amount: e.target.value })} required />
                <select className="input" value={subscriptionForm.cycle} onChange={(e) => setSubscriptionForm({ ...subscriptionForm, cycle: e.target.value })}><option>MONTHLY</option><option>QUARTERLY</option><option>YEARLY</option></select>
                <input className="input" type="date" value={subscriptionForm.next_date} onChange={(e) => setSubscriptionForm({ ...subscriptionForm, next_date: e.target.value })} />
                <button className="btn w-full" disabled={busy}>Track</button>
              </form>
              <div className="space-y-3 lg:col-span-2">{subscriptions.map((item) => (
                <article key={item.subscription_id} className="card flex items-center justify-between gap-3"><div><p className="font-semibold">{item.name}</p><p className="text-sm text-slate-500">{money(item.amount, currency)} · {item.cycle.toLowerCase()}{item.next_date ? ` · Next ${formatDate(item.next_date, dateFormat)}` : ''}</p></div><div className="flex gap-2"><button className="link" onClick={() => run(() => api(`/subscriptions/${item.subscription_id}`, 'PATCH', { active: !item.active }), item.active ? 'Subscription paused.' : 'Subscription resumed.')}>{item.active ? 'Pause' : 'Resume'}</button><button className="link" onClick={() => run(() => api(`/subscriptions/${item.subscription_id}`, 'DELETE'), 'Subscription deleted.')}>Delete</button></div></article>
              ))}</div>
            </div>
          )}

          {tab === 'Currencies' && (
            <div className="card">
              <h2 className="mb-4 font-semibold">Exchange rates to base currency</h2>
              {userRole !== 'ADMIN' && <p className="mb-3 text-sm text-amber-700">Only an administrator can update shared exchange rates.</p>}
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{rates.map((rate) => (
                <label key={rate.currency} className="text-sm font-medium">{rate.currency}<input className="input mt-1" type="number" min="0.00000001" step="0.00000001" value={rate.rate_to_base} disabled={userRole !== 'ADMIN'} onChange={(e) => setRates((current) => current.map((row) => row.currency === rate.currency ? { ...row, rate_to_base: e.target.value } : row))} /></label>
              ))}</div>
              {userRole === 'ADMIN' && <button className="btn mt-4" disabled={busy} onClick={() => run(() => api('/currency-rates', 'PUT', Object.fromEntries(rates.map((row) => [row.currency, row.rate_to_base]))), 'Exchange rates updated.')}>Save rates</button>}
            </div>
          )}

          {tab === 'Accountability' && accountability && (
            <div className="grid gap-4 lg:grid-cols-3">
              <article className="card"><p className="text-sm text-slate-500">Weekly spending</p><p className="mt-2 text-2xl font-bold">{money(accountability.week_spent, currency)}</p><p className="mt-1 text-sm text-slate-500">Limit: {money(accountability.weekly_limit, currency)}</p></article>
              <article className="card"><p className="text-sm text-slate-500">Current streak</p><p className="mt-2 text-2xl font-bold">{accountability.streak} weeks</p><p className="mt-1 text-sm text-slate-500">Best: {accountability.best_streak} weeks</p></article>
              <form className="card space-y-3" onSubmit={(event) => { event.preventDefault(); run(() => api('/accountability', 'PUT', { weekly_limit: accountability.weekly_limit }), 'Weekly limit saved.'); }}>
                <h2 className="font-semibold">Weekly limit</h2>
                <input className="input" type="number" min="0" step="0.01" value={accountability.weekly_limit} onChange={(e) => setAccountability({ ...accountability, weekly_limit: e.target.value })} />
                <button className="btn w-full" disabled={busy}>Save challenge</button>
              </form>
            </div>
          )}
        </>
      )}
    </div>
  );
}
