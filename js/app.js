import { kv, doklady, dalsiCislo } from './db.js';
import * as CLOUD from './cloud.js';
import * as EET from './eet.js';
import * as TISK from './printer.js';
import * as EPSON from './epson.js';
import { radkyUctenky, uctenkaNaCanvas, uctenkaNaHtml, kc, nazevPlatby, casText, rozdelNazev } from './uctenka.js';
import * as EXPORT from './export.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
// Cena na displeji: celé koruny jako „180,-“, jinak „123,50“
const cena = n => {
  const r = Math.round(n * 100) / 100;
  return Number.isInteger(r)
    ? r.toLocaleString('cs-CZ').replace(/\u00a0/g, ' ') + ',-'
    : r.toLocaleString('cs-CZ', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/\u00a0/g, ' ');
};
const esc = s => String(s ?? '').replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));

// ---------------- Výchozí nastavení ----------------
const VYCHOZI = {
  firma: { nazev: 'Kadeřnictví', adresa: '', ico: '', telefon: '', ucet: '', qr: '', qrJenPrevod: false, logoNaUctence: true, paticka: 'Děkujeme a těšíme se na Vás!' },
  cenik: [
    { nazev: 'Dámský střih', cena: 450 }, { nazev: 'Pánský střih', cena: 250 },
    { nazev: 'Dětský střih', cena: 180 }, { nazev: 'Mytí + foukaná', cena: 300 },
    { nazev: 'Barvení', cena: 900 }, { nazev: 'Melír', cena: 1200 },
    { nazev: 'Trvalá', cena: 1100 }, { nazev: 'Společenský účes', cena: 600 },
    { nazev: 'Úprava vousů', cena: 150 }, { nazev: 'Regenerace vlasů', cena: 200 },
  ],
  eet: { prostredi: 'playground', idJednotky: '1', idPokl: 'TABLET1', overovaciRezim: false },
  tisk: { zpusob: 'bluetooth', automaticky: true, epsonIp: EPSON.VYCHOZI_IP, autoUzaverka: true, autoCas: '22:00' },
};
let N; // aktuální nastavení
async function nactiNastaveni() {
  const s = (await kv.get('nastaveni')) || {};
  N = {
    firma: { ...VYCHOZI.firma, ...s.firma },
    cenik: s.cenik || VYCHOZI.cenik,
    eet: { ...VYCHOZI.eet, ...s.eet },
    tisk: { ...VYCHOZI.tisk, ...s.tisk },
  };
}
// Společná část nastavení (sdílí se přes cloud); tiskárna a označení pokladny zůstávají v zařízení
const spolecne = () => ({ firma: N.firma, cenik: N.cenik, eet: { prostredi: N.eet.prostredi, idJednotky: N.eet.idJednotky, overovaciRezim: !!N.eet.overovaciRezim }, upd: N.updSpolecne || 0 });
const ulozNastaveni = () => { N.updSpolecne = Date.now(); CLOUD.ulozNastaveni(spolecne()); return kv.set('nastaveni', N); };
let cloudCert = null; // certifikát uložený v cloudu (obnova heslem)

// QR kód z nastavení jako načtený obrázek (pro tisk i zobrazení)
let qrImg = null;
// Černobílé logo pro hlavičku účtenky
const logoImg = new Image();
logoImg.src = 'logo/logo-tisk.png';
const obrazky = () => ({ qr: qrImg, logo: logoImg.complete && logoImg.naturalWidth ? logoImg : null });
function nactiQr() {
  qrImg = null;
  if (!N.firma.qr) return Promise.resolve();
  return new Promise(res => { const i = new Image(); i.onload = () => { qrImg = i; res(); }; i.onerror = res; i.src = N.firma.qr; });
}
// Zmenšení nahraného obrázku a uložení jako PNG (max. 400 px)
async function zpracujQr(soubor) {
  const url = URL.createObjectURL(soubor);
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Soubor není obrázek.')); i.src = url; });
  const k = Math.min(1, 400 / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
  const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(img, 0, 0, c.width, c.height);
  URL.revokeObjectURL(url);
  return c.toDataURL('image/png');
}

// ---------------- Pomocné UI ----------------
function toast(text, typ = '') {
  const el = document.createElement('div');
  el.className = 'toast ' + typ; el.textContent = text;
  $('#toasty').append(el);
  setTimeout(() => el.remove(), typ === 'chyba' ? 6000 : 3000);
}
function modal(html, { tridy = '' } = {}) {
  const w = document.createElement('div');
  w.className = 'modal-bg';
  w.innerHTML = `<div class="modal ${tridy}">${html}</div>`;
  w.addEventListener('click', e => { if (e.target === w) w.remove(); });
  document.body.append(w);
  return { el: w, zavri: () => w.remove() };
}
function zeptej(nadpis, hodnota = '', typ = 'text') {
  return new Promise(res => {
    const m = modal(`<h3>${esc(nadpis)}</h3><input class="vstup" type="${typ}" inputmode="${typ === 'number' ? 'decimal' : 'text'}" value="${esc(hodnota)}">
      <div class="radek-tl"><button class="tl sede" data-n>Zrušit</button><button class="tl" data-ok>OK</button></div>`);
    const i = $('input', m.el); i.focus(); i.select();
    const ok = () => { m.zavri(); res(i.value); };
    $('[data-ok]', m.el).onclick = ok;
    i.onkeydown = e => { if (e.key === 'Enter') ok(); };
    $('[data-n]', m.el).onclick = () => { m.zavri(); res(null); };
  });
}
function potvrd(text) {
  return new Promise(res => {
    const m = modal(`<p>${esc(text)}</p><div class="radek-tl"><button class="tl sede" data-n>Ne</button><button class="tl" data-a>Ano</button></div>`);
    $('[data-a]', m.el).onclick = () => { m.zavri(); res(true); };
    $('[data-n]', m.el).onclick = () => { m.zavri(); res(false); };
  });
}
const cislo = v => { const n = parseFloat(String(v).replace(/\s/g, '').replace(',', '.')); return isFinite(n) ? n : NaN; };

// ---------------- Navigace ----------------
// ---------------- Historie (zpět tahem / tlačítkem Zpět na Androidu) ----------------
let aktTab = 'pokladna';
let hloubka = 0; // kolik kroků zpět ještě patří pokladně
const mobil = () => matchMedia('(max-width:760px)').matches;
function zapisHistorii(stav) { history.pushState(stav, ''); hloubka++; }
function zpet() {
  // 1) otevřené okno → zavřít (u dotazu = Zrušit)
  const okna = $$('.modal-bg');
  if (okna.length) {
    const w = okna[okna.length - 1];
    const ne = w.querySelector('[data-n],[data-z]');
    if (ne) ne.click(); else w.remove();
    return true;
  }
  // 2) krok v historii (košík → ceník, záložka → předchozí záložka)
  if (hloubka > 0) { history.back(); return true; }
  return false;
}
addEventListener('popstate', e => {
  hloubka = Math.max(0, hloubka - 1);
  const st = e.state || { tab: 'pokladna' };
  if (st.tab !== aktTab) prepni(st.tab, false);
  otevriKosik(!!st.kosik && kosik.length > 0, false);
});

function prepni(tab, zapsat = true) {
  if (zapsat && tab !== aktTab) zapisHistorii({ tab });
  aktTab = tab;
  $$('.pohled').forEach(p => p.hidden = p.id !== 'v-' + tab);
  $$('nav button').forEach(b => b.classList.toggle('akt', b.dataset.tab === tab));
  ({ pokladna: kresliPokladnu, doklady: kresliDoklady, prehled: kresliPrehled, nastaveni: kresliNastaveni })[tab]();
}

// ================= POKLADNA =================
let kosik = [];
let platba = 'hotove';

function kresliPokladnu() {
  $('#sluzby').innerHTML = N.cenik.map((s, i) =>
    `<button class="sluzba" data-i="${i}"><span>${esc(s.nazev)}</span><b>${cena(s.cena)}</b></button>`).join('')
    + `<button class="sluzba vlastni" data-vlastni><span>+ Vlastní položka</span><b>zadat cenu</b></button>`;
  kresliKosik();
}

// Animace: štítek služby „spadne“ do košíku
function animujDoKosiku(zdroj, nazev) {
  if (!zdroj || !zdroj.animate || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const lista = $('#kosik-lista');
  const mobil = lista && !lista.hidden && getComputedStyle(lista).display !== 'none';
  const cil = mobil ? $('.pocet', lista) : $('#celkem');
  if (!cil) return;
  const a = zdroj.getBoundingClientRect(), c = cil.getBoundingClientRect();
  // kopie dlaždice přesně na jejím místě
  const st = zdroj.cloneNode(true);
  st.removeAttribute('data-i'); st.removeAttribute('data-vlastni');
  st.classList.add('letici');
  Object.assign(st.style, { left: a.left + 'px', top: a.top + 'px', width: a.width + 'px', height: a.height + 'px' });
  document.body.append(st);
  const dx = (c.left + c.width / 2) - (a.left + a.width / 2);
  const dy = (c.top + c.height / 2) - (a.top + a.height / 2);
  const anim = st.animate([
    { transform: 'translate(0,0) scale(1)', opacity: 1, offset: 0, easing: 'cubic-bezier(.2,.8,.3,1.2)' },
    { transform: 'translate(0,-8px) scale(1.18)', opacity: 1, offset: 0.3, easing: 'cubic-bezier(.55,0,1,.6)' },
    { transform: `translate(${dx}px,${dy}px) scale(.12)`, opacity: .7, offset: 1 },
  ], { duration: 800, fill: 'forwards' });
  anim.onfinish = () => {
    st.remove();
    const pulz = mobil ? lista : $('#kosik');
    pulz.animate([{ transform: 'scale(1)' }, { transform: mobil ? 'scale(1.05)' : 'scale(1.01)' }, { transform: 'scale(1)' }], { duration: 260, easing: 'ease-out' });
    cil.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.35)' }, { transform: 'scale(1)' }], { duration: 300, easing: 'ease-out' });
  };
}

function pridej(nazev, cena) {
  const ex = kosik.find(p => p.nazev === nazev && p.cena === cena);
  if (ex) ex.mnozstvi++; else kosik.push({ nazev, cena, mnozstvi: 1 });
  if (navigator.vibrate) navigator.vibrate(15);
  kresliKosik();
}
const soucet = () => Math.round(kosik.reduce((a, p) => a + p.cena * p.mnozstvi, 0) * 100) / 100;

function kresliKosik() {
  const el = $('#kosik-polozky');
  el.innerHTML = kosik.length ? kosik.map((p, i) => `
    <div class="polozka">
      <div class="pn" data-cena="${i}"><b>${esc(p.nazev)}</b><small>${cena(p.cena)} / ks · upravit cenu</small></div>
      <div class="mn"><button data-minus="${i}">−</button><span>${p.mnozstvi}</span><button data-plus="${i}">+</button></div>
      <div class="pc">${cena(p.cena * p.mnozstvi)}</div>
    </div>`).join('') : '<p class="prazdne">Klepněte na službu vlevo.</p>';
  $('#celkem').textContent = cena(soucet());
  // Mobilní lišta košíku
  const ks = kosik.reduce((a, p) => a + p.mnozstvi, 0);
  $('#kosik-lista').hidden = !kosik.length;
  $('.pocet', $('#kosik-lista')).textContent = ks;
  $('.suma', $('#kosik-lista')).textContent = cena(soucet());
  if (!kosik.length) otevriKosik(false);
  $$('#platby button').forEach(b => b.classList.toggle('akt', b.dataset.p === platba));
  $('#hotovost').hidden = platba !== 'hotove';
  const qp = $('#qr-platba');
  qp.hidden = !(platba === 'qr' && N.firma.qr && kosik.length);
  if (!qp.hidden) {
    $('img', qp).src = N.firma.qr;
    $('.qr-castka', qp).textContent = cena(soucet()) + (N.firma.ucet ? ' · ' + N.firma.ucet : '');
  }
  aktualizujVraceni();
  $('#zaplatit').disabled = !kosik.length;
}
function aktualizujVraceni() {
  const p = cislo($('#prijato').value);
  const v = p - soucet();
  $('#vraceno').textContent = isFinite(v) && p > 0 ? (v >= 0 ? 'Vrátit: ' + cena(v) : 'Chybí: ' + cena(-v)) : '';
  $('#vraceno').className = v < 0 ? 'chybi' : '';
}

function otevriKosik(ano, zapsat = true) {
  const el = $('#v-pokladna');
  const bylo = el.classList.contains('kosik-otevren');
  if (ano === bylo) return;
  if (zapsat) {
    if (ano && mobil()) zapisHistorii({ tab: 'pokladna', kosik: true });
    else if (!ano && history.state && history.state.kosik) { history.back(); return; } // zavře přes popstate
  }
  el.classList.toggle('kosik-otevren', ano);
}

// Tah od levého okraje = zpět
function navazTahZpet() {
  const Z = 28, PRAH = 80;
  const uk = document.createElement('div');
  uk.id = 'tah-zpet';
  uk.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>';
  document.body.append(uk);
  let x0 = null, y0 = 0, dx = 0, aktivni = false;
  addEventListener('touchstart', e => {
    const t = e.touches[0];
    if (e.touches.length !== 1 || t.clientX > Z) { x0 = null; return; }
    x0 = t.clientX; y0 = t.clientY; dx = 0; aktivni = false;
  }, { passive: true });
  addEventListener('touchmove', e => {
    if (x0 == null) return;
    const t = e.touches[0];
    dx = t.clientX - x0; const dy = Math.abs(t.clientY - y0);
    if (!aktivni) {
      if (dy > 14 && dy > dx) { x0 = null; return; } // svislý pohyb = scroll
      if (dx > 10) aktivni = true; else return;
    }
    const p = Math.min(1, dx / PRAH);
    uk.style.transition = 'none';
    uk.style.top = (t.clientY - 26) + 'px';
    uk.style.transform = `translateX(${Math.min(dx, PRAH + 30) * 0.8 - 60}px) scale(${0.7 + p * 0.3})`;
    uk.style.opacity = String(0.3 + p * 0.7);
    uk.classList.toggle('pripraven', dx >= PRAH);
  }, { passive: true });
  const konec = () => {
    if (x0 == null) return;
    const hotovo = aktivni && dx >= PRAH;
    x0 = null; aktivni = false;
    uk.style.transition = 'transform .2s ease-out, opacity .2s';
    uk.style.transform = 'translateX(-60px) scale(.7)'; uk.style.opacity = '0';
    uk.classList.remove('pripraven');
    if (hotovo) { if (!zpet() && navigator.vibrate) navigator.vibrate(10); }
  };
  addEventListener('touchend', konec);
  addEventListener('touchcancel', konec);
}

function navazPokladnu() {
  $('#kosik-lista').onclick = () => otevriKosik(true);
  $('#kosik-zpet').onclick = () => otevriKosik(false);
  $('#sluzby').onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.vlastni !== undefined) {
      const n = await zeptej('Název položky', 'Služba'); if (!n) return;
      const c = cislo(await zeptej('Cena v Kč', '', 'number'));
      if (!(c > 0)) return toast('Neplatná cena', 'chyba');
      pridej(n.trim(), c);
      animujDoKosiku(b, n.trim());
    } else {
      const s = N.cenik[+b.dataset.i]; pridej(s.nazev, s.cena);
      animujDoKosiku(b, s.nazev);
    }
  };
  $('#kosik-polozky').onclick = async e => {
    const t = e.target.closest('[data-plus],[data-minus],[data-cena]'); if (!t) return;
    if (t.dataset.plus) kosik[+t.dataset.plus].mnozstvi++;
    else if (t.dataset.minus) { const p = kosik[+t.dataset.minus]; if (--p.mnozstvi <= 0) kosik.splice(+t.dataset.minus, 1); }
    else {
      const p = kosik[+t.dataset.cena];
      const c = cislo(await zeptej('Cena za kus – ' + p.nazev, p.cena, 'number'));
      if (c >= 0) p.cena = Math.round(c * 100) / 100;
    }
    kresliKosik();
  };
  $('#platby').onclick = e => { const b = e.target.closest('button'); if (b) { platba = b.dataset.p; kresliKosik(); } };
  $('#prijato').oninput = aktualizujVraceni;
  $('#rychle').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    $('#prijato').value = b.dataset.v === 'presne' ? soucet() : b.dataset.v;
    aktualizujVraceni();
  };
  $('#vyprazdnit').onclick = () => { kosik = []; $('#prijato').value = ''; kresliKosik(); };
  $('#zaplatit').onclick = zaplatit;
}

// ---------------- Vytvoření dokladu + EET + tisk ----------------
async function vytvorDoklad({ polozky, celkem, platba, prijato = null, storno = null }) {
  const ted = new Date();
  const rok = ted.getFullYear();
  const mx = Math.max(0, ...(await doklady.all()).filter(x => x.eet && x.eet.idPokl === N.eet.idPokl && x.id.startsWith(rok + '-')).map(x => parseInt(x.id.slice(5), 10) || 0));
  const n = await dalsiCislo(rok, mx + 1);
  const d = {
    id: `${rok}-${String(n).padStart(6, '0')}`,
    cas: ted.toISOString(),
    datTrzby: EET.eetCas(ted),
    polozky, celkem, platba, prijato, storno,
    eetStav: 'ceka', // ceka | ok | chyba | nedostupne | overeno
    eet: { prostredi: N.eet.prostredi, idJednotky: N.eet.idJednotky, idPokl: N.eet.idPokl, pok: null, pokusy: 0, zprava: '' },
  };
  Object.assign(d, await doklady.put(d));
  await evidujDoklad(d, 3000);
  return d;
}

async function evidujDoklad(d, timeoutMs = 10000) {
  if (d.eetStav === 'ok') return d;
  const nast = { ...N.eet, prostredi: d.eet.prostredi, idJednotky: d.eet.idJednotky, idPokl: d.eet.idPokl };
  const r = await EET.odesliTrzbu(d, nast, { prvniZaslani: d.eet.pokusy === 0, timeoutMs });
  if (!r.neodeslano) d.eet.pokusy++; // dokud zpráva neodešla, platí stále „první zaslání“
  d.eet.posledniPokus = new Date().toISOString();
  d.eet.zprava = r.zprava || (r.varovani && r.varovani.length ? 'Varování: ' + r.varovani.join('; ') : '');
  if (r.stav === 'ok') { d.eetStav = 'ok'; d.eet.pok = r.pok; d.eet.test = r.test; }
  else if (r.stav === 'overeno') { d.eetStav = 'overeno'; }
  else d.eetStav = r.stav;
  Object.assign(d, await doklady.put(d));
  aktualizujStavEet();
  return d;
}

async function zaplatit() {
  if (!kosik.length) return;
  const celkem = soucet();
  const prijato = platba === 'hotove' ? (cislo($('#prijato').value) || null) : null;
  if (prijato != null && prijato < celkem) return toast('Přijatá částka je nižší než celkem.', 'chyba');
  const tl = $('#zaplatit'); tl.disabled = true; tl.textContent = 'Eviduji…';
  try {
    const d = await vytvorDoklad({ polozky: kosik.map(p => ({ ...p })), celkem, platba, prijato });
    kosik = []; $('#prijato').value = '';
    kresliKosik();
    if (d.eetStav === 'ok') toast(`Doklad ${d.id} zaevidován ✓`, 'ok');
    else if (d.eetStav === 'overeno') toast(`Doklad ${d.id} – ověřovací režim (neevidováno)`, 'varovani');
    else if (d.eetStav === 'nedostupne') toast(`Doklad ${d.id} uložen, EET se odešle dodatečně`, 'varovani');
    else toast(`EET odmítlo doklad ${d.id}: ${d.eet.zprava}`, 'chyba');
    if (N.tisk.automaticky) await tiskniDoklad(d);
  } catch (e) {
    toast('Chyba: ' + e.message, 'chyba');
  } finally {
    tl.textContent = 'Zaplatit'; tl.disabled = !kosik.length;
  }
}

async function tiskniDoklad(d) {
  const R = radkyUctenky(d, N.firma, obrazky());
  await tiskniRadky(R);
}
async function tiskniRadky(R) {
  if (N.tisk.zpusob === 'epson') {
    const r = await EPSON.tiskni(N.tisk.epsonIp, R);
    if (!r.ok) toast(r.msg, 'chyba');
    return;
  }
  if (N.tisk.zpusob === 'bluetooth' && TISK.podporovano()) {
    try { await TISK.tiskniCanvas(uctenkaNaCanvas(R)); return; }
    catch (e) { toast('Tisk přes Bluetooth selhal: ' + e.message, 'chyba'); }
  }
  // Systémový tisk (Android tisková služba / PDF)
  $('#tisk-oblast').innerHTML = uctenkaNaHtml(R);
  window.print();
}

// ---------------- Fronta EET (dodatečné odeslání) ----------------
let frontaBezi = false;
async function zpracujFrontu() {
  if (frontaBezi || !navigator.onLine) return;
  frontaBezi = true;
  try {
    const cekajici = (await doklady.all()).filter(d => (d.eetStav === 'ceka' || d.eetStav === 'nedostupne') && d.eet.idPokl === N.eet.idPokl);
    for (const d of cekajici) {
      const r = await evidujDoklad(d);
      if (r.eetStav === 'nedostupne') break; // server pořád nedostupný → zkusit později
    }
  } finally { frontaBezi = false; aktualizujStavEet(); }
}
async function aktualizujStavEet() {
  const vse = await doklady.all();
  const vlastni = vse.filter(d => d.eet.idPokl === N.eet.idPokl);
  const cekaji = vlastni.filter(d => d.eetStav === 'ceka' || d.eetStav === 'nedostupne');
  const chyby = vlastni.filter(d => d.eetStav === 'chyba');
  const el = $('#eet-stav');
  const nejstarsi = cekaji.reduce((m, d) => Math.min(m, Date.parse(d.cas)), Infinity);
  const hodin = (Date.now() - nejstarsi) / 36e5;
  if (!(await EET.nactiCertifikat())) { el.className = 'stav cervena'; el.textContent = 'EET: chybí certifikát'; }
  else if (chyby.length) { el.className = 'stav cervena'; el.textContent = `EET: ${chyby.length} odmítnuto`; }
  else if (cekaji.length) {
    el.className = 'stav ' + (hodin > 36 ? 'cervena' : 'oranzova');
    el.textContent = `EET: ${cekaji.length} čeká` + (hodin > 36 ? ' – lhůta 48 h!' : '');
  } else { el.className = 'stav zelena'; el.textContent = N.eet.prostredi === 'produkce' ? 'EET OK' : 'EET TEST'; }
}

// ================= DOKLADY =================
const STAVY = { ok: ['✓ EET', 'zelena'], ceka: ['čeká', 'oranzova'], nedostupne: ['čeká', 'oranzova'], chyba: ['odmítnuto', 'cervena'], overeno: ['ověřeno', 'seda'] };
async function kresliDoklady() {
  const den = $('#dokl-den').value || dnes();
  $('#dokl-den').value = den;
  const seznam = (await doklady.all()).filter(d => den === 'vse' || lokalniDen(d.cas) === den).sort((a, b) => b.cas.localeCompare(a.cas));
  $('#dokl-seznam').innerHTML = seznam.length ? seznam.map(d => {
    const [t, c] = STAVY[d.eetStav] || [d.eetStav, 'seda'];
    return `<div class="dokl" data-id="${d.klic}">
      <div><b>${d.id}</b><small>${casText(d.cas)} · ${nazevPlatby(d.platba)}${d.storno ? ' · STORNO' : ''}${d.eet.idPokl !== N.eet.idPokl ? ' · ' + esc(d.eet.idPokl) : ''}</small></div>
      <div class="dc ${d.celkem < 0 ? 'zaporne' : ''}">${cena(d.celkem)}</div>
      <span class="stav ${c}">${t}</span></div>`;
  }).join('') : '<p class="prazdne">Žádné doklady.</p>';
}
const dnes = () => lokalniDen(new Date().toISOString());
const prvniDenMesice = () => dnes().slice(0, 8) + '01';
function lokalniDen(iso) { const d = new Date(iso); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }

async function detailDokladu(id) {
  const d = await doklady.get(id);
  const [t, c] = STAVY[d.eetStav] || [d.eetStav, 'seda'];
  const vse = await doklady.all();
  const uzStornovan = vse.some(x => x.storno === d.id && x.eet.idPokl === d.eet.idPokl);
  const m = modal(`<h3>Doklad ${d.id} <span class="stav ${c}">${t}</span></h3>
    <div class="nahled">${uctenkaNaHtml(radkyUctenky(d, N.firma, obrazky()))}</div>
    ${d.eet.zprava ? `<p class="info">${esc(d.eet.zprava)}</p>` : ''}
    <p class="info">Pokusů o odeslání: ${d.eet.pokusy}${d.eet.posledniPokus ? ', naposledy ' + casText(d.eet.posledniPokus) : ''}</p>
    <div class="radek-tl">
      <button class="tl sede" data-z>Zavřít</button>
      ${d.eetStav !== 'ok' && d.eet.idPokl === N.eet.idPokl ? '<button class="tl" data-eet>Odeslat do EET</button>' : ''}
      ${!d.storno && !uzStornovan ? '<button class="tl cervene" data-storno>Storno</button>' : ''}
      <button class="tl" data-tisk>Tisk</button>
    </div>`, { tridy: 'siroky' });
  $('[data-z]', m.el).onclick = m.zavri;
  $('[data-tisk]', m.el).onclick = () => tiskniDoklad(d);
  const e = $('[data-eet]', m.el);
  if (e) e.onclick = async () => {
    e.disabled = true; e.textContent = 'Odesílám…';
    await evidujDoklad(d);
    m.zavri(); kresliDoklady(); detailDokladu(id);
  };
  const s = $('[data-storno]', m.el);
  if (s) s.onclick = async () => {
    if (!(await potvrd(`Opravdu stornovat doklad ${d.id} (${cena(d.celkem)})? Vytvoří se záporný doklad a odešle do EET.`))) return;
    m.zavri();
    const nd = await vytvorDoklad({ polozky: d.polozky.map(p => ({ ...p, mnozstvi: -p.mnozstvi })), celkem: -d.celkem, platba: d.platba, storno: d.id });
    toast(`Storno ${nd.id} vytvořeno`, nd.eetStav === 'ok' ? 'ok' : 'varovani');
    if (N.tisk.automaticky) await tiskniDoklad(nd);
    kresliDoklady();
  };
}

// ================= PŘEHLED / UZÁVĚRKA =================
async function souhrnDne(den) {
  const seznam = (await doklady.all()).filter(d => lokalniDen(d.cas) === den);
  const s = { pocet: seznam.length, vystaveno: 0, celkem: 0, hotove: 0, karta: 0, qr: 0, storna: 0, stornoKc: 0, cekaEet: 0 };
  for (const d of seznam) {
    s.celkem += d.celkem; s[d.platba] = (s[d.platba] || 0) + d.celkem;
    if (d.storno) { s.storna++; s.stornoKc += d.celkem; } else s.vystaveno++;
    if (d.eetStav !== 'ok') s.cekaEet++;
  }
  s.platne = s.vystaveno - s.storna; // prodeje, které nebyly stornovány
  const sluzby = {};
  for (const d of seznam) for (const p of d.polozky) {
    sluzby[p.nazev] = sluzby[p.nazev] || { ks: 0, kc: 0 };
    sluzby[p.nazev].ks += p.mnozstvi; sluzby[p.nazev].kc += p.cena * p.mnozstvi;
  }
  for (const k of Object.keys(sluzby)) if (!sluzby[k].ks && !Math.round(sluzby[k].kc * 100)) delete sluzby[k]; // zcela stornované
  return { ...s, sluzby, seznam };
}
async function kresliPrehled() {
  const den = $('#preh-den').value || dnes();
  $('#preh-den').value = den;
  const s = await souhrnDne(den);
  const mesic = den.slice(0, 7);
  const vMesici = (await doklady.all()).filter(d => lokalniDen(d.cas).startsWith(mesic));
  const mesicCelkem = vMesici.reduce((a, d) => a + d.celkem, 0);
  $('#preh-obsah').innerHTML = `
    <div class="karty">
      <div class="karta"><small>Tržba za den</small><b>${cena(s.celkem)}</b></div>
      <div class="karta"><small>Platných dokladů</small><b>${s.platne}</b>${s.storna ? `<small>vystaveno ${s.vystaveno}, storno ${s.storna}</small>` : ''}</div>
      <div class="karta"><small>Hotově</small><b>${cena(s.hotove)}</b></div>
      <div class="karta"><small>Kartou</small><b>${cena(s.karta)}</b></div>
      <div class="karta"><small>QR / převod</small><b>${cena(s.qr)}</b></div>
      <div class="karta"><small>Tržba za měsíc</small><b>${cena(mesicCelkem)}</b></div>
    </div>
    ${s.cekaEet ? `<p class="info varovani">${s.cekaEet} doklad(ů) z tohoto dne není potvrzeno v EET.</p>` : ''}
    <h3>Služby</h3>
    <table class="tab">${Object.entries(s.sluzby).sort((a, b) => b[1].kc - a[1].kc).map(([n, v]) =>
      `<tr><td>${esc(n)}</td><td>${v.ks}×</td><td>${cena(v.kc)}</td></tr>`).join('') || '<tr><td>Žádné tržby</td></tr>'}</table>`;
}
async function tiskUzaverky() {
  await tiskniRadky(await radkyUzaverky($('#preh-den').value || dnes()));
}

// ---------------- Automatická denní uzávěrka ----------------
const denPosun = (den, n) => { const [r, m, d] = den.split('-').map(Number); return lokalniDen(new Date(r, m - 1, d + n, 12).toISOString()); };
// Tisk bez dotazů: vrací true jen když tiskárna opravdu přijala data
async function tiskniPotichu(R) {
  if (N.tisk.zpusob === 'epson') {
    if (!(await EPSON.dostupna(N.tisk.epsonIp))) return false;
    return (await EPSON.tiskni(N.tisk.epsonIp, R)).ok;
  }
  if (N.tisk.zpusob === 'bluetooth' && TISK.podporovano()) {
    try { await TISK.tiskniCanvas(uctenkaNaCanvas(R)); return true; } catch (e) { return false; }
  }
  return false; // systémový tisk vyžaduje klepnutí
}
let autoBezi = false, autoHlaseno = false;
async function autoUzaverka() {
  if (!N.tisk.autoUzaverka || autoBezi) return;
  autoBezi = true;
  try {
    let posledni = await kv.get('uzaverka-posledni');
    if (!posledni) { posledni = denPosun(dnes(), -1); await kv.set('uzaverka-posledni', posledni); }
    const ted = new Date();
    const [hh, mm] = String(N.tisk.autoCas || '22:00').split(':').map(Number);
    const poCase = ted.getHours() * 60 + ted.getMinutes() >= hh * 60 + (mm || 0);
    const doDne = poCase ? dnes() : denPosun(dnes(), -1);
    let den = denPosun(posledni, 1);
    const nejdrive = denPosun(doDne, -6); // nejvýš 7 dní zpět
    if (den < nejdrive) den = nejdrive;
    if (den > doDne) return;
    const sDoklady = new Set((await doklady.all()).map(d => lokalniDen(d.cas)));
    for (; den <= doDne; den = denPosun(den, 1)) {
      if (sDoklady.has(den)) {
        const ok = await tiskniPotichu(await radkyUzaverky(den));
        if (!ok) {
          if (!autoHlaseno) {
            autoHlaseno = true;
            toast(N.tisk.zpusob === 'system'
              ? `Uzávěrka za ${new Date(den).toLocaleDateString('cs-CZ')} čeká – vytiskněte ji v Přehledu.`
              : `Uzávěrka za ${new Date(den).toLocaleDateString('cs-CZ')} čeká na tiskárnu, vytiskne se po připojení.`, 'varovani');
          }
          return;
        }
        autoHlaseno = false;
        toast(`Uzávěrka za ${new Date(den).toLocaleDateString('cs-CZ')} vytištěna`, 'ok');
      }
      await kv.set('uzaverka-posledni', den);
    }
  } catch (e) { /* zkusí se znovu za minutu */ }
  finally { autoBezi = false; }
}

async function radkyUzaverky(den) {
  const s = await souhrnDne(den);
  const R = [];
  const t = (text, o = {}) => R.push({ typ: 'text', text, ...o });
  const lr = (l, r, o = {}) => R.push({ typ: 'lr', l, r, ...o });
  const logo = obrazky().logo;
  if (logo && N.firma.logoNaUctence !== false) {
    const { maly, velky } = rozdelNazev(N.firma.nazev || 'Kadeřnictví');
    R.push({ typ: 'hlavicka', img: logo, maly, velky }); R.push({ typ: 'mezera', h: 8 });
  } else t(N.firma.nazev, { align: 'center', size: 28, bold: true });
  t('DENNÍ UZÁVĚRKA', { align: 'center', bold: true });
  t(new Date(den).toLocaleDateString('cs-CZ'), { align: 'center' });
  R.push({ typ: 'cara' });
  lr('Vystaveno dokladů', String(s.vystaveno));
  if (s.storna) lr(`Stornováno ${s.storna}`, kc(s.stornoKc));
  lr('Platných dokladů', String(s.platne), { bold: true });
  R.push({ typ: 'cara' });
  lr('Hotově', kc(s.hotove)); lr('Kartou', kc(s.karta)); lr('QR / převod', kc(s.qr));
  R.push({ typ: 'cara' });
  lr('CELKEM', kc(s.celkem), { bold: true, size: 28 });
  R.push({ typ: 'cara' });
  for (const [n, v] of Object.entries(s.sluzby)) lr(n.slice(0, 22), `${v.ks}× ${kc(v.kc)}`, { size: 20 });
  if (s.cekaEet) { R.push({ typ: 'cara' }); t(`Nepotvrzeno v EET: ${s.cekaEet}`, { bold: true }); }
  t('Vytištěno ' + casText(new Date().toISOString()), { size: 18 });
  R.push({ typ: 'mezera', h: 20 });
  return R;
}

// ================= NASTAVENÍ =================
// ---------------- Cloud (Firebase) ----------------
function kartaCloud() {
  const st = CLOUD.stav();
  const pod = st.prihlasen ? 'přihlášeno' + (st.chyba ? ' · chyba' : '') : 'nepřihlášeno';
  const obsah = st.prihlasen ? `
    <p class="info">Přihlášeno jako <b>${esc(st.email)}</b>. Doklady, údaje, úkony a nastavení EET se ukládají do cloudu a sdílí se se všemi zařízeními, kde jste přihlášeni.</p>
    <div class="sync-blok" id="sync-blok"><div class="sync-pruh"><i id="sync-vypln"></i></div>
      <p class="info sync-text"><span class="sync-ikona" id="sync-ikona"></span><span id="cloud-stav">${cloudStavText()}</span></p></div>
    <div class="radek-tl vlevo"><button class="tl" id="cloud-sync"><span class="sync-tl-txt">Synchronizovat teď</span></button><button class="tl sede" id="cloud-odhlasit">Odhlásit</button></div>`
  : `
    <p class="info">Po přihlášení se doklady i nastavení zálohují do cloudu. Při výměně telefonu nebo smazání ikony z plochy se pak vše obnoví. Pokladna funguje i bez přihlášení a bez internetu.</p>
    <label>E-mail<input type="email" id="cloud-email" autocomplete="username" inputmode="email"></label>
    <label>Heslo<input type="password" id="cloud-heslo" autocomplete="current-password"></label>
    ${st.chyba ? `<p class="info varovani">${esc(st.chyba)}</p>` : ''}
    <div class="radek-tl vlevo"><button class="tl" id="cloud-prihlasit">Přihlásit</button></div>`;
  return `<details class="karta-n" data-k="cloud" ${otevreneKarty.has('cloud') || !st.prihlasen ? 'open' : ''}><summary><span>Cloud a záloha</span><small>${pod}</small></summary><div class="karta-obsah">${obsah}</div></details>`;
}
function cloudStavText() {
  const st = CLOUD.stav();
  if (st.chyba) return '⚠ ' + esc(st.chyba);
  if (st.odesilam) return 'Odesílám do cloudu…';
  return st.posledniSync ? 'Synchronizováno ' + st.posledniSync.toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' }) : 'Připojuji…';
}
function navazCloud() {
  const p = $('#cloud-prihlasit');
  if (p) p.onclick = async () => {
    p.disabled = true; p.textContent = 'Přihlašuji…';
    try { await CLOUD.prihlasit($('#cloud-email').value, $('#cloud-heslo').value); toast('Přihlášeno, synchronizuji…', 'ok'); }
    catch (e) { toast(e.message, 'chyba'); p.disabled = false; p.textContent = 'Přihlásit'; }
  };
  const o = $('#cloud-odhlasit');
  if (o) o.onclick = async () => { if (await potvrd('Odhlásit z cloudu? Data v zařízení zůstanou, jen se přestanou zálohovat.')) await CLOUD.odhlasit(); };
  const sy = $('#cloud-sync');
  if (sy) sy.onclick = () => rucniSync(sy);
}
let syncBezi = false;
async function rucniSync(tl) {
  if (syncBezi) return;
  syncBezi = true;
  const blok = $('#sync-blok'), vypln = $('#sync-vypln'), txt = $('#cloud-stav'), ik = $('#sync-ikona');
  const nastav = (p, t) => { if (vypln) vypln.style.width = Math.round(p * 100) + '%'; if (txt && t) txt.textContent = t; };
  blok.className = 'sync-blok bezi'; ik.className = 'sync-ikona toci';
  tl.disabled = true; tl.classList.remove('hotovo'); tl.innerHTML = '<span class="tocitko"></span><span class="sync-tl-txt">Synchronizuji…</span>';
  nastav(0.02, 'Připojuji…');
  const zacatek = Date.now();
  try {
    const r = await CLOUD.synchronizuj(nastav);
    await new Promise(res => setTimeout(res, Math.max(0, 900 - (Date.now() - zacatek)))); // ať je animace vidět
    nastav(1, 'Synchronizováno ' + new Date().toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' }));
    blok.className = 'sync-blok hotovo'; ik.className = 'sync-ikona fajfka';
    tl.classList.add('hotovo'); tl.innerHTML = '<span class="sync-tl-txt">✓ Synchronizováno</span>';
    const co = [r.odeslano ? `odesláno ${r.odeslano}` : '', r.stazeno ? `staženo ${r.stazeno}` : ''].filter(Boolean).join(', ');
    toast('Synchronizováno ✓' + (co ? ' · ' + co : ' · vše aktuální'), 'ok');
  } catch (e) {
    blok.className = 'sync-blok chyba'; ik.className = 'sync-ikona'; nastav(1, '⚠ ' + e.message);
    tl.innerHTML = '<span class="sync-tl-txt">Zkusit znovu</span>';
    toast(e.message, 'chyba');
  }
  tl.disabled = false; syncBezi = false;
  setTimeout(() => {
    if (!tl.isConnected || syncBezi) return;
    tl.classList.remove('hotovo'); tl.innerHTML = '<span class="sync-tl-txt">Synchronizovat teď</span>';
    if (blok.classList.contains('hotovo')) { blok.className = 'sync-blok'; ik.className = 'sync-ikona'; }
  }, 2800);
}
const vNastaveni = () => aktTab === 'nastaveni' && !$('#v-nastaveni').hidden;
const piseSe = () => { const a = document.activeElement; return a && a.closest && a.closest('#v-nastaveni') && /INPUT|TEXTAREA|SELECT/.test(a.tagName); };
CLOUD.priZmene(async (typ, data) => {
  if (typ === 'stav') {
    const el = $('#cloud-stav'); if (el && !syncBezi && !$('#sync-blok.hotovo, #sync-blok.chyba')) el.innerHTML = cloudStavText();
    const sum = document.querySelector('details[data-k="cloud"] summary small');
    const prih = CLOUD.stav().prihlasen;
    if (vNastaveni() && !piseSe() && (!!$('#cloud-odhlasit') !== prih)) kresliNastaveni();
    else if (sum) sum.textContent = prih ? 'přihlášeno' : 'nepřihlášeno';
  } else if (typ === 'doklady') {
    aktualizujStavEet();
    if (aktTab === 'doklady') kresliDoklady(); else if (aktTab === 'prehled') kresliPrehled();
  } else if (typ === 'nastaveni') {
    if ((data.upd || 0) > (N.updSpolecne || 0)) {
      N.firma = { ...N.firma, ...data.firma }; N.cenik = data.cenik || N.cenik;
      N.eet = { ...N.eet, ...(data.eet || {}) }; N.updSpolecne = data.upd;
      await kv.set('nastaveni', N); await nactiQr();
      if (aktTab === 'pokladna') kresliPokladnu(); else if (vNastaveni() && !piseSe()) kresliNastaveni();
      aktualizujStavEet();
    } else if ((data.upd || 0) < (N.updSpolecne || 0)) CLOUD.ulozNastaveni(spolecne());
  } else if (typ === 'nastaveni-chybi') {
    if (!N.updSpolecne) N.updSpolecne = Date.now();
    CLOUD.ulozNastaveni(spolecne());
  } else if (typ === 'certifikat') {
    cloudCert = data;
    if (!(await EET.nactiCertifikat())) { if (vNastaveni() && !piseSe()) kresliNastaveni(); }
  } else if (typ === 'certifikat-chybi') {
    cloudCert = null;
    const b = await kv.get('certifikat-p12'), c = await EET.nactiCertifikat();
    if (b && c) CLOUD.ulozCertifikat(b, c.info).catch(() => {});
  }
});

// Otevřené karty v Nastavení (pamatují se i po překreslení a restartu)
const otevreneKarty = new Set((() => { try { return JSON.parse(localStorage.getItem('otevreneKarty') || '[]'); } catch (e) { return []; } })());
document.addEventListener('toggle', e => {
  const k = e.target.dataset && e.target.dataset.k; if (!k) return;
  if (e.target.open) otevreneKarty.add(k); else otevreneKarty.delete(k);
  try { localStorage.setItem('otevreneKarty', JSON.stringify([...otevreneKarty])); } catch (er) { /* nic */ }
}, true);

async function kresliNastaveni() {
  const f = N.firma, e = N.eet;
  const cert = await EET.nactiCertifikat();
  const ci = cert && cert.info;
  const expirace = ci ? Math.round((Date.parse(ci.platnyDo) - Date.now()) / 864e5) : null;
  $('#v-nastaveni').innerHTML = `
  ${kartaCloud()}
  <details class="karta-n" data-k="osvc" ${otevreneKarty.has('osvc') ? 'open' : ''}><summary><span>Údaje OSVČ</span><small>${esc(f.nazev || '–')}</small></summary><div class="karta-obsah">
    <label>Název<input data-f="nazev" value="${esc(f.nazev)}"></label>
    <label>Sídlo firmy (více řádků)<textarea data-f="adresa" rows="2">${esc(f.adresa)}</textarea></label>
    <div class="dva"><label>IČO<input data-f="ico" inputmode="numeric" value="${esc(f.ico)}"></label>
    <label>Telefon<input data-f="telefon" value="${esc(f.telefon)}"></label></div>
    <label class="prep"><input type="checkbox" data-q="logo" ${f.logoNaUctence !== false ? 'checked' : ''}> Logo RG v hlavičce účtenky (název se rozdělí: „Kadeřnictví“ nahoře, zbytek velkým písmem)</label>
    <label>Číslo účtu<input data-f="ucet" placeholder="např. 123456789/0100" value="${esc(f.ucet)}"></label>
    <div class="qr-nast">
      ${f.qr ? `<img src="${esc(f.qr)}" alt="QR kód">` : '<div class="qr-prazdny">QR</div>'}
      <div>
        <b>QR kód pro platbu</b>
        <small>Obrázek nebo snímek QR kódu z bankovnictví. Tiskne se na účtenku a ukáže se při platbě „QR / převod“.</small>
        <div class="radek-tl vlevo"><label class="tl sede">${f.qr ? 'Změnit' : 'Vložit QR kód'}<input type="file" id="qr-soubor" accept="image/*" hidden></label>
        ${f.qr ? '<button class="tl cervene" id="qr-smazat">Odebrat</button>' : ''}</div>
      </div>
    </div>
    <label class="prep"><input type="checkbox" data-q="jenPrevod" ${f.qrJenPrevod ? 'checked' : ''}> Tisknout QR jen u platby QR / převodem</label>
    <label>Patička účtenky<textarea data-f="paticka" rows="2">${esc(f.paticka)}</textarea></label>
  </div></details>

  <details class="karta-n" data-k="ukony" ${otevreneKarty.has('ukony') ? 'open' : ''}><summary><span>Úkony a ceny</span><small>${N.cenik.length} úkonů</small></summary><div class="karta-obsah">
    <div id="cenik-ed">${N.cenik.map((s, i) => `<div class="cen-r">
      <input data-cn="${i}" value="${esc(s.nazev)}"><input data-cc="${i}" inputmode="decimal" value="${s.cena}">
      <button class="tl-mini" data-up="${i}">↑</button><button class="tl-mini cervene" data-del="${i}">✕</button></div>`).join('')}</div>
    <button class="tl sede" id="cen-pridat">+ Přidat úkon</button>
  </div></details>

  <details class="karta-n" data-k="eet" ${otevreneKarty.has('eet') ? 'open' : ''}><summary><span>Nastavení EET 2.0</span><small>${e.prostredi === 'produkce' ? 'Ostrý provoz' : 'Testovací'} · ${ci ? esc(ci.eic || 'certifikát') : 'chybí certifikát'}</small></summary><div class="karta-obsah">
    <label>Prostředí<select data-e="prostredi">
      <option value="playground" ${e.prostredi !== 'produkce' ? 'selected' : ''}>Testovací (Playground) – nic se neeviduje</option>
      <option value="produkce" ${e.prostredi === 'produkce' ? 'selected' : ''}>OSTRÝ PROVOZ (produkce)</option></select></label>
    <div class="dva"><label>Číslo evidenční jednotky (z DIS+)<input data-e="idJednotky" inputmode="numeric" value="${esc(e.idJednotky)}"></label>
    <label>Označení pokladny<input data-e="idPokl" value="${esc(e.idPokl)}"></label></div>
    <label class="prep"><input type="checkbox" data-e="overovaciRezim" ${e.overovaciRezim ? 'checked' : ''}> Ověřovací režim (zprávy se jen kontrolují, neevidují)</label>
    <div class="cert ${ci ? '' : 'chybi'}">
      ${ci ? `<b>Certifikát: ${esc(ci.eic || '?')}</b><small>${esc(ci.subject)}</small>
        <small>Platný do ${new Date(ci.platnyDo).toLocaleDateString('cs-CZ')} ${expirace < 30 ? `<span class="stav cervena">za ${expirace} dní vyprší!</span>` : ''}</small>
        <small>Vydal: ${esc(ci.issuer)}</small>` : (cloudCert ? `<b>Certifikát ${esc((cloudCert.info && cloudCert.info.eic) || '')} je uložený v cloudu</b><small>Stačí zadat heslo k certifikátu a obnovit ho do tohoto zařízení.</small>
        <div class="radek-tl vlevo"><input type="password" id="cert-cloud-heslo" placeholder="Heslo k certifikátu" autocomplete="off" style="flex:1;min-width:0"><button class="tl" id="cert-cloud">Obnovit z cloudu</button></div>`
        : '<b>Pokladní certifikát není nahrán</b><small>Vygenerujte ho v DIS+ (MOJE daně → EET) a nahrajte soubor .p12.</small>')}
    </div>
    <div class="dva"><label>Soubor certifikátu (.p12)<input type="file" id="cert-soubor" accept=".p12,.pfx,application/x-pkcs12"></label>
    <label>Heslo k certifikátu<input type="password" id="cert-heslo" autocomplete="off"></label></div>
    <div class="radek-tl vlevo"><button class="tl" id="cert-nahrat">Nahrát certifikát</button>
      ${ci ? '<button class="tl cervene" id="cert-smazat">Odebrat</button>' : ''}
      <button class="tl sede" id="eet-test">Otestovat spojení</button></div>
  </div></details>

  <details class="karta-n" data-k="tisk" ${otevreneKarty.has('tisk') ? 'open' : ''}><summary><span>Tiskárna</span><small>${({ bluetooth: 'Bluetooth 58 mm', epson: 'Epson přes Wi-Fi', system: 'Systémový tisk' })[N.tisk.zpusob] || ''}${N.tisk.autoUzaverka ? ' · uzávěrka ' + esc(N.tisk.autoCas || '22:00') : ''}</small></summary><div class="karta-obsah">
    <label>Způsob tisku<select data-t="zpusob">
      <option value="bluetooth" ${N.tisk.zpusob === 'bluetooth' ? 'selected' : ''}>Bluetooth termotiskárna 58 mm</option>
      <option value="epson" ${N.tisk.zpusob === 'epson' ? 'selected' : ''}>Epson TM-P20II přes Wi-Fi (i iPhone)</option>
      <option value="system" ${N.tisk.zpusob === 'system' ? 'selected' : ''}>Systémový tisk Androidu</option></select></label>
    <label class="prep"><input type="checkbox" data-t="automaticky" ${N.tisk.automaticky ? 'checked' : ''}> Tisknout účtenku automaticky po zaplacení</label>
    <div class="dva"><label class="prep"><input type="checkbox" data-t="autoUzaverka" ${N.tisk.autoUzaverka ? 'checked' : ''}> Automatická denní uzávěrka</label>
    <label>Čas uzávěrky<input type="time" data-t="autoCas" value="${esc(N.tisk.autoCas || '22:00')}"></label></div>
    <p class="info">Vytiskne se v nastavený čas, pokud je pokladna otevřená. Jinak hned při dalším otevření, jakmile je tiskárna dostupná (nejvýš 7 dní zpětně, jen dny s doklady).</p>
    ${N.tisk.zpusob === 'epson' ? `
    <label>IP adresa tiskárny<input data-t="epsonIp" inputmode="decimal" value="${esc(N.tisk.epsonIp)}"></label>
    <p class="info">1) Připoj zařízení na Wi-Fi tiskárny „DIRECT-TM-P20II-…“. 2) Jednou otevři v prohlížeči
      <a href="https://${esc(N.tisk.epsonIp)}/" target="_blank" rel="noopener">https://${esc(N.tisk.epsonIp)}</a> a potvrď varování o certifikátu.
      3) Dej Otestovat. Chrome na Androidu se může zeptat na přístup k zařízením v místní síti – povol.</p>
    <div class="radek-tl vlevo"><button class="tl" id="epson-test">Otestovat</button><button class="tl sede" id="tisk-test">Zkušební tisk</button></div>
    ` : `
    <p class="info">${TISK.podporovano() ? (TISK.pripojeno() ? 'Připojeno: ' + esc(TISK.nazev()) : 'Tiskárna není připojena.') : 'Tento prohlížeč neumí Bluetooth – použijte Chrome na Androidu.'}</p>
    <div class="radek-tl vlevo"><button class="tl" id="tisk-pripojit">Vybrat tiskárnu</button><button class="tl sede" id="tisk-test">Zkušební tisk</button></div>`}
  </div></details>

  <details class="karta-n" data-k="export" ${otevreneKarty.has('export') ? 'open' : ''}><summary><span>Export tržeb</span><small>PDF · Excel</small></summary><div class="karta-obsah">
    <p class="info">Přehled tržeb a dokladů za zvolené období – PDF k vytištění nebo pro účetní, Excel pro další počítání.</p>
    <div class="dva-vzdy"><label>Od<input type="date" id="exp-od" value="${prvniDenMesice()}"></label>
    <label>Do<input type="date" id="exp-do" value="${dnes()}"></label></div>
    <div class="radek-tl vlevo"><button class="tl sede" data-obdobi="mesic">Tento měsíc</button><button class="tl sede" data-obdobi="minuly">Minulý měsíc</button><button class="tl sede" data-obdobi="rok">Letos</button></div>
    <div class="radek-tl vlevo"><button class="tl" id="exp-pdf">Export do PDF</button><button class="tl" id="exp-xlsx">Export do Excelu (xlsx)</button></div>
  </div></details>

  <details class="karta-n" data-k="zaloha" ${otevreneKarty.has('zaloha') ? 'open' : ''}><summary><span>Záloha dat</span><small>stáhnout / obnovit</small></summary><div class="karta-obsah">
    <p class="info">Všechna data jsou uložena jen v tomto tabletu. Pravidelně si stáhněte zálohu.</p>
    <div class="radek-tl vlevo"><button class="tl" id="zaloha-stahnout">Stáhnout zálohu</button>
    <label class="tl sede">Obnovit ze zálohy<input type="file" id="zaloha-obnovit" accept=".json" hidden></label></div>
  </div></details>
  <p class="verze">Pokladna RG · verze ${VERZE}</p>`;
  navazNastaveni();
}

function navazNastaveni() {
  const root = $('#v-nastaveni');
  root.oninput = e => {
    const t = e.target;
    if (t.dataset.f) N.firma[t.dataset.f] = t.value;
    else if (t.dataset.cn) N.cenik[+t.dataset.cn].nazev = t.value;
    else if (t.dataset.cc) { const c = cislo(t.value); if (c >= 0) N.cenik[+t.dataset.cc].cena = c; }
    else if (t.dataset.t === 'epsonIp') N.tisk.epsonIp = t.value.trim();
    else if (t.dataset.e === 'idJednotky' || t.dataset.e === 'idPokl') N.eet[t.dataset.e] = t.value.trim();
    else return;
    ulozNastaveni();
  };
  root.onchange = async e => {
    const t = e.target;
    if (t.dataset.e === 'prostredi') {
      if (t.value === 'produkce' && !(await potvrd('Přepnout na OSTRÝ provoz? Tržby se budou skutečně evidovat u finanční správy.'))) { t.value = 'playground'; return; }
      N.eet.prostredi = t.value;
    } else if (t.dataset.e === 'overovaciRezim') N.eet.overovaciRezim = t.checked;
    else if (t.dataset.t === 'zpusob') { N.tisk.zpusob = t.value; await ulozNastaveni(); return kresliNastaveni(); }
    else if (t.dataset.t === 'automaticky') N.tisk.automaticky = t.checked;
    else if (t.dataset.t === 'autoUzaverka') { N.tisk.autoUzaverka = t.checked; if (t.checked) await kv.set('uzaverka-posledni', denPosun(dnes(), -1)); }
    else if (t.dataset.t === 'autoCas') N.tisk.autoCas = t.value || '22:00';
    else if (t.dataset.q === 'jenPrevod') N.firma.qrJenPrevod = t.checked;
    else if (t.dataset.q === 'logo') N.firma.logoNaUctence = t.checked;
    else if (t.id === 'qr-soubor') {
      const s = t.files[0]; if (!s) return;
      try { N.firma.qr = await zpracujQr(s); await ulozNastaveni(); await nactiQr(); toast('QR kód uložen', 'ok'); kresliNastaveni(); }
      catch (err) { toast(err.message, 'chyba'); }
      return;
    }
    else return;
    await ulozNastaveni(); aktualizujStavEet();
  };
  root.onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.del) { N.cenik.splice(+b.dataset.del, 1); await ulozNastaveni(); kresliNastaveni(); }
    if (b.dataset.up && +b.dataset.up > 0) { const i = +b.dataset.up; [N.cenik[i - 1], N.cenik[i]] = [N.cenik[i], N.cenik[i - 1]]; await ulozNastaveni(); kresliNastaveni(); }
  };
  const qs = $('#qr-smazat');
  if (qs) qs.onclick = async () => { if (await potvrd('Odebrat QR kód?')) { N.firma.qr = ''; await ulozNastaveni(); await nactiQr(); kresliNastaveni(); } };
  $('#cen-pridat').onclick = async () => { N.cenik.push({ nazev: 'Nová služba', cena: 0 }); await ulozNastaveni(); kresliNastaveni(); };

  $('#cert-nahrat').onclick = async () => {
    const f = $('#cert-soubor').files[0];
    if (!f) return toast('Vyberte soubor .p12', 'chyba');
    try {
      const bajty = new Uint8Array(await f.arrayBuffer());
      const info = await EET.importujCertifikat(bajty, $('#cert-heslo').value);
      await kv.set('certifikat-p12', bajty);
      const vCloudu = await CLOUD.ulozCertifikat(bajty, info).catch(() => false);
      toast('Certifikát nahrán: ' + (info.eic || info.subject) + (vCloudu ? ' · uložen i do cloudu' : ''), 'ok');
      kresliNastaveni(); aktualizujStavEet(); zpracujFrontu();
    } catch (err) { toast(err.message, 'chyba'); }
  };
  const cc = $('#cert-cloud');
  if (cc) cc.onclick = async () => {
    try {
      const bajty = CLOUD.p12ZBase64(cloudCert.p12);
      const info = await EET.importujCertifikat(bajty, $('#cert-cloud-heslo').value);
      await kv.set('certifikat-p12', bajty);
      toast('Certifikát obnoven z cloudu: ' + (info.eic || info.subject), 'ok');
      kresliNastaveni(); aktualizujStavEet(); zpracujFrontu();
    } catch (err) { toast(err.message, 'chyba'); }
  };
  navazCloud();
  const sm = $('#cert-smazat');
  if (sm) sm.onclick = async () => { if (await potvrd('Odebrat pokladní certifikát z tabletu?')) { await EET.smazCertifikat(); kresliNastaveni(); aktualizujStavEet(); } };

  $('#eet-test').onclick = async () => {
    const b = $('#eet-test'); b.disabled = true; b.textContent = 'Testuji…';
    // Zpráva v ověřovacím režimu – nic se neeviduje.
    const ted = new Date();
    const r = await EET.odesliTrzbu({ id: 'TEST-' + ted.getTime(), datTrzby: EET.eetCas(ted), celkem: 1 },
      { ...N.eet, overovaciRezim: true }, { prvniZaslani: true, timeoutMs: 10000 });
    b.disabled = false; b.textContent = 'Otestovat spojení';
    if (r.stav === 'overeno') toast('Spojení s EET funguje, zpráva je v pořádku ✓' + (r.varovani.length ? ' (varování: ' + r.varovani.join('; ') + ')' : ''), 'ok');
    else toast('Test selhal: ' + (r.zprava || r.stav), 'chyba');
  };

  const et = $('#epson-test');
  if (et) et.onclick = async () => {
    et.disabled = true; et.textContent = 'Zkouším…';
    const r = await EPSON.test(N.tisk.epsonIp);
    et.disabled = false; et.textContent = 'Otestovat';
    toast(r.ok ? (r.msg === '✓ Vytištěno' ? '✓ Tiskárna odpověděla, spojení funguje' : r.msg) : r.msg, r.ok ? 'ok' : 'chyba');
  };
  const tp = $('#tisk-pripojit');
  if (tp) tp.onclick = async () => {
    if (!TISK.podporovano()) return toast('Bluetooth není v tomto prohlížeči dostupný.', 'chyba');
    try { toast('Připojeno: ' + await TISK.vyberTiskarnu(), 'ok'); kresliNastaveni(); }
    catch (e) { if (e.name !== 'NotFoundError') toast('Připojení selhalo: ' + e.message, 'chyba'); }
  };
  $('#tisk-test').onclick = () => tiskniRadky([
    { typ: 'text', text: N.firma.nazev, align: 'center', size: 30, bold: true },
    { typ: 'text', text: 'Zkušební tisk – Příliš žluťoučký kůň úpěl ďábelské ódy.', wrap: true },
    { typ: 'cara' }, { typ: 'lr', l: 'Celkem', r: kc(123.45), bold: true }, { typ: 'mezera', h: 20 },
  ]);

  root.querySelectorAll('[data-obdobi]').forEach(b => b.onclick = () => {
    const t = new Date(), f = d => lokalniDen(d.toISOString());
    let od, do_;
    if (b.dataset.obdobi === 'mesic') { od = new Date(t.getFullYear(), t.getMonth(), 1); do_ = t; }
    else if (b.dataset.obdobi === 'minuly') { od = new Date(t.getFullYear(), t.getMonth() - 1, 1); do_ = new Date(t.getFullYear(), t.getMonth(), 0); }
    else { od = new Date(t.getFullYear(), 0, 1); do_ = t; }
    $('#exp-od').value = f(od); $('#exp-do').value = f(do_);
  });
  const vyberObdobi = async () => {
    const od = $('#exp-od').value, d2 = $('#exp-do').value;
    if (!od || !d2 || od > d2) { toast('Zkontrolujte období (Od musí být před Do).', 'chyba'); return null; }
    const seznam = (await doklady.all()).filter(d => { const x = lokalniDen(d.cas); return x >= od && x <= d2; }).sort((a, b) => a.cas.localeCompare(b.cas));
    if (!seznam.length) { toast('V tomto období nejsou žádné doklady.', 'varovani'); return null; }
    const cz = x => { const [r, m, dd] = x.split('-'); return `${+dd}. ${+m}. ${r}`; };
    return { seznam, od, do: d2, text: od === d2 ? cz(od) : `${cz(od)} – ${cz(d2)}` };
  };
  const exportuj = async (tl, fn) => {
    const o = await vyberObdobi(); if (!o) return;
    const puv = tl.textContent; tl.disabled = true; tl.textContent = 'Připravuji…';
    try { await fn(o); } catch (e) { toast('Export selhal: ' + e.message, 'chyba'); }
    finally { tl.disabled = false; tl.textContent = puv; }
  };
  $('#exp-pdf').onclick = () => exportuj($('#exp-pdf'), async o => {
    const blob = await EXPORT.exportPdf(o.seznam, N.firma, obrazky().logo, o.text);
    await EXPORT.nabidniSoubor(blob, `Trzby_${o.od}_${o.do}.pdf`);
  });
  $('#exp-xlsx').onclick = () => exportuj($('#exp-xlsx'), async o => {
    await EXPORT.nabidniSoubor(EXPORT.exportXlsx(o.seznam), `Trzby_${o.od}_${o.do}.xlsx`);
  });

  $('#zaloha-stahnout').onclick = async () => {
    const data = { verze: 1, datum: new Date().toISOString(), nastaveni: N, doklady: await doklady.all(), citace: {} };
    const rok = new Date().getFullYear();
    for (const r of [rok - 1, rok, rok + 1]) data.citace[r] = (await kv.get('citac-' + r)) || 0;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
    a.download = `pokladna-zaloha-${dnes()}.json`; a.click();
  };
  $('#zaloha-obnovit').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (!Array.isArray(data.doklady)) throw new Error('Neplatný soubor zálohy');
      if (!(await potvrd(`Obnovit ${data.doklady.length} dokladů a nastavení ze zálohy? Doklady se stejným číslem se přepíšou.`))) return;
      for (const d of data.doklady) await doklady.put(d);
      for (const [r, n] of Object.entries(data.citace || {})) {
        if (n > ((await kv.get('citac-' + r)) || 0)) await kv.set('citac-' + r, n);
      }
      if (data.nastaveni) { N = data.nastaveni; await ulozNastaveni(); }
      toast('Záloha obnovena', 'ok'); kresliNastaveni(); aktualizujStavEet();
    } catch (err) { toast('Obnova selhala: ' + err.message, 'chyba'); }
  };
}

// ================= START =================
const VERZE = '1.14.0';
async function start() {
  const uv = document.getElementById('uvod-verze'); if (uv) uv.textContent = 'verze ' + VERZE;
  await nactiNastaveni();
  await nactiQr();
  navazPokladnu();
  $('nav').onclick = e => { const b = e.target.closest('button'); if (b) prepni(b.dataset.tab); };
  $('#dokl-den').onchange = kresliDoklady;
  $('#dokl-vse').onclick = () => { $('#dokl-den').value = ''; $('#dokl-den').dataset.vse = '1'; kresliDokladyVse(); };
  $('#dokl-seznam').onclick = e => { const r = e.target.closest('.dokl'); if (r) detailDokladu(r.dataset.id); };
  $('#preh-den').onchange = kresliPrehled;
  $('#uzaverka').onclick = tiskUzaverky;
  history.replaceState({ tab: 'pokladna' }, '');
  prepni('pokladna', false);
  navazTahZpet();
  aktualizujStavEet();
  TISK.obnovSpojeni();
  CLOUD.start();
  window.addEventListener('online', zpracujFrontu);
  setInterval(zpracujFrontu, 60000);
  setInterval(autoUzaverka, 60000);
  setTimeout(autoUzaverka, 5000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') setTimeout(autoUzaverka, 1500); });
  setTimeout(zpracujFrontu, 3000);
  if ('serviceWorker' in navigator) {
    // Nová verze se po instalaci načte sama (jednou), bez ručního zavírání.
    const mel = !!navigator.serviceWorker.controller;
    let obnoveno = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (mel && !obnoveno) { obnoveno = true; location.reload(); }
    });
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(r => r.update()).catch(() => {});
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') navigator.serviceWorker.getRegistration().then(r => r && r.update());
    });
  }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
}
async function kresliDokladyVse() {
  const seznam = (await doklady.all()).sort((a, b) => b.cas.localeCompare(a.cas));
  const den = $('#dokl-den'); den.value = '';
  const tmp = seznam; // vykreslit vše
  $('#dokl-seznam').innerHTML = tmp.map(d => {
    const [t, c] = STAVY[d.eetStav] || [d.eetStav, 'seda'];
    return `<div class="dokl" data-id="${d.klic}"><div><b>${d.id}</b><small>${casText(d.cas)} · ${nazevPlatby(d.platba)}${d.storno ? ' · STORNO' : ''}${d.eet.idPokl !== N.eet.idPokl ? ' · ' + esc(d.eet.idPokl) : ''}</small></div>
      <div class="dc ${d.celkem < 0 ? 'zaporne' : ''}">${cena(d.celkem)}</div><span class="stav ${c}">${t}</span></div>`;
  }).join('') || '<p class="prazdne">Žádné doklady.</p>';
}
start();
