import { api } from './api.js';

const KEY = 'ts_offline_queue';

export function readQueue() {
  try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; }
}

export function writeQueue(items) {
  localStorage.setItem(KEY, JSON.stringify(items));
  window.dispatchEvent(new Event('ts-queue'));
}

export function queueSize() {
  return readQueue().length;
}

export function enqueue(item) {
  const items = readQueue();
  items.push({ ...item, queued_at: new Date().toISOString() });
  writeQueue(items);
}

export async function flushQueue() {
  const items = readQueue();
  const remaining = [];
  let sent = 0;
  for (const item of items) {
    try {
      await api(item.url, { method: item.method || 'POST', body: item.body });
      sent++;
    } catch {
      remaining.push(item);
    }
  }
  writeQueue(remaining);
  return { sent, remaining: remaining.length };
}

export function isOnline() {
  return navigator.onLine;
}
