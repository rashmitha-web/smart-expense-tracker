import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, download, formatDate, money, today } from './api.js';
import Charts from './Charts.jsx';
import CsvImportDialog from './CsvImportDialog.jsx';

const blank = () => ({ type: 'EXPENSE', amount: '', txn_date: today(), note: '', category_id: '', currency: 'INR' });
const pageSize = 8;

export default function Dashboard({ currency = 'INR', dateFormat = 'DMY', userName = 'there' }) {
  const [month, setMonth] = useState(today().slice(0, 7));
  const [data, setData] = useState(null);
  const [form, setForm] = useState(blank);
  const [editing, setEditing] = useState(null);
  const [message, setMessage] = useState('');
  const [messageType, setMessageType] = useState('success');
  const [loadError, setLoadError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const [budgetForm, setBudgetForm] = useState({ category_id: '', limit_amt: '' });
  const [editingBudget, setEditingBudget] = useState(null);
  const [showImporter, setShowImporter] = useState(false);
  const requestId = useRef(0);
  const budgetFormRef = useRef(null);

  const load = useCallback(async () => {
    const currentRequest = ++requestId.current;
    setLoading(true);
    try {
      const [categories, txns, budgets, alerts, analytics] = await Promise.all([
        api('/categories'), api(`/transactions?month=${month}`), api(`/budgets?month=${month}`),
        api('/alerts'), api(`/analytics?month=${month}`),
      ]);
      if (currentRequest === requestId.current) {
        setData({ categories, txns, budgets, alerts, analytics });
        setLoadError('');
      }
    } catch (e) {
      if (currentRequest === requestId.current) setLoadError(e.message);
    } finally {
      if (currentRequest === requestId.current) setLoading(false);
    }
  }, [month]);
  useEffect(() => { load(); }, [load]);

  const run = async (fn) => {
    setMessage('');
    setBusy(true);
    try { await fn(); await load(); } catch (e) {
      setMessageType('error');
      setMessage(e.message);
    }
    finally { setBusy(false); }
  };
  const set = (key) => (e) => setForm((current) => ({
    ...current, [key]: e.target.value, ...(key === 'type' && { category_id: '' }),
  }));
  const reset = () => { setForm(blank()); setEditing(null); };

  const saveTxn = (e) => {
    e.preventDefault();
    run(async () => {
      const result = await api(editing ? `/transactions/${editing}` : '/transactions', editing ? 'PUT' : 'POST', form);
      setMessageType('success');
      setMessage(editing ? 'Transaction updated.' : `Transaction added${result.category ? ` under ${result.category}` : ''}.`);
      reset();
    });
  };
  const saveBudget = (e) => {
    e.preventDefault();
    run(async () => {
      await api(editingBudget ? `/budgets/${editingBudget}` : '/budgets',
        editingBudget ? 'PUT' : 'POST', { ...budgetForm, month });
      setBudgetForm({ category_id: '', limit_amt: '' });
      setEditingBudget(null);
      setMessageType('success');
      setMessage(editingBudget ? 'Budget updated.' : 'Monthly budget saved.');
    });
  };

  const addExamples = () => run(async () => {
    const categories = data.categories;
    const examples = [
      ['INCOME', 'Salary', 50000, 1, 'Monthly salary'],
      ['EXPENSE', 'Bills', 18000, 3, 'Apartment rent'],
      ['EXPENSE', 'Food', 1250, 5, 'Swiggy dinner'],
      ['EXPENSE', 'Transport', 900, 8, 'Uber to office'],
      ['EXPENSE', 'Bills', 2500, 11, 'Electricity and wifi'],
      ['EXPENSE', 'Shopping', 1800, 14, 'Amazon shopping'],
      ['EXPENSE', 'Entertainment', 650, 17, 'Netflix subscription'],
    ].map(([type, name, amount, day, note]) => {
      const category = categories.find((item) => item.type === type && item.name === name);
      if (!category) throw new Error(`The default ${name} category is missing. Add it in Admin before loading examples.`);
      return {
        type, amount, note, category_id: category.category_id,
        txn_date: `${month}-${String(day).padStart(2, '0')}`,
      };
    });
    let added = 0;
    try {
      for (const example of examples) {
        await api('/transactions', 'POST', example);
        added += 1;
      }
    } catch (e) {
      if (added) throw new Error(`Added ${added} of ${examples.length} examples before an error: ${e.message}`);
      throw e;
    }
    setMessageType('success');
    setMessage('Added 7 example transactions. Edit or delete them to make the data your own.');
  });

  const filteredTransactions = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (data?.txns || []).filter((txn) => (
      (typeFilter === 'ALL' || txn.type === typeFilter)
      && (categoryFilter === 'ALL' || String(txn.category_id) === categoryFilter)
      && (!term || `${txn.note} ${txn.category} ${txn.txn_date}`.toLowerCase().includes(term))
    ));
  }, [data, search, typeFilter, categoryFilter]);
  const pageCount = Math.max(1, Math.ceil(filteredTransactions.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const visibleTransactions = filteredTransactions.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  useEffect(() => { setPage(1); }, [month, search, typeFilter, categoryFilter]);

  if (!data) {
    return (
      <section className="card space-y-3" aria-live="polite">
        <p>{loadError ? `Could not load your dashboard: ${loadError}` : 'Loading your dashboard…'}</p>
        {loadError && <button className="btn" onClick={load} disabled={loading}>Try again</button>}
      </section>
    );
  }
  const total = (type) => data.txns.filter((txn) => txn.type === type).reduce((sum, txn) => sum + txn.amount, 0);
  const unread = data.alerts.filter((alert) => alert.status === 'SENT');
  const visibleAlerts = unread.filter((alert) => !(
    alert.level === 'WARNING'
    && unread.some((other) => other.month === alert.month && other.category === alert.category && other.level === 'EXCEEDED')
  ));
  const options = (type) => data.categories.filter((category) => category.type === type)
    .map((category) => <option key={category.category_id} value={category.category_id}>{category.name}</option>);
  const transactionCategories = data.categories.filter((category) => typeFilter === 'ALL' || category.type === typeFilter);

  return (
    <div className="space-y-4">
      {loadError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-800">
          <span>Could not refresh the dashboard: {loadError}. Showing the last loaded data.</span>
          <button className="link" onClick={load} disabled={loading}>Retry</button>
        </div>
      )}
      {loading && <p className="text-sm text-slate-500" role="status">Updating dashboard…</p>}
      {message && (
        <p className={`rounded-lg p-3 text-sm ${messageType === 'error' ? 'bg-red-50 text-red-800' : 'bg-emerald-50 text-emerald-800'}`}
          role={messageType === 'error' ? 'alert' : 'status'} aria-live={messageType === 'error' ? 'assertive' : 'polite'}>
          {message}
        </p>
      )}

      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-blue-600">Your overview</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight">Good day, {userName}!</h1>
          <p className="mt-1 text-sm text-slate-500">Here’s how your money is looking this month.</p>
        </div>
      </header>

      <div className="flex flex-wrap items-end gap-3">
        <div className="w-full sm:w-auto">
          <label className="mb-1 block text-sm font-medium" htmlFor="view-month">Month</label>
          <input id="view-month" type="month" className="input !w-auto" value={month} onChange={(e) => {
            if (e.target.value) {
              setMonth(e.target.value);
              setEditingBudget(null);
              setBudgetForm({ category_id: '', limit_amt: '' });
            }
          }} />
        </div>
        <button className="btn-secondary min-h-10" onClick={() => setShowImporter(true)} disabled={busy}>Import CSV</button>
        <button className="link min-h-10" onClick={() => run(() => download(`/export.csv?month=${month}`, `expenses-${month}.csv`))} disabled={busy}>
          Export CSV
        </button>
      </div>

      {visibleAlerts.length > 0 && (
        <div role="alert" className="rounded-xl border border-amber-400 bg-amber-50 p-4 text-sm">
          {visibleAlerts.map((alert) => (
            <p key={alert.alert_id}>🔔 <b>{alert.category}</b> ({alert.month}): {alert.level === 'EXCEEDED' ? 'budget limit reached or exceeded' : '80% or more of the budget used'} ({money(alert.limit_amt, currency)}).</p>
          ))}
          <button className="link mt-2" onClick={() => run(() => api('/alerts/read', 'POST'))} disabled={busy}>Mark as read</button>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        {[
          ['Income', total('INCOME'), 'text-emerald-700'],
          ['Expenses', total('EXPENSE'), 'text-slate-900'],
          ['Balance', total('INCOME') - total('EXPENSE'), 'text-blue-700'],
        ].map(([label, value, color]) => (
          <div key={label} className="summary-card">
            <p className="text-sm text-slate-500">{label} this month</p>
            <p className={`mt-2 text-2xl font-bold tracking-tight ${color}`}>{money(value, currency)}</p>
            <p className="mt-2 text-xs text-slate-400">Based on {data.txns.length} transactions</p>
          </div>
        ))}
      </div>

      <form onSubmit={saveTxn} className="card grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <h2 className="font-semibold sm:col-span-2 lg:col-span-3">{editing ? 'Edit transaction' : 'Add a transaction'}</h2>
        <div>
          <label className="mb-1 block text-sm font-medium" htmlFor="txn-type">Type</label>
          <select id="txn-type" className="input" value={form.type} onChange={set('type')}>
            <option value="EXPENSE">Expense</option><option value="INCOME">Income</option>
          </select>
        </div>
        <div>
          <label className="mb-1 block text-sm font-medium" htmlFor="txn-amount">Amount ({form.currency})</label>
          <input id="txn-amount" className="input" type="number" step="0.01" min="0.01" placeholder="e.g. 850.00" value={form.amount} onChange={set('amount')} required />
        </div>
        <div>
          <label className="mb-1 block text-sm font-medium" htmlFor="txn-currency">Currency</label>
          <select id="txn-currency" className="input" value={form.currency} onChange={set('currency')}>
            {['INR', 'USD', 'EUR', 'GBP', 'CAD', 'AUD'].map((code) => <option key={code} value={code}>{code}</option>)}
          </select>
        </div>
        <div>
          <label className="mb-1 block text-sm font-medium" htmlFor="txn-date">Date</label>
          <input id="txn-date" className="input" type="date" value={form.txn_date} onChange={set('txn_date')} required />
        </div>
        <div>
          <label className="mb-1 block text-sm font-medium" htmlFor="txn-note">Note</label>
          <input id="txn-note" className="input" placeholder="e.g. Swiggy dinner" maxLength={200} value={form.note} onChange={set('note')} />
        </div>
        <div>
          <label className="mb-1 block text-sm font-medium" htmlFor="txn-category">Category</label>
          <select id="txn-category" className="input" value={form.category_id} onChange={set('category_id')}>
            <option value="">Auto-categorise from note</option>{options(form.type)}
          </select>
          <p className="mt-1 text-xs text-slate-500">Leave on auto to choose a category from the note.</p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <button className="btn" disabled={busy}>{busy ? 'Saving…' : editing ? 'Update transaction' : 'Add transaction'}</button>
          {editing && <button type="button" className="link min-h-10" onClick={reset} disabled={busy}>Cancel edit</button>}
        </div>
      </form>

      <Charts data={data.analytics} />

      <section className="card space-y-3">
        <div>
          <h2 className="font-semibold">Monthly budgets</h2>
          <p className="text-sm text-slate-500">Budgets apply to {month}.</p>
        </div>
        <form ref={budgetFormRef} onSubmit={saveBudget} className="grid gap-3 sm:grid-cols-[1fr_auto_auto] sm:items-end">
          <div>
            <label className="mb-1 block text-sm font-medium" htmlFor="budget-category">Expense category</label>
            <select id="budget-category" className="input" value={budgetForm.category_id} onChange={(event) => setBudgetForm({ ...budgetForm, category_id: event.target.value })} required>
              <option value="" disabled>Choose a category</option>{options('EXPENSE')}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium" htmlFor="budget-limit">Monthly limit ({currency})</label>
            <input id="budget-limit" type="number" min="1" step="0.01" placeholder="e.g. 5000" className="input sm:w-40" value={budgetForm.limit_amt} onChange={(event) => setBudgetForm({ ...budgetForm, limit_amt: event.target.value })} required />
          </div>
          <div className="flex gap-2">
            <button className="btn" disabled={busy}>{busy ? 'Saving…' : editingBudget ? 'Save changes' : 'Set budget'}</button>
            {editingBudget && <button className="btn-secondary" type="button" onClick={() => { setBudgetForm({ category_id: '', limit_amt: '' }); setEditingBudget(null); }} disabled={busy}>Cancel</button>}
          </div>
        </form>
        {!data.budgets.length && <p className="text-sm text-slate-500">No budgets set for this month yet.</p>}
        {data.budgets.map((budget) => {
          const pct = (budget.spent / budget.limit_amt) * 100;
          return (
            <div key={budget.budget_id}>
              <div className="flex justify-between gap-2 text-sm">
                <span className="font-medium">{budget.category}</span>
                <span className="text-right text-slate-600">{money(budget.spent, currency)} spent of {money(budget.limit_amt, currency)}</span>
              </div>
              <div className="h-2 rounded bg-slate-200" role="progressbar" aria-label={`${budget.category} budget used`} aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.min(Math.round(pct), 100)}>
                <div className={`h-2 rounded ${pct >= 100 ? 'bg-red-600' : pct >= 80 ? 'bg-amber-500' : 'bg-emerald-600'}`} style={{ width: `${Math.min(pct, 100)}%` }} />
              </div>
              <div className="flex justify-between gap-2 text-xs text-slate-500">
                <span>{Math.round(pct)}% used · {money(Math.max(0, budget.limit_amt - budget.spent), currency)} remaining</span>
                <div className="flex gap-3">
                  <button className="link" onClick={() => {
                    setBudgetForm({ category_id: String(budget.category_id), limit_amt: String(budget.limit_amt) });
                    setEditingBudget(budget.budget_id);
                    budgetFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                  }} disabled={busy}>Edit</button>
                  <button className="link" onClick={() => run(() => api(`/budgets/${budget.budget_id}`, 'DELETE'))} disabled={busy}>Remove</button>
                </div>
              </div>
            </div>
          );
        })}
      </section>

      <section className="card space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="font-semibold">Transactions</h2>
            <p className="text-sm text-slate-500">{filteredTransactions.length} matching this month</p>
          </div>
          {data.txns.length > 0 && (
            <div className="grid w-full gap-2 sm:w-auto sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-medium" htmlFor="txn-search">Search</label>
                <input id="txn-search" className="input" type="search" placeholder="Note, category, date" value={search} onChange={(e) => setSearch(e.target.value)} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium" htmlFor="txn-filter-type">Type</label>
                <select id="txn-filter-type" className="input" value={typeFilter} onChange={(e) => { setTypeFilter(e.target.value); setCategoryFilter('ALL'); }}>
                  <option value="ALL">All types</option><option value="EXPENSE">Expenses</option><option value="INCOME">Income</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium" htmlFor="txn-filter-category">Category</label>
                <select id="txn-filter-category" className="input" value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
                  <option value="ALL">All categories</option>
                  {transactionCategories.map((category) => <option key={category.category_id} value={category.category_id}>{category.name}</option>)}
                </select>
              </div>
            </div>
          )}
        </div>
        {!data.txns.length && (
          <div className="rounded-lg bg-slate-50 p-4 text-sm">
            <p className="font-medium">Nothing recorded for {month} yet.</p>
            <p className="mt-1 text-slate-600">Add your own transactions above, or populate the dashboard with editable example data.</p>
            <button className="btn mt-3" onClick={addExamples} disabled={busy}>{busy ? 'Adding examples…' : 'Add example transactions'}</button>
          </div>
        )}
        {data.txns.length > 0 && !filteredTransactions.length && (
          <p className="text-sm text-slate-500">No transactions match these filters. Try changing the search or filters.</p>
        )}
        {visibleTransactions.map((txn) => (
          <div key={txn.txn_id} className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 py-3 text-sm">
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{txn.note || txn.category}</p>
              <p className="text-slate-500">{formatDate(txn.txn_date, dateFormat)} · {txn.category} · {txn.type === 'INCOME' ? 'Income' : 'Expense'}</p>
            </div>
            <div className="flex items-center gap-3">
              <p className={`font-medium ${txn.type === 'INCOME' ? 'text-emerald-700' : ''}`}>{txn.type === 'INCOME' ? '+' : '−'}{money(txn.amount, currency)}</p>
              <button className="link" onClick={() => { setEditing(txn.txn_id); setForm({ ...txn }); window.scrollTo({ top: 0, behavior: 'smooth' }); }} disabled={busy}>Edit</button>
              <button className="link" onClick={() => window.confirm('Delete this transaction?') && run(() => api(`/transactions/${txn.txn_id}`, 'DELETE'))} disabled={busy}>Delete</button>
            </div>
          </div>
        ))}
        {filteredTransactions.length > pageSize && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
            <p className="text-sm text-slate-500">Showing {(currentPage - 1) * pageSize + 1}–{Math.min(currentPage * pageSize, filteredTransactions.length)} of {filteredTransactions.length}</p>
            <div className="flex gap-2">
              <button className="link" onClick={() => setPage(currentPage - 1)} disabled={currentPage === 1}>Previous</button>
              <span className="text-sm text-slate-600">Page {currentPage} of {pageCount}</span>
              <button className="link" onClick={() => setPage(currentPage + 1)} disabled={currentPage === pageCount}>Next</button>
            </div>
          </div>
        )}
      </section>
      {showImporter && (
        <CsvImportDialog currency={currency} onClose={() => setShowImporter(false)} onImported={(result) => {
          setMessageType('success');
          setMessage(`Imported ${result.imported} transactions; skipped ${result.duplicateCount} duplicates and ${result.errors.length} invalid rows.`);
          load();
        }} />
      )}
    </div>
  );
}
