export async function api(path, method = 'GET', body) {
  const token = localStorage.getItem('token');
  const res = await fetch('/api' + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    body: body && JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && token) {
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      location.reload();
    }
    throw new Error(data.error || 'Request failed');
  }
  return data;
}

export async function download(path, filename) {
  const token = localStorage.getItem('token');
  const res = await fetch('/api' + path, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) {
    if (res.status === 401 && token) {
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      location.reload();
    }
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || 'Download failed');
  }
  const url = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const locales = { INR: 'en-IN', USD: 'en-US', EUR: 'de-DE', GBP: 'en-GB', CAD: 'en-CA', AUD: 'en-AU' };
export const money = (amount, currency = 'INR') =>
  new Intl.NumberFormat(locales[currency] || 'en-IN', { style: 'currency', currency }).format(amount);
export const formatDate = (date, format = 'DMY') => {
  const [year, month, day] = String(date).slice(0, 10).split('-');
  if (format === 'MDY') return `${month}/${day}/${year}`;
  if (format === 'YMD') return `${year}-${month}-${day}`;
  return `${day}/${month}/${year}`;
};
export const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
