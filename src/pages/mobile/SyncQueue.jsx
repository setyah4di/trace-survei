import { useEffect, useState } from 'react';
import Icon from '../../components/Icons.jsx';
import { Empty, notify } from '../../components/UI.jsx';
import { flushQueue, readQueue, writeQueue } from '../../offline.js';
import { fmtTime } from '../../utils.js';

const describe = (item) => {
  if (item.body?.points?.length) return `${item.body.points.length} titik lokasi`;
  if (item.url === '/visits') return `Kunjungan · ${item.body?.nama_target || item.body?.kode_target || 'tanpa nama'}`;
  return item.url;
};

export default function SyncQueue() {
  const [items, setItems] = useState(readQueue());
  const [busy, setBusy] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);
  const [result, setResult] = useState(null);

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    const q = () => setItems(readQueue());
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    window.addEventListener('ts-queue', q);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
      window.removeEventListener('ts-queue', q);
    };
  }, []);

  const flush = async () => {
    setBusy(true);
    try {
      const res = await flushQueue();
      setItems(readQueue());
      setResult(res);
      notify(res.remaining ? `${res.sent} terkirim, ${res.remaining} masih gagal.` : `${res.sent} data terkirim.`, res.remaining ? 'error' : 'success');
    } finally { setBusy(false); }
  };

  const remove = (index) => {
    const next = readQueue().filter((_, i) => i !== index);
    writeQueue(next);
    setItems(next);
  };

  return (
    <>
      <div style={{ marginBottom: 13 }}>
        <div style={{ fontSize: 18, fontWeight: 750, letterSpacing: '-.3px' }}>Antrean Sinkron</div>
        <div className="m-muted">Data yang belum terkirim ke server karena sinyal terputus.</div>
      </div>

      <div className={`m-card ${online ? '' : 'track-card'}`} style={online ? { background: '#e7f8f1', borderColor: '#bbf0dd' } : {}}>
        <div className="m-row">
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <Icon name={online ? 'sync' : 'wifiOff'} size={16} />
            <div style={{ fontSize: 12, fontWeight: 650 }}>{online ? 'Terhubung ke internet' : 'Tidak ada koneksi'}</div>
          </div>
          <span className={`status-pill ${online ? 'live' : 'off'}`}>{online ? 'ONLINE' : 'OFFLINE'}</span>
        </div>
        <div className="m-muted" style={{ marginTop: 4 }}>
          {items.length} data menunggu · pengiriman ulang aman, titik lokasi memakai kunci unik.
        </div>
      </div>

      {result && (
        <div className="m-card" style={{ background: result.remaining ? '#fff5e6' : '#e7f8f1', borderColor: 'transparent' }}>
          <div style={{ fontSize: 12, fontWeight: 650 }}>
            {result.sent} terkirim · {result.remaining} tersisa
          </div>
        </div>
      )}

      <div className="m-card">
        {!items.length && <Empty text="Antrean kosong. Semua data sudah terkirim." icon="check" />}
        {items.map((item, i) => (
          <div className="m-list-item" key={`${item.queued_at}-${i}`}>
            <div className="alert-icon blue" style={{ width: 30, height: 30, flexBasis: 30 }}>
              <Icon name={item.body?.points ? 'pin' : 'clipboard'} size={14} />
            </div>
            <div style={{ minWidth: 0 }}>
              <div className="t">{describe(item)}</div>
              <div className="s">Antre sejak {fmtTime(item.queued_at)} · {new Date(item.queued_at).toLocaleDateString('id-ID')}</div>
            </div>
            <button className="btn btn-sm btn-ghost" style={{ marginLeft: 'auto' }} onClick={() => remove(i)} aria-label="Hapus">
              <Icon name="x" size={14} />
            </button>
          </div>
        ))}
      </div>

      <button className="btn btn-primary btn-block" disabled={!items.length || busy || !online} onClick={flush} style={{ marginTop: 13 }}>
        <Icon name="sync" /> {busy ? 'Mengirim…' : 'Kirim semua sekarang'}
      </button>
      {!online && <div className="m-muted" style={{ textAlign: 'center', marginTop: 8 }}>Sambungkan internet untuk mengirim antrean.</div>}
    </>
  );
}
