import './style.css';
import { store, DEMO } from './store.js';
import { icon } from './icons.js';
import { createMap, ReportLayer, statusBadge, severityDots } from './mapview.js';
import {
  CATEGORIES, STATUSES, SEVERITY_LABELS, priorityScore, byPriority, timeAgo, escapeHtml, toast,
} from './shared.js';

const $ = (s) => document.querySelector(s);
let reports = [];
let filterStatus = 'open';
let filterCat = '';
let selected = null;
const fresh = new Set(); // ids récemment arrivés/modifiés (surbrillance)

const HIGH_PRIORITY = 10;

const map = createMap($('#map'), { zoom: 13 });
const layer = new ReportLayer(map, { onClick: (r) => select(r.id, { scroll: true }) });

Object.entries(CATEGORIES).forEach(([k, c]) => {
  $('#f-cat').insertAdjacentHTML('beforeend', `<option value="${k}">${c.label}</option>`);
});
$('#f-cat').addEventListener('change', (e) => { filterCat = e.target.value; render(); });
$('#f-status').addEventListener('click', (e) => {
  const b = e.target.closest('[data-v]');
  if (!b) return;
  filterStatus = b.dataset.v;
  document.querySelectorAll('#f-status button').forEach((x) => x.classList.toggle('on', x === b));
  render();
});

function visible(r) {
  if (filterCat && r.category !== filterCat) return false;
  if (filterStatus === 'all') return true;
  if (filterStatus === 'open') return r.status !== 'resolu';
  return r.status === filterStatus;
}

function render() {
  const list = reports.filter(visible).sort(byPriority);

  const open = reports.filter((r) => r.status !== 'resolu');
  $('#k-open').textContent = open.length;
  $('#k-high').textContent = open.filter((r) => priorityScore(r) >= HIGH_PRIORITY).length;
  $('#k-progress').textContent = reports.filter((r) => r.status === 'en_cours').length;
  $('#k-resolved').textContent = reports.filter((r) => r.status === 'resolu').length;
  $('#k-people').textContent = reports.reduce((s, r) => s + r.me_too_count, 0);

  $('#queue').innerHTML = list.length ? list.map((r, i) => row(r, i + 1)).join('') : '<li class="empty">Aucun signalement pour ce filtre.</li>';

  layer.clear();
  list.forEach((r) => layer.upsert(r, { pulse: fresh.has(r.id) }));
}

function row(r, rank) {
  const cat = CATEGORIES[r.category] || CATEGORIES.autre;
  const score = priorityScore(r);
  const level = r.status === 'resolu' ? 'done' : score >= HIGH_PRIORITY ? 'high' : score >= 5 ? 'mid' : 'low';
  return `
  <li class="card prio-${level} ${selected === r.id ? 'sel' : ''} ${fresh.has(r.id) ? 'flash' : ''}" data-id="${r.id}">
    <div class="rank">${r.status === 'resolu' ? icon('check') : rank}</div>
    ${r.photo_url ? `<img class="thumb" src="${escapeHtml(r.photo_url)}" alt="" loading="lazy" />` : `<div class="thumb noimg" style="--c:${cat.color}">${cat.icon}</div>`}
    <div class="info">
      <div class="row">
        <b class="cat" style="--c:${cat.color}">${cat.icon} ${cat.label}</b>
        <span class="score" title="Score de priorité">${icon('flag')} ${score}</span>
      </div>
      <div class="desc clamp">${escapeHtml(r.description)}</div>
      <div class="meta">
        <span>${severityDots(r.severity)} ${SEVERITY_LABELS[r.severity]}</span>
        <span>${icon('users')} ${r.me_too_count}</span>
        <span>${icon('clock')} ${timeAgo(r.created_at)}</span>
        ${r.ai_generated ? '<span class="ai-tag">IA</span>' : ''}
      </div>
    </div>
    <div class="actions">
      ${statusBadge(r.status)}
      <div class="status-btns">
        ${Object.keys(STATUSES).map((s) => `<button data-status="${s}" class="${r.status === s ? 'on' : ''} s-${s}" title="${STATUSES[s].label}">${STATUSES[s].short}</button>`).join('')}
      </div>
    </div>
  </li>`;
}

$('#queue').addEventListener('click', async (e) => {
  const li = e.target.closest('[data-id]');
  if (!li) return;
  const id = li.dataset.id;
  const btn = e.target.closest('[data-status]');
  if (btn) {
    const status = btn.dataset.status;
    const r = reports.find((x) => x.id === id);
    if (!r || r.status === status) return;
    btn.disabled = true;
    try {
      const updated = await store.setStatus(id, status);
      upsert(updated);
      toast(`Statut mis à jour : ${STATUSES[status].label}. Les citoyens sont notifiés.`, status === 'resolu' ? 'ok' : 'info');
    } catch (err) {
      console.error(err);
      toast('Mise à jour impossible (droits ou connexion).', 'err');
      btn.disabled = false;
    }
    return;
  }
  select(id);
});

function select(id, { scroll = false } = {}) {
  selected = id;
  document.querySelectorAll('#queue .card').forEach((c) => c.classList.toggle('sel', c.dataset.id === id));
  layer.open(id);
  if (scroll) document.querySelector(`#queue [data-id="${id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function upsert(r) {
  const i = reports.findIndex((x) => x.id === r.id);
  if (i >= 0) reports[i] = r; else reports.unshift(r);
  render();
}

function markFresh(id) {
  fresh.add(id);
  setTimeout(() => { fresh.delete(id); render(); }, 4000);
}

store.subscribe(async (evt) => {
  if (evt.type === 'reset') { reports = await store.list(); return render(); }
  if (evt.type === 'delete') { reports = reports.filter((r) => r.id !== evt.report.id); return render(); }
  const r = evt.report;
  const prev = reports.find((x) => x.id === r.id);
  if (evt.type === 'insert') {
    toast(`Nouveau signalement : ${CATEGORIES[r.category]?.label} (gravité ${r.severity}/5)`);
    markFresh(r.id);
  } else if (prev && r.me_too_count > prev.me_too_count) {
    toast(`« Moi aussi » sur ${CATEGORIES[r.category]?.label} — ${r.me_too_count} personnes`);
    markFresh(r.id);
  }
  upsert(r);
});

if (DEMO) $('#demo-banner').hidden = false;

store.list().then((list) => { reports = list; render(); }).catch((e) => {
  console.error(e);
  toast('Impossible de charger les signalements.', 'err');
});

setInterval(render, 60_000); // rafraîchit les « il y a … »
