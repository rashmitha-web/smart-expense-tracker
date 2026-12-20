import { useCallback, useEffect, useState } from 'react';
import { api, download, money, today } from './api.js';
import Charts from './Charts.jsx';

function shiftMonth(value, amount) {
  const date = new Date(`${value}-01T00:00:00.000Z`);
  date.setUTCMonth(date.getUTCMonth() + amount);
  return date.toISOString().slice(0, 7);
}

export default function Reports({ currency }) {
  const currentMonth = today().slice(0, 7);
  const [from, setFrom] = useState(shiftMonth(currentMonth, -5));
  const [to, setTo] = useState(currentMonth);
  const [report, setReport] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setReport(await api(`/reports?from=${from}&to=${to}`));
      setError('');
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
  }, [from, to]);
  useEffect(() => { load(); }, [load]);

  const trend = report?.trend || [];
  const reportChart = report && {
    byCategory: report.byCategory,
    trend: Array.from({ length: 1 + (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12
      + Number(to.slice(5, 7)) - Number(from.slice(5, 7)) }, (_, index) => {
      const month = shiftMonth(from, index);
      return trend.find((item) => item.month === month) || { month, income: 0, expense: 0 };
    }),
  };

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-blue-600">Insights</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight">Reports</h1>
          <p className="mt-1 text-sm text-slate-500">Compare income and spending over a range of up to 24 months.</p>
        </div>
        <button className="btn-secondary" onClick={() => download(`/export.csv?from=${from}&to=${to}`, `transactions-${from}-to-${to}.csv`)} disabled={!report || loading}>
          Export range
        </button>
      </header>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <div>
            <label className="mb-1 block text-sm font-medium" htmlFor="report-from">From</label>
            <input id="report-from" className="input" type="month" value={from} max={to} onChange={(event) => setFrom(event.target.value)} />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium" htmlFor="report-to">To</label>
            <input id="report-to" className="input" type="month" value={to} min={from} max={currentMonth} onChange={(event) => setTo(event.target.value)} />
          </div>
          <button className="btn" onClick={load} disabled={loading}>{loading ? 'Updating…' : 'Update report'}</button>
        </div>
      </section>

      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-800" role="alert">{error}</p>}
      {report && (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            {[['Income', report.totals.income, 'text-emerald-700'], ['Expenses', report.totals.expense, 'text-slate-900'], ['Net', report.totals.net, report.totals.net < 0 ? 'text-rose-700' : 'text-blue-700']].map(([label, amount, color]) => (
              <article key={label} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <p className="text-sm text-slate-500">{label}</p><p className={`mt-2 text-2xl font-bold ${color}`}>{money(amount, currency)}</p>
              </article>
            ))}
          </div>
          <Charts data={reportChart} />
          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="border-b border-slate-100 px-5 py-4">
              <h2 className="font-semibold">Monthly breakdown</h2>
            </div>
            {!trend.length && <p className="p-5 text-sm text-slate-500">No transactions in this date range.</p>}
            {trend.map((item) => (
              <div key={item.month} className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3 last:border-0">
                <span className="font-medium">{item.month}</span>
                <div className="flex gap-4 text-sm">
                  <span className="text-emerald-700">Income {money(item.income, currency)}</span>
                  <span>Expenses {money(item.expense, currency)}</span>
                </div>
              </div>
            ))}
          </section>
        </>
      )}
    </div>
  );
}
