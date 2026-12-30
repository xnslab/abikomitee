'use strict';

(() => {
const C = window.CONFIG;
const norm = (c) => String(c).toUpperCase().replace(/[^A-Z0-9]/g, '');
// benutzernamen
const userName = (v) => String(v).trim().toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/ø/g, 'o').replace(/ł/g, 'l').replace(/đ/g, 'd')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s*\.\s*/g, '.').replace(/[\s_-]+/g, '-').replace(/[^a-z0-9.-]/g, '');

// Einjeloggt bleibe weste
const STAY = 'abi-bleiben';
const sessionStore = {
  getItem: (k) => sessionStorage.getItem(k) ?? localStorage.getItem(k),
  setItem: (k, v) => {
    const stay = localStorage.getItem(STAY) !== '0';
    (stay ? localStorage : sessionStorage).setItem(k, v);
    (stay ? sessionStorage : localStorage).removeItem(k);
  },
  removeItem: (k) => { sessionStorage.removeItem(k); localStorage.removeItem(k); },
};

function supabaseDb() {
  const sb = window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_ANON_KEY, { auth: { storage: sessionStore } });
  
  const mail = (c) => `${String(c).includes('.') ? userName(c) : norm(c).toLowerCase()}@${C.LOGIN_DOMAIN}`;
  const remember = (stay) => { try { localStorage.setItem(STAY, stay ? '1' : '0'); } catch {} };
  const ok = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
  return {
    demo: false,
    async login(name, password, stay = true) { remember(stay); ok(await sb.auth.signInWithPassword({ email: mail(name), password })); },
    async activate(code, password, stay = true) {
      remember(stay);
      const name = ok(await sb.rpc('login_name', { p_code: norm(code) }));
      const r = await sb.auth.signUp({ email: mail(name), password });
      if (r.error) ok(await sb.auth.signInWithPassword({ email: mail(name), password }));
      try { ok(await sb.rpc('claim_code', { p_code: norm(code) })); } catch (e) { await sb.auth.signOut(); throw e; }
      return name;
    },
    async logout() { await sb.auth.signOut(); },
    async me() {
      const { data } = await sb.auth.getSession();
      if (!data.session) return null;
      return ok(await sb.from('students').select('*').eq('user_id', data.session.user.id).maybeSingle());
    },
    async list(t, f = {}) {
      const all = [];
      for (let from = 0; ; from += 1000) {
        const rows = ok(await sb.from(t).select('*').match(f).order('id').range(from, from + 999));
        all.push(...rows); if (rows.length < 1000) return all;
      }
    },
    async insert(t, row) { return ok(await sb.from(t).insert(row).select().single()); },
    async update(t, id, patch) { ok(await sb.from(t).update(patch).eq('id', id)); },
    async remove(t, id) { ok(await sb.from(t).delete().eq('id', id)); },
    async rpc(n, a) { return ok(await sb.rpc(n, a)); },
  };
}

// Demo 
function demoDb() {
  const KEY = 'abi-demo-v1', SES = 'abi-demo-user';
  const mem = {};
  const get = (k) => { try { return localStorage.getItem(k) ?? mem[k]; } catch { return mem[k]; } };
  const set = (k, v) => { mem[k] = v; try { localStorage.setItem(k, v); } catch {} };
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => (Math.random() * 16 | 0).toString(16)));
  const code = () => Array.from({ length: 8 }, () => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[Math.random() * 31 | 0]).join('');
  const now = () => new Date().toISOString();
  let D = null;
  try { D = JSON.parse(get(KEY)); } catch {}
  const save = () => set(KEY, JSON.stringify(D));
  const NEW = ['announcements', 'sponsors', 'dismissed'];
  if (D) {
    NEW.forEach((t) => { D[t] ||= []; });
    D.polls.forEach((p) => { p.typ ||= 'auswahl'; p.ergebnis ||= 'komitee'; });
    D.ticket_orders.forEach((o) => { o.genehmigt ??= o.freigeschaltet; o.geprueft ??= o.freigeschaltet >= o.anzahl; });
  }
  const defaults = {
    students: () => ({ klasse: '', rolle: 'schueler', code: code() }),
    events: () => ({ end_date: null, ort: '', beschreibung: '', ticket_preis: 0, max_tickets: 0, bestellung_offen: false, anfrage_bis: null }),
    products: () => ({ preis: 0, mit_empfaenger: false, ist_ticket: false }),
    polls: () => ({ mehrfach: false, offen: true, typ: 'auswahl', max_auswahl: null, eigene: false, offen_bis: null, ergebnis: 'komitee', anonym: false, kurz: null, teilen: null, nur_link: false }),
    tasks: () => ({ erledigt: false, student_id: null, faellig: null }),
  };
  const add = (t, r) => { const row = { id: uid(), created_at: now(), ...(defaults[t]?.() || {}), ...r }; D[t].push(row); return row; };
  if (!D) {
    D = {}; 'students settings events ticket_orders products sales tickets polls poll_votes shifts shift_assignments expenses tasks seatplans'.split(' ').forEach((t) => { D[t] = []; });
    NEW.forEach((t) => { D[t] = []; });
    D.settings.push({ id: 1, app_name: 'Abi 2027', empfaenger: 'Abikasse (Demo)', iban: 'DE00 0000 0000 0000 0000 00', paypal: '' });
    add('students', { vorname: 'Alex', nachname: 'Admin', klasse: '13a', rolle: 'admin', code: 'DEMOADMN' });
    const s = add('students', { vorname: 'Sam', nachname: 'Muster', klasse: '13b', code: 'DEMOSCHU' });
    const m = add('students', { vorname: 'Mia', nachname: 'Beispiel', klasse: '13a', rolle: 'helfer', code: 'DEMOHELF' });
    [['Ben', 'Probe', '13b'], ['Lea', 'Test', '13c'], ['Noah', 'Vorlage', '13c']].forEach(([vorname, nachname, klasse]) => add('students', { vorname, nachname, klasse }));
    const h = add('events', { titel: 'Halloween Party', start_date: '2027-10-31', ort: 'Aula', ticket_preis: 8, max_tickets: 4, bestellung_offen: true });
    const w = add('events', { titel: 'Weihnachtsmarkt', start_date: '2026-12-06', end_date: '2026-12-07', ort: 'Schulhof' });
    const a = add('events', { titel: 'Abiball', start_date: '2027-07-15', ort: 'Stadthalle', ticket_preis: 45, max_tickets: 6, bestellung_offen: true });
    add('products', { event_id: w.id, name: 'Nikolaus mit Gruß', preis: 2, mit_empfaenger: true });
    add('products', { event_id: w.id, name: 'Waffel', preis: 2.5 });
    add('products', { event_id: h.id, name: 'Ticket Abendkasse', preis: 10, ist_ticket: true });
    add('ticket_orders', { event_id: a.id, student_id: s.id, anzahl: 4, genehmigt: 0, geprueft: false, freigeschaltet: 0 });
    add('polls', { event_id: a.id, frage: 'Welches Motto soll der Abiball haben?', optionen: ['Gatsby', 'Hollywood', 'Casino'] });
    add('shifts', { event_id: w.id, titel: 'Waffelstand', tag: '2026-12-06', von: '10:00', bis: '13:00', plaetze: 3 });
    add('tasks', { event_id: w.id, titel: 'Waffeleisen organisieren', student_id: m.id, faellig: '2026-12-05' });
    save();
  }
  const meRow = () => D.students.find((x) => x.id === get(SES)) || null;
  const fail = (m) => { throw new Error(m); };
  const pollFrei = (p, dabei) => p.typ !== 'text' && (p.ergebnis === 'alle' || (p.ergebnis === 'abgestimmt' && (dabei || !p.offen || (p.offen_bis && new Date(p.offen_bis) <= new Date()))));
  const pollZahlen = (p) => {
    const v = D.poll_votes.filter((x) => x.poll_id === p.id), n = p.optionen.length;
    const zahlen = p.typ === 'text' ? [] : p.typ === 'skala' ? [1, 2, 3, 4, 5].map((k) => v.filter((x) => x.auswahl[0] === k).length)
      : p.optionen.map((_, i) => v.reduce((s, x) => s + (!x.auswahl.includes(i) ? 0 : p.typ === 'rang' ? n - x.auswahl.indexOf(i) : 1), 0));
    return { id: p.id, stimmen: v.length, gaeste: v.filter((x) => !x.student_id).length, zahlen, texte: p.typ === 'text' ? v.map((x) => x.antwort) : null };
  };
  const need = (...roles) => { if (!roles.includes(meRow()?.rolle)) fail('Nicht erlaubt'); };
  const KOM = ['komitee', 'admin'], STAFF = ['helfer', ...KOM];
  const clone = (x) => JSON.parse(JSON.stringify(x));
  const drop = (t, pred) => { D[t] = D[t].filter((r) => !pred(r)); };
  const refs = { events: [['event_id', 'ticket_orders products sales tickets polls shifts expenses tasks seatplans']], students: [['student_id', 'ticket_orders tickets poll_votes shift_assignments dismissed']],
    polls: [['poll_id', 'poll_votes']], shifts: [['shift_id', 'shift_assignments']], sales: [['sale_id', 'tickets']] };
  const del = (t, id) => {
    (refs[t] || []).forEach(([col, tables]) => tables.split(' ').forEach((c) => D[c].filter((r) => r[col] === id).forEach((r) => del(c, r.id))));
    drop(t, (r) => r.id === id);
  };
  const ticket = (r) => add('tickets', { token: uid(), student_id: null, order_id: null, sale_id: null, klasse: '', eingecheckt_am: null, ...r });
  const RPC = {
    public_branding: () => ({ app_name: D.settings[0].app_name, logo: D.settings[0].logo || '' }),
    student_names: () => D.students.map(({ id, vorname, nachname, klasse }) => ({ id, vorname, nachname, klasse })),
    order_tickets({ p_event, p_anzahl }) {
      const e = D.events.find((x) => x.id === p_event), me = meRow();
      if (!e?.bestellung_offen) fail('Ticket-Anfragen sind geschlossen');
      if (e.anfrage_bis && new Date(e.anfrage_bis) <= new Date()) fail('Die Frist für Ticket-Anfragen ist vorbei');
      if (!(p_anzahl >= 0 && p_anzahl <= e.max_tickets)) fail(`Maximal ${e.max_tickets} Tickets`);
      const o = D.ticket_orders.find((x) => x.event_id === p_event && x.student_id === me.id);
      if (!o) { add('ticket_orders', { event_id: p_event, student_id: me.id, anzahl: p_anzahl, genehmigt: 0, geprueft: p_anzahl === 0, freigeschaltet: 0 }); return; }
      if (p_anzahl < o.freigeschaltet) fail('Bezahlte Tickets kann nur das Komitee stornieren');
      if (p_anzahl === o.anzahl) return;
      o.geprueft = p_anzahl <= o.genehmigt; o.genehmigt = Math.min(o.genehmigt, p_anzahl); o.anzahl = p_anzahl;
    },
    approve_order({ p_order, p_anzahl }) {
      need(...KOM);
      const o = D.ticket_orders.find((x) => x.id === p_order);
      if (!o || !(p_anzahl >= o.freigeschaltet && p_anzahl <= o.anzahl)) fail('Ungültige Anzahl');
      o.genehmigt = p_anzahl; o.geprueft = true;
    },
    set_released({ p_order, p_anzahl }) {
      need(...KOM);
      const o = D.ticket_orders.find((x) => x.id === p_order);
      if (!o || !(p_anzahl >= 0 && p_anzahl <= o.genehmigt)) fail('Ungültige Anzahl');
      const s = D.students.find((x) => x.id === o.student_id), mine = () => D.tickets.filter((t) => t.order_id === o.id);
      for (let i = mine().length; i < p_anzahl; i++) ticket({ event_id: o.event_id, student_id: s.id, order_id: o.id, inhaber: `${s.vorname} ${s.nachname}`, klasse: s.klasse });
      mine().filter((t) => !t.eingecheckt_am).slice(0, Math.max(0, mine().length - p_anzahl)).forEach((t) => del('tickets', t.id));
      o.freigeschaltet = mine().length; o.freigeschaltet_am = o.freigeschaltet ? now() : null;
    },
    create_sale(a) {
      need(...STAFF);
      const p = D.products.find((x) => x.id === a.p_product) || fail('Produkt fehlt');
      const s = add('sales', { event_id: p.event_id, product_id: p.id, produkt: p.name, menge: a.p_menge, summe: p.preis * a.p_menge, vorname: a.p_vorname, nachname: a.p_nachname, klasse: a.p_klasse,
        an_name: a.p_an_name, an_klasse: a.p_an_klasse, nachricht: a.p_nachricht, bezahlt: a.p_bezahlt, geliefert: false });
      if (p.ist_ticket) for (let i = 0; i < a.p_menge; i++) ticket({ event_id: p.event_id, sale_id: s.id, inhaber: `${a.p_vorname} ${a.p_nachname}`.trim() || 'Abendkasse', klasse: a.p_klasse });
      return s.id;
    },
    group_tickets({ p_group }) {
      need(...STAFF);
      return D.tickets.filter((t) => t.order_id === p_group || t.sale_id === p_group)
        .sort((a, b) => (a.created_at + a.id).localeCompare(b.created_at + b.id))
        .map((t) => ({ ...t, bezahlt: !t.sale_id || !!D.sales.find((s) => s.id === t.sale_id)?.bezahlt }));
    },
    create_guest_tickets(a) {
      need(...KOM); const name = (a.p_name || '').trim(); if (!name) fail('Bitte einen Namen eingeben');
      if (!(a.p_menge >= 1 && a.p_menge <= 50)) fail('Bitte eine Anzahl von 1 bis 50 eingeben');
      const s = add('sales', { event_id: a.p_event, product_id: null, produkt: 'Gästeticket', menge: a.p_menge, summe: a.p_preis * a.p_menge, vorname: name, nachname: '', klasse: a.p_klasse || '', an_name: '', an_klasse: '', nachricht: '', bezahlt: a.p_bezahlt || !a.p_preis, geliefert: false });
      for (let i = 0; i < a.p_menge; i++) ticket({ event_id: a.p_event, sale_id: s.id, inhaber: name, klasse: s.klasse });
      return s.id;
    },
    sale_tickets: ({ p_sale }) => D.tickets.filter((t) => t.sale_id === p_sale),
    check_in({ p_token, p_event }) {
      need(...STAFF);
      const t = D.tickets.find((x) => x.token === p_token.toLowerCase());
      if (!t) return { status: 'unbekannt' };
      const r = { inhaber: t.inhaber, klasse: t.klasse };
      if (t.event_id !== p_event) return { ...r, status: 'falsches_event' };
      r.gruppe = t.order_id || t.sale_id || null; r.anzahl = r.gruppe ? D.tickets.filter((x) => (x.order_id || x.sale_id) === r.gruppe).length : 1;
      if (t.sale_id && !D.sales.find((s) => s.id === t.sale_id)?.bezahlt) return { ...r, status: 'unbezahlt' };
      if (t.eingecheckt_am) return { ...r, status: 'benutzt', am: t.eingecheckt_am };
      t.eingecheckt_am = now(); return { ...r, status: 'ok' };
    },
    check_out({ p_token, p_event }) {
      need(...KOM);
      const t = D.tickets.find((x) => x.token === p_token.toLowerCase() && x.event_id === p_event && x.eingecheckt_am) || fail('Ticket ist nicht eingecheckt');
      t.eingecheckt_am = null;
    },
    vote({ p_poll, p_auswahl, p_antwort, gast }) {
      const p = D.polls.find((x) => x.id === p_poll), wer = gast || { student_id: meRow().id }; let a = [...(p_auswahl || [])], txt = (p_antwort || '').trim();
      if (!p?.offen || (p.offen_bis && new Date(p.offen_bis) <= new Date())) fail('Umfrage ist geschlossen');
      if (p.typ === 'text') { if (!txt) fail('Bitte etwas schreiben'); a = []; }
      else {
        if (p.typ === 'auswahl' && txt) {
          let i = p.optionen.findIndex((o) => o.toLowerCase() === txt.toLowerCase()); if (i < 0) i = p.optionen.push(txt) - 1;
          a = p.mehrfach ? [...a.filter((x) => x !== i), i] : [i];
        }
        txt = null; if (!a.length) fail('Bitte etwas auswählen');
        if (p.typ === 'auswahl' && p.mehrfach && p.max_auswahl && a.length > p.max_auswahl) fail(`Höchstens ${p.max_auswahl} Antworten`);
      }
      drop('poll_votes', (v) => v.poll_id === p_poll && (gast ? v.geraet === gast.geraet : v.student_id === wer.student_id));
      add('poll_votes', { poll_id: p_poll, ...wer, auswahl: a, antwort: txt });
    },
    poll_results({ p_event }) {
      const me = meRow(), kom = KOM.includes(me.rolle);
      return D.polls.filter((p) => p.event_id === p_event && (kom || pollFrei(p, D.poll_votes.some((x) => x.poll_id === p.id && x.student_id === me.id)))).map(pollZahlen);
    },
    shared_poll({ p_token, p_geraet }) {
      const p = D.polls.find((x) => p_token && [x.kurz, x.teilen].includes(p_token.toLowerCase())), me = meRow(); if (!p) return null;
      const v = D.poll_votes.find((x) => x.poll_id === p.id && (me ? x.student_id === me.id : x.geraet === p_geraet));
      return { umfrage: p, event: D.events.find((x) => x.id === p.event_id).titel, konto: !!me, stimme: v ? { auswahl: v.auswahl, antwort: v.antwort, name: v.gast_name } : null, ergebnis: pollFrei(p, !!v) ? pollZahlen(p) : null };
    },
    shared_vote({ p_token, p_geraet, p_name, p_auswahl, p_antwort }) {
      const p = D.polls.find((x) => p_token && [x.kurz, x.teilen].includes(p_token.toLowerCase())), me = meRow(); if (!p) fail('Diesen Link gibt es nicht mehr');
      if (!me && !p.anonym && !p_name) fail('Bitte deinen Namen eingeben');
      RPC.vote({ p_poll: p.id, p_auswahl, p_antwort, gast: me ? null : { student_id: null, geraet: p_geraet, gast_name: p.anonym ? null : p_name } });
    },
    poll_remove_option({ p_poll, p_index }) {
      need(...KOM); const p = D.polls.find((x) => x.id === p_poll); if (p.optionen.length <= 2) fail('Mindestens zwei Antworten müssen bleiben');
      p.optionen.splice(p_index, 1);
      D.poll_votes.filter((v) => v.poll_id === p.id).forEach((v) => { v.auswahl = v.auswahl.filter((x) => x !== p_index).map((x) => (x > p_index ? x - 1 : x)); });
      drop('poll_votes', (v) => v.poll_id === p.id && !v.auswahl.length);
    },
    join_shift({ p_shift }) {
      const s = D.shifts.find((x) => x.id === p_shift), me = meRow(), a = D.shift_assignments.filter((x) => x.shift_id === p_shift);
      if (a.some((x) => x.student_id === me.id)) return;
      if (a.length >= s.plaetze) fail('Schicht ist voll');
      add('shift_assignments', { shift_id: p_shift, student_id: me.id });
    },
    offer_shift({ p_shift, p_offer }) { if (p_offer && D.settings[0].tausch_erlaubt === false) fail('Tauschen ist gerade nicht erlaubt'); D.shift_assignments.filter((x) => x.shift_id === p_shift && x.student_id === meRow().id).forEach((x) => { x.tausch = p_offer; }); },
    take_shift({ p_assignment }) {
      const a = D.shift_assignments.find((x) => x.id === p_assignment), me = meRow();
      if (D.settings[0].tausch_erlaubt === false) fail('Tauschen ist gerade nicht erlaubt');
      if (!a?.tausch) fail('Diese Schicht wird nicht mehr angeboten');
      const s = D.shifts.find((x) => x.id === a.shift_id);
      if (D.shift_assignments.some((x) => x.student_id === me.id && (x.shift_id === s.id || overlaps(D.shifts.find((o) => o.id === x.shift_id), s)))) fail('Du hast zu der Zeit schon eine Schicht');
      Object.assign(a, { student_id: me.id, tausch: false });
    },
    leave_shift({ p_shift }) {
      if (D.settings[0].austragen_erlaubt === false) fail('Austragen ist gesperrt – bitte zum Tausch anbieten'); drop('shift_assignments', (x) => x.shift_id === p_shift && x.student_id === meRow().id);
    },
    finish_task({ p_task, p_done }) { const t = D.tasks.find((x) => x.id === p_task); if (t) t.erledigt = p_done; },
  };
  const OWN = ['ticket_orders', 'tickets', 'poll_votes', 'tasks'];
  return {
    demo: true,
    async login(c) { const s = D.students.find((x) => x.code === norm(c) || (x.benutzername && x.benutzername === userName(c))) || fail('Benutzername oder Code unbekannt'); set(SES, s.id); },
    async activate(c) {
      await this.login(c);
      const s = meRow();
      if (!s.benutzername) { const b = userName(`${s.vorname}.${s.nachname}`); let n = b, i = 1; while (D.students.some((x) => x.benutzername === n)) n = b + ++i; s.benutzername = n; save(); }
      return s.benutzername;
    },
    async logout() { set(SES, ''); },
    async me() { return clone(meRow()); },
    async list(t, f = {}) {
      const me = meRow();
      return clone(D[t].filter((r) => Object.entries(f).every(([k, v]) => r[k] === v) && (!(t === 'poll_votes' && r.student_id !== me.id && D.polls.find((p) => p.id === r.poll_id)?.anonym)) && (KOM.includes(me.rolle) || !OWN.includes(t) || r.student_id === me.id)));
    },
    async insert(t, row) { const r = add(t, row); save(); return clone(r); },
    async update(t, id, patch) { Object.assign(D[t].find((r) => r.id === id), patch); save(); },
    async remove(t, id) { del(t, id); save(); },
    async rpc(n, a = {}) { const r = RPC[n](a); save(); return r === undefined ? null : clone(r); },
    reset() { set(KEY, ''); set(SES, ''); },
  };
}
window.DB = C.SUPABASE_URL && C.SUPABASE_ANON_KEY ? supabaseDb() : demoDb();
})();
