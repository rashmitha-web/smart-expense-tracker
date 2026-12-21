import { StrictMode, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import Auth from './Auth.jsx';
import Dashboard from './Dashboard.jsx';
import Admin from './Admin.jsx';
import Reports from './Reports.jsx';
import Recurrences from './Recurrences.jsx';
import Settings from './Settings.jsx';
import Advanced from './Advanced.jsx';
import { api } from './api.js';
import './index.css';

const pages = [
  ['dashboard', 'Dashboard'],
  ['reports', 'Reports'],
  ['recurring', 'Recurring'],
  ['settings', 'Settings'],
  ['plans', 'Plans'],
];

function storedUser() {
  if (new URLSearchParams(window.location.search).has('reset')) {
    localStorage.removeItem('user');
    localStorage.removeItem('token');
    return null;
  }
  try {
    const user = JSON.parse(localStorage.getItem('user') || 'null');
    if (user && typeof user === 'object' && typeof user.id === 'number' && typeof user.name === 'string'
      && localStorage.getItem('token')) return user;
  } catch {
    // Treat malformed session data as a logged-out user.
  }
  localStorage.removeItem('user');
  localStorage.removeItem('token');
  return null;
}

function Icon({ name }) {
  const paths = {
    dashboard: <><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="5" rx="1" /><rect x="14" y="12" width="7" height="9" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /></>,
    reports: <><path d="M4 19V5M4 19h17" /><path d="m7 15 4-4 3 2 6-7" /></>,
    recurring: <><path d="M20 7v5h-5" /><path d="M4 17v-5h5" /><path d="M5.5 9A7 7 0 0 1 17 6l3 6M4 12l3 6a7 7 0 0 0 11.5-3" /></>,
    settings: <><circle cx="12" cy="12" r="3" /><path d="m19.4 15 .1.1 1.4 1.1-1.4 2.4-1.7-.7a8 8 0 0 1-1.7 1l-.3 1.8h-2.8l-.3-1.8a8 8 0 0 1-1.7-1l-1.7.7-1.4-2.4 1.4-1.1A7 7 0 0 1 7 13l-1.8-.3V9.9L7 9.6a7 7 0 0 1 .8-1.7L6.4 6.5 7.8 4l1.7.7a8 8 0 0 1 1.7-1l.3-1.8h2.8l.3 1.8a8 8 0 0 1 1.7 1l1.7-.7 1.4 2.5-1.4 1.4a7 7 0 0 1 .8 1.7l1.8.3v2.8l-1.8.3a7 7 0 0 1-.8 2Z" /></>,
    plans: <><circle cx="12" cy="12" r="8" /><path d="M12 7v10M8.5 10.5c.7-1.5 2-2 3.5-2 1.7 0 3 .8 3 2s-1.3 1.7-3 2-3 1-3 2.5 1.3 2 3 2c1.6 0 3-.7 3.5-2" /></>,
    admin: <><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8" /></>,
  };
  return <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}

function App() {
  const [user, setUser] = useState(storedUser);
  const [activePage, setActivePage] = useState('dashboard');
  const [currency, setCurrency] = useState('INR');
  const [dateFormat, setDateFormat] = useState('DMY');
  const [settingsError, setSettingsError] = useState('');
  const updatePreferences = useCallback((settings) => {
    if (settings.currency) setCurrency(settings.currency);
    if (settings.date_format) setDateFormat(settings.date_format);
  }, []);

  useEffect(() => {
    if (!user) return;
    let active = true;
    api('/settings').then((settings) => {
      if (active) {
        updatePreferences(settings);
        setSettingsError('');
      }
    }).catch((e) => { if (active) setSettingsError(e.message); });
    return () => { active = false; };
  }, [user?.id, updatePreferences]);

  if (!user) {
    return <Auth onLogin={({ token, user: signedInUser }) => {
      localStorage.setItem('token', token);
      localStorage.setItem('user', JSON.stringify(signedInUser));
      setUser(signedInUser);
      setActivePage('dashboard');
    }} />;
  }

  const visiblePages = user.role === 'ADMIN' ? [...pages, ['admin', 'Admin']] : pages;
  const label = visiblePages.find(([key]) => key === activePage)?.[1] || 'Dashboard';
  const renderPage = () => {
    if (activePage === 'reports') return <Reports currency={currency} />;
    if (activePage === 'recurring') return <Recurrences currency={currency} dateFormat={dateFormat} />;
    if (activePage === 'plans') return <Advanced currency={currency} dateFormat={dateFormat} userRole={user.role} />;
    if (activePage === 'settings') return (
      <Settings user={user} onPreferencesUpdate={updatePreferences} onProfileUpdate={(name) => {
        const nextUser = { ...user, name };
        localStorage.setItem('user', JSON.stringify(nextUser));
        setUser(nextUser);
      }} />
    );
    if (activePage === 'admin' && user.role === 'ADMIN') return <Admin me={user} />;
    return <Dashboard currency={currency} dateFormat={dateFormat} userName={user.name} />;
  };

  const selectPage = (key) => setActivePage(key);
  return (
    <div className="app-background min-h-screen p-0 text-slate-900 sm:p-4">
      <div className="mx-auto flex min-h-screen max-w-[1500px] overflow-hidden bg-white shadow-xl shadow-slate-300/40 sm:min-h-[calc(100vh-2rem)] sm:rounded-3xl sm:border sm:border-slate-200">
        <aside className="hidden w-16 shrink-0 flex-col border-r border-slate-100 bg-white px-2 py-5 sm:flex lg:w-56 lg:px-3">
          <div className="mb-9 flex items-center justify-center gap-3 px-1 lg:justify-start lg:px-3">
            <div className="grid h-10 w-10 place-items-center rounded-xl bg-blue-600 text-lg font-bold text-white shadow-sm shadow-blue-200">S</div>
            <div className="hidden lg:block"><p className="font-bold leading-tight">Spendwise</p><p className="text-xs text-slate-400">Expense tracker</p></div>
          </div>
          <p className="hidden px-3 pb-2 text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400 lg:block">Workspace</p>
          <nav className="space-y-1" aria-label="Main navigation">
            {visiblePages.map(([key, text]) => (
              <button key={key} className={`nav-item justify-center px-0 lg:justify-start lg:px-3 ${activePage === key ? 'nav-item-active' : ''}`} onClick={() => selectPage(key)} aria-current={activePage === key ? 'page' : undefined} title={text}>
                <Icon name={key} /><span className="hidden lg:inline">{text}</span>
              </button>
            ))}
          </nav>
          <div className="mt-auto hidden rounded-2xl bg-blue-50 p-4 lg:block">
            <div className="mb-2 grid h-8 w-8 place-items-center rounded-lg bg-white text-blue-600"><Icon name="reports" /></div>
            <p className="text-sm font-semibold">Stay on top of it</p>
            <p className="mt-1 text-xs leading-5 text-slate-500">A quick check-in keeps your monthly plan on track.</p>
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex min-h-[72px] flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-3 sm:px-6 lg:px-8">
            <div className="flex items-center gap-3 sm:hidden">
              <div className="grid h-9 w-9 place-items-center rounded-xl bg-blue-600 font-bold text-white">S</div>
              <span className="font-bold">Spendwise</span>
            </div>
            <nav className="hidden items-center gap-1 md:flex" aria-label="Quick navigation">
              {visiblePages.map(([key, text]) => (
                <button key={key} className={`top-nav-item ${activePage === key ? 'top-nav-item-active' : ''}`} onClick={() => selectPage(key)}>
                  {text}
                </button>
              ))}
            </nav>
            <div className="ml-auto flex items-center gap-3">
              <div className="hidden text-right sm:block">
                <p className="text-sm font-semibold">{user.name}</p><p className="text-xs text-slate-400">{user.email}</p>
              </div>
              <div className="grid h-9 w-9 place-items-center rounded-full bg-blue-100 text-sm font-bold text-blue-700" aria-hidden="true">
                {user.name.trim().slice(0, 1).toUpperCase()}
              </div>
              <button className="rounded-lg px-2 py-2 text-sm text-slate-500 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600" onClick={() => {
                localStorage.removeItem('token');
                localStorage.removeItem('user');
                setUser(null);
                setActivePage('dashboard');
              }}>Log out</button>
            </div>
          </header>

          <main className="min-w-0 flex-1 bg-[#fbfcfe] px-4 py-6 pb-24 sm:px-6 sm:py-7 sm:pb-8 lg:px-8">
            {settingsError && <p className="mb-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-800" role="status">Preferences could not be loaded: {settingsError}</p>}
            {activePage !== 'dashboard' && activePage !== 'settings' && activePage !== 'recurring' && activePage !== 'reports' && activePage !== 'plans' && <h1 className="sr-only">{label}</h1>}
            {renderPage()}
          </main>
        </div>
      </div>

      <nav className={`fixed inset-x-0 bottom-0 z-40 grid ${user.role === 'ADMIN' ? 'grid-cols-6' : 'grid-cols-5'} border-t border-slate-200 bg-white/95 px-1 pb-[env(safe-area-inset-bottom)] pt-1 shadow-[0_-8px_24px_rgba(15,23,42,0.08)] backdrop-blur sm:hidden`} aria-label="Mobile navigation">
        {visiblePages.map(([key, text]) => (
          <button key={key} className={`flex min-h-14 flex-col items-center justify-center gap-1 text-[10px] font-medium ${activePage === key ? 'text-blue-700' : 'text-slate-500'}`} onClick={() => selectPage(key)} aria-current={activePage === key ? 'page' : undefined}>
            <Icon name={key} /><span>{text}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}

createRoot(document.getElementById('root')).render(<StrictMode><App /></StrictMode>);
