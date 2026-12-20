import { Chart, ArcElement, BarElement, CategoryScale, LinearScale, Tooltip, Legend } from 'chart.js';
import { Bar, Doughnut } from 'react-chartjs-2';

Chart.register(ArcElement, BarElement, CategoryScale, LinearScale, Tooltip, Legend);
const colors = ['#2563eb', '#0891b2', '#7c3aed', '#0d9488', '#f59e0b', '#e11d48', '#6366f1', '#64748b'];
const doughnutOptions = { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom', labels: { usePointStyle: true, padding: 18 } } } };
const barOptions = {
  responsive: true,
  maintainAspectRatio: false,
  plugins: { legend: { position: 'bottom', labels: { usePointStyle: true, padding: 18 } } },
  scales: {
    x: { grid: { display: false }, border: { display: false } },
    y: { beginAtZero: true, border: { display: false }, grid: { color: '#eef2f7' }, ticks: { maxTicksLimit: 5 } },
  },
};

export default function Charts({ data }) {
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
      <section className="card">
        <h2 className="mb-2 font-semibold">Spending by category</h2>
        <div className="h-64" role="img" aria-label="Expenses grouped by category">
          {data.byCategory.length ? <Doughnut options={doughnutOptions} data={{
            labels: data.byCategory.map((c) => c.category),
            datasets: [{ data: data.byCategory.map((c) => c.total), backgroundColor: data.byCategory.map((_, index) => colors[index % colors.length]), borderWidth: 0 }],
          }} /> : <p className="text-sm text-slate-500">No expenses this month.</p>}
        </div>
      </section>
      <section className="card">
        <h2 className="mb-2 font-semibold">Income vs expense</h2>
        <div className="h-64" role="img" aria-label="Income and expenses over time">
          {data.trend.length ? <Bar options={barOptions} data={{
            labels: data.trend.map((t) => t.month),
            datasets: [
              { label: 'Income', data: data.trend.map((t) => t.income), backgroundColor: '#2563eb', borderRadius: 4, maxBarThickness: 26 },
              { label: 'Expense', data: data.trend.map((t) => t.expense), backgroundColor: '#cbd5e1', borderRadius: 4, maxBarThickness: 26 },
            ],
          }} /> : <p className="text-sm text-slate-500">No income or expense history in this range.</p>}
        </div>
      </section>
    </div>
  );
}
