/* Mon budget — Klario Budget
   Ionic (iOS mode) + Chart.js. Data model and storage keys are unchanged from v1,
   so budgets already saved on a phone or in the Claude account load as they are. */
(() => {
'use strict';

/* ======================= helpers ======================= */
const $ = id => document.getElementById(id);
const $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt = new Intl.NumberFormat('fr-CA', {style:'currency', currency:'CAD'});
const money = n => fmt.format(n || 0);
const pad = n => String(n).padStart(2, '0');
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`; };
const parse = v => parseFloat(String(v ?? '').replace(/\s|\$| /g, '').replace(',', '.'));
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const ico = n => `vendor/icons/${n}.svg`;
const tap = () => { try { navigator.vibrate && navigator.vibrate(8); } catch {} };
const uid = () => 'e' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const fdate = t => new Date(t).toLocaleString('fr-CA', {day:'numeric', month:'short', hour:'2-digit', minute:'2-digit'});

/* ======================= data ======================= */
const SAVE = 'Épargne (coussin)';
const DEFAULT = {ver:4, cut:0.15, rate:408, income:4592, goals:[500,1358], postes:[
  {n:'Loyer',a:1358,d:1},{n:'Consolidated Credit',a:487,d:6},{n:'Consumer Loans (CIBC)',a:434.4,d:null,bw:1},
  {n:'Fairstone',a:277.46,d:null,bw:1},{n:'Affirm',a:85.29,d:20},{n:'Bell',a:120,d:20},{n:'Intact',a:88.84,d:20},
  {n:'GMF',a:235.4,d:null,bw:1},{n:'SAAQ',a:8.9,d:9},{n:'Frais BMO',a:17.95,d:30},{n:'Épicerie',a:800,v:1},{n:'Essence',a:160,v:1},
  {n:'Abonnements',a:75,v:1},{n:'Imprévus / sorties',a:100,v:1},{n:'Envois à la famille',a:445,f:'180 000 FCFA'},
  {n:'Dette banque Sénégal',a:300,f:'120 000 FCFA'},{n:SAVE,a:150}]};
const BW = ['Consumer Loans (CIBC)','Fairstone','GMF'], VAR = ['Épicerie','Essence','Abonnements','Imprévus / sorties'];
function migrate(s) {
  if (s.ver >= 4) return false;
  const f = n => s.postes.find(p => p.n === n);
  if (!s.ver || s.ver < 2) {
    const b = f('Bell'); if (b && b.a === 250) b.a = 120;
    const e = f("Envois d'argent") || f('Envois à la famille'); if (e) { e.n = 'Envois à la famille'; if (!e.a) e.a = 445; e.f = '180 000 FCFA'; }
    if (!f('Dette banque Sénégal')) s.postes.splice(Math.max(0, s.postes.findIndex(p => p.n === SAVE)), 0, {n:'Dette banque Sénégal',a:300,f:'120 000 FCFA'});
    s.rate = s.rate || 408;
  }
  if (!s.ver || s.ver < 3) { s.postes.forEach(p => { if (VAR.includes(p.n)) p.v = 1; }); s.cut = 0.15; }
  s.postes.forEach(p => { if (BW.includes(p.n)) { p.bw = 1; if (p.f === 'aux 2 sem.') delete p.f; } });
  s.ver = 4; return true;
}

/* categories for the donut, legend and colour dots */
const CATS = {
  'Logement':'#00463c', 'Dettes':'#ff6f59', 'Famille':'#8b5cf6', 'Factures':'#2f8fd8',
  'Quotidien':'#e0a400', 'Épargne':'#3bb273', 'Autre':'#94a3a0'
};
function catOf(n) {
  const k = n.toLowerCase();
  if (n === SAVE) return 'Épargne';
  if (k.includes('loyer')) return 'Logement';
  if (/consolidated|cibc|loans|fairstone|affirm|dette|prêt|pret|crédit|credit/.test(k)) return 'Dettes';
  if (/famille|maman|mère|mere|envoi/.test(k)) return 'Famille';
  if (/bell|intact|gmf|saaq|frais|assur|hydro|internet|téléphone|telephone/.test(k)) return 'Factures';
  if (/épicerie|epicerie|essence|abonnement|imprévu|imprevu|sortie|resto|transport/.test(k)) return 'Quotidien';
  return 'Autre';
}

let S = null, E = [], mode = 'local', col = null;
const view = new Date(); view.setDate(1);

/* ---------- storage: private db in the Claude account, else this browser ---------- */
function loadLocal() {
  try { S = JSON.parse(localStorage.getItem('bud.s')) || structuredClone(DEFAULT); E = JSON.parse(localStorage.getItem('bud.e')) || []; }
  catch { S = structuredClone(DEFAULT); E = []; }
  if (migrate(S)) saveLocal();
}
function saveLocal() { try { localStorage.setItem('bud.s', JSON.stringify(S)); localStorage.setItem('bud.e', JSON.stringify(E)); } catch {} }
async function putEntry(e) { if (mode === 'db') await col.doc(e.id).set(e); else { E.push(e); saveLocal(); render(); } }
async function delEntry(e) { if (mode === 'db') await col.doc(e.id).delete(); else { E = E.filter(x => x.id !== e.id); saveLocal(); render(); } }
async function putSettings() { if (mode === 'db') await col.doc('settings').set({...S, kind:'settings'}); else { saveLocal(); render(); } }

async function initData() {
  loadLocal(); render(); $('sync').textContent = 'Sur cet appareil';
  if (!window.claude || !claude.use) return;
  try {
    const db = await Promise.race([claude.use('db'), new Promise(r => setTimeout(() => r(null), 10000))]);
    const user = db && await claude.use('user');
    if (!db || !user) return;
    col = db.collection('data/users/' + await user.id());
    let first = true;
    col.onSnapshot(snap => {
      let s = null; const list = [];
      snap.docs.forEach(d => { const v = d.data(); if (v.kind === 'settings') s = v; else if (v.id) list.push(v); });
      if (!s && snap.metadata && snap.metadata.fromCache) return;
      mode = 'db';
      if (!s) { s = structuredClone(DEFAULT); if (first) col.doc('settings').set({...s, kind:'settings'}); }
      first = false;
      S = {ver:s.ver, cut:s.cut ?? 0, rate:s.rate, income:s.income, goals:s.goals, postes:structuredClone(s.postes)}; E = list;
      if (migrate(S)) col.doc('settings').set({...S, kind:'settings'});
      $('sync').textContent = 'Enregistré dans votre compte Claude'; render();
    }, () => { $('sync').textContent = 'Sur cet appareil (compte injoignable)'; });
  } catch {}
}

/* ======================= maths ======================= */
const mkey = () => `${view.getFullYear()}-${pad(view.getMonth()+1)}`;
const eff = p => p.v ? Math.round(p.a * (1 - (S.cut || 0)) * 100) / 100 : p.a;
const inMonth = () => E.filter(e => e.date && e.date.startsWith(mkey()));
function byPoste() { const m = {}; inMonth().forEach(e => { m[e.p] = (m[e.p] || 0) + e.a; }); return m; }
function totals() {
  const tot = S.postes.reduce((t, p) => t + eff(p), 0), bw = S.postes.filter(p => p.bw).reduce((t, p) => t + eff(p), 0);
  const r2 = S.income - tot, r3 = r2 + (S.income - bw) / 2, rA = r2 + (r3 - r2) * 2 / 12;
  return {tot, bw, r2, r3, rA};
}

/* ======================= Ionic overlays ======================= */
function toast(message, undo) {
  const t = document.createElement('ion-toast');
  Object.assign(t, {message, duration: undo ? 5000 : 2500, position:'bottom', positionAnchor:'tabbar',
    buttons: undo ? [{text:'Annuler', handler: undo}] : []});
  document.body.appendChild(t); t.present(); t.addEventListener('didDismiss', () => t.remove());
}
function alertBox(opts) {
  return new Promise(res => {
    const a = document.createElement('ion-alert');
    Object.assign(a, opts);
    document.body.appendChild(a);
    a.addEventListener('didDismiss', ev => { a.remove(); res(ev.detail); });
    a.present();
  });
}
async function confirmBox(header, message, okText, destructive) {
  const r = await alertBox({header, message, buttons:[{text:'Annuler', role:'cancel'}, {text:okText, role: destructive ? 'destructive' : 'confirm'}]});
  return r.role === 'destructive' || r.role === 'confirm';
}
async function promptBox(header, value, opts = {}) {
  const r = await alertBox({header, message: opts.message,
    inputs:[{name:'v', type: opts.type || 'text', value, placeholder: opts.placeholder, attributes: opts.attributes || {}}],
    buttons:[{text:'Annuler', role:'cancel'}, {text:'OK', role:'confirm'}]});
  return r.role === 'confirm' ? (r.data && r.data.values ? r.data.values.v : null) : null;
}

/* ======================= count-up ======================= */
function countTo(el, to) {
  const from = +el.dataset.v || 0; el.dataset.v = to;
  if (still || Math.abs(to - from) < 0.01) { el.textContent = money(to); return; }
  const t0 = performance.now(), d = 700; cancelAnimationFrame(el._raf);
  const step = t => { const k = Math.min(1, (t - t0) / d), e = 1 - Math.pow(1 - k, 3); el.textContent = money(from + (to - from) * e); if (k < 1) el._raf = requestAnimationFrame(step); };
  el._raf = requestAnimationFrame(step);
}

/* ======================= charts ======================= */
let pie = null, ring = null, pieMode = 'prevu';
const css = v => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
function drawPie(bp) {
  if (!window.Chart) return;
  const sums = {};
  if (pieMode === 'prevu') S.postes.forEach(p => { const c = catOf(p.n); sums[c] = (sums[c] || 0) + eff(p); });
  else Object.entries(bp).forEach(([n, a]) => { const c = catOf(n); sums[c] = (sums[c] || 0) + a; });
  const labels = Object.keys(CATS).filter(c => sums[c] > 0), data = labels.map(c => Math.round(sums[c] * 100) / 100);
  const total = data.reduce((a, b) => a + b, 0);
  $('pieTot').textContent = money(total);
  $('pieSub').textContent = pieMode === 'prevu' ? 'prévu par mois' : total ? 'dépensé ce mois' : 'rien de noté ce mois';
  $('pieLegend').innerHTML = labels.map((c, i) => `<span><i style="background:${CATS[c]}"></i>${esc(c)}<em>${Math.round(data[i] / total * 100)} %</em></span>`).join('');
  const ds = {data: total ? data : [1], backgroundColor: total ? labels.map(c => CATS[c]) : ['rgba(150,160,155,.25)'], borderWidth: 0, hoverOffset: 6, borderRadius: 6, spacing: 2};
  if (!pie) {
    pie = new Chart($('pie'), {type:'doughnut', data:{labels, datasets:[ds]},
      options:{responsive:true, maintainAspectRatio:false, cutout:'72%', animation:{duration: still ? 0 : 700},
        plugins:{legend:{display:false}, tooltip:{enabled: !!total, callbacks:{label: c => ` ${c.label} : ${money(c.parsed)}`}}}}});
  } else { pie.data.labels = labels; pie.data.datasets[0] = ds; pie.options.plugins.tooltip.enabled = !!total; pie.update(); }
}
function drawRing(saved, goal) {
  if (!window.Chart) return;
  const pct = Math.min(1, goal ? saved / goal : 0), ok = css('--ok') || '#1d7a4f';
  const ds = {data:[pct, 1 - pct], backgroundColor:[ok, 'rgba(150,160,155,.2)'], borderWidth:0, borderRadius: pct > 0 && pct < 1 ? 20 : 0};
  if (!ring) ring = new Chart($('ring'), {type:'doughnut', data:{datasets:[ds]},
    options:{responsive:true, maintainAspectRatio:false, cutout:'80%', rotation:-90, events:[], animation:{duration: still ? 0 : 900}, plugins:{legend:{display:false}, tooltip:{enabled:false}}}});
  else { ring.data.datasets[0] = ds; ring.update(); }
}

/* ======================= render ======================= */
let bkStarted = false;
function render() {
  if (!S) return;
  const mlabel = view.toLocaleDateString('fr-CA', {month:'long', year:'numeric'});
  $$('.mlabel').forEach(el => el.textContent = mlabel);
  const month = inMonth(), spent = month.reduce((t, e) => t + e.a, 0), left = S.income - spent, bp = byPoste();
  if (!bkStarted) { bkStarted = true; setTimeout(autoBackup, 1500); }

  /* hero */
  countTo($('left'), left); $('left').classList.toggle('neg', left < 0);
  const pct = Math.min(1, S.income ? spent / S.income : 0);
  $('fill').value = pct; $('fill').classList.toggle('hot', pct > .9);
  $('spent').textContent = 'Dépensé ' + money(spent); $('income').textContent = 'Revenus prévus ' + money(S.income);

  /* upcoming fixed-date debits */
  const now = new Date(), isCur = now.getFullYear() === view.getFullYear() && now.getMonth() === view.getMonth(), dnow = isCur ? now.getDate() : 0;
  const up = S.postes.filter(p => p.d && p.d >= dnow && !(bp[p.n] >= eff(p))).sort((a, b) => a.d - b.d);
  const mshort = view.toLocaleDateString('fr-CA', {month:'short'});
  $('upcoming').innerHTML = `<ion-list-header><ion-label>Prochains prélèvements</ion-label></ion-list-header>` + (up.length
    ? up.map(p => `<ion-item><div class="day" slot="start">${p.d}<small>${esc(mshort)}</small></div><ion-label>${esc(p.n)}</ion-label><span slot="end" class="amt">${money(eff(p))}</span></ion-item>`).join('')
    : `<ion-item lines="none"><ion-label class="ion-text-wrap" color="medium">Plus aucun prélèvement à date fixe ce mois-ci.</ion-label></ion-item>`);

  /* alerts */
  const next7 = up.filter(p => p.d - dnow <= 7).reduce((t, p) => t + eff(p), 0), A = [];
  if (isCur && next7 > 0) A.push(['hot', `Gardez au moins <b>${money(next7)}</b> dans le compte pour les 7 prochains jours, pour éviter les paiements refusés (10 $ chacun).`]);
  if (left < 0) A.push(['hot', `Vous avez dépensé <b>${money(-left)}</b> de plus que vos revenus prévus ce mois-ci.`]);
  S.postes.filter(p => eff(p) > 0 && (bp[p.n] || 0) > eff(p) && p.n !== SAVE).forEach(p => A.push(['hot', `<b>${esc(p.n)}</b> dépasse son budget de ${money(bp[p.n] - eff(p))}.`]));
  S.postes.filter(p => p.v && eff(p) > 0 && (bp[p.n] || 0) >= eff(p) * .8 && (bp[p.n] || 0) <= eff(p)).forEach(p => A.push(['warn', `<b>${esc(p.n)}</b> : ${Math.round(bp[p.n] / eff(p) * 100)} % du budget utilisé. Il reste ${money(eff(p) - bp[p.n])}.`]));
  const T = totals();
  if (T.rA < 0) A.push(['warn', `En moyenne sur l'année, votre budget prévu dépasse vos revenus de ${money(-T.rA)} par mois, même en comptant les mois à 3 paies.`]);
  if (BK.freq > 0 && Date.now() - (BK.lastExport || 0) > Math.max(7, BK.freq) * 864e5) A.push(['info', `Pensez à exporter une sauvegarde hors du téléphone : Paramètres, en haut à droite.`]);
  if (isCur && dnow >= 15 && !bp[SAVE]) A.push(['info', `Rien n'a encore été mis de côté ce mois-ci. Même 25 $ compte pour votre coussin.`]);
  const AI = {hot:'alert-circle-outline', warn:'warning-outline', info:'information-circle-outline'};
  $('alerts').innerHTML = A.map(([k, t]) => `<div class="alert ${k}"><ion-icon src="${ico(AI[k])}"></ion-icon><div>${t}</div></div>`).join('');
  if (isCur) notify(A, S.postes.filter(p => p.d).map(p => ({n:p.n, a:eff(p), d:p.d})));

  /* posts to watch */
  const w = S.postes.filter(p => eff(p) > 0 && bp[p.n]).map(p => ({...p, a:eff(p), s:bp[p.n], r:bp[p.n] / eff(p)})).sort((a, b) => b.r - a.r).slice(0, 5);
  $('watch').innerHTML = `<ion-list-header><ion-label>Postes à surveiller</ion-label></ion-list-header>` + (w.length
    ? w.map(p => `<ion-item><div class="cat" slot="start" style="background:${CATS[catOf(p.n)]}">${esc(p.n[0])}</div><ion-label>${esc(p.n)}<p>${money(p.s)} sur ${money(p.a)}</p><ion-progress-bar value="${Math.min(1, p.r)}" class="${p.r > 1 ? 'hot' : ''}"></ion-progress-bar></ion-label></ion-item>`).join('')
    : `<ion-item lines="none"><ion-label class="ion-text-wrap" color="medium">Ajoutez une dépense avec le bouton + pour commencer.</ion-label></ion-item>`);

  drawPie(bp);
  renderList(); renderBudget(bp, T); renderSave();
}

/* ---------- expenses list ---------- */
function renderList() {
  const q = ($('search').value || '').toLowerCase().trim();
  const rows = inMonth().filter(e => !q || e.p.toLowerCase().includes(q) || (e.note || '').toLowerCase().includes(q))
    .sort((a, b) => b.date.localeCompare(a.date) || b.t - a.t);
  const total = rows.reduce((t, e) => t + e.a, 0);
  $('listTotal').textContent = rows.length ? `${rows.length} dépense${rows.length > 1 ? 's' : ''} · ${money(total)}` : '';
  if (!rows.length) { $('list').innerHTML = `<div class="empty">${q ? 'Aucun résultat.' : 'Aucune dépense notée ce mois-ci.'}</div>`; return; }
  const groups = {};
  rows.forEach(e => (groups[e.date] = groups[e.date] || []).push(e));
  $('list').innerHTML = Object.entries(groups).map(([d, list]) => {
    const l0 = new Date(d + 'T12:00').toLocaleDateString('fr-CA', {weekday:'long', day:'numeric', month:'long'}), label = l0[0].toUpperCase() + l0.slice(1);
    return `<ion-item-group><ion-item-divider sticky="true"><ion-label>${esc(label)}</ion-label></ion-item-divider>` + list.map(e =>
      `<ion-item-sliding><ion-item><div class="cat" slot="start" style="background:${CATS[catOf(e.p)]}">${esc(e.p[0])}</div>
        <ion-label>${esc(e.p)}${e.note ? `<p>${esc(e.note)}</p>` : ''}</ion-label><span slot="end" class="amt">${money(e.a)}</span></ion-item>
        <ion-item-options side="end"><ion-item-option color="danger" data-del="${esc(e.id)}"><ion-icon slot="icon-only" src="${ico('trash-outline')}"></ion-icon></ion-item-option></ion-item-options></ion-item-sliding>`).join('') + `</ion-item-group>`;
  }).join('');
}

/* ---------- budget tab ---------- */
function renderBudget(bp, T) {
  const row = (l, h, v, attrs = '') => `<ion-item ${attrs}><ion-label>${l}<p>${h}</p></ion-label><span slot="end" class="amt ${v < 0 ? 'negc' : 'pos'}">${money(v)}</span></ion-item>`;
  $('summary').innerHTML = `<ion-list-header><ion-label>Résumé</ion-label></ion-list-header>
    <ion-item button="true" id="incomeItem"><ion-icon slot="start" src="${ico('cash-outline')}"></ion-icon><ion-label>Revenus — mois à 2 paies<p>${money(S.income / 2)} par paie</p></ion-label><span slot="end" class="amt">${money(S.income)}</span></ion-item>`
    + row('Reste — mois à 2 paies', '10 mois par an', T.r2)
    + row('Reste — mois à 3 paies', '2 fois par an', T.r3)
    + row("Moyenne sur l'année", '26 paies et 26 prélèvements aux 2 semaines', T.rA, 'lines="none"');
  if (document.activeElement !== $('cut')) $('cut').value = Math.round((S.cut || 0) * 100);
  const vt = S.postes.filter(p => p.v).reduce((t, p) => t + p.a, 0);
  $('cutNote').textContent = `${Math.round((S.cut || 0) * 100)} % sur épicerie, essence, abonnements et imprévus : ${money(vt * (S.cut || 0))} économisés par mois.`;
  $('rateNote').textContent = `1 $ = ${S.rate || 408} FCFA`;
  const groups = {};
  S.postes.forEach((p, i) => (groups[catOf(p.n)] = groups[catOf(p.n)] || []).push([p, i]));
  $('postes').innerHTML = Object.keys(CATS).filter(c => groups[c]).map(c => `<ion-list inset="true"><ion-list-header><ion-label>${esc(c)}</ion-label></ion-list-header>` +
    groups[c].map(([p, i], k, arr) => {
      const s = bp[p.n] || 0, r = eff(p) ? s / eff(p) : 0;
      const sub = p.bw ? `aux 2 semaines · ${money(eff(p) / 2)} × 2` : p.d ? `le ${p.d}` : esc(p.f || 'variable');
      return `<ion-item button="true" data-poste="${i}" ${k === arr.length - 1 ? 'lines="none"' : ''}><div class="cat" slot="start" style="background:${CATS[c]}">${esc(p.n[0])}</div>
        <ion-label>${esc(p.n)}${p.v && S.cut ? `<span class="badge">−${Math.round(S.cut * 100)} %</span>` : ''}<p>${sub} · dépensé ${money(s)}</p>
        <ion-progress-bar value="${Math.min(1, r)}" class="${r > 1 ? 'hot' : ''}"></ion-progress-bar></ion-label>
        <span slot="end" class="amt">${money(eff(p))}</span></ion-item>`;
    }).join('') + `</ion-list>`).join('');
}

/* ---------- savings tab ---------- */
function renderSave() {
  const list = E.filter(e => e.p === SAVE).sort((a, b) => b.date.localeCompare(a.date) || b.t - a.t);
  const saved = list.reduce((t, e) => t + e.a, 0), goals = S.goals || [500, 1358];
  const g = goals.find(x => saved < x) || goals[goals.length - 1];
  countTo($('saved'), saved);
  $('sgoal').textContent = 'sur ' + money(g);
  $('stage').textContent = saved >= goals[goals.length - 1] ? 'Objectif atteint. Bravo !' : `Encore ${money(g - saved)} pour l'étape suivante.`;
  drawRing(saved, g);
  const ms = [[goals[0], 'Plus de paiement refusé'], [goals[1], "Un mois de loyer d'avance"]];
  $('milestones').innerHTML = `<ion-list-header><ion-label>Étapes</ion-label></ion-list-header>` + ms.map(([v, t], i) =>
    `<ion-item ${i === ms.length - 1 ? 'lines="none"' : ''}><ion-icon slot="start" src="${ico(saved >= v ? 'checkmark-circle' : 'ellipse-outline')}" color="${saved >= v ? 'success' : 'medium'}"></ion-icon><ion-label>${money(v)}<p>${t}</p></ion-label></ion-item>`).join('');
  $('saveHist').innerHTML = list.length ? `<ion-list-header><ion-label>Versements</ion-label></ion-list-header>` + list.slice(0, 30).map(e =>
    `<ion-item-sliding><ion-item><ion-label>${esc(new Date(e.date + 'T12:00').toLocaleDateString('fr-CA', {day:'numeric', month:'long', year:'numeric'}))}${e.note ? `<p>${esc(e.note)}</p>` : ''}</ion-label><span slot="end" class="amt pos">+${money(e.a)}</span></ion-item>
      <ion-item-options side="end"><ion-item-option color="danger" data-del="${esc(e.id)}"><ion-icon slot="icon-only" src="${ico('trash-outline')}"></ion-icon></ion-item-option></ion-item-options></ion-item-sliding>`).join('') : '';
}

/* ======================= add sheet ======================= */
let sel = null;
function setChips() {
  $('fChips').innerHTML = S.postes.filter(p => p.n !== SAVE).map(p =>
    `<ion-chip data-p="${esc(p.n)}" class="${sel === p.n ? 'on' : ''}"><i style="background:${CATS[catOf(p.n)]}"></i><ion-label>${esc(p.n)}</ion-label></ion-chip>`).join('');
}
function setMode(m) {
  $('fMode').value = m; $('sh').textContent = m === 'save' ? 'Mettre de côté' : 'Nouvelle dépense';
  $('fPosteBox').hidden = m === 'save'; if (m === 'save') sel = SAVE; else if (sel === SAVE) sel = null;
  setChips();
}
function conv() {
  const a = parse($('fAmt').value);
  $('fConv').textContent = $('fCur').value === 'xof' && a > 0 ? `≈ ${money(a / (S.rate || 408))} (1 $ = ${S.rate || 408} FCFA)` : '';
}
async function openAdd(m = 'exp') {
  tap(); sel = null; $('fAmt').value = ''; $('fNote').value = ''; $('fErr').textContent = ''; $('fCur').value = 'cad'; $('fConv').textContent = '';
  $('fDate').value = today(); setMode(m);
  const mod = $('addModal'); await mod.present(); setTimeout(() => $('fAmt').focus(), 350);
}
async function saveAdd() {
  let a = parse($('fAmt').value); const xof = $('fCur').value === 'xof';
  if (xof && a > 0) a = a / (S.rate || 408);
  if (!(a > 0)) { $('fErr').textContent = 'Entrez un montant.'; return; }
  if (!sel) { $('fErr').textContent = 'Choisissez un poste.'; return; }
  const note = String($('fNote').value || '').trim() || (xof ? Math.round(parse($('fAmt').value)).toLocaleString('fr-CA') + ' FCFA' : '');
  const e = {id:uid(), date:$('fDate').value || today(), p:sel, a:Math.round(a * 100) / 100, note:note.slice(0, 80), t:Date.now()};
  await $('addModal').dismiss(); tap();
  try { await putEntry(e); toast(`${e.p} : ${money(e.a)} ajouté`); } catch { toast("Échec de l'enregistrement"); }
}

/* ======================= poste sheet ======================= */
let editing = -1;
async function openPoste(i) {
  editing = i; const p = S.postes[i];
  $('pTitle').textContent = p.n; $('pAmt').value = p.a; $('pFreq').value = p.bw ? 'bw' : 'm';
  $('pDay').value = p.d || ''; $('pVar').checked = !!p.v; $('pDel').hidden = p.n === SAVE;
  $('pInfo').textContent = p.f ? `Note : ${p.f}` : '';
  await $('posteModal').present();
}
async function savePoste() {
  const p = S.postes[editing]; if (!p) return;
  const a = parse($('pAmt').value), d = parseInt($('pDay').value, 10);
  if (!(a >= 0)) { toast('Montant invalide'); return; }
  p.a = Math.round(a * 100) / 100;
  if ($('pFreq').value === 'bw') p.bw = 1; else delete p.bw;
  p.d = d >= 1 && d <= 31 ? d : null;
  if ($('pVar').checked) p.v = 1; else delete p.v;
  await $('posteModal').dismiss(); await putSettings(); toast(`${p.n} mis à jour`);
}

/* ======================= server (budget.klario.sn/api) ======================= */
const selfHosted = !/claude/.test(location.hostname) && location.protocol === 'https:';
let SK = ''; try { SK = localStorage.getItem('bud.srv') || ''; } catch {}
async function srv(path, body, method) {
  const r = await fetch('/api' + path, {method: method || (body ? 'POST' : 'GET'), headers:{'X-App-Key':SK, 'Content-Type':'application/json'}, body: body ? JSON.stringify(body) : undefined});
  if (!r.ok) { const e = new Error('http ' + r.status); e.status = r.status; throw e; }
  return (r.headers.get('content-type') || '').includes('json') ? r.json() : r.text();
}
async function serverAI(input, o = {}) {
  const msgs = Array.isArray(input) ? input.map(m => ({role:m.role, content:m.content})) : [{role:'user', content:String(input)}];
  const tools = (o.tools || []).map(t => ({name:t.name, description:t.description, input_schema:t.inputSchema || {type:'object', properties:{}}}));
  for (let turn = 0; turn < 5; turn++) {
    let r; try { r = await srv('/chat', {messages:msgs, tools}); } catch (e) { throw {code: e.status === 429 ? 'rate_limited' : e.status === 401 ? 'not_granted' : 'error'}; }
    const blocks = r.content || [], txt = blocks.filter(b => b.type === 'text').map(b => b.text).join('\n').trim();
    if (r.stop_reason !== 'tool_use') { o.onText && o.onText({text:txt}); return {text:txt}; }
    msgs.push({role:'assistant', content:blocks}); const results = [];
    for (const b of blocks.filter(b => b.type === 'tool_use')) {
      const t = (o.tools || []).find(x => x.name === b.name);
      try { results.push({type:'tool_result', tool_use_id:b.id, content:JSON.stringify(await t.execute(b.input))}); }
      catch (e) { results.push({type:'tool_result', tool_use_id:b.id, content:String(e && e.message || e), is_error:true}); }
    }
    msgs.push({role:'user', content:results});
  }
  return {text:'Je n’ai pas pu terminer.'};
}
async function srvCheck() {
  if (!selfHosted) return false;
  $('srvBox').hidden = false; $('srvKey').value = SK;
  if (!SK) { $('srvMsg').textContent = 'Aucune clé : le chat, les notifications iPhone et les copies sur le serveur sont désactivés.'; return false; }
  try {
    const r = await srv('/ping');
    $('srvMsg').textContent = 'Connecté. ' + (r.chat ? 'Chat actif. ' : 'Chat non configuré sur le serveur. ') + (r.push ? 'Notifications prêtes.' : 'Notifications non configurées.');
    $('bkSrv').hidden = false;
    if (r.chat && !ai) { ai = serverAI; chatReady(); }
    return true;
  } catch (e) { $('srvMsg').textContent = e.status === 401 ? 'Clé refusée par le serveur.' : 'Serveur injoignable.'; return false; }
}
const urlB64 = b => { const p = '='.repeat((4 - b.length % 4) % 4), r = atob((b + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(r, c => c.charCodeAt(0)); };
let lastSched = '';
async function pushSchedule(sched) {
  if (!selfHosted || !SK) return; const h = JSON.stringify(sched); if (h === lastSched) return;
  try { const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription(); if (!sub) return; await srv('/push/schedule', {endpoint:sub.endpoint, schedule:sched}); lastSched = h; } catch {}
}
async function pushSubscribe() {
  const reg = await navigator.serviceWorker.ready; const {key} = await srv('/push/key'); if (!key) throw new Error('vapid');
  const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({userVisibleOnly:true, applicationServerKey:urlB64(key)});
  const j = sub.toJSON(), sched = S.postes.filter(p => p.d).map(p => ({n:p.n, a:eff(p), d:p.d}));
  await srv('/push/subscribe', {endpoint:j.endpoint, keys:j.keys, schedule:sched}); lastSched = JSON.stringify(sched);
}

/* ======================= notifications ======================= */
const canNotify = () => { try { return 'Notification' in window && 'serviceWorker' in navigator && !/claude/.test(location.hostname); } catch { return false; } };
const plain = h => h.replace(/<[^>]+>/g, '');
async function notify(A, sched) {
  if (!canNotify()) return;
  try {
    const c = await caches.open('budget-data');
    await c.put('schedule.json', new Response(JSON.stringify({sched, fmt:'fr-CA'})));
    pushSchedule(sched);
    if (Notification.permission !== 'granted') return;
    const reg = await navigator.serviceWorker.ready, day = today();
    for (const [, t] of A.filter(a => a[0] === 'hot')) {
      const key = 'bud.n.' + day + '.' + plain(t).slice(0, 40);
      if (localStorage.getItem(key)) continue;
      localStorage.setItem(key, '1');
      reg.showNotification('Mon budget', {body:plain(t), icon:'icon-192.png', badge:'icon-192.png', tag:key});
    }
  } catch {}
}
async function enableNotif() {
  try {
    const r = await Notification.requestPermission();
    if (r !== 'granted') { $('notifMsg').textContent = 'Autorisez les notifications dans les réglages du téléphone.'; return false; }
    const reg = await navigator.serviceWorker.ready;
    if (SK && 'PushManager' in window) {
      try { await pushSubscribe(); $('notifMsg').textContent = 'Rappels 2 jours avant chaque prélèvement, même application fermée.'; $('notifTest').hidden = false; render(); return true; }
      catch { $('notifMsg').textContent = 'Le serveur de notifications ne répond pas : rappels seulement à l’ouverture.'; }
    }
    if (reg.periodicSync) { try { await reg.periodicSync.register('budget-alerts', {minInterval: 12 * 3600 * 1000}); } catch {} }
    else $('notifMsg').textContent = 'Sur ce téléphone, les rappels arrivent quand vous ouvrez l’application.';
    render(); return true;
  } catch { return false; }
}

/* ======================= backups ======================= */
const BK = {freq:7, keep:10, lastAuto:0, lastExport:0};
try { Object.assign(BK, JSON.parse(localStorage.getItem('bud.bk')) || {}); } catch {}
const saveBK = () => { try { localStorage.setItem('bud.bk', JSON.stringify(BK)); } catch {} };
function idb() { return new Promise((ok, ko) => { try { const r = indexedDB.open('mon-budget', 1); r.onupgradeneeded = () => r.result.createObjectStore('backups', {keyPath:'at'}); r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); } catch (e) { ko(e); } }); }
async function bkTx(m, fn) { const db = await idb(); return new Promise((ok, ko) => { const t = db.transaction('backups', m), st = t.objectStore('backups'); const r = fn(st); t.oncomplete = () => ok(r && r.result); t.onerror = () => ko(t.error); }); }
const bkData = () => ({app:'mon-budget', version:1, at:Date.now(), budget:S, depenses:E});
async function bkList() { try { return (await bkTx('readonly', st => st.getAll()) || []).sort((a, b) => b.at - a.at); } catch { return []; } }
async function snapshot0(reason) {
  if (!S) return false;
  try {
    await bkTx('readwrite', st => st.put({...bkData(), reason}));
    const all = await bkList(); for (const old of all.slice(BK.keep)) await bkTx('readwrite', st => st.delete(old.at));
    BK.lastAuto = Date.now(); saveBK();
    if (selfHosted && SK && reason !== 'avant restauration') srv('/backup', bkData()).then(() => { BK.lastServer = Date.now(); saveBK(); }).catch(() => {});
    return true;
  } catch { return false; }
}
async function autoBackup() { if (BK.freq > 0 && S && Date.now() - BK.lastAuto >= BK.freq * 864e5 - 36e5) await snapshot0('auto'); }
async function restore(d) {
  if (!d || !d.budget || !Array.isArray(d.depenses)) throw new Error('format');
  await snapshot0('avant restauration');
  const nb = d.budget; migrate(nb);
  if (mode === 'db') {
    const keep = new Set(d.depenses.map(e => e.id));
    for (const e of E) if (!keep.has(e.id)) await col.doc(e.id).delete();
    for (const e of d.depenses) await col.doc(e.id).set(e);
    S = nb; await col.doc('settings').set({...S, kind:'settings'});
  } else { S = nb; E = d.depenses; saveLocal(); }
  render();
}
async function bkUI() {
  $('bkFreq').value = String(BK.freq); $('bkKeep').value = String(BK.keep);
  const nf = BK.freq ? `Prochaine copie : ${BK.lastAuto ? fdate(BK.lastAuto + BK.freq * 864e5) : 'à la prochaine ouverture'}.` : 'Copies automatiques désactivées.';
  $('bkInfo').textContent = nf + (BK.lastServer ? ` Dernière copie sur le serveur : ${fdate(BK.lastServer)}.` : '') + (BK.lastExport ? ` Dernier fichier exporté : ${fdate(BK.lastExport)}.` : ' Aucun fichier exporté pour l’instant.');
  const all = await bkList();
  $('bkList').innerHTML = `<ion-list-header><ion-label>Copies sur ce téléphone</ion-label></ion-list-header>` + (all.length
    ? all.map((b, i) => `<ion-item button="true" detail="false" data-rs="${b.at}" ${i === all.length - 1 ? 'lines="none"' : ''}><ion-label>${esc(fdate(b.at))}<p>${esc(b.reason === 'auto' ? 'automatique' : b.reason || 'manuelle')} · ${b.depenses.length} dépense(s)</p></ion-label><ion-note slot="end" color="primary">Restaurer</ion-note></ion-item>`).join('')
    : `<ion-item lines="none"><ion-label color="medium">Aucune copie pour l’instant.</ion-label></ion-item>`);
}
async function exportFile() {
  const txt = JSON.stringify(bkData(), null, 1), name = `mon-budget-${today()}.json`;
  const done = m => { BK.lastExport = Date.now(); saveBK(); toast(m); bkUI(); };
  try {
    const f = new File([txt], name, {type:'application/json'});
    if (navigator.canShare && navigator.canShare({files:[f]})) { await navigator.share({files:[f], title:'Sauvegarde Mon budget'}); return done('Fichier exporté'); }
  } catch (e) { if (e && e.name === 'AbortError') return; }
  try {
    const dl = window.claude && claude.use ? await claude.use('downloads') : null;
    if (dl) { await dl.save({filename:name, data:new Blob([txt], {type:'application/json'})}); return done('Fichier enregistré : ' + name); }
  } catch (e) { if (e && /declin|cancel|abort/i.test(String(e.code || e.message || ''))) return; }
  if (!/claude/.test(location.hostname)) {
    try { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([txt], {type:'application/json'})); a.download = name; document.body.appendChild(a); a.click(); a.remove(); return done('Fichier téléchargé : ' + name); } catch {}
  }
  try { await navigator.clipboard.writeText(txt); done('Sauvegarde copiée : collez-la dans une note'); } catch { toast('Export refusé par le navigateur'); }
}

/* ======================= chat ======================= */
let ai = null, chat = [], busy = false;
function snapshot() {
  const bp = byPoste(), T = totals();
  return {aujourdhui:today(), mois:mkey(), revenus_mois_2_paies:S.income, paie:S.income / 2, reduction_postes_variables:S.cut, taux_FCFA_par_dollar:S.rate,
    reste_mois_2_paies:+T.r2.toFixed(2), reste_mois_3_paies:+T.r3.toFixed(2), reste_moyen_annee:+T.rA.toFixed(2),
    postes:S.postes.map(p => ({poste:p.n, categorie:catOf(p.n), prevu_par_mois:eff(p), frequence:p.bw ? 'aux 2 semaines' : 'mensuel', jour:p.d || null, depense_ce_mois:+(bp[p.n] || 0).toFixed(2)})),
    depenses_du_mois:inMonth().slice(-60).map(e => ({date:e.date, poste:e.p, montant:e.a, note:e.note || ''})),
    epargne_totale:E.filter(e => e.p === SAVE).reduce((t, e) => t + e.a, 0)};
}
const SYS = `Tu es le conseiller budgétaire intégré à l'application « Mon budget » d'un utilisateur au Québec. Montants en dollars canadiens, format québécois (1 358,00 $).
Réponds en français, simplement et brièvement (écran de téléphone : 2 à 6 phrases ou une courte liste). Appuie-toi uniquement sur les données jointes et fais les calculs exacts.
Un mois normal compte 2 paies ; 2 mois par an en comptent 3, et les postes « aux 2 semaines » passent alors 3 fois.
Sois honnête quand le budget ne tient pas, propose des pistes concrètes. Pour les décisions de dettes, rappelle en une phrase que tu n'es pas conseiller financier et que l'ACEF peut aider gratuitement.
Quand l'utilisateur te demande d'enregistrer une dépense ou une épargne, utilise l'outil ajouter_depense avec un poste existant, puis confirme ce qui a été noté.`;
const scrollChat = () => { const c = $('chatContent'); c && c.scrollToBottom && c.scrollToBottom(300); };
const addMsg = (k, t) => { const d = document.createElement('div'); d.className = 'msg ' + k; d.textContent = t; $('chatLog').appendChild(d); scrollChat(); return d; };
function chatReady() { $('chatOff').hidden = true; $('sugg').hidden = false; $('chatFoot').hidden = false; }
async function ask(q) {
  if (busy || !ai || !q.trim()) return; busy = true; $('sugg').hidden = true; tap();
  addMsg('u', q); chat.push({role:'user', content:q});
  const out = addMsg('a wait', '…');
  const msgs = chat.map((m, i) => i === chat.length - 1 ? {role:'user', content:`Données du budget (JSON) :\n${JSON.stringify(snapshot())}\n\nQuestion : ${m.content}`} : m);
  try {
    const r = await ai([{role:'user', content:SYS + '\n\nCompris ?'}, {role:'assistant', content:'Compris.'}, ...msgs], {cache:false,
      onText: ({text}) => { out.classList.remove('wait'); out.textContent = text; scrollChat(); },
      tools:[{name:'ajouter_depense', description:"Enregistre une dépense ou une épargne dans l'application.",
        inputSchema:{type:'object', properties:{poste:{type:'string', description:'Nom exact d’un poste existant'}, montant:{type:'number', description:'Montant en dollars canadiens'}, date:{type:'string', description:'AAAA-MM-JJ, aujourd’hui par défaut'}, note:{type:'string'}}, required:['poste', 'montant']},
        execute: async ({poste, montant, date, note}) => {
          const p = S.postes.find(x => x.n.toLowerCase() === String(poste).toLowerCase());
          if (!p) throw new Error('Poste inconnu. Postes : ' + S.postes.map(x => x.n).join(', '));
          if (!(montant > 0)) throw new Error('Montant invalide');
          const e = {id:uid(), date:/^\d{4}-\d{2}-\d{2}$/.test(date || '') ? date : today(), p:p.n, a:Math.round(montant * 100) / 100, note:String(note || '').slice(0, 80), t:Date.now()};
          await putEntry(e); return {ok:true, poste:p.n, montant:e.a, date:e.date};
        }}]});
    out.classList.remove('wait'); out.textContent = r.text || out.textContent; chat.push({role:'assistant', content:out.textContent});
  } catch (err) {
    out.classList.remove('wait'); chat.pop();
    out.textContent = err && err.code === 'rate_limited' ? 'Trop de questions d’un coup. Réessayez dans un instant.' : err && err.code === 'not_granted' ? 'Le chat n’a pas été autorisé.' : 'Je n’ai pas pu répondre. Réessayez.';
    out.className = 'msg sys';
  }
  busy = false; scrollChat();
}

/* ======================= lock: Face ID (WebAuthn) + PIN ======================= */
const LKEY = 'bud.lock';
let lk = null; try { lk = JSON.parse(localStorage.getItem(LKEY)); } catch {}
const saveLk = () => { try { lk ? localStorage.setItem(LKEY, JSON.stringify(lk)) : localStorage.removeItem(LKEY); } catch {} };
const b64 = a => btoa(String.fromCharCode(...new Uint8Array(a)));
const unb64 = t => Uint8Array.from(atob(t), c => c.charCodeAt(0));
const rnd = n => crypto.getRandomValues(new Uint8Array(n));
async function hashPin(pin, salt) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  return b64(await crypto.subtle.deriveBits({name:'PBKDF2', hash:'SHA-256', salt:unb64(salt), iterations:150000}, k, 256));
}
async function faceAvail() { try { return !!(window.PublicKeyCredential && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()); } catch { return false; } }
async function faceCheck() {
  if (!lk || !lk.cred) return false;
  try { return !!await navigator.credentials.get({publicKey:{challenge:rnd(32), allowCredentials:[{type:'public-key', id:unb64(lk.cred), transports:['internal']}], userVerification:'required', timeout:60000}}); }
  catch { return false; }
}
let buf = '', opts = null, resolver = null, fails = 0, until = 0, forgotStep = 0;
function dots(err) {
  const n = opts && opts.len || 6;
  $('lkD').innerHTML = Array.from({length:n}, (_, i) => `<i class="${i < buf.length ? 'f' : ''}"></i>`).join('');
  if (err) { $('lkD').classList.remove('shake'); void $('lkD').offsetWidth; $('lkD').classList.add('shake'); }
}
function openPad(o) {
  opts = o; buf = ''; forgotStep = 0;
  $('lkT').textContent = o.title; $('lkS').textContent = o.sub; $('lkE').textContent = '';
  $('lkCancel').style.display = o.cancel ? '' : 'none'; $('lkForgot').style.display = o.forgot ? '' : 'none'; $('lkForgot').textContent = 'Code oublié ?';
  $('lkFace').style.visibility = o.face ? 'visible' : 'hidden'; $('lkOk').style.display = o.len ? 'none' : '';
  dots(); document.documentElement.classList.add('locked'); return new Promise(r => resolver = r);
}
function closePad(v) { document.documentElement.classList.remove('locked'); const r = resolver; resolver = null; opts = null; if (r) r(v); }
async function submitPin() {
  if (!opts) return; const v = buf;
  if (v.length < 4) { $('lkE').textContent = 'Le code a 4 à 6 chiffres.'; dots(true); return; }
  buf = ''; dots(); const r = await opts.onPin(v);
  if (r === true) closePad(v); else { $('lkE').textContent = r; dots(true); tap(); }
}
function key(k) { if (!opts) return; $('lkE').textContent = ''; if (k === 'del') buf = buf.slice(0, -1); else if (buf.length < 6) buf += k; tap(); dots(); if (opts.len && buf.length === opts.len) submitPin(); }
const checkPin = async v => {
  if (Date.now() < until) return `Trop d'essais. Réessayez dans ${Math.ceil((until - Date.now()) / 1000)} s.`;
  if (await hashPin(v, lk.salt) === lk.hash) { fails = 0; return true; }
  if (++fails >= 5) { fails = 0; until = Date.now() + 30000; return 'Trop d’essais. Attendez 30 secondes.'; }
  return 'Code incorrect.';
};
async function unlock() {
  if (!lk || resolver) return;
  const p = openPad({title:'Mon budget', sub: lk.cred ? 'Face ID ou votre code' : 'Entrez votre code', len:lk.len, face:!!lk.cred, forgot:true, onPin:checkPin,
    onFace: async () => { if (await faceCheck()) closePad('face'); else $('lkE').textContent = "Face ID n'a pas fonctionné. Entrez votre code."; }});
  if (lk.cred && await faceCheck()) closePad('face');
  return p;
}
async function setLock() {
  if (lk && await openPad({title:'Code actuel', sub:'Entrez votre code actuel', len:lk.len, cancel:true, onPin:checkPin}) === null) return false;
  let first = '';
  if (await openPad({title:'Nouveau code', sub:'Choisissez 4 à 6 chiffres', cancel:true, onPin: async v => { first = v; return true; }}) === null) return false;
  if (await openPad({title:'Confirmez le code', sub:'Entrez-le une deuxième fois', len:first.length, cancel:true, onPin: async v => v === first || 'Les deux codes sont différents. Recommencez.'}) === null) return false;
  const salt = b64(rnd(16)); lk = {salt, hash: await hashPin(first, salt), len:first.length, cred: lk && lk.cred || null}; saveLk();
  toast(lk.cred ? 'Code changé' : 'Verrou activé'); return true;
}
async function setFace() {
  try {
    const c = await navigator.credentials.create({publicKey:{challenge:rnd(32), rp:{name:'Mon budget'}, user:{id:rnd(16), name:'mon-budget', displayName:'Mon budget'},
      pubKeyCredParams:[{type:'public-key', alg:-7}, {type:'public-key', alg:-257}], authenticatorSelection:{authenticatorAttachment:'platform', userVerification:'required', residentKey:'discouraged'}, timeout:60000}});
    lk.cred = b64(c.rawId); saveLk(); toast('Face ID activé'); return true;
  } catch { toast("Face ID n'a pas pu être activé"); return false; }
}
async function offLock() {
  if (await openPad({title:'Désactiver le verrou', sub:'Entrez votre code', len:lk.len, cancel:true, onPin:checkPin}) === null) return false;
  lk = null; saveLk(); toast('Verrou désactivé'); return true;
}
let secBusy = false;
async function secUI() {
  secBusy = true;
  const on = !!lk; $('tLock').checked = on; $('lockChange').hidden = !on;
  const fa = on && await faceAvail(); $('faceRow').hidden = !fa; $('tFace').checked = !!(lk && lk.cred);
  $('secMsg').textContent = !on ? "Protégez l'application par un code, puis ajoutez Face ID." : 'Se referme après 1 minute en arrière-plan. Le verrou protège l’accès ; il ne chiffre pas les données.';
  secBusy = false;
}

/* ======================= events ======================= */
function bind() {
  /* month navigation (hero + expenses toolbar) */
  $$('.prevM').forEach(b => b.addEventListener('click', () => { tap(); view.setMonth(view.getMonth() - 1); render(); }));
  $$('.nextM').forEach(b => b.addEventListener('click', () => { tap(); view.setMonth(view.getMonth() + 1); render(); }));
  $$('.refr').forEach(r => r.addEventListener('ionRefresh', ev => { render(); setTimeout(() => ev.target.complete(), 400); }));
  $$('.addBtn').forEach(b => b.addEventListener('click', () => openAdd('exp')));
  $('addSave').addEventListener('click', () => openAdd('save'));
  $('pieMode').addEventListener('ionChange', ev => { pieMode = ev.detail.value; tap(); drawPie(byPoste()); });
  $('search').addEventListener('ionInput', renderList);

  /* add sheet */
  const am = $('addModal'); am.breakpoints = [0, 0.92]; am.initialBreakpoint = 0.92; am.handle = true;
  $('fMode').addEventListener('ionChange', ev => setMode(ev.detail.value));
  $('fCur').addEventListener('ionChange', conv); $('fAmt').addEventListener('input', conv);
  $('fChips').addEventListener('click', ev => { const c = ev.target.closest('ion-chip'); if (!c) return; sel = c.dataset.p; tap(); $$('#fChips ion-chip').forEach(x => x.classList.toggle('on', x === c)); $('fErr').textContent = ''; });
  $('fOk').addEventListener('click', saveAdd); $('fCancel').addEventListener('click', () => am.dismiss());
  $('fAmt').addEventListener('keydown', ev => { if (ev.key === 'Enter') saveAdd(); });

  /* delete by swipe (expenses + savings), with undo */
  document.addEventListener('click', async ev => {
    const b = ev.target.closest('[data-del]'); if (!b) return;
    const e = E.find(x => x.id === b.dataset.del); if (!e) return;
    const sl = b.closest('ion-item-sliding'); if (sl) await sl.close();
    tap(); await delEntry(e);
    toast(`${e.p} : ${money(e.a)} supprimé`, () => putEntry(e));
  });

  /* budget */
  const pm = $('posteModal'); pm.breakpoints = [0, 0.7, 1]; pm.initialBreakpoint = 0.7; pm.handle = true;
  $('postes').addEventListener('click', ev => { const it = ev.target.closest('[data-poste]'); if (it) openPoste(+it.dataset.poste); });
  $('pOk').addEventListener('click', savePoste); $('pCancel').addEventListener('click', () => pm.dismiss());
  $('pDel').addEventListener('click', async () => {
    const p = S.postes[editing]; if (!p || p.n === SAVE) return;
    if (!await confirmBox('Retirer ce poste ?', `« ${p.n} » sera retiré du budget. Les dépenses déjà notées restent dans la liste.`, 'Retirer', true)) return;
    S.postes.splice(editing, 1); await pm.dismiss(); await putSettings(); toast('Poste retiré');
  });
  $('summary').addEventListener('click', async ev => {
    if (!ev.target.closest('#incomeItem')) return;
    const v = await promptBox('Revenus d’un mois à 2 paies', String(S.income), {type:'number', message:'Le total de vos deux paies nettes.'});
    const n = parse(v); if (v !== null && n > 0) { S.income = Math.round(n * 100) / 100; await putSettings(); toast('Revenus mis à jour'); }
  });
  $('cut').addEventListener('ionChange', ev => { S.cut = (+ev.detail.value || 0) / 100; tap(); putSettings(); });
  $('rateItem').addEventListener('click', async () => {
    const v = await promptBox('Taux de change', String(S.rate || 408), {type:'number', message:'FCFA pour 1 dollar canadien.'});
    const n = parse(v); if (v !== null && n > 50) { S.rate = n; await putSettings(); toast('Taux mis à jour'); }
  });
  $('addPoste').addEventListener('click', async () => {
    const n = String(await promptBox('Nouveau poste', '', {placeholder:'Ex. : Garderie', attributes:{maxlength:40}}) || '').trim().slice(0, 40);
    if (!n) return; if (S.postes.some(p => p.n.toLowerCase() === n.toLowerCase())) { toast('Ce poste existe déjà'); return; }
    S.postes.splice(Math.max(0, S.postes.findIndex(p => p.n === SAVE)), 0, {n, a:0, d:null});
    await putSettings(); openPoste(S.postes.findIndex(p => p.n === n));
  });

  /* chat */
  $('chatBar').addEventListener('submit', ev => { ev.preventDefault(); const q = $('chatIn').value || ''; $('chatIn').value = ''; ask(q); });
  $('chatSend').addEventListener('click', ev => { ev.preventDefault(); const q = $('chatIn').value || ''; $('chatIn').value = ''; ask(q); });
  $('sugg').addEventListener('click', ev => { const c = ev.target.closest('ion-chip'); if (c) ask(c.textContent.trim()); });

  /* settings */
  const sm = $('setModal');
  $('gear').addEventListener('click', async () => { tap(); await sm.present(); bkUI(); srvCheck(); secUI(); notifUI(); });
  $('setClose').addEventListener('click', () => sm.dismiss());
  $('srvSave').addEventListener('click', async () => { SK = String($('srvKey').value || '').trim(); try { localStorage.setItem('bud.srv', SK); } catch {} $('srvMsg').textContent = 'Vérification…'; await srvCheck(); });
  $('tLock').addEventListener('ionChange', async ev => {
    if (secBusy) return;
    if (ev.detail.checked && !lk) { await sm.dismiss(); await setLock(); await sm.present(); }
    else if (!ev.detail.checked && lk) { await sm.dismiss(); await offLock(); await sm.present(); }
    secUI();
  });
  $('tFace').addEventListener('ionChange', async ev => {
    if (secBusy || !lk) return;
    if (ev.detail.checked && !lk.cred) await setFace();
    else if (!ev.detail.checked && lk.cred) { lk.cred = null; saveLk(); toast('Face ID désactivé'); }
    secUI();
  });
  $('lockChange').addEventListener('click', async () => { await sm.dismiss(); await setLock(); await sm.present(); secUI(); });
  $('tNotif').addEventListener('ionChange', async ev => { if (notifBusy) return; if (ev.detail.checked && !await enableNotif()) $('tNotif').checked = false; notifUI(); });
  $('notifTest').addEventListener('click', async () => {
    try { const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription(); await srv('/push/test', {endpoint:sub.endpoint}); toast('Notification de test envoyée'); }
    catch { toast('Échec du test'); }
  });
  $('bkFreq').addEventListener('ionChange', ev => { BK.freq = +ev.detail.value; saveBK(); autoBackup().then(bkUI); });
  $('bkKeep').addEventListener('ionChange', ev => { BK.keep = +ev.detail.value; saveBK(); bkUI(); });
  $('bkNow').addEventListener('click', async () => { toast(await snapshot0('manuelle') ? 'Copie enregistrée sur ce téléphone' : 'Impossible d’enregistrer la copie ici'); bkUI(); });
  $('bkExport').addEventListener('click', exportFile);
  $('bkImport').addEventListener('click', ev => { if (ev.target.id !== 'bkFile') $('bkFile').click(); });
  $('bkFile').addEventListener('change', async ev => {
    const f = ev.target.files[0]; ev.target.value = ''; if (!f) return;
    try {
      const d = JSON.parse(await f.text());
      if (!await confirmBox('Restaurer ce fichier ?', 'Vos données actuelles seront remplacées. Une copie de l’état actuel est gardée.', 'Restaurer', true)) return;
      await restore(d); toast('Données restaurées'); bkUI();
    } catch { toast('Ce fichier n’est pas une sauvegarde de Mon budget'); }
  });
  $('bkSrv').addEventListener('click', async () => {
    try {
      const list = await srv('/backup'); if (!list.length) { toast('Aucune copie sur le serveur'); return; }
      if (!await confirmBox('Restaurer la copie du serveur ?', `Copie du ${list[0].slice(6, 8)}/${list[0].slice(4, 6)}/${list[0].slice(0, 4)}. Vos données actuelles seront remplacées.`, 'Restaurer', true)) return;
      await restore(await srv('/backup/' + encodeURIComponent(list[0]))); toast('Copie du serveur restaurée'); bkUI();
    } catch { toast('Restauration impossible'); }
  });
  $('bkList').addEventListener('click', async ev => {
    const it = ev.target.closest('[data-rs]'); if (!it) return;
    const at = +it.dataset.rs, d = (await bkList()).find(x => x.at === at); if (!d) return;
    if (!await confirmBox('Restaurer cette copie ?', `Copie du ${fdate(at)}. Vos données actuelles seront remplacées ; l’état actuel est gardé en copie.`, 'Restaurer', true)) return;
    try { await restore(d); toast('Copie restaurée'); } catch { toast('Restauration impossible'); } bkUI();
  });
  $('copy').addEventListener('click', async () => { try { await navigator.clipboard.writeText(JSON.stringify({budget:S, depenses:E}, null, 1)); toast('Données copiées'); } catch { toast('Copie refusée par le navigateur'); } });

  /* lock pad */
  $('lkP').addEventListener('click', ev => { const b = ev.target.closest('[data-k]'); if (b) key(b.dataset.k); });
  $('lkOk').addEventListener('click', submitPin);
  $('lkCancel').addEventListener('click', () => closePad(null));
  $('lkFace').addEventListener('click', async () => { if (opts && opts.onFace) await opts.onFace(); });
  document.addEventListener('keydown', ev => { if (!opts) return; if (/^[0-9]$/.test(ev.key)) key(ev.key); else if (ev.key === 'Backspace') key('del'); else if (ev.key === 'Enter') submitPin(); });
  $('lkForgot').addEventListener('click', () => {
    if (!forgotStep) { forgotStep = 1; $('lkE').textContent = 'Sans le code ni Face ID, il faut effacer le verrou et les données de cet appareil.'; $('lkForgot').textContent = 'Effacer et recommencer'; return; }
    try { ['bud.lock', 'bud.s', 'bud.e'].forEach(k => localStorage.removeItem(k)); } catch {} location.reload();
  });
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) hiddenAt = Date.now();
    else { if (lk && Date.now() - hiddenAt > 60000) unlock(); autoBackup(); }
  });
  setInterval(autoBackup, 36e5);
}
let notifBusy = false;
function notifUI() {
  if (!canNotify()) return;
  notifBusy = true; $('notifBox').hidden = false; $('tNotif').checked = Notification.permission === 'granted'; notifBusy = false;
  if (Notification.permission === 'granted' && SK) $('notifTest').hidden = false;
}

/* ======================= start ======================= */
async function start() {
  await Promise.all(['ion-app', 'ion-tabs', 'ion-modal', 'ion-progress-bar'].map(t => customElements.whenDefined(t)));
  if (window.Chart) { Chart.defaults.font.family = getComputedStyle(document.body).fontFamily; Chart.defaults.color = css('--mut') || '#6b7a75'; }
  bind();
  if (lk) unlock(); else document.documentElement.classList.remove('locked');
  await initData();
  try { if (window.claude && claude.use) ai = await claude.use('sample'); } catch {}
  if (!ai && selfHosted && SK) await srvCheck();
  if (ai) chatReady(); else { $('chatOff').hidden = false; $('sugg').hidden = true; $('chatFoot').hidden = true; }
  try { if ('serviceWorker' in navigator && !/claude/.test(location.hostname) && window.top === window) navigator.serviceWorker.register('sw.js').catch(() => {}); } catch {}
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
