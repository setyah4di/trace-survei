export const pad = (n) => String(n).padStart(2, '0');

export function todayKey(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function monthKey(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

export function fmtDate(value, opts = {}) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', ...opts });
}

export function fmtDateLong(value) {
  if (!value) return '—';
  const d = new Date(value);
  return d.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

export function fmtTime(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }).replace('.', ':');
}

export function timeAgo(value) {
  if (!value) return '—';
  const mins = Math.max(0, Math.round((Date.now() - new Date(value).getTime()) / 60000));
  if (mins < 1) return 'baru saja';
  if (mins < 60) return `${mins} mnt lalu`;
  const h = Math.floor(mins / 60);
  if (h < 24) return `${h} jam lalu`;
  return `${Math.floor(h / 24)} hari lalu`;
}

export function duration(start, end) {
  if (!start) return '—';
  const ms = (end ? new Date(end) : new Date()) - new Date(start);
  const m = Math.max(0, Math.round(ms / 60000));
  return `${Math.floor(m / 60)}j ${pad(m % 60)}m`;
}

export function initials(name = '') {
  return name.split(' ').filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase();
}

export function statusVisit(s) {
  return {
    berhasil: { label: 'Berhasil', tone: 'green' },
    tidak_ditemui: { label: 'Tidak ditemui', tone: 'amber' },
    menolak: { label: 'Menolak', tone: 'red' },
  }[s] || { label: s, tone: 'gray' };
}

export function statusAlert(s) {
  return {
    baru: { label: 'Baru', tone: 'red' },
    ditindaklanjuti: { label: 'Ditindaklanjuti', tone: 'amber' },
    selesai: { label: 'Selesai', tone: 'green' },
  }[s] || { label: s, tone: 'gray' };
}

export const alertLabel = {
  luar_wilayah: 'Di luar wilayah',
  tanpa_data: 'Tanpa data',
  gps_mati: 'GPS mati',
  mock_location: 'Lokasi palsu',
  baterai_rendah: 'Baterai rendah',
};

export const roleLabel = {
  admin: 'Admin Sistem',
  pimpinan: 'Pimpinan',
  pml: 'PML',
  pcl: 'PCL',
};

export const typeLabel = { pegawai: 'Pegawai', mitra: 'Mitra' };

export const numberFmt = (n) => new Intl.NumberFormat('id-ID').format(n || 0);

export function cls(...a) {
  return a.filter(Boolean).join(' ');
}

export const daysOfWeek = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

export function lastNDays(n) {
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    out.push({ key: todayKey(d), label: daysOfWeek[d.getDay()], date: d });
  }
  return out;
}
