// Couche de données : Supabase si configuré, sinon mode démo local
// (localStorage + BroadcastChannel pour le « temps réel » entre onglets).
import { createClient } from '@supabase/supabase-js';

const URL = import.meta.env.VITE_SUPABASE_URL;
const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const supabase = URL && KEY ? createClient(URL, KEY) : null;
export const DEMO = !supabase;

// ---------------------------------------------------------------- Supabase
const remote = {
  async list() {
    const { data, error } = await supabase.from('reports').select('*').order('created_at', { ascending: false });
    if (error) throw error;
    return data;
  },
  async create(report, photoBlob) {
    let photo_url = null;
    if (photoBlob) {
      const path = `${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}.jpg`;
      const { error: upErr } = await supabase.storage.from('photos').upload(path, photoBlob, { contentType: 'image/jpeg' });
      if (upErr) throw upErr;
      photo_url = supabase.storage.from('photos').getPublicUrl(path).data.publicUrl;
    }
    const { data, error } = await supabase.from('reports').insert({ ...report, photo_url }).select().single();
    if (error) throw error;
    return data;
  },
  async meToo(id) {
    const { data, error } = await supabase.rpc('me_too', { report_id: id });
    if (error) throw error;
    return data;
  },
  async setStatus(id, status) {
    const { data, error } = await supabase.from('reports').update({ status }).eq('id', id).select().single();
    if (error) throw error;
    return data;
  },
  subscribe(onChange) {
    const channel = supabase
      .channel('reports-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'reports' }, (payload) => {
        onChange(payload.eventType === 'DELETE' ? { type: 'delete', report: payload.old } : { type: payload.eventType === 'INSERT' ? 'insert' : 'update', report: payload.new, old: payload.old });
      })
      .subscribe();
    return () => supabase.removeChannel(channel);
  },
};

// ---------------------------------------------------------------- Démo locale
const LS_KEY = 'bz_demo_reports_v1';
const bc = 'BroadcastChannel' in window ? new BroadcastChannel('belle-zeina') : null;
const listeners = new Set();

function readAll() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (raw) return JSON.parse(raw);
  } catch { /* ignore */ }
  const seeded = seed();
  writeAll(seeded);
  return seeded;
}
function writeAll(list) {
  try { localStorage.setItem(LS_KEY, JSON.stringify(list)); } catch { /* quota */ }
}
function emit(evt) {
  listeners.forEach((fn) => fn(evt));
  bc?.postMessage(evt);
}
bc?.addEventListener('message', (e) => listeners.forEach((fn) => fn(e.data)));

function blobToDataUrl(blob) {
  return new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => res(fr.result);
    fr.onerror = rej;
    fr.readAsDataURL(blob);
  });
}

const local = {
  async list() { return readAll(); },
  async create(report, photoBlob) {
    const now = new Date().toISOString();
    const r = {
      id: crypto.randomUUID(), created_at: now, updated_at: now,
      status: 'nouveau', me_too_count: 1,
      photo_url: photoBlob ? await blobToDataUrl(photoBlob) : null,
      ...report,
    };
    writeAll([r, ...readAll()]);
    emit({ type: 'insert', report: r });
    return r;
  },
  async meToo(id) {
    const list = readAll();
    const r = list.find((x) => x.id === id);
    if (!r || r.status === 'resolu') return null;
    const old = { ...r };
    r.me_too_count += 1;
    r.updated_at = new Date().toISOString();
    writeAll(list);
    emit({ type: 'update', report: r, old });
    return r;
  },
  async setStatus(id, status) {
    const list = readAll();
    const r = list.find((x) => x.id === id);
    if (!r) return null;
    const old = { ...r };
    r.status = status;
    r.updated_at = new Date().toISOString();
    writeAll(list);
    emit({ type: 'update', report: r, old });
    return r;
  },
  subscribe(onChange) {
    listeners.add(onChange);
    return () => listeners.delete(onChange);
  },
};

export function resetDemo() {
  try { localStorage.removeItem(LS_KEY); } catch { /* ignore */ }
  const list = readAll();
  emit({ type: 'reset' });
  return list;
}

function seed() {
  const ago = (h) => new Date(Date.now() - h * 3600_000).toISOString();
  const S = (lat, lng, category, severity, description, me_too_count, status, h) => ({
    id: crypto.randomUUID(), lat, lng, category, severity, description, me_too_count, status,
    photo_url: null, ai_generated: true, created_at: ago(h), updated_at: ago(Math.max(0, h - 2)),
  });
  return [
    S(18.1012, -15.9752, 'electricite', 5, 'Câble électrique tombé au sol près d’un trottoir, à proximité d’une école.', 14, 'nouveau', 5),
    S(18.1095, -15.9818, 'dechets', 4, 'Dépôt sauvage important d’ordures ménagères sur un terrain vague, odeurs fortes.', 37, 'en_cours', 30),
    S(18.1180, -15.9740, 'voirie', 4, 'Nid-de-poule profond au milieu de la chaussée sur un axe fréquenté.', 22, 'nouveau', 20),
    S(18.0968, -15.9690, 'eclairage', 3, 'Trois lampadaires consécutifs éteints, rue plongée dans le noir la nuit.', 9, 'nouveau', 48),
    S(18.1254, -15.9902, 'eau', 4, 'Fuite d’eau importante sur une canalisation, l’eau s’accumule sur la route.', 18, 'en_cours', 12),
    S(18.1060, -15.9930, 'dechets', 2, 'Benne à ordures pleine, quelques sacs déposés à côté.', 3, 'nouveau', 3),
    S(18.1305, -15.9780, 'voirie', 2, 'Sable envahissant une partie de la route, ralentit la circulation.', 6, 'nouveau', 72),
    S(18.1140, -16.0020, 'eclairage', 2, 'Lampadaire qui clignote à un carrefour.', 2, 'nouveau', 8),
    S(18.0935, -15.9840, 'eau', 3, 'Eaux stagnantes depuis plusieurs jours devant des habitations.', 11, 'resolu', 120),
    S(18.1220, -15.9620, 'dechets', 3, 'Ordures dispersées autour d’un marché.', 8, 'resolu', 96),
  ];
}

export const store = DEMO ? local : remote;
