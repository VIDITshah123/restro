import { clsx } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs) {
  return twMerge(clsx(inputs))
}

const parseUtcDate = (dateString) => {
  if (!dateString) return null;
  const s = String(dateString).trim();
  if (s.endsWith('Z') || /[+-]\d{2}:?\d{2}$/.test(s)) {
    return new Date(s);
  }
  return new Date(s.replace(' ', 'T') + 'Z');
};

export function toIST(dateString) {
  const d = parseUtcDate(dateString);
  if (!d || Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', { 
    timeZone: 'Asia/Kolkata', 
    hour: '2-digit', 
    minute: '2-digit', 
    hour12: true 
  });
}

export function getISTHour(dateString) {
  const d = parseUtcDate(dateString);
  if (!d || Number.isNaN(d.getTime())) return 0;
  const istStr = d.toLocaleString('en-US', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    hour12: false
  });
  return (parseInt(istStr, 10) || 0) % 24;
}

export function toISTFull(dateString) {
  const d = parseUtcDate(dateString);
  if (!d || Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', { 
    timeZone: 'Asia/Kolkata', 
    day: '2-digit', 
    month: 'short', 
    hour: '2-digit', 
    minute: '2-digit', 
    hour12: true 
  });
}

