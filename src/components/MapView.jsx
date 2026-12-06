import { useEffect, useRef } from 'react';
import L from 'leaflet';

const COLORS = { active: '#0f9f6e', alert: '#e11d48', offline: '#64748b', brand: '#4f46e5' };

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export default function MapView({
  center = [-0.8135, 103.4625],
  zoom = 12,
  markers = [],
  polygons = [],
  route = [],
  visits = [],
  height = 560,
  focus = null,
  fitKey = 'default',
  onMarkerClick,
  showAttribution = true,
}) {
  const el = useRef(null);
  const mapRef = useRef(null);
  const layerRef = useRef(null);
  const lastFit = useRef(null);
  const clickRef = useRef(onMarkerClick);
  clickRef.current = onMarkerClick;

  useEffect(() => {
    if (!el.current || mapRef.current) return;
    const map = L.map(el.current, { zoomControl: true, attributionControl: showAttribution }).setView(center, zoom);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap',
    }).addTo(map);
    layerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;
    setTimeout(() => map.invalidateSize(), 80);
    return () => { map.remove(); mapRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerRef.current;
    if (!map || !group) return;
    group.clearLayers();
    const bounds = [];

    polygons.forEach((p) => {
      if (!p.geometri) return;
      const latlngs = (p.geometri.coordinates?.[0] || []).map(([lng, lat]) => [lat, lng]);
      if (!latlngs.length) return;
      const poly = L.polygon(latlngs, {
        color: p.color || COLORS.brand,
        weight: p.weight || 1.6,
        fillColor: p.fillColor || COLORS.brand,
        fillOpacity: p.fillOpacity ?? 0.07,
        dashArray: p.dashArray || null,
      }).addTo(group);
      if (p.label) poly.bindTooltip(esc(p.label), { sticky: true, direction: 'top', opacity: 0.9 });
      latlngs.forEach((ll) => bounds.push(ll));
    });

    if (route.length > 1) {
      L.polyline(route, { color: '#ffffff', weight: 7, opacity: 0.9, lineCap: 'round' }).addTo(group);
      L.polyline(route, { color: COLORS.brand, weight: 3.4, opacity: 0.95, lineCap: 'round' }).addTo(group);
      route.forEach((ll) => bounds.push(ll));
    }

    visits.forEach((v) => {
      if (v.lat == null || v.lng == null) return;
      const color = v.status_kunjungan === 'berhasil' ? '#0f9f6e' : v.status_kunjungan === 'menolak' ? '#e11d48' : '#d97706';
      L.circleMarker([v.lat, v.lng], {
        radius: 5.5, color: '#fff', weight: 1.6, fillColor: color, fillOpacity: 1,
      }).addTo(group).bindPopup(
        `<b>${esc(v.nama_target || v.kode_target)}</b><br/>${esc(v.status_kunjungan)}<br/><span style="color:#64748b">${esc(v.catatan || '')}</span>`
      );
      bounds.push([v.lat, v.lng]);
    });

    markers.forEach((m) => {
      if (m.lat == null || m.lng == null) return;
      const color = m.alert ? COLORS.alert : m.online ? COLORS.active : COLORS.offline;
      const marker = L.circleMarker([m.lat, m.lng], {
        radius: m.radius || 9, color: '#fff', weight: 2.4, fillColor: color, fillOpacity: 1,
      }).addTo(group);
      if (m.popup) marker.bindPopup(m.popup);
      marker.on('click', () => clickRef.current?.(m));
      bounds.push([m.lat, m.lng]);
    });

    if (fitKey && bounds.length && lastFit.current !== fitKey) {
      try { map.fitBounds(bounds, { padding: [36, 36], maxZoom: 15 }); } catch { /* ignore */ }
      lastFit.current = fitKey;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [markers, polygons, route, visits, fitKey]);

  useEffect(() => {
    if (focus && mapRef.current) {
      mapRef.current.flyTo([focus.lat, focus.lng], focus.zoom || 15, { duration: 0.7 });
    }
  }, [focus]);

  return <div ref={el} className="map" style={{ height }} />;
}
