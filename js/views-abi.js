'use strict';
// Ankündigungen, Hinweise, Helferstunden
const times = (s) => { const a = new Date(`${s.tag}T${uhr(s.von)}`), b = new Date(`${s.tag}T${uhr(s.bis)}`); if (b <= a) b.setDate(b.getDate() + 1); return [a, b]; };
const hours = (s) => { const [a, b] = times(s); return (b - a) / 36e5; };
const std = (h) => `${h.toLocaleString('de-DE', { maximumFractionDigits: 2 })} h`;

async function announcements(el) {
  const list = (await DB.list('announcements')).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const item = (a) => html`<div class="card news"><span class="date">${datum(a.created_at)}</span><h3>${a.titel}</h3><p class="pre">${a.text}</p>
    ${isKom() ? html`<button class="small ghost" data-delnews="${a.id}">Löschen</button>` : ''}</div>`;
  put(el, html`${list.slice(0, 3).map(item)}
    ${list.length > 3 ? html`<details><summary>Ältere Ankündigungen (${list.length - 3})</summary>${list.slice(3).map(item)}</details>` : ''}`);
  on(document, '#newnews', async () => {
    const v = await dialog('Ankündigung an alle', [{ n: 'titel', label: 'Titel', required: true }, { n: 'text', label: 'Text', type: 'textarea' }], 'Veröffentlichen');
    if (v) { await DB.insert('announcements', v); refresh(); }
  });
  on(el, '[data-delnews]', async (b) => { if (await confirmBox('Ankündigung löschen?')) { await DB.remove('announcements', b.dataset.delnews); refresh(); } });
}

// Offene Umfragen/Schichten
async function todos(el) {
  const [events, polls, votes, shifts, assigns, hidden] = await Promise.all([DB.list('events'), DB.list('polls'), DB.list('poll_votes', { student_id: ME.id }),
    DB.list('shifts'), DB.list('shift_assignments'), DB.list('dismissed', { student_id: ME.id })]);
  const gone = new Set(hidden.map((h) => h.ref_id)), ev = (id) => events.find((e) => e.id === id);
  const openPolls = polls.filter((p) => hat(ev(p.event_id), 'umfragen') && pollOffen(p) && !p.nur_link && !gone.has(p.id) && !votes.some((v) => v.poll_id === p.id)).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const mine = shifts.filter((s) => assigns.some((a) => a.shift_id === s.id && a.student_id === ME.id));
  const openShifts = shifts.filter((s) => hat(ev(s.event_id), 'schichten') && !gone.has(s.id) && times(s)[0] > new Date() && assigns.filter((a) => a.shift_id === s.id).length < s.plaetze
    && !mine.some((m) => m.id === s.id || overlaps(m, s))).sort((a, b) => times(a)[0] - times(b)[0]);
  if (!openPolls.length && !openShifts.length) { put(el, ''); return; }
  const groups = events.filter((e) => openShifts.some((s) => s.event_id === e.id));
  put(el, html`<h2>Für dich offen</h2><div class="grid">
    ${openPolls.map((p) => html`<form class="card todo" data-vote="${p.id}"><span class="date">Umfrage · ${ev(p.event_id).titel}</span><h3>${p.frage}</h3>
      ${pollInfo(p) ? html`<p class="muted">${pollInfo(p)}</p>` : ''}${pollFelder(p)}
      <div class="row"><button class="primary">${p.typ === 'text' ? 'Absenden' : 'Abstimmen'}</button><button type="button" class="ghost" data-hide="${p.id}">Ausblenden</button></div></form>`)}
    ${groups.map((e) => html`<div class="card todo"><span class="date">Schichten · ${e.titel}</span>${openShifts.filter((s) => s.event_id === e.id).map((s) => html`<div class="shiftrow">
      <div><b>${s.titel}</b><span class="muted">${datum(s.tag)} · ${uhr(s.von)}–${uhr(s.bis)}</span></div>
      <button class="small primary" data-join="${s.id}">Eintragen</button><button class="small ghost" data-hide="${s.id}" aria-label="Ausblenden" title="Ausblenden">×</button></div>`)}</div>`)}</div>`);
  on(el, '[data-vote]', async (f) => {
    await stimmeAb(f, polls.find((p) => p.id === f.dataset.vote)); toast('Danke für deine Stimme'); refresh();
  }, 'submit');
  on(el, '[data-join]', async (b) => { await DB.rpc('join_shift', { p_shift: b.dataset.join }); toast('Du bist eingetragen'); refresh(); });
  on(el, '[data-hide]', async (b) => { await DB.insert('dismissed', { student_id: ME.id, ref_id: b.dataset.hide }); refresh(); });
}

Views.hours = async (el) => {
  const [people, shifts, assigns] = await Promise.all([DB.list('students'), DB.list('shifts'), DB.list('shift_assignments')]);
  const rows = people.map((p) => {
    const mine = assigns.filter((a) => a.student_id === p.id).map((a) => shifts.find((s) => s.id === a.shift_id));
    const past = mine.filter((s) => times(s)[1] <= new Date());
    return { p, n: mine.length, done: past.reduce((a, s) => a + hours(s), 0), total: mine.reduce((a, s) => a + hours(s), 0) };
  }).sort((a, b) => a.total - b.total || nachName(a.p, b.p));
  const head = ['Name', 'Klasse', 'Schichten', 'Geleistet', 'Eingeplant'], data = rows.map((r) => [voll(r.p), r.p.klasse, r.n, std(r.done), std(r.total)]);
  put(el, html`<div class="head"><h1>Helferstunden</h1><button id="print">Als PDF drucken</button></div>
    <input type="search" id="q" placeholder="Suchen">${table(head, data)}`);
  on(el, '#q', (i) => { const q = i.value.toLowerCase(); $$('tbody tr', el).forEach((tr) => { tr.hidden = !tr.textContent.toLowerCase().includes(q); }); }, 'input');
  on(el, '#print', () => printDoc(html`<h2>Helferstunden</h2>${table(head, data)}`));
};
