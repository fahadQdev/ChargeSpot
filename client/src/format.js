const TZ = 'Asia/Riyadh';
export const sar = (n) => `${Number(n || 0).toFixed(2)} SAR`;
export const kwh = (n) => `${Number(n || 0).toFixed(2)} kWh`;
export const dateTime = (d) => d ? new Date(d).toLocaleString('en-GB', { timeZone: TZ, dateStyle: 'medium', timeStyle: 'short' }) : '-';
export const timeOnly = (d) => new Date(d).toLocaleTimeString('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
export const hhmm = (t) => (t || '').slice(0, 5);

/** value for <input type="datetime-local"> in the browser's local time */
export function toLocalInput(date) {
  const d = new Date(date);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
