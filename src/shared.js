// Données et utilitaires partagés entre l'interface citoyenne et le tableau de bord.
import { icon } from './icons.js';

export const CATEGORIES = {
  dechets:     { label: 'Déchets',      icon: icon('trash'), color: '#b45309' },
  eclairage:   { label: 'Éclairage',    icon: icon('lightbulb'), color: '#ca8a04' },
  voirie:      { label: 'Voirie',       icon: icon('cone'), color: '#dc2626' },
  eau:         { label: 'Eau',          icon: icon('droplet'), color: '#2563eb' },
  electricite: { label: 'Électricité',  icon: icon('zap'), color: '#7c3aed' },
  autre:       { label: 'Autre',        icon: icon('pin'), color: '#475569' },
};

export const STATUSES = {
  nouveau:  { label: 'Nouveau',               short: 'Nouveau' },
  en_cours: { label: 'En cours de traitement', short: 'En cours' },
  resolu:   { label: 'Résolu',                short: 'Résolu' },
};

export const SEVERITY_LABELS = ['', 'Mineure', 'Visible', 'Importante', 'Risque', 'Danger'];

// Limites approximatives de la commune de Tevragh Zeina (Nouakchott).
// À remplacer par le tracé officiel de la municipalité.
export const ZONE = [
  [18.1385, -15.9720],
  [18.1330, -15.9585],
  [18.1180, -15.9530],
  [18.1010, -15.9560],
  [18.0905, -15.9640],
  [18.0870, -15.9770],
  [18.0900, -15.9930],
  [18.1000, -16.0060],
  [18.1150, -16.0150],
  [18.1300, -16.0080],
  [18.1390, -15.9900],
];
export const ZONE_CENTER = [18.1120, -15.9820];

export function pointInZone(lat, lng) {
  let inside = false;
  for (let i = 0, j = ZONE.length - 1; i < ZONE.length; j = i++) {
    const [yi, xi] = ZONE[i];
    const [yj, xj] = ZONE[j];
    if ((yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function distanceMeters(a, b) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// Priorité = gravité × (1 + ln(nombre de personnes concernées)).
// 1 personne → ×1 ; 10 personnes → ×3,3 ; 100 personnes → ×5,6.
export function priorityScore(r) {
  return Math.round(r.severity * (1 + Math.log(Math.max(1, r.me_too_count))) * 10) / 10;
}

export function byPriority(a, b) {
  const done = (r) => (r.status === 'resolu' ? 1 : 0);
  return done(a) - done(b) || priorityScore(b) - priorityScore(a) || new Date(a.created_at) - new Date(b.created_at);
}

// Rayon de la zone affichée sur la carte : grandit avec le nombre de « Moi aussi ».
export function zoneRadius(count) {
  return 25 + 18 * Math.sqrt(Math.max(1, count));
}

// Signalement similaire déjà ouvert à proximité ?
export const DUPLICATE_RADIUS_M = 120;
export function findNearbyDuplicates(reports, { lat, lng, category }) {
  return reports
    .filter((r) => r.status !== 'resolu' && (!category || r.category === category))
    .map((r) => ({ r, d: distanceMeters({ lat, lng }, r) }))
    .filter(({ d }) => d <= DUPLICATE_RADIUS_M)
    .sort((a, b) => a.d - b.d)
    .map(({ r, d }) => ({ ...r, distance: Math.round(d) }));
}

export function timeAgo(iso) {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "à l'instant";
  if (s < 3600) return `il y a ${Math.floor(s / 60)} min`;
  if (s < 86400) return `il y a ${Math.floor(s / 3600)} h`;
  const d = Math.floor(s / 86400);
  return `il y a ${d} jour${d > 1 ? 's' : ''}`;
}

export function escapeHtml(str = '') {
  return String(str).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

export function toast(message, kind = 'info') {
  let host = document.getElementById('toasts');
  if (!host) {
    host = document.createElement('div');
    host.id = 'toasts';
    document.body.appendChild(host);
  }
  const el = document.createElement('div');
  el.className = `toast toast-${kind}`;
  el.textContent = message;
  host.appendChild(el);
  setTimeout(() => el.classList.add('out'), 3800);
  setTimeout(() => el.remove(), 4300);
}

// Petit stockage local par appareil (mes signalements, mes « Moi aussi »).
export const mine = {
  _get(key) {
    try { return JSON.parse(localStorage.getItem(key) || '[]'); } catch { return []; }
  },
  _add(key, id) {
    try {
      const set = new Set(this._get(key));
      set.add(id);
      localStorage.setItem(key, JSON.stringify([...set]));
    } catch { /* stockage indisponible */ }
  },
  reported() { return this._get('bz_mine'); },
  addReported(id) { this._add('bz_mine', id); },
  voted() { return this._get('bz_votes'); },
  addVoted(id) { this._add('bz_votes', id); },
  follows(id) { return this.reported().includes(id) || this.voted().includes(id); },
};
