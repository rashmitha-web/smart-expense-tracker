import { useCallback, useEffect, useState } from 'react';
import { api, download, today } from './api.js';

export default function Admin({ me }) {
  const [users, setUsers] = useState([]);
  const [categories, setCategories] = useState([]);
  const [logs, setLogs] = useState({ lines: [], uptimeSeconds: 0 });
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [editingCategory, setEditingCategory] = useState(null);
  const [categoryForm, setCategoryForm] = useState({ name: '', type: 'EXPENSE', keywords: '' });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [nextUsers, nextCategories, nextLogs] = await Promise.all([
        api('/admin/users'), api('/admin/categories'), api('/admin/logs'),
      ]);
      setUsers(nextUsers);
      setCategories(nextCategories);
      setLogs(nextLogs);
      setError('');
    } catch (e) {
      setError(e.message);
      throw e;
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { load().catch(() => {}); }, [load]);
  const run = async (fn, successMessage = '') => {
    setMessage('');
    setError('');
    setBusy(true);
    try {
      await fn();
      await load();
      if (successMessage) setMessage(successMessage);
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };
  const saveCategory = (e) => {
    e.preventDefault();
    run(async () => {
      await api(editingCategory ? `/admin/categories/${editingCategory}` : '/admin/categories', editingCategory ? 'PUT' : 'POST', categoryForm);
      setEditingCategory(null);
      setCategoryForm({ name: '', type: 'EXPENSE', keywords: '' });
    }, 'Category saved.');
  };

  return (
    <div className="space-y-4">
      <header>
        <p className="text-sm font-semibold uppercase tracking-wide text-blue-600">Workspace</p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight">Administration</h1>
        <p className="mt-1 text-sm text-slate-500">Manage accounts, categories, and system backups.</p>
      </header>
      {error && <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-800">
        <span>{error}</span><button className="link" onClick={() => load().catch(() => {})} disabled={loading}>Retry</button>
      </div>}
      {message && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800" role="status">{message}</p>}
      <section className="card">
        <h2 className="mb-2 font-semibold">Users</h2>
        {loading && <p className="text-sm text-slate-500" role="status">Loading users…</p>}
        {users.map((u) => (
          <div key={u.user_id} className="flex justify-between gap-2 border-t border-slate-100 py-2 text-sm">
            <span className="min-w-0 truncate">{u.name} · {u.email} · {u.role}</span>
            {u.user_id !== me.id && <button className="link" onClick={() => confirm(`Delete ${u.email} and all their data?`) && run(() => api(`/admin/users/${u.user_id}`, 'DELETE'))} disabled={busy}>Delete</button>}
          </div>
        ))}
      </section>
      <section className="grid gap-4 lg:grid-cols-[1.2fr_0.8fr]">
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-100 px-5 py-4"><h2 className="font-semibold">Categories</h2></div>
          {categories.map((category) => (
            <div key={category.category_id} className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3 last:border-0">
              <div><p className="font-medium">{category.name} <span className="ml-1 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-normal text-slate-500">{category.type.toLowerCase()}</span></p>
                <p className="text-xs text-slate-500">{category.keywords || 'No auto-categorisation keywords'}</p></div>
              <div className="flex gap-3">
                <button className="link" onClick={() => { setEditingCategory(category.category_id); setCategoryForm({ name: category.name, type: category.type, keywords: category.keywords }); }}>Edit</button>
                <button className="link" onClick={() => window.confirm(`Remove ${category.name}? Categories in use cannot be removed.`) && run(() => api(`/admin/categories/${category.category_id}`, 'DELETE'))} disabled={busy}>Remove</button>
              </div>
            </div>
          ))}
        </div>
        <form onSubmit={saveCategory} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="mb-4 font-semibold">{editingCategory ? 'Edit category' : 'Add a category'}</h2>
          <div className="space-y-3">
            <div>
              <label className="mb-1 block text-sm font-medium" htmlFor="category-name">Name</label>
              <input id="category-name" className="input" value={categoryForm.name} onChange={(event) => setCategoryForm({ ...categoryForm, name: event.target.value })} required />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium" htmlFor="category-type">Type</label>
              <select id="category-type" className="input" value={categoryForm.type} onChange={(event) => setCategoryForm({ ...categoryForm, type: event.target.value })}>
                <option value="EXPENSE">Expense</option><option value="INCOME">Income</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium" htmlFor="category-keywords">Auto-categorisation keywords</label>
              <input id="category-keywords" className="input" value={categoryForm.keywords} onChange={(event) => setCategoryForm({ ...categoryForm, keywords: event.target.value })} placeholder="Comma separated, e.g. cafe, coffee shop" />
            </div>
          </div>
          <div className="mt-4 flex gap-2">
            <button className="btn" disabled={busy}>{busy ? 'Saving…' : editingCategory ? 'Save changes' : 'Add category'}</button>
            {editingCategory && <button className="btn-secondary" type="button" onClick={() => { setEditingCategory(null); setCategoryForm({ name: '', type: 'EXPENSE', keywords: '' }); }}>Cancel</button>}
          </div>
        </form>
      </section>
      <section className="card">
        <h2 className="font-semibold">System</h2>
        <p className="text-sm">Server uptime: {Math.floor(logs.uptimeSeconds / 60)} min</p>
        <button className="link" onClick={() => run(() => download('/admin/backup', `backup-${today()}.json`))} disabled={busy}>Download database backup</button>
        <pre className="mt-2 max-h-48 overflow-auto rounded bg-slate-100 p-2 text-xs">{logs.lines.join('\n')}</pre>
      </section>
    </div>
  );
}
