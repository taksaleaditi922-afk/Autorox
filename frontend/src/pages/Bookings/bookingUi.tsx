import { Chip } from '@mui/material';

export const STATUS_META: Record<string, { label: string; color: 'primary' | 'success' | 'warning' | 'default' | 'error' | 'info' }> = {
  new: { label: 'New', color: 'primary' },
  confirmed: { label: 'Confirmed', color: 'warning' },
  converted: { label: 'Job card made', color: 'success' },
  cancelled: { label: 'Cancelled', color: 'default' },
};

export function BookingStatusChip({ status, size = 'small' }: { status: string; size?: 'small' | 'medium' }) {
  const meta = STATUS_META[status] || { label: status, color: 'default' as const };
  return <Chip size={size} label={meta.label} color={meta.color} variant={status === 'cancelled' ? 'outlined' : 'filled'} />;
}

const IST: Intl.DateTimeFormatOptions = { timeZone: 'Asia/Kolkata' };

/** "Tue, 31 Dec · 11:30 am" in India time. */
export function formatSlot(value?: string | null) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const day = date.toLocaleDateString('en-IN', { ...IST, weekday: 'short', day: 'numeric', month: 'short' });
  const time = date.toLocaleTimeString('en-IN', { ...IST, hour: 'numeric', minute: '2-digit' });
  return `${day} · ${time}`;
}

export function slotHint(value?: string | null) {
  if (!value) return '';
  const diff = new Date(value).getTime() - Date.now();
  const days = Math.round(diff / 86400000);
  const hours = Math.round(diff / 3600000);
  if (Math.abs(hours) < 24) return hours >= 0 ? (hours === 0 ? 'now' : `in ${hours} h`) : `${-hours} h ago`;
  return days >= 0 ? `in ${days} day${days === 1 ? '' : 's'}` : `${-days} day${days === -1 ? '' : 's'} ago`;
}

export function timeAgo(value?: string | null) {
  if (!value) return 'never';
  const minutes = Math.round((Date.now() - new Date(value).getTime()) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return `${Math.round(hours / 24)} day(s) ago`;
}

/** For <input type="datetime-local">, in India time. */
export function toLocalInput(value?: string | null) {
  if (!value) return '';
  const date = new Date(new Date(value).getTime() + 5.5 * 3600000);
  return date.toISOString().slice(0, 16);
}
export function fromLocalInput(value: string) {
  return value ? new Date(`${value}:00+05:30`).toISOString() : null;
}

export const vehicleLine = (v: any) => [v?.make, v?.model, v?.fuelType].filter(Boolean).join(' · ') || v?.label || '';
