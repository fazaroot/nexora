export function formatNumber(value: number | null | undefined, digits = 2) {
  if (value === null || value === undefined || !Number.isFinite(value)) return 'Tidak tersedia';
  return new Intl.NumberFormat('id-ID', { maximumFractionDigits: digits, minimumFractionDigits: digits }).format(value);
}

export function formatUsd(value: number | null | undefined) {
  if (value === null || value === undefined || !Number.isFinite(value)) return 'Tidak tersedia';
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: value >= 1000 ? 0 : 2 }).format(value);
}

export function formatCompactUsd(value: number | null | undefined) {
  if (value === null || value === undefined || !Number.isFinite(value)) return 'Tidak tersedia';
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 2 }).format(value);
}

export function formatDateTime(value?: string | null) {
  if (!value) return 'Belum ada';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

export function timeAgo(value?: string | null) {
  if (!value) return 'belum pernah';
  const diff = Date.now() - new Date(value).getTime();
  if (!Number.isFinite(diff)) return value;
  const seconds = Math.max(0, Math.floor(diff / 1000));
  if (seconds < 60) return `${seconds} dtk lalu`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} mnt lalu`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} jam lalu`;
  return `${Math.floor(hours / 24)} hari lalu`;
}

export function isStale(fetchedAt: string, maxAgeMs = 5 * 60 * 1000) {
  return Date.now() - new Date(fetchedAt).getTime() > maxAgeMs;
}

export function bytesLabel(bytes: number | null | undefined) {
  if (bytes === null || bytes === undefined) return 'Tidak tersedia';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit += 1; }
  return `${value.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
}

export function uptimeLabel(seconds: number | null | undefined) {
  if (!seconds) return 'Tidak tersedia';
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return `${days} hari ${hours} jam ${minutes} mnt`;
}

export function escapeHtml(value: string) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function renderMarkdown(markdown: string) {
  const lines = markdown.split('\n');
  let html = '';
  let inList = false;
  for (const rawLine of lines) {
    const line = escapeHtml(rawLine)
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/`(.+?)`/g, '<code>$1</code>');
    if (line.startsWith('# ')) { if (inList) { html += '</ul>'; inList = false; } html += `<h1>${line.slice(2)}</h1>`; }
    else if (line.startsWith('## ')) { if (inList) { html += '</ul>'; inList = false; } html += `<h2>${line.slice(3)}</h2>`; }
    else if (line.startsWith('- ')) { if (!inList) { html += '<ul>'; inList = true; } html += `<li>${line.slice(2)}</li>`; }
    else if (line.trim()) { if (inList) { html += '</ul>'; inList = false; } html += `<p>${line}</p>`; }
  }
  if (inList) html += '</ul>';
  return html || '<p class="faint">Catatan kosong.</p>';
}

export function toLocalInputValue(date: Date) {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function addMinutes(date: Date, minutes: number) { return new Date(date.getTime() + minutes * 60000); }

export function expandRecurring(startIso: string, recurrence: string, limit = 8) {
  const start = new Date(startIso);
  if (Number.isNaN(start.getTime()) || recurrence === 'none') return [start];
  const result: Date[] = [];
  for (let i = 0; i < limit; i += 1) {
    const next = new Date(start);
    if (recurrence === 'daily') next.setDate(start.getDate() + i);
    if (recurrence === 'weekly') next.setDate(start.getDate() + i * 7);
    if (recurrence === 'monthly') next.setMonth(start.getMonth() + i);
    result.push(next);
  }
  return result;
}
