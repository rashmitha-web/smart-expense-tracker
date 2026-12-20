import { useState } from 'react';
import { api, money } from './api.js';

export default function CsvImportDialog({ currency, onClose, onImported }) {
  const [csv, setCsv] = useState('');
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const chooseFile = async (event) => {
    const file = event.target.files?.[0];
    setCsv('');
    setPreview(null);
    setError('');
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.csv')) {
      setError('Choose a CSV file.');
      return;
    }
    if (file.size > 200000) {
      setError('Choose a CSV file smaller than 200 KB.');
      return;
    }
    setLoading(true);
    try {
      const contents = await file.text();
      const result = await api('/import/preview', 'POST', { csv: contents });
      setCsv(contents);
      setPreview(result);
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
  };

  const importRows = async () => {
    setLoading(true);
    setError('');
    try {
      const result = await api('/import', 'POST', { csv });
      onImported(result);
      onClose();
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-3 sm:p-6" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget && !loading) onClose();
    }}>
      <section className="max-h-[90vh] w-full max-w-3xl overflow-auto rounded-2xl bg-white p-5 shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="csv-import-title">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="csv-import-title" className="text-xl font-bold">Import transactions</h2>
            <p className="mt-1 text-sm text-slate-500">CSV columns: Date, Type, Category, Amount, Note. Duplicate transactions are skipped.</p>
          </div>
          <button type="button" className="link" onClick={onClose} disabled={loading}>Close</button>
        </div>

        <div className="mt-4">
          <label className="mb-1 block text-sm font-medium" htmlFor="csv-file">CSV file (up to 200 KB)</label>
          <input id="csv-file" className="input" type="file" accept=".csv,text/csv" onChange={chooseFile} disabled={loading} />
        </div>

        {loading && <p className="mt-3 text-sm text-slate-500" role="status">Checking transactions…</p>}
        {error && <p className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-800" role="alert">{error}</p>}
        {preview && (
          <div className="mt-4 space-y-3">
            <div className="grid gap-3 sm:grid-cols-3">
              <p className="rounded-lg bg-emerald-50 p-3 text-sm"><b>{preview.validCount}</b> ready to import</p>
              <p className="rounded-lg bg-slate-100 p-3 text-sm"><b>{preview.duplicateCount}</b> duplicates skipped</p>
              <p className="rounded-lg bg-amber-50 p-3 text-sm"><b>{preview.errors.length}</b> invalid rows skipped</p>
            </div>
            {preview.rows.length > 0 && (
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="min-w-full text-left text-sm">
                  <thead className="bg-slate-50 text-slate-600"><tr>
                    <th className="px-3 py-2">Date</th><th className="px-3 py-2">Type</th><th className="px-3 py-2">Category</th><th className="px-3 py-2">Amount</th><th className="px-3 py-2">Note</th>
                  </tr></thead>
                  <tbody>{preview.rows.map((row, index) => (
                    <tr key={`${row.txn_date}-${index}`} className="border-t border-slate-100">
                      <td className="px-3 py-2">{row.txn_date}</td><td className="px-3 py-2">{row.type}</td>
                      <td className="px-3 py-2">{row.category}</td><td className="px-3 py-2">{money(row.amount, currency)}</td>
                      <td className="max-w-48 truncate px-3 py-2">{row.note || '—'}</td>
                    </tr>
                  ))}</tbody>
                </table>
                {preview.validCount > preview.rows.length && <p className="border-t border-slate-100 px-3 py-2 text-xs text-slate-500">Showing the first {preview.rows.length} valid rows.</p>}
              </div>
            )}
            {preview.errors.length > 0 && (
              <details className="rounded-lg border border-amber-200 p-3 text-sm">
                <summary className="cursor-pointer font-medium">Review invalid rows</summary>
                <ul className="mt-2 max-h-32 space-y-1 overflow-auto text-slate-600">
                  {preview.errors.map((item) => <li key={`${item.row}-${item.message}`}>Row {item.row}: {item.message}</li>)}
                </ul>
              </details>
            )}
          </div>
        )}

        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button className="btn-secondary" type="button" onClick={onClose} disabled={loading}>Cancel</button>
          <button className="btn" type="button" onClick={importRows} disabled={loading || !preview?.validCount}>
            {loading ? 'Working…' : `Import ${preview?.validCount || 0} transactions`}
          </button>
        </div>
      </section>
    </div>
  );
}
