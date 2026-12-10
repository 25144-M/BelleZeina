import './style.css';
import { store, DEMO, resetDemo } from './store.js';
import { icon } from './icons.js';
import { analyzePhoto, compressImage } from './ai.js';
import { createMap, ReportLayer, statusBadge, severityDots, L } from './mapview.js';
import {
  CATEGORIES, STATUSES, SEVERITY_LABELS, pointInZone, findNearbyDuplicates,
  timeAgo, escapeHtml, toast, mine,
} from './shared.js';

const $ = (s) => document.querySelector(s);
let reports = [];
let draft = null; // { lat, lng, blob, previewUrl, ai, category, severity, description }
let draftMarker = null;

// ---------------------------------------------------------------- Carte
const map = createMap($('#map'));
const layer = new ReportLayer(map, { popup: popupFor });

map.on('click', (e) => {
  if (!$('#mine-panel').hidden) return closeMine();
  const { lat, lng } = e.latlng;
  if (!pointInZone(lat, lng)) {
    toast('Ce point est hors de Tevragh Zeina. Touchez à l’intérieur de la zone.', 'warn');
    return;
  }
  startDraft(lat, lng);
});

function render() {
  const showResolved = $('#show-resolved').checked;
  layer.clear();
  reports.forEach((r) => layer.upsert(r, { visible: showResolved || r.status !== 'resolu' }));
  updateStats();
  renderMine();
}

function updateStats() {
  const c = (s) => reports.filter((r) => r.status === s).length;
  $('#s-new').textContent = c('nouveau');
  $('#s-progress').textContent = c('en_cours');
  $('#s-resolved').textContent = c('resolu');
  const n = reports.filter((r) => mine.follows(r.id)).length;
  $('#mine-count').textContent = n;
}

$('#show-resolved').addEventListener('change', render);

// ---------------------------------------------------------------- Popup d'un signalement
function popupFor(r) {
  const cat = CATEGORIES[r.category] || CATEGORIES.autre;
  const el = document.createElement('div');
  el.className = 'popup';
  const followed = mine.follows(r.id);
  el.innerHTML = `
    ${r.photo_url ? `<img src="${escapeHtml(r.photo_url)}" alt="" />` : `<div class="noimg" style="--c:${cat.color}">${cat.icon}</div>`}
    <div class="row"><b class="cat" style="--c:${cat.color}">${cat.icon} ${cat.label}</b>${statusBadge(r.status)}</div>
    <p>${escapeHtml(r.description)}</p>
    <div class="row muted small"><span>${severityDots(r.severity)} ${SEVERITY_LABELS[r.severity]}</span><span>${timeAgo(r.created_at)}</span></div>
    <div class="row"><span class="count">${icon('users')} <b>${r.me_too_count}</b> personne${r.me_too_count > 1 ? 's' : ''} concernée${r.me_too_count > 1 ? 's' : ''}</span></div>
    ${r.status === 'resolu'
      ? '<div class="ok-note">' + icon('check') + ' Problème résolu par la municipalité</div>'
      : followed
        ? '<button class="btn block" disabled>' + icon('check') + ' Vous suivez ce signalement</button>'
        : '<button class="btn primary block" data-metoo>' + icon('userPlus') + ' Moi aussi</button>'}
  `;
  el.querySelector('[data-metoo]')?.addEventListener('click', () => doMeToo(r.id));
  return el;
}

async function doMeToo(id) {
  try {
    const r = await store.meToo(id);
    if (!r) return toast('Ce signalement est déjà résolu.', 'warn');
    mine.addVoted(id);
    upsertLocal(r);
    map.closePopup();
    closeSheet();
    toast(`Merci ! ${r.me_too_count} personnes concernées. Vous serez notifié des mises à jour.`, 'ok');
  } catch (e) {
    console.error(e);
    toast('Impossible d’enregistrer. Vérifiez votre connexion.', 'err');
  }
}

// ---------------------------------------------------------------- Nouveau signalement
function startDraft(lat, lng) {
  draft = { lat, lng };
  if (draftMarker) draftMarker.remove();
  draftMarker = L.marker([lat, lng], {
    icon: L.divIcon({ className: '', html: '<div class="pin pin-draft">' + icon('plus') + '</div>', iconSize: [34, 34], iconAnchor: [17, 17] }),
    interactive: false,
  }).addTo(map);
  $('#hint').hidden = true;
  stepPhoto();
}

function stepPhoto() {
  const nearby = findNearbyDuplicates(reports, draft);
  openSheet(`
    <h2>Signaler un problème ici</h2>
    <p class="muted">Une photo suffit : l’IA identifie le type de problème, sa gravité et rédige la description.</p>
    <button class="btn primary big block" id="take-photo">${icon('camera')} Prendre une photo</button>
    ${nearby.length ? `
      <div class="dupes">
        <h3>Déjà signalé à proximité ?</h3>
        ${nearby.slice(0, 3).map(dupeCard).join('')}
      </div>` : ''}
  `);
  $('#take-photo').addEventListener('click', () => $('#photo-input').click());
  bindDupeButtons();
}

function dupeCard(r) {
  const cat = CATEGORIES[r.category] || CATEGORIES.autre;
  const followed = mine.follows(r.id);
  return `
    <div class="dupe">
      ${r.photo_url ? `<img src="${escapeHtml(r.photo_url)}" alt="" />` : `<div class="noimg sm" style="--c:${cat.color}">${cat.icon}</div>`}
      <div class="grow">
        <b>${cat.label}</b> · <span class="muted small">à ${r.distance} m · ${icon('users')} ${r.me_too_count}</span>
        <div class="small clamp">${escapeHtml(r.description)}</div>
      </div>
      ${followed ? `<span class="muted small">Suivi ${icon('check')}</span>` : `<button class="btn primary sm" data-metoo="${r.id}">${icon('userPlus')} Moi aussi</button>`}
    </div>`;
}

function bindDupeButtons() {
  document.querySelectorAll('#sheet [data-metoo]').forEach((b) =>
    b.addEventListener('click', () => doMeToo(b.dataset.metoo)),
  );
}

$('#photo-input').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file || !draft) return;
  try {
    const { blob, canvas } = await compressImage(file);
    draft.blob = blob;
    draft.previewUrl = URL.createObjectURL(blob);
    stepAnalyzing();
    const ai = await analyzePhoto(blob, canvas);
    Object.assign(draft, { ai, category: ai.category, severity: ai.severity, description: ai.description });
    stepReview();
  } catch (err) {
    console.error(err);
    toast('L’analyse a échoué. Complétez le signalement manuellement.', 'warn');
    Object.assign(draft, { ai: null, category: 'autre', severity: 3, description: '' });
    stepReview();
  }
});

function stepAnalyzing() {
  openSheet(`
    <div class="preview"><img src="${draft.previewUrl}" alt="" /><div class="scan"></div></div>
    <div class="analyzing"><span class="spinner"></span> L’IA analyse votre photo…</div>
  `);
}

function stepReview() {
  const dupes = findNearbyDuplicates(reports, draft);
  const ai = draft.ai;
  openSheet(`
    <div class="preview sm"><img src="${draft.previewUrl}" alt="" /></div>
    ${ai ? `<div class="ai-note">${icon('sparkles')} ${ai.simulated ? 'Analyse simulée (mode démo)' : 'Rempli automatiquement par l’IA'} — vous pouvez corriger.</div>` : ''}
    ${ai && ai.is_urban_issue === false ? '<div class="warn-note">L’IA ne détecte pas de problème urbain sur cette photo. Vérifiez avant d’envoyer.</div>' : ''}

    <label class="lbl">Type de problème</label>
    <div class="chips" id="cat-chips">
      ${Object.entries(CATEGORIES).map(([k, c]) => `<button class="chip ${k === draft.category ? 'on' : ''}" data-cat="${k}" style="--c:${c.color}">${c.icon} ${c.label}</button>`).join('')}
    </div>

    <label class="lbl">Gravité : <b id="sev-label">${SEVERITY_LABELS[draft.severity]}</b></label>
    <div class="sev-pick" id="sev-pick">
      ${[1, 2, 3, 4, 5].map((n) => `<button class="${n <= draft.severity ? 'on' : ''}" data-sev="${n}" aria-label="Gravité ${n}">${n}</button>`).join('')}
    </div>

    <label class="lbl" for="desc">Description</label>
    <textarea id="desc" rows="3">${escapeHtml(draft.description)}</textarea>

    <div id="dupe-zone">${dupeZone(dupes)}</div>
    <button class="btn ${dupes.length ? '' : 'primary'} big block" id="submit">${dupes.length ? 'Non, c’est un autre problème — envoyer' : 'Envoyer le signalement'}</button>
  `);

  $('#cat-chips').addEventListener('click', (e) => {
    const b = e.target.closest('[data-cat]');
    if (!b) return;
    draft.category = b.dataset.cat;
    document.querySelectorAll('#cat-chips .chip').forEach((c) => c.classList.toggle('on', c === b));
    const d = findNearbyDuplicates(reports, draft);
    $('#dupe-zone').innerHTML = dupeZone(d);
    $('#submit').className = `btn ${d.length ? '' : 'primary'} big block`;
    $('#submit').textContent = d.length ? 'Non, c’est un autre problème — envoyer' : 'Envoyer le signalement';
    bindDupeButtons();
  });
  $('#sev-pick').addEventListener('click', (e) => {
    const b = e.target.closest('[data-sev]');
    if (!b) return;
    draft.severity = +b.dataset.sev;
    document.querySelectorAll('#sev-pick button').forEach((x) => x.classList.toggle('on', +x.dataset.sev <= draft.severity));
    $('#sev-label').textContent = SEVERITY_LABELS[draft.severity];
  });
  $('#desc').addEventListener('input', (e) => { draft.description = e.target.value; });
  $('#submit').addEventListener('click', submit);
  bindDupeButtons();
}

function dupeZone(dupes) {
  if (!dupes.length) return '';
  return `<div class="dupes highlight">
    <h3>${icon('alert')} Ce problème semble déjà signalé</h3>
    <p class="small muted">Cliquez « Moi aussi » pour renforcer le signalement existant au lieu d’en créer un doublon.</p>
    ${dupes.slice(0, 2).map(dupeCard).join('')}
  </div>`;
}

async function submit() {
  const btn = $('#submit');
  btn.disabled = true;
  btn.innerHTML = '<span class="spinner"></span> Envoi…';
  try {
    const r = await store.create({
      lat: draft.lat,
      lng: draft.lng,
      category: draft.category,
      severity: draft.severity,
      description: (draft.description || '').trim() || CATEGORIES[draft.category].label,
      ai_generated: !!draft.ai && !draft.ai.simulated,
    }, draft.blob);
    mine.addReported(r.id);
    upsertLocal(r);
    openSheet(`
      <div class="done">
        <div class="big-check">${icon('check')}</div>
        <h2>Merci, c’est envoyé !</h2>
        <p class="muted">La municipalité voit votre signalement. Suivez son état dans « Mes signalements » : Nouveau → En cours → Résolu.</p>
        <button class="btn primary block" id="see-mine">Voir mes signalements</button>
      </div>
    `);
    $('#see-mine').addEventListener('click', () => { closeSheet(); openMine(); });
    clearDraft();
  } catch (e) {
    console.error(e);
    toast('Envoi impossible. Vérifiez votre connexion et réessayez.', 'err');
    btn.disabled = false;
    btn.textContent = 'Réessayer';
  }
}

// ---------------------------------------------------------------- Panneaux
function openSheet(html) {
  $('#mine-panel').hidden = true;
  $('#sheet-body').innerHTML = html;
  $('#sheet').hidden = false;
}
function closeSheet() {
  $('#sheet').hidden = true;
  clearDraft();
}
function clearDraft() {
  if (draftMarker) draftMarker.remove();
  draftMarker = null;
  if (draft?.previewUrl) setTimeout(() => URL.revokeObjectURL(draft?.previewUrl), 5000);
  draft = null;
}
$('#sheet-close').addEventListener('click', closeSheet);

function openMine() {
  $('#sheet').hidden = true;
  clearDraft();
  renderMine();
  $('#mine-panel').hidden = false;
}
function closeMine() { $('#mine-panel').hidden = true; }
$('#btn-mine').addEventListener('click', () => ($('#mine-panel').hidden ? openMine() : closeMine()));
$('#mine-close').addEventListener('click', closeMine);

function renderMine() {
  const list = reports.filter((r) => mine.follows(r.id)).sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at));
  const steps = ['nouveau', 'en_cours', 'resolu'];
  $('#mine-list').innerHTML = list.length ? list.map((r) => {
    const cat = CATEGORIES[r.category] || CATEGORIES.autre;
    const idx = steps.indexOf(r.status);
    return `
      <article class="mine-item" data-id="${r.id}">
        <div class="row"><b class="cat" style="--c:${cat.color}">${cat.icon} ${cat.label}</b><span class="muted small">${mine.reported().includes(r.id) ? 'Mon signalement' : 'Moi aussi'} · ${timeAgo(r.created_at)}</span></div>
        <div class="small clamp">${escapeHtml(r.description)}</div>
        <ol class="timeline">${steps.map((s, i) => `<li class="${i <= idx ? 'on' : ''} ${i === idx ? 'cur' : ''}">${STATUSES[s].short}</li>`).join('')}</ol>
        <div class="small muted">${icon('users')} ${r.me_too_count} personne${r.me_too_count > 1 ? 's' : ''} concernée${r.me_too_count > 1 ? 's' : ''}</div>
      </article>`;
  }).join('') : '<p class="empty">Aucun signalement pour l’instant. Touchez la carte pour en créer un.</p>';
  document.querySelectorAll('.mine-item').forEach((el) =>
    el.addEventListener('click', () => { closeMine(); layer.open(el.dataset.id); }),
  );
}

// ---------------------------------------------------------------- Temps réel
function upsertLocal(r) {
  const i = reports.findIndex((x) => x.id === r.id);
  if (i >= 0) reports[i] = r; else reports.unshift(r);
  render();
}

store.subscribe(async (evt) => {
  if (evt.type === 'reset') { reports = await store.list(); return render(); }
  if (evt.type === 'delete') { reports = reports.filter((r) => r.id !== evt.report.id); return render(); }
  const r = evt.report;
  const prev = reports.find((x) => x.id === r.id);
  upsertLocal(r);
  if (prev && prev.status !== r.status && mine.follows(r.id)) {
    toast(`Votre signalement « ${CATEGORIES[r.category]?.label} » est maintenant : ${STATUSES[r.status].label}`, r.status === 'resolu' ? 'ok' : 'info');
  }
  if (evt.type === 'insert') layer.upsert(r, { pulse: true });
});

// ---------------------------------------------------------------- Démarrage
if (DEMO) {
  $('#demo-banner').hidden = false;
  $('#btn-reset').addEventListener('click', async () => {
    reports = resetDemo();
    render();
    toast('Données de démo réinitialisées.');
  });
}

store.list().then((list) => { reports = list; render(); }).catch((e) => {
  console.error(e);
  toast('Impossible de charger les signalements.', 'err');
});
