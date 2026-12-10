// Carte Leaflet limitée à Tevragh Zeina + rendu des signalements.
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { icon } from './icons.js';
import { CATEGORIES, STATUSES, ZONE, ZONE_CENTER, zoneRadius, escapeHtml } from './shared.js';

export function createMap(el, { zoom = 14 } = {}) {
  const bounds = L.latLngBounds(ZONE).pad(0.35);
  const map = L.map(el, {
    center: ZONE_CENTER,
    zoom,
    minZoom: 13,
    maxBounds: bounds,
    maxBoundsViscosity: 0.9,
    zoomControl: false,
  });
  L.control.zoom({ position: 'bottomright' }).addTo(map);
  // Retire « Leaflet » et le drapeau ; la mention OpenStreetMap reste (obligatoire, en petit).
  map.attributionControl.setPrefix(false);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; OpenStreetMap',
  }).addTo(map);

  // Masque grisé hors de la commune
  const world = [[90, -180], [90, 180], [-90, 180], [-90, -180]];
  L.polygon([world, ZONE], { stroke: false, fillColor: '#0f172a', fillOpacity: 0.28, interactive: false }).addTo(map);
  L.polygon(ZONE, { color: '#0b7a4b', weight: 2.5, dashArray: '6 6', fill: false, interactive: false }).addTo(map);

  map.fitBounds(L.latLngBounds(ZONE), { padding: [10, 10] });
  return map;
}

// Gère les couches (cercle d'emprise + pastille) de chaque signalement.
export class ReportLayer {
  constructor(map, { onClick, popup } = {}) {
    this.map = map;
    this.group = L.layerGroup().addTo(map);
    this.items = new Map();
    this.onClick = onClick;
    this.popup = popup;
  }

  upsert(r, { visible = true, pulse = false } = {}) {
    this.remove(r.id);
    if (!visible) return;
    const cat = CATEGORIES[r.category] || CATEGORIES.autre;
    const resolved = r.status === 'resolu';
    const color = resolved ? '#16a34a' : cat.color;

    const circle = L.circle([r.lat, r.lng], {
      radius: zoneRadius(r.me_too_count),
      color,
      weight: 1.5,
      fillColor: color,
      fillOpacity: resolved ? 0.12 : 0.22 + Math.min(0.25, r.severity * 0.04),
      className: pulse ? 'pulse' : '',
    });

    const pinIcon = L.divIcon({
      className: '',
      html: `<div class="pin ${resolved ? 'pin-ok' : ''} st-${r.status}" style="--c:${color}">
               ${resolved ? icon('check') : cat.icon}
               ${r.me_too_count > 1 ? `<i>${r.me_too_count}</i>` : ''}
             </div>`,
      iconSize: [34, 34],
      iconAnchor: [17, 17],
    });
    const marker = L.marker([r.lat, r.lng], { icon: pinIcon, riseOnHover: true });

    if (this.popup) {
      marker.bindPopup(() => this.popup(r), { maxWidth: 280, minWidth: 240 });
    }
    if (this.onClick) {
      marker.on('click', () => this.onClick(r));
      circle.on('click', () => this.onClick(r));
    }
    circle.addTo(this.group);
    marker.addTo(this.group);
    this.items.set(r.id, { circle, marker });
  }

  remove(id) {
    const it = this.items.get(id);
    if (!it) return;
    this.group.removeLayer(it.circle);
    this.group.removeLayer(it.marker);
    this.items.delete(id);
  }

  clear() {
    this.group.clearLayers();
    this.items.clear();
  }

  open(id) {
    const it = this.items.get(id);
    if (!it) return;
    this.map.flyTo(it.marker.getLatLng(), Math.max(this.map.getZoom(), 16), { duration: 0.6 });
    if (this.popup) setTimeout(() => it.marker.openPopup(), 650);
  }
}

export function statusBadge(status) {
  return `<span class="badge st-${status}">${escapeHtml(STATUSES[status]?.short || status)}</span>`;
}

export function severityDots(n) {
  return `<span class="sev" title="Gravité ${n}/5">${[1, 2, 3, 4, 5].map((i) => `<i class="${i <= n ? 'on' : ''}"></i>`).join('')}</span>`;
}

export { L };
