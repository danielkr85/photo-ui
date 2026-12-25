import { lastDayOfMonth } from './dates';

/** "1.5 MB" style sizes (decimal units, like file managers on macOS and phones). */
export function formatBytes(bytes: number): string {
  if (bytes < 1000) {
    return `${bytes} B`;
  }
  const units = ['kB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = -1;
  do {
    value /= 1000;
    unit++;
  } while (value >= 1000 && unit < units.length - 1);
  return `${value.toFixed(value < 10 ? 1 : 0)} ${units[unit]}`;
}

/** An instant as a local date and time, e.g. "Jun 1, 2021, 6:15 AM". */
export function formatDateTime(instant: string): string {
  return new Date(instant).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

/** A calendar day (yyyy-MM-dd) like formatDay, without moving it through a time zone. */
export function formatDate(isoDate: string): string {
  const [year, month, day] = isoDate.split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString(undefined, {
    weekday: 'short',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

/** Value for `<input type="datetime-local">` from an instant, in local time. */
export function toDateTimeLocal(instant: string): string {
  const d = new Date(instant);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** An instant (ISO, UTC) from a `datetime-local` value read as local time. */
export function fromDateTimeLocal(value: string): string {
  return new Date(value).toISOString();
}

/** A video's length as "0:07", "1:05" or "1:02:03". */
export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

/** "July" for "2022-07". */
export function formatMonth(month: string): string {
  const [year, number] = month.split('-').map(Number);
  return new Date(year, number - 1, 1).toLocaleDateString(undefined, { month: 'long' });
}

/** A period as briefly as it goes: "2019", "March 2019", "Mar 2019 – Jul 2021", or with days where they matter. */
export function formatPeriod(from: string | undefined, to: string | undefined): string {
  const show = (iso: string, options: Intl.DateTimeFormatOptions) => {
    const [year, month, day] = iso.split('-').map(Number);
    return new Date(year, month - 1, day).toLocaleDateString(undefined, options);
  };
  const months = (!from || from.endsWith('-01')) && (!to || to === lastDayOfMonth(to.slice(0, 7)));
  const short: Intl.DateTimeFormatOptions = months
    ? { month: 'short', year: 'numeric' }
    : { dateStyle: 'medium' };
  if (!from || !to) {
    return from ? `Since ${show(from, short)}` : to ? `Until ${show(to, short)}` : 'All dates';
  }
  if (from === to) {
    return show(from, { dateStyle: 'medium' });
  }
  if (months && from.slice(0, 7) === to.slice(0, 7)) {
    return show(from, { month: 'long', year: 'numeric' });
  }
  const [first, last] = [from.slice(0, 4), to.slice(0, 4)];
  if (from.endsWith('-01-01') && to.endsWith('-12-31')) {
    return first === last ? first : `${first} – ${last}`;
  }
  return `${show(from, short)} – ${show(to, short)}`;
}
