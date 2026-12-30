(() => {
'use strict';
if (location.hash.startsWith('#find=')) return; // Gast-Ansicht (find.js)
const STORE_KEY = 'sitzplaner-store-v2';
const $ = (s) => document.querySelector(s);
const ABI = window.ABI || null; // in der AK-App 
const SANDBOX = !ABI && (() => { try { return window.top !== window.self; } catch { return true; } })();
const FONT = 'Figtree, Inter, system-ui, -apple-system, "Segoe UI", sans-serif';
const SHAPES = { round: 'Rund', rect: 'Rechteckig', long: 'Lange Tafel' };

// Daten u. Speicher
  
function newState(p = {}) {
  return { project: { name: p.name || 'Neues Event', date: p.date || '', code: p.code || '' }, settings: { names: 'full' }, guests: [], tables: [], objects: [], nextId: 1, updated: Date.now() };
}
function normalize(s) {
  s.project ||= { name: s.name || 'Mein Event', date: '', code: '' }; delete s.name;
  s.settings ||= { names: 'full' };
  s.guests ||= []; s.tables ||= []; s.objects ||= [];
  s.tables.forEach((t) => { t.rot ??= 0; });
  s.objects.forEach((o) => { o.rot ??= 0; });
  const ids = [...s.guests, ...s.tables, ...s.objects].map((x) => +x.id || 0);
  s.nextId = Math.max(+s.nextId || 1, ...ids, 0) + 1;
  s.updated ||= Date.now();
  return s;
}
function pid() { return 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5); }
function loadStore() {
  if (ABI) {
    const s = ABI.state ? normalize(ABI.state) : newState(ABI.project);
    Object.assign(s.project, { name: ABI.project.name, date: ABI.project.date });
    return { current: 'abi', data: { abi: s } };
  }
  try {
    const st = JSON.parse(localStorage.getItem(STORE_KEY));
    if (st && st.data && st.data[st.current]) { Object.values(st.data).forEach(normalize); return st; }
  } catch {}
  const id = pid(), s = newState({ name: 'Mein erstes Event' });
  // alte version übernehmen
  let old = null;
  try { old = JSON.parse(localStorage.getItem('sitzplaner-v1') || localStorage.getItem('sitzplan-v1')); } catch {}
  if (old && old.guests) return { current: id, data: { [id]: normalize(old) } };
  return { current: id, data: { [id]: s } };
}
let store = loadStore();
let state = store.data[store.current];
let history = [];
let sel = null; // { k:'t'|'o', id }

function save() {
  state.updated = Date.now(); store.data[store.current] = state;
  if (ABI) window.parent.postMessage({ type: 'abi-save', state }, '*');
  else try { localStorage.setItem(STORE_KEY, JSON.stringify(store)); } catch {}
  updateAutosaveInfo();
}
function snap() { history.push(JSON.stringify(state)); if (history.length > 100) history.shift(); }
function uid() { return state.nextId++; }
function commit() { save(); render(); }
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const num = (v, d) => { const n = parseFloat(v); return Number.isFinite(n) ? n : d; };
const normRot = (r) => ((Math.round(r) % 360) + 360) % 360;
function fmtDate(iso) { if (!iso) return ''; const [y, m, d] = iso.split('-'); return d && m && y ? `${d}.${m}.${y}` : iso; }
function timeStr(ts) { return new Date(ts).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }); }
function updateAutosaveInfo() { $('#autosaveInfo').textContent = `Automatisch gespeichert um ${timeStr(state.updated)} Uhr (${ABI ? 'in der Abi-App' : 'in diesem Browser'})`; }

// hinweis texte 
function toast(m) { const d = $('#msgDialog'); $('#msgText').textContent = m; $('#msgCancel').hidden = true; d.onclose = null; d.showModal(); }
function ask(m, cb) {
  const d = $('#msgDialog'); $('#msgText').textContent = m; $('#msgCancel').hidden = false;
  d.onclose = () => { const ok = d.returnValue === 'ok'; d.returnValue = ''; d.onclose = null; if (ok) cb(); };
  d.showModal();
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-rot]'); if (!b) return;
  const inp = b.parentElement.querySelector('input'); inp.value = normRot(num(inp.value, 0) + +b.dataset.rot);
});

// farben u. namen

function hue(g) { let h = 0; for (const c of g) h = (h * 31 + c.charCodeAt(0)) % 360; return h; }
function hslToHex(h, s, l) {
  s /= 100; l /= 100; const k = (n) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = (n) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))));
  return '#' + [f(0), f(8), f(4)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
const colorOf = (g) => g.color || (g.group ? hslToHex(hue(g.group), 58, 42) : '#69327A');
function ink(hex) { const n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255; return (0.299 * r + 0.587 * g + 0.114 * b) > 165 ? '#1b1820' : '#fff'; }
function initials(name) {
  const m = name.match(/^(.*?)(\s*\+\d+)?$/), core = (m[1] || name).trim(), suf = (m[2] || '').trim();
  const w = core.split(/[\s\-]+/).filter(Boolean);
  const s = w.length > 1 ? w.slice(0, 3).map((x) => x[0]).join('') : core.slice(0, 2);
  return s.toUpperCase() + suf;
}
const seatLabel = (g, mode) => ((mode || state.settings.names) === 'initials' ? initials(g.name) : g.name);

// geometrie

function geom(t) {
  const n = t.seats;
  if (t.shape === 'round') {
    const R = Math.max(58, n * 16), seats = [];
    for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2 - Math.PI / 2; seats.push({ x: R + Math.cos(a) * (R + 22), y: R + Math.sin(a) * (R + 22) }); }
    return { w: R * 2, h: R * 2, seats };
  }
  const top = Math.ceil(n / 2), bot = n - top, per = t.shape === 'long' ? 96 : 100;
  const w = Math.max(140, top * per), h = t.shape === 'long' ? 56 : 100, seats = [];
  for (let i = 0; i < top; i++) seats.push({ x: w * (i + 0.5) / top, y: -22 });
  for (let i = 0; i < bot; i++) seats.push({ x: w * (i + 0.5) / bot, y: h + 22 });
  return { w, h, seats };
}
function rotBox(x, y, w, h, rot, pad) {
  const cx = x + w / 2, cy = y + h / 2, hw = w / 2 + pad, hh = h / 2 + pad, r = (rot * Math.PI) / 180, c = Math.abs(Math.cos(r)), s = Math.abs(Math.sin(r));
  const bw = hw * c + hh * s, bh = hw * s + hh * c;
  return [cx - bw, cy - bh, cx + bw, cy + bh];
}
const guestById = (id) => state.guests.find((g) => g.id === id);
function seated() { const ids = new Set(state.guests.map((g) => g.id)); return new Set(state.tables.flatMap((t) => t.guests.filter((x) => x != null && ids.has(x)))); }
const freeSeats = (t) => t.guests.filter((x) => x == null).length;

// aktionen
  
function addGuest(name, group, color) {
  name = (name || '').trim(); if (!name) return null;
  const g = { id: uid(), name, group: (group || '').trim() }; if (color) g.color = color;
  state.guests.push(g); return g;
}
function spawn(w = 200, h = 160) {
  const wrap = $('#wrap'), x0 = Math.round(wrap.scrollLeft / zoom / 12) * 12 + 36, y0 = Math.round(wrap.scrollTop / zoom / 12) * 12 + 72;
  const boxes = [...state.tables.map((t) => { const g = geom(t); return rotBox(t.x, t.y, g.w, g.h, t.rot || 0, 40); }),
    ...state.objects.map((o) => rotBox(o.x, o.y, o.w, o.h, o.rot || 0, 8))];
  const maxX = Math.min((wrap.scrollLeft + wrap.clientWidth) / zoom, 2500) - w;
  for (let y = y0; y < 1700; y += 48) {
    for (let x = x0; x < Math.max(maxX, x0 + 1); x += 48) {
      if (!boxes.some((b) => x < b[2] && x + w > b[0] && y < b[3] && y + h > b[1])) return [x, y];
    }
  }
  return [x0 + (boxes.length % 8) * 36, y0 + (boxes.length % 8) * 36];
}
function addTable(shape, seats) {
  seats = clamp(Math.round(num(seats, 8)), 1, 30);
  const n = state.tables.length + 1, g = geom({ shape, seats }), [x, y] = spawn(g.w + 100, g.h + 120);
  state.tables.push({ id: uid(), name: 'Tisch ' + n, shape, seats, x: x + 50, y: y + 50, rot: 0, guests: Array(seats).fill(null) });
}
const PRESETS = {
  'Bühne': [360, 120, '#f59e0b'], 'Tanzfläche': [300, 300, '#38bdf8'], 'Buffet': [336, 72, '#34d399'], 'DJ-Pult': [120, 72, '#a78bfa'],
  'Bar': [264, 72, '#fb7185'], 'Eingang': [120, 48, '#94a3b8'], 'Fotobox': [108, 108, '#f472b6'], 'Sonstiges': [168, 96, '#94a3b8'],
};
function addObject(kind) {
  const [w, h, color] = PRESETS[kind] || PRESETS['Sonstiges'], [x, y] = spawn(w + 16, h + 16);
  const o = { id: uid(), label: kind === 'Sonstiges' ? 'Objekt' : kind, x, y, w, h, rot: 0, color };
  state.objects.push(o); return o;
}
function unseat(gid) { state.tables.forEach((t) => { t.guests = t.guests.map((x) => (x === gid ? null : x)); }); }
function seatGuest(gid, tid, idx) {
  const t = state.tables.find((x) => x.id === tid); if (!t) return false;
  let from = null;
  state.tables.forEach((tt) => tt.guests.forEach((x, i) => { if (x === gid) from = { t: tt, i }; }));
  if (idx == null) {
    idx = t.guests.indexOf(null);
    if (idx < 0) { toast('Dieser Tisch ist voll.'); return false; }
  }
  const other = t.guests[idx];
  if (from) from.t.guests[from.i] = other ?? null; // TAUSCH
  t.guests[idx] = gid;
  return true;
}
function groupMembersUnseated(g) {
  const s = seated();
  return [g, ...state.guests.filter((x) => x.group && x.group === g.group && x.id !== g.id && !s.has(x.id))];
}
function placeGroup(t, members, startIdx) {
  const n = t.seats, start = startIdx ?? 0, slots = [];
  for (let k = 0; k < n; k++) { const i = (start + k) % n; if (t.guests[i] == null) slots.push(i); }
  if (slots.length < members.length) {
    toast(`An ${t.name} ${slots.length === 1 ? 'ist nur 1 Platz' : 'sind nur ' + slots.length + ' Plätze'} frei, die Gruppe hat ${members.length} Personen.`);
    return false;
  }
  members.forEach((m, k) => { t.guests[slots[k]] = m.id; });
  return true;
}
function autoAssign() {
  snap();
  const s = seated(), todo = state.guests.filter((g) => !s.has(g.id)), groups = {}, singles = [];
  todo.forEach((g) => { if (g.group) (groups[g.group] ||= []).push(g); else singles.push(g); });
  const fill = (t, list) => { for (const g of list) { const i = t.guests.indexOf(null); if (i < 0) break; t.guests[i] = g.id; } };
  let left = 0;
  for (const grp of Object.values(groups).sort((a, b) => b.length - a.length)) {
    const fits = state.tables.filter((t) => freeSeats(t) >= grp.length).sort((a, b) => freeSeats(a) - freeSeats(b));
    if (fits.length) { fill(fits[0], grp); continue; }
    let rest = [...grp];
    for (const t of [...state.tables].sort((a, b) => freeSeats(b) - freeSeats(a))) { if (!rest.length) break; fill(t, rest.splice(0, freeSeats(t))); }
    left += rest.length;
  }
  singles.sort((a, b) => a.name.localeCompare(b.name));
  for (const g of singles) {
    const t = state.tables.filter((t) => freeSeats(t) > 0).sort((a, b) => freeSeats(a) - freeSeats(b))[0];
    if (!t) { left++; continue; }
    fill(t, [g]);
  }
  commit();
  if (left) toast(`${left} Gäste haben keinen Platz mehr bekommen. Füge weitere Tische hinzu.`);
}
function statsData() {
  const s = seated(), seats = state.tables.reduce((a, t) => a + t.seats, 0);
  return { guests: state.guests.length, seated: s.size, open: state.guests.length - s.size, tables: state.tables.length, seats, free: seats - s.size,
    groups: new Set(state.guests.map((g) => g.group).filter(Boolean)).size, objects: state.objects.length };
}

// rendern
  
function render() { renderHeader(); renderList(); renderCanvas(); renderStats(); }
function renderHeader() {
  const p = state.project;
  $('#pName').textContent = p.name;
  $('#pMeta').textContent = [fmtDate(p.date), p.code].filter(Boolean).join('  ·  ') || 'Datum & Code hinzufügen';
  document.title = p.name + ' – Sitzplaner';
  document.querySelectorAll('#nameMode button').forEach((b) => b.classList.toggle('on', b.dataset.names === state.settings.names));
  const wz = state.settings.zoom || 1; if (Math.abs(wz - zoom) > 0.0005) { zoom = wz; if (typeof applyZoom === 'function') applyZoom(); }
  updateAutosaveInfo();
}
function renderList() {
  const s = seated(), q = $('#search').value.trim().toLowerCase(), list = $('#unassigned'); list.innerHTML = '';
  const open = state.guests.filter((g) => !s.has(g.id) && (!q || (g.name + ' ' + g.group).toLowerCase().includes(q)));
  const by = {}; open.forEach((g) => (by[g.group || ''] ||= []).push(g));
  Object.keys(by).sort((a, b) => (a === '' ? 1 : b === '' ? -1 : a.localeCompare(b))).forEach((k) => {
    if (k) { const h = document.createElement('div'); h.className = 'group-head'; h.textContent = `${k} · ${by[k].length}`; list.append(h); }
    by[k].forEach((g) => list.append(guestEl(g)));
  });
  if (!open.length) list.innerHTML = '<span class="empty-note">' + (state.guests.length ? (q ? 'Keine Treffer.' : 'Alle Gäste sind platziert.') : 'Noch keine Gäste angelegt.') + '</span>';
  $('#guestCount').textContent = state.guests.length;
  $('#groupList').innerHTML = [...new Set(state.guests.map((g) => g.group).filter(Boolean))].map((g) => `<option value="${esc(g)}">`).join('');
}
function renderStats() {
  const d = statsData(), box = (v, l, c = '') => `<div class="stat ${c}"><b>${v}</b><span>${l}</span></div>`;
  $('#stats').innerHTML = box(d.guests, 'Gäste') + box(d.seated, 'Platziert', 'good') + box(d.open, 'Ohne Platz', d.open ? 'warn' : '') + box(d.tables, 'Tische') + box(d.seats, 'Plätze gesamt') + box(d.free, 'Plätze frei') +
    (d.open > d.free ? '<div class="alert">Zu wenig Plätze für alle Gäste.</div>' : '');
}
function guestEl(g) {
  const e = document.createElement('div');
  e.className = 'guest'; e.draggable = true; e.dataset.gid = g.id;
  e.innerHTML = `<span class="dot" style="background:${colorOf(g)}"></span><span class="name">${esc(g.name)}</span><span class="btns"><button type="button" data-act="edit" title="Bearbeiten">✎</button><button type="button" data-act="del" title="Löschen">✕</button></span>`;
  return e;
}
function applyRot(el, ent) {
  const r = ent.rot || 0; el.style.transform = r ? `rotate(${r}deg)` : '';
  if (el.dataset.tid) el.style.setProperty('--r', -r + 'deg');
  else { const l = el.querySelector('.olabel'); if (l) l.style.transform = r > 90 && r < 270 ? 'rotate(180deg)' : ''; }
}
function objEl(o) {
  const e = document.createElement('div');
  e.className = 'obj' + (sel && sel.k === 'o' && sel.id === o.id ? ' sel' : ''); e.dataset.oid = o.id;
  e.style.cssText = `left:${o.x}px;top:${o.y}px;width:${o.w}px;height:${o.h}px;background:${o.color}33;border-color:${o.color};color:${o.color}`;
  e.innerHTML = `<span class="olabel">${esc(o.label)}</span><div class="rz"></div><div class="rot" title="Drehen"></div><button class="edit" type="button" title="Bearbeiten">✎</button><button class="dup" type="button" title="Duplizieren"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/></svg></button>`;
  applyRot(e, o); return e;
}
function tableEl(t) {
  const { w, h, seats } = geom(t), e = document.createElement('div'), filled = t.guests.filter((x) => x != null).length;
  e.className = `table ${t.shape}` + (filled === t.seats ? ' full' : '') + (sel && sel.k === 't' && sel.id === t.id ? ' sel' : '');
  e.style.cssText = `left:${t.x}px;top:${t.y}px;width:${w}px;height:${h}px`; e.dataset.tid = t.id;
  e.innerHTML = `<div class="tlabel"><div class="tname">${esc(t.name)}</div><div class="tcount">${filled}/${t.seats}</div></div><div class="rot" title="Drehen"></div><button class="edit" type="button" title="Bearbeiten">✎</button><button class="dup" type="button" title="Duplizieren"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/></svg></button>`;
  seats.forEach((p, i) => {
    const gid = t.guests[i], g = gid != null ? guestById(gid) : null, s = document.createElement('div');
    s.className = 'seat ' + (g ? 'filled' : 'empty'); s.style.left = p.x + 'px'; s.style.top = p.y + 'px'; s.dataset.tid = t.id; s.dataset.idx = i;
    if (g) { const c = colorOf(g); s.textContent = seatLabel(g); s.title = g.name + (g.group ? ' · ' + g.group : ''); s.style.background = c; s.style.color = ink(c); s.draggable = true; s.dataset.gid = g.id; }
    else s.textContent = i + 1;
    e.append(s);
  });
  applyRot(e, t); return e;
}
function renderCanvas() {
  const cv = $('#canvas'), frag = document.createDocumentFragment();
  state.objects.forEach((o) => frag.append(objEl(o)));
  state.tables.forEach((t) => frag.append(tableEl(t)));
  cv.replaceChildren(frag);
}

// Gästeliste Bearbeiten/Löschen
$('#unassigned').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-act]'); if (!b) return;
  const gid = +b.closest('.guest').dataset.gid;
  if (b.dataset.act === 'edit') openGuest(gid);
  else { snap(); state.guests = state.guests.filter((k) => k.id !== gid); commit(); }
});

// Drag & Drop (Gäste)

let dragGid = null, dragFromList = false, overEl = null;
const setOver = (el) => { if (el === overEl) return; overEl?.classList.remove('over'); overEl = el; el?.classList.add('over'); };
document.addEventListener('dragstart', (e) => {
  const el = e.target.closest && e.target.closest('[data-gid]'); if (!el) return;
  dragGid = +el.dataset.gid; dragFromList = !!el.closest('#unassigned');
  e.dataTransfer.setData('text/plain', String(dragGid)); e.dataTransfer.effectAllowed = 'move';
});
document.addEventListener('dragover', (e) => {
  if (dragGid == null) return;
  const tgt = e.target.closest('.seat, .table, #unassigned');
  setOver(tgt ? (tgt.closest('.table') || tgt) : null);
  if (tgt) e.preventDefault();
});
document.addEventListener('dragend', () => { dragGid = null; setOver(null); });
document.addEventListener('drop', (e) => {
  if (dragGid == null) return;
  const gid = dragGid, fromList = dragFromList; dragGid = null; setOver(null);
  const seat = e.target.closest('.seat'), table = e.target.closest('.table'), un = e.target.closest('#unassigned');
  if (!seat && !table && !un) return;
  e.preventDefault(); snap();
  let ok = true; const g = guestById(gid);
  if (un) unseat(gid);
  else {
    const t = state.tables.find((x) => x.id === +(seat || table).dataset.tid), idx = seat ? +seat.dataset.idx : null;
    const members = fromList && g && g.group ? groupMembersUnseated(g) : [g];
    ok = members.length > 1 ? placeGroup(t, members, idx) : seatGuest(gid, t.id, idx) !== false;
  }
  if (!ok) { history.pop(); return; }
  commit();
});

let mv = null;

// Zoom junge

const wrap = $('#wrap'), sizer = $('#sizer'), CANVAS_W = 2600, CANVAS_H = 1800;
let zoom = 1, zoomSave = null;
function applyZoom() {
  $('#canvas').style.transform = `scale(${zoom})`;
  sizer.style.width = CANVAS_W * zoom + 'px'; sizer.style.height = CANVAS_H * zoom + 'px';
  $('#zVal').textContent = Math.round(zoom * 100) + ' %';
}
function rememberZoom() { state.settings.zoom = zoom; clearTimeout(zoomSave); zoomSave = setTimeout(save, 400); }
function setZoom(z, cx, cy) {
  z = clamp(z, 0.25, 2); if (Math.abs(z - zoom) < 0.0005) return;
  cx ??= wrap.clientWidth / 2; cy ??= wrap.clientHeight / 2;
  const px = (wrap.scrollLeft + cx) / zoom, py = (wrap.scrollTop + cy) / zoom;
  zoom = z; applyZoom(); wrap.scrollLeft = px * z - cx; wrap.scrollTop = py * z - cy; rememberZoom();
}
function fitView() {
  let b = null;
  const add = (x) => { b = b ? [Math.min(b[0], x[0]), Math.min(b[1], x[1]), Math.max(b[2], x[2]), Math.max(b[3], x[3])] : x; };
  state.tables.forEach((t) => { const g = geom(t); add(rotBox(t.x, t.y, g.w, g.h, t.rot || 0, 72)); });
  state.objects.forEach((o) => add(rotBox(o.x, o.y, o.w, o.h, o.rot || 0, 8)));
  if (!b) { zoom = 1; applyZoom(); wrap.scrollTo(0, 0); rememberZoom(); return; }
  const w = b[2] - b[0], h = b[3] - b[1];
  zoom = clamp(Math.min(wrap.clientWidth / w, wrap.clientHeight / h) * 0.94, 0.25, 1.5); applyZoom();
  wrap.scrollLeft = b[0] * zoom - (wrap.clientWidth - w * zoom) / 2; wrap.scrollTop = b[1] * zoom - (wrap.clientHeight - h * zoom) / 2; rememberZoom();
}
$('#zIn').onclick = () => setZoom(zoom * 1.2);
$('#zOut').onclick = () => setZoom(zoom / 1.2);
$('#zVal').onclick = () => setZoom(1);
$('#zFit').onclick = fitView;
// strg/cmd + mausrad oder finger pinch auf trackpad
wrap.addEventListener('wheel', (e) => {
  if (!(e.ctrlKey || e.metaKey)) return;
  e.preventDefault(); const r = wrap.getBoundingClientRect();
  setZoom(zoom * Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0025)), e.clientX - r.left, e.clientY - r.top);
}, { passive: false });
// zwei-finger-pinch handy/tablet
let pinch = null;
const tdist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
wrap.addEventListener('touchstart', (e) => { if (e.touches.length === 2) { mv = null; pinch = { d: tdist(e.touches), z: zoom }; } }, { passive: true });
wrap.addEventListener('touchmove', (e) => {
  if (!pinch || e.touches.length !== 2) return;
  e.preventDefault(); const t = e.touches, r = wrap.getBoundingClientRect();
  setZoom(pinch.z * tdist(t) / pinch.d, (t[0].clientX + t[1].clientX) / 2 - r.left, (t[0].clientY + t[1].clientY) / 2 - r.top);
}, { passive: false });
wrap.addEventListener('touchend', (e) => { if (e.touches.length < 2) pinch = null; });
// tasten + -
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) || document.querySelector('dialog[open]')) return;
  if (e.key === '+' || e.key === '=') setZoom(zoom * 1.2); else if (e.key === '-') setZoom(zoom / 1.2); else if (e.key === '0') fitView();
});

// Tische u. Objekte auswählen, verschieben, drehen, vergrößern

const cv = $('#canvas');
function select(k, id) {
  if (sel && sel.k === k && sel.id === id) return;
  sel = k ? { k, id } : null;
  cv.querySelectorAll('.sel').forEach((x) => x.classList.remove('sel'));
  if (k) cv.querySelector(k === 't' ? `[data-tid="${id}"].table` : `[data-oid="${id}"]`)?.classList.add('sel');
}
const entOf = (el) => (el.dataset.tid ? state.tables.find((x) => x.id === +el.dataset.tid) : state.objects.find((x) => x.id === +el.dataset.oid));
cv.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  const el = e.target.closest('.table, .obj');
  if (!el) { select(null); return; }
  select(el.dataset.tid ? 't' : 'o', +(el.dataset.tid || el.dataset.oid));
  if (e.target.closest('.seat.filled') || e.target.closest('.edit') || e.target.closest('.dup')) return;
  const ent = entOf(el), mode = e.target.closest('.rot') ? 'rot' : e.target.closest('.rz') ? 'rz' : 'move';
  const r = el.getBoundingClientRect();
  mv = { ent, el, mode, sx: e.clientX, sy: e.clientY, ox: ent.x, oy: ent.y, ow: ent.w, oh: ent.h, cx: r.left + r.width / 2, cy: r.top + r.height / 2, moved: mode === 'rot' };
  if (mode === 'rot') snap();
  el.setPointerCapture(e.pointerId);
  if (mode === 'rot') e.preventDefault();
});
cv.addEventListener('pointermove', (e) => {
  if (!mv) return;
  const dx = (e.clientX - mv.sx) / zoom, dy = (e.clientY - mv.sy) / zoom, snapTo = (v) => Math.round(v / 12) * 12;
  if (mv.mode === 'rot') {
    let a = (Math.atan2(e.clientY - mv.cy, e.clientX - mv.cx) * 180) / Math.PI + 90;
    a = e.shiftKey ? Math.round(a) : Math.round(a / 5) * 5;
    mv.ent.rot = normRot(a); applyRot(mv.el, mv.ent); return;
  }
  if (!mv.moved && Math.hypot(dx, dy) < 4) return;
  if (!mv.moved) { snap(); mv.moved = true; }
  if (mv.mode === 'rz') {
    const r = ((mv.ent.rot || 0) * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
    const lx = dx * c + dy * s, ly = -dx * s + dy * c;
    mv.ent.w = Math.max(48, snapTo(mv.ow + lx)); mv.ent.h = Math.max(24, snapTo(mv.oh + ly));
    mv.el.style.width = mv.ent.w + 'px'; mv.el.style.height = mv.ent.h + 'px';
  } else {
    mv.ent.x = Math.max(24, snapTo(mv.ox + dx)); mv.ent.y = Math.max(60, snapTo(mv.oy + dy));
    mv.el.style.left = mv.ent.x + 'px'; mv.el.style.top = mv.ent.y + 'px';
  }
});
const endMove = () => { if (mv && mv.moved) save(); mv = null; };
cv.addEventListener('pointerup', endMove);
cv.addEventListener('pointercancel', endMove);


// bearbeiten-texte

let editing = null;
function openTable(id) {
  const t = state.tables.find((x) => x.id === id); if (!t) return; editing = id;
  $('#tdName').value = t.name; $('#tdSeats').value = t.seats; $('#tdShape').value = t.shape; $('#tdRot').value = t.rot || 0; $('#tableDialog').showModal();
}
function openObj(id) {
  const o = state.objects.find((x) => x.id === id); if (!o) return; editing = id;
  $('#odName').value = o.label; $('#odW').value = o.w; $('#odH').value = o.h; $('#odColor').value = o.color; $('#odRot').value = o.rot || 0; $('#objDialog').showModal();
}
function openGuest(id) {
  const g = guestById(id); if (!g) return; editing = id;
  $('#gdName').value = g.name; $('#gdGroup').value = g.group || ''; $('#gdUse').checked = !!g.color; $('#gdColor').value = g.color || colorOf(g);
  $('#gdApply').checked = false; $('#gdUnseat').hidden = !seated().has(id); $('#guestDialog').showModal();
}
cv.addEventListener('dblclick', (e) => {
  const seat = e.target.closest('.seat.filled'); if (seat) { openGuest(+seat.dataset.gid); return; }
  const t = e.target.closest('.table'), o = e.target.closest('.obj');
  if (t) openTable(+t.dataset.tid); else if (o) openObj(+o.dataset.oid);
});
cv.addEventListener('click', (e) => {
  const b = e.target.closest('.edit, .dup'); if (!b) return;
  const el = b.parentElement, isT = !!el.dataset.tid, id = +(el.dataset.tid || el.dataset.oid);
  if (b.classList.contains('dup')) { if (isT) duplicateTable(id); else duplicateObject(id); }
  else if (isT) openTable(id); else openObj(id);
});
function duplicateTable(id) {
  const t = state.tables.find((x) => x.id === id); if (!t) return; snap();
  const nums = state.tables.map((x) => +((x.name.match(/^Tisch (\d+)$/i) || [])[1] || 0)), g = geom(t), [x, y] = spawn(g.w + 100, g.h + 120);
  const name = /^Tisch \d+$/i.test(t.name) ? 'Tisch ' + (Math.max(0, ...nums) + 1) : t.name + ' (Kopie)';
  const c = { ...t, id: uid(), name, x: x + 50, y: y + 50, guests: Array(t.seats).fill(null) };
  state.tables.push(c); sel = { k: 't', id: c.id }; commit();
}
function duplicateObject(id) {
  const o = state.objects.find((x) => x.id === id); if (!o) return; snap();
  const [x, y] = spawn(o.w + 16, o.h + 16), c = { ...o, id: uid(), x, y };
  state.objects.push(c); sel = { k: 'o', id: c.id }; commit();
}
function closeHandler(id, fn) {
  const d = $(id);
  d.addEventListener('close', () => { const v = d.returnValue; d.returnValue = ''; fn(v); editing = null; });
}
closeHandler('#tableDialog', (v) => {
  const t = state.tables.find((x) => x.id === editing); if (!t) return;
  if (v === 'duplicate') duplicateTable(t.id);
  else if (v === 'delete') { snap(); state.tables = state.tables.filter((x) => x !== t); select(null); commit(); }
  else if (v === 'ok') {
    snap();
    const n = clamp(Math.round(num($('#tdSeats').value, t.seats)), 1, 30);
    t.name = $('#tdName').value.trim() || t.name; t.shape = $('#tdShape').value; t.rot = normRot(num($('#tdRot').value, 0));
    if (n < t.seats) t.guests = t.guests.slice(0, n); else while (t.guests.length < n) t.guests.push(null);
    t.seats = n; commit();
  }
});
closeHandler('#objDialog', (v) => {
  const o = state.objects.find((x) => x.id === editing); if (!o) return;
  if (v === 'duplicate') duplicateObject(o.id);
  else if (v === 'delete') { snap(); state.objects = state.objects.filter((x) => x !== o); select(null); commit(); }
  else if (v === 'ok') {
    snap(); o.label = $('#odName').value.trim() || o.label;
    o.w = clamp(num($('#odW').value, o.w), 24, 1600); o.h = clamp(num($('#odH').value, o.h), 24, 1600);
    o.color = $('#odColor').value; o.rot = normRot(num($('#odRot').value, 0)); commit();
  }
});
closeHandler('#guestDialog', (v) => {
  const g = guestById(editing); if (!g) return;
  if (v === 'delete') { snap(); unseat(g.id); state.guests = state.guests.filter((x) => x !== g); commit(); }
  else if (v === 'unseat') { snap(); unseat(g.id); commit(); }
  else if (v === 'ok') {
    snap(); g.name = $('#gdName').value.trim() || g.name; g.group = $('#gdGroup').value.trim();
    const targets = $('#gdApply').checked && g.group ? state.guests.filter((x) => x.group === g.group) : [g];
    targets.forEach((x) => { if ($('#gdUse').checked) x.color = $('#gdColor').value; else delete x.color; });
    commit();
  }
});

// Projekte

let pjMode = 'edit';
function openProjectDialog(mode) {
  pjMode = mode;
  $('#pjTitle').textContent = mode === 'new' ? 'Neues Projekt' : 'Projektdetails';
  const p = mode === 'new' ? { name: '', date: '', code: '' } : state.project;
  $('#pjName').value = p.name; $('#pjDate').value = p.date; $('#pjCode').value = p.code;
  $('#projectDialog').showModal(); $('#pjName').focus();
}
closeHandler('#projectDialog', (v) => {
  if (v !== 'ok') return;
  const p = { name: $('#pjName').value.trim() || 'Neues Event', date: $('#pjDate').value, code: $('#pjCode').value.trim() };
  if (pjMode === 'new') { save(); const id = pid(); store.current = id; state = store.data[id] = newState(p); history = []; select(null); commit(); }
  else { snap(); state.project = p; commit(); }
});
$('#projectChip').onclick = () => openProjectDialog('edit');
function openProjects() {
  const list = $('#projList'); list.innerHTML = '';
  Object.entries(store.data).sort((a, b) => b[1].updated - a[1].updated).forEach(([id, s]) => {
    const row = document.createElement('div'); row.className = 'pitem' + (id === store.current ? ' cur' : '');
    const meta = [fmtDate(s.project.date), s.project.code, `${s.guests.length} Gäste`].filter(Boolean).join(' · ');
    row.innerHTML = `<div class="pi"><b>${esc(s.project.name)}</b><small>${esc(meta)}</small></div>` +
      (id === store.current ? '<small>geöffnet</small>' : `<button type="button" data-open="${id}" class="primary">Öffnen</button>`) + `<button type="button" data-del="${id}" class="danger" title="Projekt löschen">✕</button>`;
    list.append(row);
  });
  $('#projectsDialog').showModal();
}
$('#projList').addEventListener('click', (e) => {
  const o = e.target.closest('[data-open]'), d = e.target.closest('[data-del]');
  if (o) { save(); store.current = o.dataset.open; state = normalize(store.data[store.current]); history = []; select(null); $('#projectsDialog').close(); commit(); }
  else if (d) {
    const id = d.dataset.del;
    $('#projectsDialog').close();
    ask(`Projekt „${store.data[id].project.name}“ endgültig löschen?`, () => {
      delete store.data[id];
      if (!Object.keys(store.data).length) { const n = pid(); store.data[n] = newState({ name: 'Neues Event' }); store.current = n; }
      else if (id === store.current) store.current = Object.keys(store.data)[0];
      state = normalize(store.data[store.current]); history = []; select(null); commit(); openProjects();
    });
  }
});
$('#pjNew').onclick = () => { $('#projectsDialog').close(); openProjectDialog('new'); };

// Menü

const menu = $('#fileMenu'), fileBtn = $('#fileBtn');
const setMenu = (open) => { menu.hidden = !open; fileBtn.setAttribute('aria-expanded', String(open)); };
fileBtn.onclick = (e) => { e.stopPropagation(); setMenu(menu.hidden); };
document.addEventListener('click', (e) => { if (!menu.hidden && !e.target.closest('.menu-wrap')) setMenu(false); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setMenu(false); });
menu.addEventListener('click', (e) => { if (e.target.closest('.mi')) setMenu(false); });
$('#mSave').onclick = openSave;
$('#mLoad').onclick = () => { $('#loadText').value = ''; $('#loadDialog').showModal(); };
$('#mImport').onclick = openImport; $('#importOpen').onclick = openImport;
$('#mProjects').onclick = openProjects;
$('#mClear').onclick = () => ask('Plan leeren? Alle Gäste, Tische und Objekte dieses Projekts werden entfernt (rückgängig mit Strg+Z).', () => {
  snap(); Object.assign(state, { guests: [], tables: [], objects: [] }); select(null); commit();
});

// Speichern (Datei)
const slug = (s) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w\-]+/g, '-').replace(/^-+|-+$/g, '');
const fname = () => slug(state.project.code || state.project.name) || 'sitzplaner';
function download(name, blob) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function openSave() {
  $('#saveName').textContent = state.project.name;
  $('#saveAuto').textContent = `Automatisch gespeichert um ${timeStr(state.updated)} Uhr`;
  $('#saveFallback').hidden = true; $('#saveGo').textContent = SANDBOX ? 'Text anzeigen & kopieren' : 'Datei herunterladen';
  $('#saveDialog').showModal();
}
$('#saveGo').onclick = () => {
  const text = JSON.stringify(state, null, 2);
  if (SANDBOX) { $('#saveText').value = text; $('#saveFallback').hidden = false; $('#saveText').select(); try { navigator.clipboard.writeText(text); } catch {} return; }
  download(`${fname()}_${state.project.date || new Date().toISOString().slice(0, 10)}.json`, new Blob([text], { type: 'application/json' }));
  $('#saveDialog').close();
};
// Hochladen 
function loadProjectText(text) {
  try {
    const d = JSON.parse(text); if (!d || !Array.isArray(d.guests) || !Array.isArray(d.tables)) throw 0;
    save(); const id = pid(); store.current = id; state = store.data[id] = normalize(d); history = []; select(null); $('#loadDialog').close(); commit(); return true;
  } catch { toast('Diese Datei ist kein gültiges Sitzplaner-Projekt.'); return false; }
}
$('#loadFile').onchange = async (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) loadProjectText(await f.text()); };
$('#loadTextGo').onclick = () => loadProjectText($('#loadText').value);

// CSV-Import
function parseTable(text) {
  text = text.replace(/^﻿/, '');
  const first = text.split(/\r?\n/).find((l) => l.trim()) || '';
  const cnt = (d) => first.split(d).length - 1;
  const delim = [';', '\t', ','].sort((a, b) => cnt(b) - cnt(a))[0];
  const d = cnt(delim) ? delim : ';';
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true;
    else if (c === d) { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
    else cur += c;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some(Boolean));
}
function parseGuests(text) {
  const rows = parseTable(text); if (!rows.length) return { entries: [], error: '' };
  const H = { name: ['name', 'gast', 'gastname', 'namen'], first: ['vorname', 'firstname', 'first name'], last: ['nachname', 'familienname', 'lastname', 'last name'],
    group: ['gruppe', 'group', 'familie', 'sitzgruppe'], color: ['farbe', 'color', 'colour'], extra: ['begleitung', 'begleitungen', 'begleiter', 'weitere personen', 'weitere', 'plus'] };
  const head = rows[0].map((c) => c.toLowerCase()), idx = {};
  Object.entries(H).forEach(([k, names]) => { const i = head.findIndex((c) => names.includes(c)); if (i >= 0) idx[k] = i; });
  let data = rows;
  if (Object.keys(idx).length) {
    data = rows.slice(1);
    if (idx.name == null && idx.first == null && idx.last == null) return { entries: [], error: 'In der Kopfzeile fehlt eine Spalte „Name“ (oder „Vorname“ / „Nachname“).' };
  } else { idx.name = 0; if (rows[0].length > 1) idx.group = 1; if (rows[0].length > 2) idx.color = 2; }
  const entries = [];
  data.forEach((r) => {
    const get = (k) => (idx[k] != null ? r[idx[k]] || '' : '');
    const name = (idx.first != null || idx.last != null ? `${get('first')} ${get('last')}`.trim() : '') || get('name'); if (!name) return;
    const col = get('color').replace(/^#?/, '#'), extra = clamp(parseInt(get('extra'), 10) || 0, 0, 30);
    entries.push({ name, group: get('group'), color: /^#[0-9a-f]{6}$/i.test(col) ? col.toLowerCase() : '', extra });
  });
  return { entries, error: '' };
}
let impParsed = [];
function updateImport() {
  const { entries, error } = parseGuests($('#impText').value), pv = $('#impPreview'); impParsed = entries;
  $('#impGo').disabled = !entries.length; pv.classList.toggle('err', !!error);
  if (error) pv.textContent = error;
  else if (!entries.length) pv.textContent = 'Noch nichts erkannt.';
  else {
    const extra = entries.reduce((a, e) => a + e.extra, 0), groups = new Set(entries.map((e) => e.group).filter(Boolean)).size;
    pv.innerHTML = `<b>${entries.length + extra} Gäste</b> erkannt${extra ? ` (davon ${extra} Begleitungen)` : ''}${groups ? `, ${groups} Gruppen` : ''}.<br>` +
      entries.slice(0, 4).map((e) => esc(e.name) + (e.group ? ` <span>(${esc(e.group)})</span>` : '')).join(', ') + (entries.length > 4 ? ' …' : '');
  }
}
function openImport() { $('#impText').value = ''; updateImport(); $('#importDialog').showModal(); }
$('#impText').addEventListener('input', updateImport);
$('#impFile').onchange = async (e) => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  const buf = await f.arrayBuffer(); let txt;
  try { txt = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { txt = new TextDecoder('windows-1252').decode(buf); }
  $('#impText').value = txt; updateImport();
};
$('#impGo').onclick = () => {
  if (!impParsed.length) return; snap();
  impParsed.forEach((e) => {
    const group = e.group || (e.extra ? e.name : '');
    addGuest(e.name, group, e.color);
    for (let i = 1; i <= e.extra; i++) addGuest(`${e.name} +${i}`, group, e.color);
  });
  $('#importDialog').close(); commit();
};

// Bedienelemente
$('#guestForm').onsubmit = (e) => {
  e.preventDefault(); snap();
  const name = $('#guestName').value.trim(), extra = clamp(Math.round(num($('#guestExtra').value, 0)), 0, 30);
  let group = $('#guestGroup').value.trim(); if (extra > 0 && !group) group = name;
  addGuest(name, group); for (let i = 1; i <= extra; i++) addGuest(`${name} +${i}`, group);
  $('#guestName').value = ''; $('#guestExtra').value = 0; commit(); $('#guestName').focus();
};
$('#addTable').onclick = () => { snap(); addTable($('#tableShape').value, $('#tableSeats').value); commit(); };
$('#addObj').onclick = () => { snap(); const k = $('#objKind').value, o = addObject(k); commit(); if (k === 'Sonstiges') openObj(o.id); };
$('#search').oninput = renderList;
$('#autoBtn').onclick = autoAssign;
$('#undoBtn').onclick = undo;
function undo() { if (!history.length) return; state = normalize(JSON.parse(history.pop())); select(null); commit(); }
document.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'z' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { e.preventDefault(); undo(); } });
$('#nameMode').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; state.settings.names = b.dataset.names; save(); renderHeader(); renderCanvas(); });

// PNG / PDF / Druck
function sceneCanvas(tables, objects, o = {}) {
  const title = o.title, mode = o.names || state.settings.names, ff = o.font || FONT;
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  const add = (b) => { x0 = Math.min(x0, b[0]); y0 = Math.min(y0, b[1]); x1 = Math.max(x1, b[2]); y1 = Math.max(y1, b[3]); };
  tables.forEach((t) => { const g = geom(t); add(rotBox(t.x, t.y, g.w, g.h, t.rot || 0, 72)); });
  objects.forEach((ob) => add(rotBox(ob.x, ob.y, ob.w, ob.h, ob.rot || 0, 8)));
  if (x0 > x1) { x0 = y0 = 0; x1 = y1 = 100; }
  const top = title ? 46 : 0, W = Math.ceil(x1 - x0), H = Math.ceil(y1 - y0) + top;
  const k = Math.min(o.k || 2, 4200 / Math.max(W, H)), c = document.createElement('canvas');
  c.width = Math.round(W * k); c.height = Math.round(H * k);
  const g = c.getContext('2d'); g.scale(k, k); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
  if (title) { g.fillStyle = '#1f1b2d'; g.font = `700 22px ${ff}`; g.textAlign = 'left'; g.textBaseline = 'alphabetic'; g.fillText(title, 6, 30, W - 12); }
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const ox = -x0, oy = -y0 + top;
  objects.forEach((ob) => {
    g.save(); g.translate(ob.x + ob.w / 2 + ox, ob.y + ob.h / 2 + oy); g.rotate(((ob.rot || 0) * Math.PI) / 180);
    g.beginPath(); g.roundRect(-ob.w / 2, -ob.h / 2, ob.w, ob.h, 12); g.fillStyle = ob.color + '33'; g.fill(); g.lineWidth = 2; g.strokeStyle = ob.color; g.stroke();
    if (ob.rot > 90 && ob.rot < 270) g.rotate(Math.PI);
    g.fillStyle = '#1f1b2d'; g.font = `600 14px ${ff}`; g.fillText(ob.label, 0, 0, ob.w - 10); g.restore();
  });
  tables.forEach((t) => {
    const m = geom(t), rot = ((t.rot || 0) * Math.PI) / 180;
    g.save(); g.translate(t.x + m.w / 2 + ox, t.y + m.h / 2 + oy); g.rotate(rot);
    g.lineWidth = 2; g.strokeStyle = '#69327A'; g.fillStyle = '#fff'; g.beginPath();
    if (t.shape === 'round') g.arc(0, 0, m.w / 2, 0, Math.PI * 2); else g.roundRect(-m.w / 2, -m.h / 2, m.w, m.h, 14);
    g.fill(); g.stroke();
    g.save(); g.rotate(-rot); g.fillStyle = '#1f1b2d'; g.font = `650 13px ${ff}`; g.fillText(t.name, 0, -7, m.w - 16);
    g.fillStyle = '#6f6a82'; g.font = `11px ${ff}`; g.fillText(`${t.guests.filter((x) => x != null).length}/${t.seats}`, 0, 9); g.restore();
    m.seats.forEach((p, i) => {
      const gu = t.guests[i] != null ? guestById(t.guests[i]) : null;
      g.save(); g.translate(p.x - m.w / 2, p.y - m.h / 2); g.rotate(-rot);
      if (gu) {
        const label = seatLabel(gu, mode); g.font = `500 11px ${ff}`;
        const w = Math.min(92, Math.max(40, g.measureText(label).width + 18)), col = colorOf(gu);
        g.beginPath(); g.roundRect(-w / 2, -13, w, 26, 13); g.fillStyle = col; g.fill(); g.fillStyle = ink(col); g.fillText(label, 0, 0.5, w - 12);
      } else {
        g.beginPath(); g.arc(0, 0, 13, 0, Math.PI * 2); g.setLineDash([3, 3]); g.strokeStyle = '#c9c4d9'; g.lineWidth = 1; g.stroke(); g.setLineDash([]);
        g.fillStyle = '#aaa5bd'; g.font = `10px ${ff}`; g.fillText(String(i + 1), 0, 0.5);
      }
      g.restore();
    });
    g.restore();
  });
  return c;
}
const planTitle = () => state.project.name + (state.project.date ? '  ·  ' + fmtDate(state.project.date) : '');
const hasContent = () => { if (state.tables.length || state.objects.length) return true; toast('Es gibt noch nichts zu exportieren. Lege zuerst Tische an.'); return false; };
$('#exportPng').onclick = () => {
  if (!hasContent()) return;
  const c = sceneCanvas(state.tables, state.objects, { title: planTitle(), k: 2 });
  if (SANDBOX) { $('#imgOut').src = c.toDataURL('image/png'); $('#imgDialog').showModal(); }
  else c.toBlob((b) => download(fname() + '.png', b));
};
$('#printBtn').onclick = () => {
  if (!hasContent()) return;
  if (SANDBOX) { toast('Drucken ist in dieser Vorschau nicht möglich.'); return; }
  $('#printImg').src = sceneCanvas(state.tables, state.objects, { title: planTitle(), k: 2 }).toDataURL('image/png');
  setTimeout(() => window.print(), 80);
};


// Figtree in pdf
const FIG_FAMILY = 'FigtreePDF, ' + FONT;
const figUrls = (w) => [`fonts/figtree-latin-${w}-normal.woff`, `fonts/Figtree-${w === 400 ? 'Regular' : 'Bold'}.ttf`,
  `https://cdn.jsdelivr.net/npm/@fontsource/figtree@5/files/figtree-latin-${w}-normal.woff`,
  `https://cdn.jsdelivr.net/npm/@fontsource/figtree/files/figtree-latin-${w}-normal.woff`];
const isTtf = (u) => u.length > 12 && ((u[0] === 0 && u[1] === 1 && u[2] === 0 && u[3] === 0) || (u[0] === 0x74 && u[1] === 0x72 && u[2] === 0x75 && u[3] === 0x65));
async function inflate(u8) { return new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer()); }
async function deflate(u8) { return new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer()); }
async function woffToTtf(u) {
  const dv = new DataView(u.buffer, u.byteOffset, u.byteLength), n = dv.getUint16(12), tabs = [];
  for (let i = 0; i < n; i++) {
    const o = 44 + i * 20, off = dv.getUint32(o + 4), cl = dv.getUint32(o + 8), ol = dv.getUint32(o + 12);
    let data = u.subarray(off, off + cl); if (cl < ol) data = await inflate(data);
    tabs.push({ tag: u.subarray(o, o + 4), sum: dv.getUint32(o + 16), data });
  }
  tabs.sort((x, y) => String.fromCharCode(...x.tag) < String.fromCharCode(...y.tag) ? -1 : 1);
  let size = 12 + 16 * n; tabs.forEach((t) => { t.off = size; size += (t.data.length + 3) & ~3; });
  const out = new Uint8Array(size), ov = new DataView(out.buffer);
  ov.setUint32(0, dv.getUint32(4)); ov.setUint16(4, n);
  let pow = 1, lg = 0; while (pow * 2 <= n) { pow *= 2; lg++; }
  ov.setUint16(6, pow * 16); ov.setUint16(8, lg); ov.setUint16(10, n * 16 - pow * 16);
  tabs.forEach((t, i) => { const o = 12 + i * 16; out.set(t.tag, o); ov.setUint32(o + 4, t.sum); ov.setUint32(o + 8, t.off); ov.setUint32(o + 12, t.data.length); out.set(t.data, t.off); });
  return out;
}
async function fetchFont(w) {
  for (const url of figUrls(w)) {
    try {
      const r = await fetch(url); if (!r.ok) continue;
      let u = new Uint8Array(await r.arrayBuffer());
      if (u[0] === 0x77 && u[1] === 0x4f && u[2] === 0x46 && u[3] === 0x46) u = await woffToTtf(u);
      if (isTtf(u)) return u;
    } catch {}
  }
  return null;
}
function parseTtf(u) {
  const dv = new DataView(u.buffer, u.byteOffset, u.byteLength), n = dv.getUint16(4), T = {};
  for (let i = 0; i < n; i++) { const o = 12 + i * 16; T[String.fromCharCode(...u.subarray(o, o + 4))] = { off: dv.getUint32(o + 8), len: dv.getUint32(o + 12) }; }
  for (const k of ['head', 'hhea', 'hmtx', 'cmap']) if (!T[k]) throw new Error('Tabelle fehlt: ' + k);
  const upm = dv.getUint16(T.head.off + 18), nHM = dv.getUint16(T.hhea.off + 34);
  // cmap
  const co = T.cmap.off, nt = dv.getUint16(co + 2); let best = null;
  for (let i = 0; i < nt; i++) {
    const p = dv.getUint16(co + 4 + i * 8), e = dv.getUint16(co + 6 + i * 8), off = co + dv.getUint32(co + 8 + i * 8), f = dv.getUint16(off);
    const score = (p === 3 && e === 10 && f === 12) ? 4 : (p === 3 && e === 1 && f === 4) ? 3 : (p === 0 && f === 12) ? 2 : (p === 0 && f === 4) ? 1 : 0;
    if (score && (!best || score > best.score)) best = { score, off, f };
  }
  if (!best) throw new Error('keine nutzbare cmap');
  const gidOf = (cp) => {
    const o = best.off;
    if (best.f === 4) {
      if (cp > 0xffff) return 0;
      const sc = dv.getUint16(o + 6) / 2, endO = o + 14, startO = endO + 2 * sc + 2, deltaO = startO + 2 * sc, rangeO = deltaO + 2 * sc;
      for (let i = 0; i < sc; i++) {
        if (dv.getUint16(endO + 2 * i) >= cp) {
          const st = dv.getUint16(startO + 2 * i); if (st > cp) return 0;
          const delta = dv.getInt16(deltaO + 2 * i), ro = dv.getUint16(rangeO + 2 * i);
          if (!ro) return (cp + delta) & 0xffff;
          const g = dv.getUint16(rangeO + 2 * i + ro + 2 * (cp - st)); return g ? (g + delta) & 0xffff : 0;
        }
      }
      return 0;
    }
    const ng = dv.getUint32(o + 12);
    for (let i = 0; i < ng; i++) { const g = o + 16 + i * 12, s = dv.getUint32(g), e = dv.getUint32(g + 4); if (cp >= s && cp <= e) return dv.getUint32(g + 8) + (cp - s); }
    return 0;
  };
  const hh = T.hhea.off, hd = T.head.off;
  return { bytes: u, upm, bbox: [dv.getInt16(hd + 36), dv.getInt16(hd + 38), dv.getInt16(hd + 40), dv.getInt16(hd + 42)], asc: dv.getInt16(hh + 4), desc: dv.getInt16(hh + 6),
    gidOf, adv: (g) => dv.getUint16(T.hmtx.off + 4 * Math.min(g, nHM - 1)) };
}
const EXTRA = { 'ł': 'l', 'Ł': 'L', 'đ': 'd', 'Đ': 'D', 'ħ': 'h', 'Ħ': 'H', 'ø': 'o', 'Ø': 'O' };
function gidFor(f, ch) {
  let g = f.gidOf(ch.codePointAt(0)); if (g) return g;
  const base = EXTRA[ch] || ch.normalize('NFD')[0]; g = f.gidOf(base.codePointAt(0)); if (g) return g;
  return f.gidOf(63) || 0;
}
let figPromise = null;
function loadFigtree() {
  if (figPromise) return figPromise;
  figPromise = (async () => {
    try {
      const [r, b] = await Promise.all([fetchFont(400), fetchFont(700)]); if (!r || !b) return null;
      const R = parseTtf(r), B = parseTtf(b);
      if (typeof CompressionStream !== 'undefined') { try { R.z = await deflate(r); B.z = await deflate(b); } catch {} }
      try {
        const f1 = new FontFace('FigtreePDF', r.slice().buffer, { weight: '400' }), f2 = new FontFace('FigtreePDF', b.slice().buffer, { weight: '700' });
        await Promise.all([f1.load(), f2.load()]); document.fonts.add(f1); document.fonts.add(f2);
      } catch {}
      return { R, B };
    } catch { return null; }
  })().then((v) => { if (!v) figPromise = null; return v; });
  return figPromise;
}
let pdfFonts = null; 
function pdfStr(s, bold) {
  if (!pdfFonts) return `(${pdfEsc(s)})`;
  const slot = pdfFonts[bold ? 'F2' : 'F1']; let hex = '';
  for (const ch of s) { const g = gidFor(slot.font, ch); if (!slot.used.has(g)) slot.used.set(g, ch.normalize('NFD')[0] === ch ? ch : (EXTRA[ch] || ch)); hex += g.toString(16).padStart(4, '0'); }
  return `<${hex}>`;
}

// PDF ohne Bibliothek 
function enc(s) {
  const u = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 256) u[i] = c;
    else { const b = s[i].normalize('NFD')[0]; u[i] = b && b.charCodeAt(0) < 128 ? b.charCodeAt(0) : 63; }
  }
  return u;
}
const pdfEsc = (s) => String(s).replace(/[\\()]/g, '\\$&');
function buildPdf(pages) {
  const parts = []; let len = 0; const offs = [];
  const push = (x) => { const b = typeof x === 'string' ? enc(x) : x; parts.push(b); len += b.length; };
  let n = pdfFonts ? 12 : 4; const kids = [];
  pages.forEach((p) => { p.pg = ++n; p.ct = ++n; if (p.img) p.im = ++n; kids.push(p.pg + ' 0 R'); });
  const obj = (id, body) => { offs[id] = len; push(`${id} 0 obj\n${body}\nendobj\n`); };
  const stream = (id, dict, bytes) => { offs[id] = len; push(`${id} 0 obj\n<< ${dict} /Length ${bytes.length} >>\nstream\n`); push(bytes); push('\nendstream\nendobj\n'); };
  push(new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52, 10, 37, 226, 227, 207, 211, 10]));
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${pages.length} >>`);
  if (!pdfFonts) {
    obj(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    obj(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  } else {
    [['F1', 3, 5, 'Figtree-Regular'], ['F2', 4, 9, 'Figtree-Bold']].forEach(([k, id, b, name]) => {
      const { font: f, used } = pdfFonts[k], sc = (v) => Math.round((v * 1000) / f.upm), gids = [...used.keys()].sort((x, y) => x - y);
      obj(id, `<< /Type /Font /Subtype /Type0 /BaseFont /${name} /Encoding /Identity-H /DescendantFonts [${b} 0 R] /ToUnicode ${b + 3} 0 R >>`);
      obj(b, `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${name} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${b + 1} 0 R /DW 600 /CIDToGIDMap /Identity /W [${gids.map((g) => `${g} [${sc(f.adv(g))}]`).join(' ')}] >>`);
      obj(b + 1, `<< /Type /FontDescriptor /FontName /${name} /Flags 32 /FontBBox [${f.bbox.map(sc).join(' ')}] /ItalicAngle 0 /Ascent ${sc(f.asc)} /Descent ${sc(f.desc)} /CapHeight ${sc(f.asc * 0.8)} /StemV ${k === 'F2' ? 140 : 80} /FontFile2 ${b + 2} 0 R >>`);
      f.z ? stream(b + 2, `/Length1 ${f.bytes.length} /Filter /FlateDecode`, f.z) : stream(b + 2, `/Length1 ${f.bytes.length}`, f.bytes);
      let cm = '/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def /CMapName /Adobe-Identity-UCS def /CMapType 2 def 1 begincodespacerange <0000> <FFFF> endcodespacerange\n';
      for (let i = 0; i < gids.length; i += 100) {
        const chunk = gids.slice(i, i + 100); cm += `${chunk.length} beginbfchar\n`;
        chunk.forEach((g) => { const cp = used.get(g).codePointAt(0); cm += `<${g.toString(16).padStart(4, '0')}> <${(cp > 0xffff ? 63 : cp).toString(16).padStart(4, '0')}>\n`; });
        cm += 'endbfchar\n';
      }
      cm += 'endcmap CMapName currentdict /CMap defineresource pop end end';
      stream(b + 3, '', enc(cm));
    });
  }
  for (const p of pages) {
    obj(p.pg, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${p.w} ${p.h}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >>${p.img ? ` /XObject << /Im0 ${p.im} 0 R >>` : ''} >> /Contents ${p.ct} 0 R >>`);
    stream(p.ct, '', enc(p.content));
    if (p.img) stream(p.im, `/Type /XObject /Subtype /Image /Width ${p.img.w} /Height ${p.img.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`, p.img.data);
  }
  const xref = len; let x = `xref\n0 ${n + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= n; i++) x += String(offs[i]).padStart(10, '0') + ' 00000 n \n';
  push(x + `trailer\n<< /Size ${n + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  return new Blob(parts, { type: 'application/pdf' });
}
function jpegOf(canvas) {
  const b = atob(canvas.toDataURL('image/jpeg', 0.92).split(',')[1]), u = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
  return { data: u, w: canvas.width, h: canvas.height };
}
const P = {
  rect: (x, y, w, h, c) => `${c.join(' ')} rg ${x.toFixed(1)} ${y.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)} re f\n`,
  text: (x, y, s, size, bold, c = [0.12, 0.11, 0.18]) => `BT ${c.join(' ')} rg /${bold ? 'F2' : 'F1'} ${size} Tf ${x.toFixed(1)} ${y.toFixed(1)} Td ${pdfStr(String(s), bold)} Tj ET\n`,
  img: (x, y, w, h) => `q ${w.toFixed(1)} 0 0 ${h.toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)} cm /Im0 Do Q\n`,
};
const ACC = [0.486, 0.361, 1], GREY = [0.44, 0.42, 0.51], SOFT = [0.957, 0.945, 1];
function fitImage(img, x, y, w, h, top = false) {
  const sc = Math.min(w / img.w, h / img.h), iw = img.w * sc, ih = img.h * sc;
  return P.img(x + (w - iw) / 2, top ? y + h - ih : y + (h - ih) / 2, iw, ih);
}
const trunc = (s, n) => (s.length > n ? s.slice(0, n - 1) + '.' : s);
async function exportPdf() {
  if (!hasContent()) return;
  if (SANDBOX) { toast('PDF-Export ist in dieser Vorschau nicht möglich, nur in der GitHub-Version.'); return; }
  const btn = $('#exportPdf'), label = btn.textContent; btn.disabled = true; btn.textContent = 'Wird erstellt …';
  let fig = null; try { fig = await loadFigtree(); } catch {}
  pdfFonts = fig ? { F1: { font: fig.R, used: new Map() }, F2: { font: fig.B, used: new Map() } } : null;
  const ff = fig ? FIG_FAMILY : FONT;
  try { buildPdfDocument(ff); } finally { pdfFonts = null; btn.disabled = false; btn.textContent = label; }
  if (!fig) toast('Hinweis: Die Schrift Figtree konnte nicht geladen werden (keine Internetverbindung?). Das PDF verwendet deshalb Helvetica.');
}
function buildPdfDocument(ff) {
  const pages = [], d = statsData(), p = state.project, today = new Date().toLocaleDateString('de-DE');

  // Seite 1: Übersicht + Gesamtplan A4 quer
  {
    const W = 842, H = 595, m = 36, img = jpegOf(sceneCanvas(state.tables, state.objects, { k: 2, font: ff }));
    let c = P.rect(0, H - 10, W, 10, ACC);
    c += P.text(m, H - 52, trunc(p.name, 60), 26, true);
    c += P.text(m, H - 72, [p.date ? 'Datum: ' + fmtDate(p.date) : '', p.code ? 'Code: ' + p.code : '', 'Erstellt am ' + today].filter(Boolean).join('     |     '), 11, false, GREY);
    const cards = [[d.guests, 'Gäste gesamt'], [d.seated, 'Platziert'], [d.open, 'Ohne Platz'], [d.tables, 'Tische'], [d.seats, 'Stühle gesamt'], [d.free, 'Freie Stühle'], [d.groups, 'Gruppen'], [d.objects, 'Objekte']];
    const gap = 8, cw = (W - 2 * m - gap * (cards.length - 1)) / cards.length, ch = 48, cy = H - 84 - ch;
    cards.forEach(([v, l], i) => { const x = m + i * (cw + gap); c += P.rect(x, cy, cw, ch, SOFT) + P.text(x + 10, cy + 26, String(v), 20, true, ACC) + P.text(x + 10, cy + 10, l, 8.5, false, GREY); });
    c += fitImage(img, m, 40, W - 2 * m, cy - 40 - 12);
    pages.push({ w: W, h: H, img, content: c });
  }
  // Je Tisch eine Seite (A4 hoch)
  state.tables.forEach((t) => {
    const W = 595, H = 842, m = 48, gs = t.guests.map((id) => (id != null ? guestById(id) : null)).filter(Boolean);
    const single = { ...t, x: 0, y: 0, rot: 0 }, img = jpegOf(sceneCanvas([single], [], { k: 2.5, names: 'full', font: ff }));
    let c = P.rect(0, H - 10, W, 10, ACC);
    c += P.text(m, H - 70, trunc(t.name, 28), 36, true);
    c += P.text(m, H - 92, `${gs.length} von ${t.seats} Plätzen belegt   |   ${SHAPES[t.shape] || ''}   |   ${p.name}`, 10.5, false, GREY);
    c += P.rect(m, H - 102, W - 2 * m, 1.2, [0.9, 0.89, 0.93]);
    let y = H - 130;
    if (!gs.length) { c += P.text(m, y, 'Noch keine Gäste an diesem Tisch.', 12, false, GREY); y -= 22; }
    else {
      const two = gs.length > 10, rows = two ? Math.ceil(gs.length / 2) : gs.length, rh = 21;
      gs.forEach((g, i) => {
        const col = two ? Math.floor(i / rows) : 0, row = two ? i % rows : i, x = m + col * ((W - 2 * m) / 2);
        c += P.text(x, y - row * rh, `${i + 1}.`, 13, true, ACC) + P.text(x + 22, y - row * rh, trunc(g.name, two ? 26 : 50) + (g.group && !two ? `   (${trunc(g.group, 24)})` : ''), 13, false);
      });
      y -= rows * rh;
    }
    c += fitImage(img, m, 40, W - 2 * m, Math.max(120, y - 30 - 40), true);
    pages.push({ w: W, h: H, img, content: c });
  });
  // Gäste ohne Platz
  const s = seated(), open = state.guests.filter((g) => !s.has(g.id)).sort((a, b) => a.name.localeCompare(b.name));
  for (let i = 0; i < open.length; i += 72) {
    const W = 595, H = 842, m = 48, chunk = open.slice(i, i + 72);
    let c = P.rect(0, H - 10, W, 10, [1, 0.478, 0.349]) + P.text(m, H - 70, 'Gäste ohne Platz', 30, true) + P.text(m, H - 92, `${open.length} Gäste noch keinem Tisch zugeordnet`, 10.5, false, GREY);
    chunk.forEach((g, k) => { const col = Math.floor(k / 36), row = k % 36; c += P.text(m + col * 250, H - 128 - row * 18.5, trunc(g.name, 30) + (g.group ? `  (${trunc(g.group, 14)})` : ''), 11); });
    pages.push({ w: W, h: H, content: c });
  }
  pages.forEach((pg, i) => { pg.content += P.text(36, 20, `${trunc(p.name, 50)}  |  Seite ${i + 1} von ${pages.length}`, 8, false, GREY); });
  download(`${fname()}_${p.date || new Date().toISOString().slice(0, 10)}.pdf`, buildPdf(pages));
}
$('#exportPdf').onclick = exportPdf;



// Find your Seat ———————————————

const BASE_KEY = 'sitzplaner-findurl';
let find = null, findSeq = 0;
function findBase() {
  let v = ''; try { v = localStorage.getItem(BASE_KEY) || ''; } catch {}
  if (!v && /^https?:$/.test(location.protocol)) v = location.href.split('#')[0].split('?')[0];
  return v;
}
function makeQR(text) {
  const { QRCode, QRErrorCorrectLevel: E } = window.QRLib;
  const tryLevel = (lvl) => { for (let v = 1; v <= 40; v++) { try { const q = new QRCode(v, lvl); q.addData(text); q.make(); return { q, v }; } catch {} } return null; };
  const m = tryLevel(E.M); if (m && m.v <= 25) return m;
  const l = tryLevel(E.L); return l && (!m || l.v < m.v) ? l : m;
}
function qrCanvas(q, target) {
  const n = q.getModuleCount(), quiet = 4, cell = Math.max(2, Math.round(target / (n + 2 * quiet))), size = (n + 2 * quiet) * cell;
  const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, size, size); g.fillStyle = '#000';
  for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (q.isDark(r, k)) g.fillRect((k + quiet) * cell, (r + quiet) * cell, cell, cell);
  return c;
}
async function refreshFind() {
  const seq = ++findSeq, base = $('#fyUrl').value.trim(), info = $('#qrInfo'), cvs = $('#qrCanvas');
  find = null; $('#fyTest').removeAttribute('href'); $('#fyTest').setAttribute('aria-disabled', 'true');
  ['#fyCopy', '#fyPng', '#fyPoster'].forEach((s) => { $(s).disabled = true; });
  const blank = () => { cvs.width = cvs.height = 10; cvs.getContext('2d').clearRect(0, 0, 10, 10); };
  info.classList.remove('err');
  const tables = state.tables.map((t) => [t.name, t.guests.map((id) => (id != null ? guestById(id) : null)).filter(Boolean).map((g) => g.name)]).filter((x) => x[1].length);
  const count = tables.reduce((a, t) => a + t[1].length, 0), open = state.guests.length - count;
  if (!/^https?:\/\/\S+$/i.test(base)) { blank(); info.classList.add('err'); info.textContent = 'Trage unten die Internetadresse dieser Seite ein (beginnt mit https://).'; return; }
  if (!count) { blank(); info.classList.add('err'); info.textContent = 'Noch keine Gäste an Tischen. Platziere zuerst Gäste, dann kann der Code erzeugt werden.'; return; }
  try { localStorage.setItem(BASE_KEY, base); } catch {}
  const code = await window.SeatCodec.encode({ v: 1, e: state.project.name, d: state.project.date, m: $('#fyMates').checked ? 1 : 0, t: tables });
  if (seq !== findSeq) return;
  const url = base.split('#')[0] + '#find=' + code, res = makeQR(url);
  find = { url, q: res && res.q };
  $('#fyCopy').disabled = false; $('#fyTest').href = url; $('#fyTest').removeAttribute('aria-disabled');
  const head = `<b>${count} Gäste</b> an ${tables.length} Tischen` + (open ? ` · <span style="color:var(--warn)">${open} ohne Tisch fehlen</span>` : '');
  if (!res) {
    blank(); info.classList.add('err');
    info.innerHTML = `${head}<br>Zu viele Daten für einen QR-Code (Link: ${url.length} Zeichen, max. ca. 2900). Der Link funktioniert trotzdem. Teile ihn per Nachricht oder E-Mail, oder lege die Gäste, die am Eingang suchen sollen, auf mehrere Pläne auf.`;
    return;
  }
  const c = qrCanvas(res.q, 600); cvs.width = c.width; cvs.height = c.height; cvs.getContext('2d').drawImage(c, 0, 0);
  find.canvas = c; ['#fyPng', '#fyPoster'].forEach((s) => { $(s).disabled = false; });
  info.innerHTML = head + (res.v > 20 ? '<br>Dichter Code: bitte groß drucken (mind. 10 cm) und vorher mit dem Handy testen.' : '');
}
function openFind() { $('#fyUrl').value = findBase(); $('#findDialog').showModal(); refreshFind(); }
$('#findBtn').onclick = openFind;
let findTimer = null;
$('#fyUrl').addEventListener('input', () => { clearTimeout(findTimer); findTimer = setTimeout(refreshFind, 250); });
$('#fyMates').addEventListener('change', refreshFind);
$('#fyCopy').onclick = async () => {
  if (!find) return;
  try { await navigator.clipboard.writeText(find.url); $('#fyCopy').textContent = 'Kopiert ✓'; }
  catch { $('#fyCopy').textContent = 'Kopieren nicht möglich'; }
  setTimeout(() => { $('#fyCopy').textContent = 'Link kopieren'; }, 1800);
};
$('#fyPng').onclick = () => {
  if (!find || !find.canvas) return;
  const big = qrCanvas(find.q, 1200);
  if (SANDBOX) { $('#imgOut').src = big.toDataURL('image/png'); $('#imgDialog').showModal(); }
  else big.toBlob((b) => download(`${fname()}_find-your-seat.png`, b));
};
function posterCanvas(ff = FONT) {
  const W = 1240, H = 1754, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
  const grad = g.createLinearGradient(0, 0, W, 0); grad.addColorStop(0, '#69327A'); grad.addColorStop(1, '#A84D97'); g.fillStyle = grad; g.fillRect(0, 0, W, 28);
  g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.fillStyle = '#1f1b2d';
  g.font = `800 120px ${ff}`; g.fillText('Find your Seat', W / 2, 270, W - 120);
  g.font = `600 52px ${ff}`; g.fillStyle = '#6f6a82'; g.fillText(state.project.name, W / 2, 360, W - 140);
  if (state.project.date) { g.font = `500 40px ${ff}`; g.fillText(fmtDate(state.project.date), W / 2, 420); }
  const size = 880, x = (W - size) / 2, y = 500;
  g.fillStyle = '#fff'; g.strokeStyle = '#e6e3ee'; g.lineWidth = 4; g.beginPath(); g.roundRect(x - 30, y - 30, size + 60, size + 60, 36); g.fill(); g.stroke();
  g.imageSmoothingEnabled = false; g.drawImage(find.canvas, x, y, size, size);
  g.fillStyle = '#1f1b2d'; g.font = `700 56px ${ff}`; g.fillText('QR-Code scannen, Namen eingeben,', W / 2, y + size + 130);
  g.fillText('Tisch finden.', W / 2, y + size + 200);
  g.fillStyle = '#9b95b4'; g.font = `400 30px ${ff}`; g.fillText('Sitzplaner', W / 2, H - 60);
  return c;
}
$('#fyPoster').onclick = async () => {
  if (!find || !find.canvas) return;
  if (SANDBOX) { const c = posterCanvas(); $('#imgOut').src = c.toDataURL('image/png'); $('#imgDialog').showModal(); return; }
  const btn = $('#fyPoster'), label = btn.textContent; btn.disabled = true; btn.textContent = 'Schrift wird geladen …';
  const fig = await loadFigtree(); btn.disabled = false; btn.textContent = label;
  const img = jpegOf(posterCanvas(fig ? FIG_FAMILY : FONT));
  download(`${fname()}_find-your-seat_aufsteller.pdf`, buildPdf([{ w: 595, h: 842, img, content: P.img(0, 0, 595, 842) }]));
};

// ——————————————————————

// Schülerliste aus AK-App sync

if (ABI) {
  $('#mProjects').hidden = true; $('#projectChip').disabled = true; $('#findBtn').hidden = false;
  const addStudents = (withTickets) => {
    const have = new Set(state.guests.map((g) => g.sid).filter(Boolean));
    const list = ABI.students.filter((s) => !have.has(s.id) && (withTickets ? s.tickets > 0 : !s.gast));
    if (!list.length) return toast(withTickets ? 'Keine neuen genehmigten Tickets vorhanden.' : 'Alle Schüler sind schon im Plan.');
    snap();
    list.forEach((s) => {
      const group = withTickets && s.tickets > 1 ? s.name : s.klasse;
      addGuest(s.name, group, ''); state.guests[state.guests.length - 1].sid = s.id;
      if (withTickets) for (let i = 1; i < s.tickets; i++) addGuest(`${s.name} +${i}`, group, '');
    });
    commit();
  };
  // Vollbild
  const fb = $('#fullBtn'); let gross = false; fb.hidden = false;
  const zeige = (an) => { gross = an; fb.setAttribute('aria-pressed', an); fb.lastElementChild.textContent = an ? 'Vollbild beenden' : 'Vollbild'; };
  const fenster = (an) => { window.parent.postMessage({ type: 'abi-full', an }, '*'); zeige(an); };
  document.addEventListener('fullscreenchange', () => zeige(!!document.fullscreenElement));
  fb.onclick = async () => {
    if (document.fullscreenElement) return document.exitFullscreen();
    if (gross) return fenster(false);
    try { await document.documentElement.requestFullscreen(); } catch { fenster(true); }
  };
  const box = document.createElement('div'); box.className = 'abi-import';
  box.innerHTML = '<button type="button" class="wide primary" id="abiTickets">Aus Tickets übernehmen</button><button type="button" class="wide ghost" id="abiAll">Alle Schüler übernehmen</button>';
  $('#importOpen').before(box);
  $('#abiTickets').onclick = () => addStudents(true);
  $('#abiAll').onclick = () => addStudents(false);
}
render();
})();
