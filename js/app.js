import { kv, doklady, dalsiCislo, zakaznice, objednavky, smazDoklady } from './db.js';
import * as QR from './qr.js';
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
  tisk: { zpusob: 'bluetooth', automaticky: true, epsonIp: EPSON.VYCHOZI_IP, autoUzaverka: true, autoCas: '22:00', autoNakup: true, nakupCas: '10:00' },
};
let N; // aktuální nastavení
async function nactiNastaveni() {
  const s = (await kv.get('nastaveni')) || {};
  N = {
    firma: { ...VYCHOZI.firma, ...s.firma },
    cenik: s.cenik || VYCHOZI.cenik,
    eet: { ...VYCHOZI.eet, ...s.eet },
    tisk: { ...VYCHOZI.tisk, ...s.tisk },
    sklad: s.sklad || null,
  };
  if (!N.sklad) N.sklad = (typeof VYCHOZI_SKLAD !== 'undefined' ? VYCHOZI_SKLAD : []).map(x => ({ ...x }));
}
// Společná část nastavení (sdílí se přes cloud); tiskárna a označení pokladny zůstávají v zařízení
const spolecne = () => ({ firma: N.firma, cenik: N.cenik, sklad: N.sklad, eet: { prostredi: N.eet.prostredi, idJednotky: N.eet.idJednotky, overovaciRezim: !!N.eet.overovaciRezim }, upd: N.updSpolecne || 0 });
const ulozNastaveni = () => { N.updSpolecne = Date.now(); CLOUD.ulozNastaveni(spolecne()); return kv.set('nastaveni', N); };
let cloudCert = null; // certifikát uložený v cloudu (obnova heslem)

// QR kód z nastavení jako načtený obrázek (pro tisk i zobrazení)
let qrImg = null;
// Černobílé logo pro hlavičku účtenky
const logoImg = new Image();
logoImg.src = 'logo/logo-tisk.png';
const obrazky = (d) => ({ qr: qrImg, logo: logoImg.complete && logoImg.naturalWidth ? logoImg : null, qrPlatba: d ? qrDokladu(d) : null });
// QR Platba s přesnou částkou pro doklad zaplacený převodem (VS = číslo dokladu bez pomlčky)
const vsDokladu = id => String(id || '').replace(/\D/g, '').slice(0, 10);
function spaydPlatby(castka, id) {
  return QR.spayd({ ucet: N.firma.ucet, castka, vs: vsDokladu(id), zprava: (N.firma.nazev || 'Kadernictvi') + ' ' + id });
}
const qrCache = new Map();
function qrDokladu(d) {
  if (d.platba !== 'qr' || !(d.celkem > 0)) return null;
  const sp = spaydPlatby(d.celkem, d.id); if (!sp) return null;
  if (!qrCache.has(sp)) qrCache.set(sp, QR.qrCanvas(sp, 4));
  return qrCache.get(sp);
}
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
  else if (st.tab === 'zakaznice') ukazZakaznice(st.zak || null);
  otevriKosik(!!st.kosik && kosik.length > 0, false);
});

function prepni(tab, zapsat = true) {
  if (zapsat && tab !== aktTab) zapisHistorii({ tab });
  aktTab = tab;
  $$('.pohled').forEach(p => p.hidden = p.id !== 'v-' + tab);
  const navTab = tab === 'doklady' ? 'prehled' : tab;
  $$('nav button').forEach(b => b.classList.toggle('akt', b.dataset.tab === navTab));
  $('#hl-nastaveni').classList.toggle('akt', tab === 'nastaveni');
  $$('[data-seg]').forEach(b => b.classList.toggle('akt', b.dataset.seg === tab));
  ({ pokladna: kresliPokladnu, doklady: kresliDoklady, prehled: kresliPrehled, nastaveni: kresliNastaveni,
     objednavky: kresliObjednavky, zakaznice: () => ukazZakaznice((history.state && history.state.zak) || null) })[tab]();
}

// ================= POKLADNA =================
let kosik = [];
let platba = 'hotove';
let kosikZak = null;   // {id, jmeno} vybraná zákaznice
let kosikObj = null;   // id objednávky, ze které se markuje

// Ikona úkonu podle názvu
const IKONY_UKONU = [
  [/d[eě]t/i, '<circle cx="12" cy="7" r="3.5"/><path d="M6 21c.6-3.6 3-5.5 6-5.5s5.4 1.9 6 5.5"/><path d="M10 3.6c1-.8 2.6-.9 3.6 0"/>'],
  [/fouk|myt|fén|fen/i, '<path d="M4 6h9a4 4 0 0 1 0 8H4z"/><path d="M8 14l-1 7h3l1-7"/><path d="M17 9h4M17 12h3"/>'],
  [/barv|tón|ton/i, '<path d="M12 3c3.5 4.3 6 7.6 6 10.8A6 6 0 0 1 6 13.8C6 10.6 8.5 7.3 12 3z"/><path d="M9.5 14.5a2.5 2.5 0 0 0 2.5 2.5"/>'],
  [/mel[ií]r|balay|odbarv/i, '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"/>'],
  [/trval|vln|kudrn/i, '<path d="M4 7c2.5-2 5.5 2 8 0s5.5 2 8 0M4 12c2.5-2 5.5 2 8 0s5.5 2 8 0M4 17c2.5-2 5.5 2 8 0s5.5 2 8 0"/>'],
  [/účes|uces|společ|svateb|drdol/i, '<path d="M3 8l4 4 5-7 5 7 4-4-2 11H5z"/>'],
  [/vous|holen/i, '<path d="M5 9c0 6 3 10 7 10s7-4 7-10"/><path d="M9 13c1 .8 2 1 3 1s2-.2 3-1"/><path d="M5 9h14"/>'],
  [/regener|kúr|kur|masáž|masaz|péče|pece/i, '<path d="M5 19c0-8 5-14 14-14 0 9-6 14-14 14z"/><path d="M5 19 13 11"/>'],
];
const IKONA_NUZKY = '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4 8.1 15.9M14.5 14.5 20 20M8.1 8.1 12 12"/>';
const ikonaUkonu = n => { const x = IKONY_UKONU.find(([re]) => re.test(n)); return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${x ? x[1] : IKONA_NUZKY}</svg>`; };

// Nejčastější úkony za posledních 90 dní (podle dokladů); bez historie první tři z ceníku
async function nejcastejsiUkony() {
  const od = Date.now() - 90 * 864e5, pocty = {};
  for (const d of await doklady.all()) {
    if (d.storno || Date.parse(d.cas) < od) continue;
    for (const p of d.polozky) pocty[p.nazev] = (pocty[p.nazev] || 0) + (p.mnozstvi || 1);
  }
  const indexy = N.cenik.map((_, i) => i);
  const serazene = indexy.filter(i => pocty[N.cenik[i].nazev] > 0).sort((a, b) => pocty[N.cenik[b].nazev] - pocty[N.cenik[a].nazev]);
  for (const i of indexy) if (serazene.length < 3 && !serazene.includes(i)) serazene.push(i);
  return serazene.slice(0, Math.min(3, N.cenik.length));
}
// Objednávka, která právě probíhá nebo je dnes nejblíž
async function naRade() {
  const dnesni = (await objednavky.all()).filter(o => o.datum === dnes() && o.stav !== 'zruseno');
  const ted = new Date(), m = ted.getHours() * 60 + ted.getMinutes();
  const cekajici = dnesni.filter(o => o.stav !== 'hotovo' && naMin(o.cas) + (o.delka || 60) > m).sort((a, b) => naMin(a.cas) - naMin(b.cas));
  const prvni = cekajici[0] || null;
  const soubezne = prvni ? cekajici.slice(1).find(o => naMin(o.cas) <= Math.max(m, naMin(prvni.cas)) + 60 && segmentyObj(prvni).some(sg => sg.typ === 'ceka' && naMin(o.cas) >= sg.od && naMin(o.cas) < sg.do)) : null;
  return { o: prvni, soubezne, hotovo: dnesni.filter(o => o.stav === 'hotovo').length, celkem: dnesni.length, ted: prvni ? naMin(prvni.cas) <= m : false };
}

async function kresliPokladnu() {
  const [top, rada] = await Promise.all([nejcastejsiUkony(), naRade()]);
  const o = rada.o, jm = o ? ((o.zakaznice && o.zakaznice.jmeno) || o.jmeno || 'Bez jména') : '';
  const zbytek = N.cenik.map((_, i) => i).filter(i => !top.includes(i));
  $('#sluzby').innerHTML = `
    ${o ? `<div class="na-rade">
      <span class="av">${esc(inicialy(jm))}</span>
      <div class="nr-t"><small>${rada.ted ? 'Teď na řadě' : 'Další na řadě'} · ${esc(o.cas)}</small><b>${esc(jm)}</b><span>${esc((o.ukony || []).join(' + ') || 'bez úkonu')}</span>
        ${rada.soubezne ? `<span class="nr-soub">+ během působení ${esc(rada.soubezne.cas)}: ${esc((rada.soubezne.zakaznice && rada.soubezne.zakaznice.jmeno) || '')}</span>` : ''}</div>
      <button class="nr-tl" data-markuj="${o.id}">Namarkovat</button></div>` : ''}
    <div class="uk-hlava"><b>Nejčastější</b>${rada.celkem ? `<small>dnes ${rada.hotovo} / ${rada.celkem} hotovo</small>` : ''}</div>
    <div class="uk-top">${top.map(i => { const x = N.cenik[i]; return `<button class="uk-velky" data-i="${i}">${ikonaUkonu(x.nazev)}<span>${esc(x.nazev)}</span><b>${cena(x.cena)}</b></button>`; }).join('')}</div>
    <div class="uk-hlava"><b>Další úkony</b></div>
    <div class="uk-mrizka">${zbytek.map(i => { const x = N.cenik[i]; return `<button class="uk-maly" data-i="${i}"><span>${esc(x.nazev)}</span><b>${cena(x.cena)}</b></button>`; }).join('')}
      <button class="uk-maly vlastni" data-vlastni><span>+ Vlastní položka</span><b>cena</b></button></div>`;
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
  const kz = $('#kosik-zak');
  kz.classList.toggle('vybrana', !!kosikZak);
  kz.innerHTML = kosikZak ? `<span class="av mini">${esc(inicialy(kosikZak.jmeno))}</span><b>${esc(kosikZak.jmeno)}</b>${kosikObj ? '<small>z objednávky</small>' : ''}<i data-zrus-zak>✕</i>`
    : '<span class="av mini prazdny">+</span><span>Zákaznice (nepovinné)</span>';
  const qp = $('#qr-platba');
  const dynQr = !!QR.ibanZUctu(N.firma.ucet);
  qp.hidden = !(platba === 'qr' && kosik.length && (dynQr || N.firma.qr));
  if (!qp.hidden) {
    $('.qr-castka', qp).textContent = cena(soucet()) + (N.firma.ucet ? ' · ' + N.firma.ucet : '');
    $('img', qp).src = dynQr ? '' : N.firma.qr;
    $('img', qp).hidden = dynQr;
    $('.qr-info', qp).hidden = !dynQr;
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

async function pridejVlastni(zdroj) {
  const n = await zeptej('Název položky', 'Služba'); if (!n) return false;
  const c = cislo(await zeptej('Cena v Kč', '', 'number'));
  if (!(c > 0)) { toast('Neplatná cena', 'chyba'); return false; }
  pridej(n.trim(), c);
  if (zdroj) animujDoKosiku(zdroj, n.trim());
  return true;
}

// Prostřední tlačítko + : rychlé akce
function nabidkaPlus() {
  const tl = $('#nav-plus');
  const ik = d => `<span class="ik"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg></span>`;
  const m = modal(`
    <button class="nab-pol" data-a="obj">${ik('<rect x="3" y="4.5" width="18" height="16.5" rx="2.5"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4M12 13v5M9.5 15.5h5"/>')}<span><b>Nová objednávka</b><small>Termín pro zákaznici</small></span></button>
    <button class="nab-pol" data-a="zak">${ik('<circle cx="10" cy="8" r="4"/><path d="M3 21c.7-3.8 3.5-6 7-6 1.6 0 3 .4 4.2 1.2M18 14v6M15 17h6"/>')}<span><b>Nová zákaznice</b><small>Přidat do kartotéky</small></span></button>
    <button class="nab-pol" data-a="vl">${ik('<path d="M6 2h12v20l-3-2-3 2-3-2-3 2z"/><path d="M12 7v6M9 10h6"/>')}<span><b>Vlastní položka</b><small>Do košíku s vlastní cenou</small></span></button>
    <button class="tl sede" data-n style="width:100%;margin-top:4px">Zavřít</button>`, { tridy: 'nabidka' });
  m.el.classList.add('spodni');
  tl.classList.add('otevreno');
  const zavri = () => { tl.classList.remove('otevreno'); m.zavri(); };
  m.el.addEventListener('click', e => { if (e.target === m.el) tl.classList.remove('otevreno'); });
  $('[data-n]', m.el).onclick = zavri;
  m.el.querySelectorAll('[data-a]').forEach(b => b.onclick = async () => {
    zavri();
    const a = b.dataset.a;
    if (a === 'obj') { if (await upravObjednavku({ datum: aktTab === 'objednavky' && objDen ? objDen : dnes() })) prepni('objednavky'); }
    else if (a === 'zak') { const z = await upravZakaznici(); if (z) otevriZakaznici(z.id); }
    else { if (aktTab !== 'pokladna') prepni('pokladna'); if (await pridejVlastni(null)) { toast('Přidáno do košíku', 'ok'); } }
  });
}

function navazPokladnu() {
  $('#kosik-lista').onclick = () => otevriKosik(true);
  $('#kosik-zpet').onclick = () => otevriKosik(false);
  $('#sluzby').onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.markuj) return namarkujObjednavku(b.dataset.markuj);
    if (b.dataset.vlastni !== undefined) {
      pridejVlastni(b);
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
  $('#vyprazdnit').onclick = () => { kosik = []; kosikZak = null; kosikObj = null; $('#prijato').value = ''; kresliKosik(); };
  $('#kosik-zak').onclick = async e => {
    if (e.target.closest('[data-zrus-zak]')) { kosikZak = null; kosikObj = null; return kresliKosik(); }
    const z = await vyberZakaznici(); if (z) { kosikZak = { id: z.id, jmeno: z.jmeno }; kresliKosik(); }
  };
  $('#zaplatit').onclick = zaplatit;
}

// ---------------- Vytvoření dokladu + EET + tisk ----------------
async function nejvyssiCislo(rok) {
  return Math.max(0, ...(await doklady.all()).filter(x => x.eet && x.eet.idPokl === N.eet.idPokl && x.id.startsWith(rok + '-')).map(x => parseInt(x.id.slice(5), 10) || 0));
}
// Číslo, které dostane příští doklad (bez jeho rezervace) – pro VS v QR platbě
async function pristiCislo() {
  const rok = new Date().getFullYear();
  const n = Math.max(((await kv.get('citac-' + rok)) || 0) + 1, (await nejvyssiCislo(rok)) + 1);
  return `${rok}-${String(n).padStart(6, '0')}`;
}
// Obrazovka QR platby s přesnou částkou; vrací true = zaplaceno
async function qrPlatbaOkno(castka) {
  const id = await pristiCislo();
  const sp = spaydPlatby(castka, id);
  if (!sp) return true; // bez platného účtu jen klasický postup
  return new Promise(res => {
    const m = modal(`<div class="qr-okno">
      <p class="qr-nadpis">Zaplaťte naskenováním v bankovnictví</p>
      <div class="qr-velky"></div>
      <div class="qr-suma">${cena(castka)}</div>
      <dl class="qr-udaje"><dt>Částka</dt><dd>${kc(castka)}</dd><dt>Účet</dt><dd>${esc(N.firma.ucet)}</dd><dt>Variabilní symbol</dt><dd>${vsDokladu(id)}</dd></dl>
      <p class="info">QR kód obsahuje přesnou částku. VS je číslo dokladu, takže v bance hned poznáte, kdo zaplatil.</p>
      <div class="radek-tl"><button class="tl sede" data-n>Zrušit</button><button class="tl" data-ok>Zaplaceno – vytisknout</button></div></div>`, { tridy: 'siroky' });
    const c = QR.qrCanvas(sp, 8); c.className = 'qr-platno';
    $('.qr-velky', m.el).append(c);
    $('[data-ok]', m.el).onclick = () => { m.zavri(); res(true); };
    $('[data-n]', m.el).onclick = () => { m.zavri(); res(false); };
  });
}
async function vytvorDoklad({ polozky, celkem, platba, prijato = null, storno = null, zakaznice: zak = null }) {
  const ted = new Date();
  const rok = ted.getFullYear();
  const n = await dalsiCislo(rok, (await nejvyssiCislo(rok)) + 1);
  const d = {
    id: `${rok}-${String(n).padStart(6, '0')}`,
    cas: ted.toISOString(),
    datTrzby: EET.eetCas(ted),
    polozky, celkem, platba, prijato, storno,
    ...(zak ? { zakaznice: zak } : {}),
    eetStav: 'ceka', // ceka | ok | chyba | nedostupne | overeno
    eet: { prostredi: N.eet.prostredi, idJednotky: N.eet.idJednotky, idPokl: N.eet.idPokl, pok: null, pokusy: 0, zprava: '' },
  };
  Object.assign(d, await doklady.put(d));
  try { await odectiMaterial(d); } catch (e) { console.warn('sklad', e); }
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
  if (platba === 'qr' && celkem > 0 && !(await qrPlatbaOkno(celkem))) return;
  const tl = $('#zaplatit'); tl.disabled = true; tl.textContent = 'Eviduji…';
  try {
    const d = await vytvorDoklad({ polozky: kosik.map(p => ({ ...p })), celkem, platba, prijato, zakaznice: kosikZak });
    if (kosikObj) {
      const o = await objednavky.get(kosikObj);
      if (o) await objednavky.put({ ...o, stav: 'hotovo', dokladKlic: d.klic, zaplaceno: d.celkem });
    }
    kosik = []; kosikZak = null; kosikObj = null; $('#prijato').value = '';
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
  const R = radkyUctenky(d, N.firma, obrazky(d));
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
  const cert = await EET.nactiCertifikat();
  const zbyva = cert && cert.info && cert.info.platnyDo ? Math.floor((Date.parse(cert.info.platnyDo) - Date.now()) / 864e5) : Infinity;
  if (!cert) { el.className = 'stav cervena'; el.textContent = 'EET: chybí certifikát'; }
  else if (zbyva < 0) { el.className = 'stav cervena'; el.textContent = 'EET: certifikát vypršel'; }
  else if (chyby.length) { el.className = 'stav cervena'; el.textContent = `EET: ${chyby.length} odmítnuto`; }
  else if (cekaji.length) {
    el.className = 'stav ' + (hodin > 36 ? 'cervena' : 'oranzova');
    el.textContent = `EET: ${cekaji.length} čeká` + (hodin > 36 ? ' – lhůta 48 h!' : '');
  } else if (zbyva <= 30) { el.className = 'stav oranzova'; el.textContent = `EET: certifikát ${zbyva ? 'za ' + zbyva + ' d' : 'dnes'} vyprší`; }
  else { el.className = 'stav zelena'; el.textContent = N.eet.prostredi === 'produkce' ? 'EET OK' : 'EET TEST'; }
}

// ================= DOKLADY =================
const STAVY = { test: ['testovací', 'seda'], ok: ['✓ EET', 'zelena'], ceka: ['čeká', 'oranzova'], nedostupne: ['čeká', 'oranzova'], chyba: ['odmítnuto', 'cervena'], overeno: ['ověřeno', 'seda'] };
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
    ${d.zakaznice ? `<p class="info">Zákaznice: <b>${esc(d.zakaznice.jmeno)}</b></p>` : ''}
    <div class="nahled">${uctenkaNaHtml(radkyUctenky(d, N.firma, obrazky(d)))}</div>
    ${d.eet.zprava ? `<p class="info">${esc(d.eet.zprava)}</p>` : ''}
    <p class="info">Pokusů o odeslání: ${d.eet.pokusy}${d.eet.posledniPokus ? ', naposledy ' + casText(d.eet.posledniPokus) : ''}</p>
    <div class="radek-tl">
      <button class="tl sede" data-z>Zavřít</button>
      ${d.eetStav !== 'ok' && !d.test && d.eet.idPokl === N.eet.idPokl ? '<button class="tl" data-eet>Odeslat do EET</button>' : ''}
      ${!d.storno && !uzStornovan && !d.test ? '<button class="tl cervene" data-storno>Storno</button>' : ''}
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
    const nd = await vytvorDoklad({ polozky: d.polozky.map(p => ({ ...p, mnozstvi: -p.mnozstvi })), celkem: -d.celkem, platba: d.platba, storno: d.id, zakaznice: d.zakaznice || null });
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
    if (d.eetStav !== 'ok' && !d.test) s.cekaEet++;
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
      `<tr><td>${esc(n)}</td><td>${v.ks}×</td><td>${cena(v.kc)}</td></tr>`).join('') || '<tr><td>Žádné tržby</td></tr>'}</table>
    <button class="tl sede siroke" id="preh-nakup">Nákup materiálu na příští týden</button>`;
  $('#preh-nakup').onclick = () => oknoNakupu();
}
async function tiskUzaverky() {
  const den = $('#preh-den').value || dnes();
  const R = await radkyUzaverky(den);
  const d = denDatum(den);
  const m = modal(`<h3>Náhled uzávěrky – ${DNY_CELE[d.getDay()].toLowerCase()} ${d.getDate()}. ${d.getMonth() + 1}. ${d.getFullYear()}</h3>
    <div class="nahled">${uctenkaNaHtml(R)}</div>
    <div class="radek-tl"><button class="tl sede" data-z>Zavřít</button><button class="tl" data-tisk>Vytisknout</button></div>`, { tridy: 'siroky' });
  $('[data-z]', m.el).onclick = m.zavri;
  $('[data-tisk]', m.el).onclick = async e => {
    const t = e.currentTarget; t.disabled = true; t.textContent = 'Tisknu…';
    try { await tiskniRadky(R); m.zavri(); } finally { t.disabled = false; t.textContent = 'Vytisknout'; }
  };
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
    const { maly, velky, jmeno } = rozdelNazev(N.firma.nazev || 'Kadeřnictví');
    R.push({ typ: 'hlavicka', img: logo, maly, velky: jmeno }); R.push({ typ: 'mezera', h: 8 });
    const cele = (N.firma.jmeno || '').trim() || (jmeno !== velky ? velky : '');
    if (cele) t(cele, { align: 'center' });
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
      N.firma = { ...N.firma, ...data.firma }; N.cenik = data.cenik || N.cenik; N.sklad = data.sklad || N.sklad;
      N.eet = { ...N.eet, ...(data.eet || {}) }; N.updSpolecne = data.upd;
      await kv.set('nastaveni', N); await nactiQr();
      if (aktTab === 'pokladna') kresliPokladnu(); else if (vNastaveni() && !piseSe()) kresliNastaveni();
      aktualizujStavEet();
    } else if ((data.upd || 0) < (N.updSpolecne || 0)) CLOUD.ulozNastaveni(spolecne());
  } else if (typ === 'nastaveni-chybi') {
    if (!N.updSpolecne) N.updSpolecne = Date.now();
    CLOUD.ulozNastaveni(spolecne());
  } else if (typ === 'zakaznice') {
    if (aktTab === 'zakaznice' && !$('.modal-bg')) ukazZakaznice((history.state && history.state.zak) || null);
  } else if (typ === 'objednavky') {
    if (aktTab === 'objednavky' && !$('.modal-bg')) kresliObjednavky();
    else if (aktTab === 'pokladna' && !$('.modal-bg')) kresliPokladnu();
  } else if (typ === 'reset') {
    // na jiném zařízení proběhl přechod na ostrý provoz → smazat testovací doklady i tady
    if (data && data.cas > ((await kv.get('reset-test')) || 0)) {
      await kv.set('reset-test', data.cas);
      const sm = await smazTestovaciMistne();
      if (sm.length) { toast(`Smazáno ${sm.length} testovacích dokladů (přechod na ostrý provoz)`, 'varovani'); aktualizujStavEet(); if (aktTab === 'doklady') kresliDoklady(); }
    }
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
    <label>Celé jméno (tiskne se na účtenku nad adresou)<input data-f="jmeno" placeholder="např. Radka Grénarová" value="${esc(f.jmeno)}"></label>
    <label>Sídlo firmy (více řádků)<textarea data-f="adresa" rows="2">${esc(f.adresa)}</textarea></label>
    <div class="dva"><label>IČO<input data-f="ico" inputmode="numeric" value="${esc(f.ico)}"></label>
    <label>Telefon<input data-f="telefon" value="${esc(f.telefon)}"></label></div>
    <label class="prep"><input type="checkbox" data-q="logo" ${f.logoNaUctence !== false ? 'checked' : ''}> Logo RG v hlavičce účtenky (název se rozdělí: „Kadeřnictví“ nahoře, zbytek velkým písmem)</label>
    <label>Číslo účtu<input data-f="ucet" placeholder="např. 123456789/0100" value="${esc(f.ucet)}"></label>
    <p class="info" id="ucet-info">${ucetInfo()}</p>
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
    <p class="info">Klepnutím na čas u úkonu nastavíte délku. U barvení, melíru apod. zapněte dobu působení – během ní se dá vzít krátký úkon.</p>
    <div id="cenik-ed">${N.cenik.map((s, i) => { const cu = casUkonu(s.nazev); return `<div class="cen-r">
      <input data-cn="${i}" value="${esc(s.nazev)}" aria-label="Název"><input data-cc="${i}" inputmode="decimal" value="${s.cena}" aria-label="Cena">
      <button class="tl-mini cas ${cenDetail.has(i) ? 'akt' : ''} ${cu.faze ? 'sfazi' : ''}" data-cas="${i}" aria-label="Délka">${cu.delka}′</button>
      <button class="tl-mini" data-up="${i}">↑</button><button class="tl-mini cervene" data-del="${i}">✕</button></div>
      ${cenDetail.has(i) ? cenDetailHtml(i) : ''}`; }).join('')}</div>
    <button class="tl sede" id="cen-pridat">+ Přidat úkon</button>
  </div></details>

  <details class="karta-n" data-k="sklad" ${otevreneKarty.has('sklad') ? 'open' : ''}><summary><span>Sklad a nákup</span><small>${sklad().filter(p => (p.zasoba || 0) < (p.min || 0)).length ? sklad().filter(p => (p.zasoba || 0) < (p.min || 0)).length + ' pod minimem' : sklad().length + ' položek'}</small></summary><div class="karta-obsah">
    ${kartaSkladu()}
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
    ${e.prostredi !== 'produkce' ? '<div class="radek-tl vlevo"><button class="tl" id="pruvodce">Průvodce přechodem na ostrý provoz →</button></div>' : ''}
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

  ${N.eet.prostredi !== 'produkce' ? `<details class="karta-n" data-k="testdata" ${otevreneKarty.has('testdata') ? 'open' : ''}><summary><span>Testovací data</span><small>na zkoušení</small></summary><div class="karta-obsah">
    <p class="info">Naplní pokladnu smyšlenými zákaznicemi a objednávkami na prosinec a leden (jen pracovní dny, 8–18 h, různě vytížené). K objednávkám před dneškem vytvoří i zaplacené doklady (řada T…), takže je uvidíte v Dokladech, Přehledu, uzávěrce i exportu. Do EET se neodesílají a čísla skutečných dokladů nezabírají. Vše se jedním tlačítkem zase odstraní.</p>
    <p class="info" id="test-stav"></p>
    <div class="radek-tl vlevo"><button class="tl" id="test-naplnit">Naplnit testovacími daty</button><button class="tl cervene" id="test-smazat">Odstranit testovací data</button></div>
  </div></details>` : ''}

  <details class="karta-n" data-k="zaloha" ${otevreneKarty.has('zaloha') ? 'open' : ''}><summary><span>Záloha dat</span><small>stáhnout / obnovit</small></summary><div class="karta-obsah">
    <p class="info">Soubor se všemi doklady, zákaznicemi, objednávkami a nastavením. Hodí se i při přihlášení do cloudu.</p>
    <div class="radek-tl vlevo"><button class="tl" id="zaloha-stahnout">Stáhnout zálohu</button>
    <label class="tl sede">Obnovit ze zálohy<input type="file" id="zaloha-obnovit" accept=".json" hidden></label></div>
  </div></details>
  <p class="verze">Pokladna RG · verze ${VERZE}</p>`;
  navazNastaveni();
}

// Detail délky / fází úkonu v ceníku
const cenDetail = new Set();
function pruhFazi(f) {
  return `<div class="pruh-faze"><i style="flex:${f[0]}"></i><i class="ceka" style="flex:${f[1]}"></i><i style="flex:${f[2]}"></i></div>`;
}
function cenDetailHtml(i) {
  const s = N.cenik[i], cu = casUkonu(s.nazev);
  if (!cu.faze) return `<div class="cen-det">
    <label class="ch"><input type="checkbox" data-cpf="${i}"> Má dobu působení (volné ruce)</label>
    <label>Délka (min)<input data-cd="${i}" inputmode="numeric" value="${cu.delka}"></label>${materialHtml(i)}</div>`;
  const f = cu.faze, vejde = N.cenik.filter(c => !casUkonu(c.nazev).faze && casUkonu(c.nazev).delka <= f[1]).map(c => c.nazev.toLowerCase());
  return `<div class="cen-det">
    <label class="ch"><input type="checkbox" data-cpf="${i}" checked> Má dobu působení (volné ruce)</label>
    <div class="tri"><label>Nanesení (min)<input data-cf="${i}:0" inputmode="numeric" value="${f[0]}"></label>
    <label>Působení (min)<input data-cf="${i}:1" inputmode="numeric" value="${f[1]}"></label>
    <label>Dokončení (min)<input data-cf="${i}:2" inputmode="numeric" value="${f[2]}"></label></div>
    <div id="pruh-${i}">${pruhFazi(f)}</div>
    <p class="info" id="pruh-info-${i}">celkem ${delkaText(soucetFazi(f))}${vejde.length ? ' · během působení se vejde: ' + esc(vejde.join(', ')) : ''}</p>${materialHtml(i)}</div>`;
}

function navazNastaveni() {
  const root = $('#v-nastaveni');
  root.oninput = e => {
    const t = e.target;
    if (t.dataset.f) { N.firma[t.dataset.f] = t.value; if (t.dataset.f === 'ucet') $('#ucet-info').innerHTML = ucetInfo(); }
    else if (t.dataset.cn) N.cenik[+t.dataset.cn].nazev = t.value;
    else if (t.dataset.cc) { const c = cislo(t.value); if (c >= 0) N.cenik[+t.dataset.cc].cena = c; }
    else if (t.dataset.cd) { const c = parseInt(t.value, 10); if (c > 0) { N.cenik[+t.dataset.cd].delka = c; const b = $(`[data-cas="${t.dataset.cd}"]`); if (b) b.textContent = c + '′'; } }
    else if (t.dataset.cf) {
      const [i, k] = t.dataset.cf.split(':').map(Number), c = parseInt(t.value, 10);
      if (!(c >= 0)) return;
      const f = [...casUkonu(N.cenik[i].nazev).faze]; f[k] = c; N.cenik[i].faze = f; N.cenik[i].delka = soucetFazi(f);
      $(`#pruh-${i}`).innerHTML = pruhFazi(f);
      $(`#pruh-info-${i}`).textContent = 'celkem ' + delkaText(soucetFazi(f));
      const b = $(`[data-cas="${i}"]`); if (b) b.textContent = soucetFazi(f) + '′';
    }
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
    else if (t.dataset.t === 'autoNakup') { N.tisk.autoNakup = t.checked; if (t.checked) await kv.set('nakup-posledni', ''); }
    else if (t.dataset.t === 'nakupCas') N.tisk.nakupCas = t.value || '10:00';
    else if (t.dataset.cpf) {
      const i = +t.dataset.cpf, s = N.cenik[i], cu = casUkonu(s.nazev);
      if (t.checked) { const v = (VYCHOZI_CASY.find(([re]) => re.test(s.nazev)) || [])[1]; s.faze = v && v.faze ? v.faze : [Math.round(cu.delka / 3), Math.round(cu.delka / 3), cu.delka - 2 * Math.round(cu.delka / 3)]; }
      else { s.faze = null; s.delka = cu.delka; }
      s.delka = casUkonu(s.nazev).delka;
      await ulozNastaveni(); return kresliNastaveni();
    }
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
    if (b.dataset.cas) { const i = +b.dataset.cas; if (cenDetail.has(i)) cenDetail.delete(i); else cenDetail.add(i); return kresliNastaveni(); }
    if (b.dataset.del) { cenDetail.clear(); N.cenik.splice(+b.dataset.del, 1); await ulozNastaveni(); kresliNastaveni(); }
    if (b.dataset.up && +b.dataset.up > 0) { cenDetail.clear(); const i = +b.dataset.up; [N.cenik[i - 1], N.cenik[i]] = [N.cenik[i], N.cenik[i - 1]]; await ulozNastaveni(); kresliNastaveni(); }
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

  $('#zaloha-stahnout').onclick = stahniZalohu;
  if ($('#test-naplnit')) {
    const stav = async () => {
      const z = (await zakaznice.all()).filter(x => x.test).length, o = (await objednavky.all()).filter(x => x.test).length, dk = (await doklady.all()).filter(x => x.test).length;
      $('#test-stav').textContent = z || o || dk ? `Teď je v pokladně ${z} testovacích zákaznic, ${o} objednávek a ${dk} dokladů.` : 'Testovací data teď v pokladně nejsou.';
    };
    stav();
    $('#test-naplnit').onclick = async e => {
      const t = e.currentTarget;
      if (((await zakaznice.all()).some(x => x.test) || (await doklady.all()).some(x => x.test)) && !(await potvrd('Testovací data už v pokladně jsou. Nahradit je novými?'))) return;
      t.disabled = true; t.textContent = 'Plním…';
      await smazTestovaciData();
      const r = await naplnTestovaciData();
      t.disabled = false; t.textContent = 'Naplnit testovacími daty';
      toast(`Přidáno ${r.zak} zákaznic, ${r.obj} objednávek a ${r.dokl} dokladů`, 'ok'); kresliNastaveni();
    };
    $('#test-smazat').onclick = async () => {
      if (!(await potvrd('Odstranit všechny testovací zákaznice a objednávky? Skutečná data zůstanou.'))) return;
      const r = await smazTestovaciData(); toast(`Odstraněno ${r.zak} zákaznic, ${r.obj} objednávek a ${r.dokl} dokladů`, 'ok'); kresliNastaveni();
    };
  }
  const pr = $('#pruvodce'); if (pr) pr.onclick = pruvodceOstry;
  $('#zaloha-obnovit').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (!Array.isArray(data.doklady)) throw new Error('Neplatný soubor zálohy');
      if (!(await potvrd(`Obnovit ${data.doklady.length} dokladů a nastavení ze zálohy? Doklady se stejným číslem se přepíšou.`))) return;
      for (const d of data.doklady) await doklady.put(d);
      for (const z of data.zakaznice || []) await zakaznice.put(z);
      for (const o of data.objednavky || []) await objednavky.put(o);
      for (const [r, n] of Object.entries(data.citace || {})) {
        if (n > ((await kv.get('citac-' + r)) || 0)) await kv.set('citac-' + r, n);
      }
      if (data.nastaveni) { N = data.nastaveni; await ulozNastaveni(); }
      toast('Záloha obnovena', 'ok'); kresliNastaveni(); aktualizujStavEet();
    } catch (err) { toast('Obnova selhala: ' + err.message, 'chyba'); }
  };
}

// ================= ZÁKAZNICE (kartotéka) =================
const inicialy = j => String(j || '?').trim().split(/\s+/).slice(0, 2).map(x => x[0] || '').join('').toUpperCase() || '?';
const datumText = iso => { const d = new Date(iso); return `${d.getDate()}. ${d.getMonth() + 1}. ${d.getFullYear()}`; };
const bezDiak = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const telOdkaz = t => 'tel:' + String(t || '').replace(/[^\d+]/g, '');

function ucetInfo() {
  const u = (N.firma.ucet || '').trim();
  if (!u) return 'Po vyplnění čísla účtu se při platbě „QR / převod“ vytvoří QR Platba s přesnou částkou.';
  const iban = QR.ibanZUctu(u);
  return iban ? `✓ QR Platba s přesnou částkou je zapnutá (IBAN ${iban.replace(/(.{4})/g, '$1 ').trim()}).`
    : '<span class="varovani">Číslo účtu nejde převést na QR Platbu – zadejte ho ve tvaru 123456789/0100 nebo 19-123456789/0800.</span>';
}

let zakHledani = '';
async function ukazZakaznice(id) {
  const v = $('#v-zakaznice');
  if (id) return detailZakaznice(id);
  const vse = (await zakaznice.all()).sort((a, b) => a.jmeno.localeCompare(b.jmeno, 'cs'));
  const vsechnyDoklady = await doklady.all();
  const posledni = {};
  for (const d of vsechnyDoklady) if (d.zakaznice && !d.storno) {
    const k = d.zakaznice.id; if (!posledni[k] || d.cas > posledni[k]) posledni[k] = d.cas;
  }
  const q = bezDiak(zakHledani);
  const seznam = vse.filter(z => !q || bezDiak(z.jmeno + ' ' + (z.telefon || '')).includes(q));
  v.innerHTML = `
    <div class="lista"><input type="search" id="zak-hledat" placeholder="Hledat jméno nebo telefon" value="${esc(zakHledani)}"><button class="tl" id="zak-nova">+ Nová</button></div>
    <div id="zak-seznam">${seznam.map(z => `<button class="zak-r" data-zak="${z.id}">
      <span class="av">${esc(inicialy(z.jmeno))}</span>
      <span class="zak-t"><b>${esc(z.jmeno)}</b><small>${esc(z.telefon || 'bez telefonu')}${posledni[z.id] ? ' · naposledy ' + datumText(posledni[z.id]) : ''}</small></span>
      ${z.receptury && z.receptury.length ? '<span class="stav seda">receptura</span>' : ''}</button>`).join('')
      || `<p class="prazdne">${vse.length ? 'Nic nenalezeno.' : 'Zatím žádné zákaznice. Přidejte první tlačítkem + Nová.'}</p>`}</div>`;
  const h = $('#zak-hledat');
  h.oninput = () => { zakHledani = h.value; const poz = h.selectionStart; ukazZakaznice(null).then(() => { const n = $('#zak-hledat'); n.focus(); n.setSelectionRange(poz, poz); }); };
  $('#zak-nova').onclick = async () => { const z = await upravZakaznici(); if (z) otevriZakaznici(z.id); };
  $('#zak-seznam').onclick = e => { const b = e.target.closest('[data-zak]'); if (b) otevriZakaznici(b.dataset.zak); };
}
function otevriZakaznici(id) {
  if (aktTab !== 'zakaznice') { prepni('zakaznice'); }
  zapisHistorii({ tab: 'zakaznice', zak: id });
  detailZakaznice(id);
}

async function detailZakaznice(id) {
  const v = $('#v-zakaznice');
  const z = await zakaznice.get(id);
  if (!z || z.smazano) return ukazZakaznice(null);
  const navstevy = (await doklady.all()).filter(d => d.zakaznice && d.zakaznice.id === id).sort((a, b) => b.cas.localeCompare(a.cas));
  const stornovane = new Set(navstevy.filter(d => d.storno).map(d => d.storno));
  const platne = navstevy.filter(d => !d.storno && !stornovane.has(d.id));
  const rec = (z.receptury || []).slice().sort((a, b) => b.datum.localeCompare(a.datum));
  const r = rec[0];
  const budouci = (await objednavky.all()).filter(o => o.zakaznice && o.zakaznice.id === id && o.stav !== 'hotovo' && o.datum >= dnes()).sort((a, b) => (a.datum + a.cas).localeCompare(b.datum + b.cas));
  const od = z.od || z.vytvoreno;
  v.innerHTML = `
    <button class="zpet-tl" id="zak-zpet">← Zákaznice</button>
    <section class="zak-hlava">
      <span class="av velky">${esc(inicialy(z.jmeno))}</span>
      <div><h2>${esc(z.jmeno)}</h2><small>${esc(z.telefon || 'bez telefonu')}${od ? ' · zákaznicí od ' + new Date(od).getFullYear() : ''}</small></div>
      <button class="tl-mini" id="zak-upravit" title="Upravit">✎</button>
    </section>
    <div class="zak-akce">
      ${z.telefon ? `<a class="tl sede" href="${telOdkaz(z.telefon)}">Zavolat</a>` : ''}
      <button class="tl sede" id="zak-objednat">Objednat</button>
      <button class="tl" id="zak-markovat">Namarkovat</button>
    </div>
    ${z.poznamka ? `<section><h3>Poznámka</h3><p class="pozn">${esc(z.poznamka)}</p></section>` : ''}
    ${budouci.length ? `<section><h3>Objednávky</h3>${budouci.map(o => `<div class="nav-r"><b>${datumText(o.datum + 'T12:00')} ${esc(o.cas)}</b><span>${esc((o.ukony || []).join(' + ') || 'bez úkonu')}</span></div>`).join('')}</section>` : ''}
    <section class="receptura">
      <div class="sec-hlava"><h3>Receptura barvy</h3>${r ? `<small>naposledy ${datumText(r.datum + 'T12:00')}</small>` : ''}</div>
      ${r ? `<dl class="rec">
        ${r.barva ? `<dt>Barva</dt><dd>${esc(r.barva)}</dd>` : ''}
        ${r.oxidant ? `<dt>Oxidant</dt><dd>${esc(r.oxidant)}</dd>` : ''}
        ${r.doba ? `<dt>Doba působení</dt><dd>${esc(r.doba)}</dd>` : ''}</dl>
        ${r.poznamka ? `<p class="pozn">${esc(r.poznamka)}</p>` : ''}` : '<p class="info">Zatím bez receptury.</p>'}
      <div class="radek-tl vlevo">${r ? '<button class="tl sede" id="rec-upravit">Upravit recepturu</button>' : ''}<button class="tl ${r ? 'sede' : ''}" id="rec-nova">+ Nová receptura</button></div>
      ${rec.length > 1 ? `<details class="starsi"><summary>Starší receptury (${rec.length - 1})</summary>${rec.slice(1).map(x => `<div class="rec-stara"><b>${datumText(x.datum + 'T12:00')}</b> ${esc([x.barva, x.oxidant, x.doba].filter(Boolean).join(' · '))}${x.poznamka ? `<small>${esc(x.poznamka)}</small>` : ''}</div>`).join('')}</details>` : ''}
    </section>
    <section>
      <div class="sec-hlava"><h3>Historie návštěv</h3><small>${platne.length}× · ${cena(platne.reduce((a, d) => a + d.celkem, 0))}</small></div>
      ${platne.map(d => `<button class="nav-r" data-dokl="${d.klic}"><span><b>${esc(d.polozky.map(p => p.nazev).join(' + '))}</b><small>${datumText(d.cas)}</small></span><b>${cena(d.celkem)}</b></button>`).join('') || '<p class="info">Zatím žádná návštěva. Vyberte zákaznici v košíku před zaplacením.</p>'}
    </section>
    <div class="radek-tl vlevo"><button class="tl cervene" id="zak-smazat">Smazat zákaznici</button></div>`;
  $('#zak-zpet').onclick = () => zpet() || ukazZakaznice(null);
  $('#zak-upravit').onclick = async () => { if (await upravZakaznici(z)) detailZakaznice(id); };
  $('#zak-objednat').onclick = async () => { if (await upravObjednavku({ zakaznice: { id: z.id, jmeno: z.jmeno } })) detailZakaznice(id); };
  $('#zak-markovat').onclick = () => { kosikZak = { id: z.id, jmeno: z.jmeno }; kosikObj = null; prepni('pokladna'); kresliKosik(); toast(`Markujete pro: ${z.jmeno}`, 'ok'); };
  $('#rec-nova').onclick = async () => { if (await upravRecepturu(z, null)) detailZakaznice(id); };
  const ru = $('#rec-upravit'); if (ru) ru.onclick = async () => { if (await upravRecepturu(z, r)) detailZakaznice(id); };
  v.querySelectorAll('[data-dokl]').forEach(b => b.onclick = () => detailDokladu(b.dataset.dokl));
  $('#zak-smazat').onclick = async () => {
    if (!(await potvrd(`Smazat zákaznici ${z.jmeno} včetně receptur? Doklady zůstanou.`))) return;
    await zakaznice.smaz(id); toast('Zákaznice smazána', 'ok'); zpet() || ukazZakaznice(null);
  };
}

// Formulář zákaznice (nová i úprava); vrací uloženou zákaznici nebo null
function upravZakaznici(z = null, predvyplnit = '') {
  return new Promise(res => {
    const m = modal(`<h3>${z ? 'Upravit zákaznici' : 'Nová zákaznice'}</h3>
      <label>Jméno a příjmení<input id="z-jmeno" value="${esc(z ? z.jmeno : predvyplnit)}" autocomplete="off"></label>
      <label>Telefon<input id="z-tel" type="tel" inputmode="tel" value="${esc(z && z.telefon)}"></label>
      <label>Poznámka (alergie, přání, typ vlasů…)<textarea id="z-pozn" rows="3">${esc(z && z.poznamka)}</textarea></label>
      <div class="radek-tl"><button class="tl sede" data-n>Zrušit</button><button class="tl" data-ok>Uložit</button></div>`);
    $('#z-jmeno', m.el).focus();
    $('[data-n]', m.el).onclick = () => { m.zavri(); res(null); };
    $('[data-ok]', m.el).onclick = async () => {
      const jmeno = $('#z-jmeno', m.el).value.trim();
      if (!jmeno) return toast('Vyplňte jméno', 'chyba');
      const ulozena = await zakaznice.put({ ...(z || { od: new Date().toISOString(), receptury: [] }), jmeno, telefon: $('#z-tel', m.el).value.trim(), poznamka: $('#z-pozn', m.el).value.trim() });
      m.zavri(); res(ulozena);
    };
  });
}

function upravRecepturu(z, r) {
  return new Promise(res => {
    const m = modal(`<h3>${r ? 'Upravit recepturu' : 'Nová receptura'} – ${esc(z.jmeno)}</h3>
      <label>Datum<input id="r-datum" type="date" value="${esc(r ? r.datum : dnes())}"></label>
      <label>Barva (odstíny a poměr)<input id="r-barva" placeholder="např. 7.1 + 8.0 (1 : 1)" value="${esc(r && r.barva)}"></label>
      <div class="dva-vzdy"><label>Oxidant<input id="r-oxi" placeholder="6 %, 1 : 1,5" value="${esc(r && r.oxidant)}"></label>
      <label>Doba působení<input id="r-doba" placeholder="35 min" value="${esc(r && r.doba)}"></label></div>
      <label>Poznámka<textarea id="r-pozn" rows="3" placeholder="odrosty, konce, citlivá pokožka…">${esc(r && r.poznamka)}</textarea></label>
      <div class="radek-tl">${r ? '<button class="tl cervene" data-smaz>Smazat</button>' : ''}<button class="tl sede" data-n>Zrušit</button><button class="tl" data-ok>Uložit</button></div>`);
    $('[data-n]', m.el).onclick = () => { m.zavri(); res(false); };
    const sm = $('[data-smaz]', m.el);
    if (sm) sm.onclick = async () => {
      if (!(await potvrd('Smazat tuto recepturu?'))) return;
      await zakaznice.put({ ...z, receptury: (z.receptury || []).filter(x => x.id !== r.id) }); m.zavri(); res(true);
    };
    $('[data-ok]', m.el).onclick = async () => {
      const nova = { id: r ? r.id : Date.now().toString(36), datum: $('#r-datum', m.el).value || dnes(), barva: $('#r-barva', m.el).value.trim(),
        oxidant: $('#r-oxi', m.el).value.trim(), doba: $('#r-doba', m.el).value.trim(), poznamka: $('#r-pozn', m.el).value.trim() };
      const seznam = (z.receptury || []).filter(x => !r || x.id !== r.id); seznam.push(nova);
      await zakaznice.put({ ...z, receptury: seznam }); m.zavri(); res(true);
    };
  });
}

// Výběr zákaznice (košík, objednávka); vrací zákaznici nebo null
function vyberZakaznici() {
  return new Promise(async res => {
    const vse = (await zakaznice.all()).sort((a, b) => a.jmeno.localeCompare(b.jmeno, 'cs'));
    const m = modal(`<h3>Vybrat zákaznici</h3>
      <input class="vstup" type="search" id="vz-q" placeholder="Hledat jméno nebo telefon" autocomplete="off">
      <div class="vyber-seznam" id="vz-s"></div>
      <div class="radek-tl"><button class="tl sede" data-n>Zrušit</button><button class="tl" data-nova>+ Nová zákaznice</button></div>`);
    const kresli = () => {
      const q = bezDiak($('#vz-q', m.el).value);
      const s = vse.filter(z => !q || bezDiak(z.jmeno + ' ' + (z.telefon || '')).includes(q)).slice(0, 50);
      $('#vz-s', m.el).innerHTML = s.map(z => `<button class="zak-r" data-id="${z.id}"><span class="av">${esc(inicialy(z.jmeno))}</span><span class="zak-t"><b>${esc(z.jmeno)}</b><small>${esc(z.telefon || '')}</small></span></button>`).join('')
        || `<p class="prazdne">${vse.length ? 'Nenalezeno – přidejte novou.' : 'Kartotéka je zatím prázdná.'}</p>`;
    };
    kresli();
    $('#vz-q', m.el).oninput = kresli;
    $('#vz-s', m.el).onclick = e => { const b = e.target.closest('[data-id]'); if (b) { m.zavri(); res(vse.find(z => z.id === b.dataset.id)); } };
    $('[data-n]', m.el).onclick = () => { m.zavri(); res(null); };
    $('[data-nova]', m.el).onclick = async () => { const q = $('#vz-q', m.el).value.trim(); m.zavri(); res(await upravZakaznici(null, q)); };
  });
}

// ================= OBJEDNÁVKY (kalendář) =================
const DNY = ['Ne', 'Po', 'Út', 'St', 'Čt', 'Pá', 'So'];
const DNY_CELE = ['Neděle', 'Pondělí', 'Úterý', 'Středa', 'Čtvrtek', 'Pátek', 'Sobota'];
const MESICE = ['leden', 'únor', 'březen', 'duben', 'květen', 'červen', 'červenec', 'srpen', 'září', 'říjen', 'listopad', 'prosinec'];
const PRAC_OD = 8 * 60, PRAC_DO = 18 * 60; // pracovní doba pro nabídku volných časů
const naMin = c => { const [h, m] = String(c || '0:0').split(':').map(Number); return h * 60 + (m || 0); };
const naCas = n => `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
const delkaText = n => n >= 60 ? `${Math.floor(n / 60)} h${n % 60 ? ' ' + (n % 60) + ' min' : ''}` : n + ' min';
const cenaUkonu = nazvy => (nazvy || []).reduce((a, n) => { const c = N.cenik.find(x => x.nazev === n); return a + (c ? c.cena : 0); }, 0);

// Délka úkonu a jeho fáze [nanesení, působení, dokončení] – z ceníku, jinak odhad podle názvu
const VYCHOZI_CASY = [[/barv|tón|ton/i, { faze: [20, 35, 35] }], [/mel[ií]r|balay|odbarv/i, { faze: [45, 40, 35] }], [/trval/i, { faze: [40, 30, 50] }],
  [/d[aá]msk/i, { delka: 45 }], [/p[aá]nsk/i, { delka: 30 }], [/d[eě]t/i, { delka: 30 }], [/fouk|myt/i, { delka: 30 }], [/vous|holen/i, { delka: 15 }],
  [/regener|kúr|kur/i, { delka: 30 }], [/účes|uces|společ|svateb/i, { delka: 60 }]];
const soucetFazi = f => f[0] + f[1] + f[2];
function casUkonu(nazev) {
  const c = N.cenik.find(x => x.nazev === nazev) || {};
  if (Array.isArray(c.faze)) return { faze: c.faze, delka: soucetFazi(c.faze) };
  const v = (VYCHOZI_CASY.find(([re]) => re.test(nazev)) || [])[1];
  if (c.delka > 0) return { delka: c.delka };
  if (v && v.faze && c.faze !== null) return { faze: v.faze, delka: soucetFazi(v.faze) };
  if (v) return { delka: v.faze ? soucetFazi(v.faze) : v.delka };
  return { delka: 30 };
}
const prirozenaDelka = ukony => (ukony || []).reduce((a, u) => a + casUkonu(u).delka, 0);

// Rozdělení objednávky na části: práce (kadeřnice pracuje) a čekání (působení – volné ruce)
function segmentyObj(o) {
  const z = naMin(o.cas); let t = z; const segs = [];
  const pridej = (typ, d, nazev) => {
    if (!(d > 0)) return;
    const p = segs[segs.length - 1];
    if (p && p.typ === 'prace' && typ === 'prace') { p.do += d; p.nazvy.push(nazev); }
    else segs.push({ typ, od: t, do: t + d, nazvy: [nazev] });
    t += d;
  };
  for (const u of o.ukony || []) {
    const c = casUkonu(u), m = u.toLowerCase();
    if (c.faze) { pridej('prace', c.faze[0], 'Nanesení – ' + m); pridej('ceka', c.faze[1], 'Působení – ' + m); pridej('prace', c.faze[2], 'Dokončení – ' + m); }
    else pridej('prace', c.delka, u);
  }
  if (!segs.length) segs.push({ typ: 'prace', od: z, do: z + (o.delka || 60), nazvy: ['bez úkonu'] });
  const cil = z + (o.delka || t - z), posl = segs[segs.length - 1];
  if (cil !== posl.do) posl.do = Math.max(posl.od + 5, cil); // ručně zadaná délka – rozdíl jde do poslední části
  return segs;
}
const pracovniMinuty = o => segmentyObj(o).filter(x => x.typ === 'prace').reduce((a, x) => a + x.do - x.od, 0);
const nazevSegmentu = sg => sg.nazvy.join(' + ');

// Překryv práce nové objednávky s prací jiné (čekání se nepočítá – to jsou volné ruce)
function najdiKolizi(nova, vse) {
  const ns = segmentyObj(nova).filter(x => x.typ === 'prace');
  for (const o of vse) {
    if (o.id === nova.id || o.datum !== nova.datum || o.stav === 'zruseno' || o.smazano) continue;
    for (const sg of segmentyObj(o)) if (sg.typ === 'prace') for (const n of ns) if (n.od < sg.do && sg.od < n.do) return { o, sg };
  }
  return null;
}
function navrhniCas(nova, vse) {
  const delka = segmentyObj(nova).reduce((a, x) => Math.max(a, x.do), 0) - naMin(nova.cas);
  for (let t = Math.ceil((naMin(nova.cas) + 1) / 5) * 5; t + delka <= PRAC_DO + 60; t += 5) {
    if (!najdiKolizi({ ...nova, cas: naCas(t) }, vse)) return naCas(t);
  }
  return null;
}
function oknoKolize(kol, navrh) {
  return new Promise(res => {
    const jm = (kol.o.zakaznice && kol.o.zakaznice.jmeno) || kol.o.jmeno || 'jiné zákaznici';
    const m = modal(`<div class="kol-hlava"><span class="kol-ik">${'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 2 21h20z"/><path d="M12 10v5M12 18v.5"/></svg>'}</span>
      <div><h3>Překryv s jinou objednávkou</h3><p>V ${naCas(kol.sg.od)}–${naCas(kol.sg.do)} je na řadě <b>${esc(jm)}</b> (${esc(nazevSegmentu(kol.sg).toLowerCase())}) a máte plné ruce.</p></div></div>
      ${navrh ? `<div class="kol-navrh"><b>Nejbližší volný čas: ${navrh}</b></div>` : ''}
      <div class="kol-tl">${navrh ? `<button class="tl" data-a="posun">Posunout na ${navrh}</button>` : ''}
        <button class="tl sede" data-a="ulozit">Uložit i tak</button><button class="tl-text" data-a="zpet">Zpět k úpravě</button></div>`);
    m.el.querySelectorAll('[data-a]').forEach(b => b.onclick = () => { m.zavri(); res(b.dataset.a); });
  });
}
const denDatum = den => { const [r, m, d] = den.split('-').map(Number); return new Date(r, m - 1, d, 12); };
let objDen = null;

async function kresliObjednavky() {
  if (!objDen) objDen = dnes();
  const v = $('#v-objednavky');
  const d0 = denDatum(objDen);
  const rok = d0.getFullYear(), mes = d0.getMonth();
  const prvni = `${rok}-${String(mes + 1).padStart(2, '0')}-01`;
  const start = denPosun(prvni, -((new Date(rok, mes, 1, 12).getDay() + 6) % 7)); // pondělí před 1.
  const dniVMes = new Date(rok, mes + 1, 0).getDate();
  const bunek = Math.ceil(((new Date(rok, mes, 1, 12).getDay() + 6) % 7 + dniVMes) / 7) * 7;
  const vse = (await objednavky.all()).filter(o => o.stav !== 'zruseno');
  const pocty = {}, minuty = {};
  for (const o of vse) { pocty[o.datum] = (pocty[o.datum] || 0) + 1; minuty[o.datum] = (minuty[o.datum] || 0) + pracovniMinuty(o); }
  const kapacita = PRAC_DO - PRAC_OD;
  const bunky = Array.from({ length: bunek }, (_, i) => {
    const d = denPosun(start, i), x = denDatum(d), mimo = x.getMonth() !== mes;
    const vyt = Math.min(1, (minuty[d] || 0) / kapacita);
    const pruh = vyt > 0 ? `<span class="kal-pruh ${vyt >= 0.85 ? 'plno' : ''}"><i style="width:${Math.max(8, Math.round(vyt * 100))}%"></i></span>` : '<span class="kal-pruh prazdny"></span>';
    return `<button class="kal-den ${mimo ? 'mimo' : ''} ${d === objDen ? 'akt' : ''} ${d === dnes() ? 'dnes' : ''}" data-den="${d}" aria-label="${x.getDate()}. ${x.getMonth() + 1}.${pocty[d] ? ', objednávek ' + pocty[d] : ''}"><span class="kal-c">${x.getDate()}</span>${pruh}</button>`;
  }).join('');

  const dne = vse.filter(o => o.datum === objDen).sort((a, b) => naMin(a.cas) - naMin(b.cas));
  const ted = new Date(), tedMin = ted.getHours() * 60 + ted.getMinutes(), jeDnes = objDen === dnes();
  const volno = (od, doMin) => {
    const zac = jeDnes ? Math.max(od, Math.ceil(tedMin / 15) * 15) : od;
    if (doMin - zac < 30 || (objDen < dnes())) return '';
    return `<div class="osa-r"><span class="osa-cas mal">${naCas(zac)}</span><span class="osa-car"><i class="linka"></i></span>
      <button class="osa-volno" data-volno="${naCas(zac)}">+ volno ${delkaText(doMin - zac)} – přidat objednávku</button></div>`;
  };
  // části objednávek a vnoření do doby působení jiné objednávky
  const info = dne.map(o => { const segs = segmentyObj(o); return { o, segs, z: naMin(o.cas), k: segs[segs.length - 1].do }; });
  for (const x of info) for (const y of info) {
    if (x === y || x.rodic || y.rodic) continue;
    const w = y.segs.find(sg => sg.typ === 'ceka' && x.z >= sg.od && x.k <= sg.do);
    if (w) { x.rodic = y; x.okno = w; }
  }
  const jmeno = o => (o.zakaznice && o.zakaznice.jmeno) || o.jmeno || 'Bez jména';
  const vlozena = x => {
    const o = x.o, hotovo = o.stav === 'hotovo', probiha = jeDnes && tedMin >= x.z && tedMin < x.k && !hotovo;
    return `<div class="vlozena ${hotovo ? 'hotovo' : ''} ${probiha ? 'ted' : ''}" data-obj="${o.id}">
      <div class="vl-t"><small>${esc(o.cas)} · vloženo během působení</small><b>${esc(jmeno(o))}</b><span>${esc((o.ukony || []).join(' + ') || 'bez úkonu')} · ${delkaText(x.k - x.z)}</span></div>
      <div class="vl-p"><span class="ok-cena">${hotovo ? '✓ ' + cena(o.zaplaceno || 0) : cena(cenaUkonu(o.ukony))}</span>
      ${!hotovo && objDen <= dnes() ? `<button class="tl mini" data-markuj="${o.id}">Namarkovat</button>` : ''}</div></div>`;
  };
  const castOsy = (x, sg) => {
    if (sg.typ !== 'ceka') return `<div class="faze prace"><b>${esc(nazevSegmentu(sg))}</b><span>${naCas(sg.od)}–${naCas(sg.do)}</span></div>`;
    const deti = info.filter(y => y.okno === sg).sort((a, b) => a.z - b.z);
    // největší volný kus okna, kam se dá ještě něco vložit
    let kur = sg.od, nejOd = 0, nejDel = 0;
    for (const d of [...deti, { z: sg.do, k: sg.do }]) {
      const od = jeDnes ? Math.max(kur, Math.ceil(tedMin / 5) * 5) : kur;
      if (d.z - od > nejDel) { nejDel = d.z - od; nejOd = od; }
      kur = Math.max(kur, d.k);
    }
    const lzeVlozit = nejDel >= 15 && objDen >= dnes();
    return `<div class="faze ceka"><b>Působení · volné ruce ${delkaText(sg.do - sg.od)}</b><span>${naCas(sg.od)}–${naCas(sg.do)}</span>
      ${deti.map(vlozena).join('')}
      ${lzeVlozit ? `<button class="faze-volno" data-volno="${naCas(nejOd)}" data-max="${nejDel}" data-rodic="${x.o.id}" data-okno="${naCas(sg.od)}–${naCas(sg.do)}">+ volno ${delkaText(nejDel)} během působení – vložit krátký úkon</button>` : ''}</div>`;
  };
  const radky = [];
  let kurzor = PRAC_OD;
  for (const x of info.filter(y => !y.rodic)) {
    const o = x.o, z = x.z, k = x.k;
    radky.push(volno(kurzor, z));
    const hotovo = o.stav === 'hotovo', probiha = jeDnes && tedMin >= z && tedMin < k && !hotovo;
    const markovat = !hotovo && objDen <= dnes();
    const sFazemi = x.segs.some(sg => sg.typ === 'ceka');
    radky.push(`<div class="osa-r">
      <span class="osa-cas">${esc(o.cas)}</span>
      <span class="osa-car"><i class="tecka ${hotovo ? 'hotovo' : probiha ? 'ted' : ''}"></i><i class="linka"></i></span>
      <div class="osa-karta ${probiha ? 'ted' : ''} ${hotovo ? 'hotovo' : ''} ${sFazemi ? 'sfazemi' : ''}" data-obj="${o.id}">
        <div class="ok-r1"><b>${esc(jmeno(o))}</b>
          <span class="ok-cena">${hotovo ? '✓ ' + cena(o.zaplaceno || 0) : cena(cenaUkonu(o.ukony))}</span></div>
        <div class="ok-r2"><small>${esc((o.ukony || []).join(' + ') || 'bez úkonu')} · ${delkaText(k - z)}${probiha ? ' · <em>teď</em>' : ''}</small>
          ${markovat && !sFazemi ? `<button class="tl mini" data-markuj="${o.id}">Namarkovat</button>` : ''}</div>
        ${sFazemi ? `<div class="faze-seznam">${x.segs.map(sg => castOsy(x, sg)).join('')}</div>
          ${markovat ? `<div class="ok-r3"><button class="tl mini" data-markuj="${o.id}">Namarkovat</button></div>` : ''}` : ''}
      </div></div>`);
    kurzor = Math.max(kurzor, k);
  }
  radky.push(volno(kurzor, PRAC_DO));
  const odhad = dne.reduce((a, o) => a + (o.stav === 'hotovo' && o.zaplaceno != null ? o.zaplaceno : cenaUkonu(o.ukony)), 0);
  const pocetText = n => n === 1 ? '1 objednávka' : n > 1 && n < 5 ? `${n} objednávky` : `${n} objednávek`;
  v.innerHTML = `
    <div class="kal-hlava"><b>${MESICE[mes]} ${rok}</b></div>
    <div class="kal-mrizka">${['Po', 'Út', 'St', 'Čt', 'Pá', 'So', 'Ne'].map(d => `<span class="kal-dt">${d}</span>`).join('')}${bunky}</div>
    <div class="kal-legenda"><i></i><span>obsazenost dne</span><i class="plno"></i><span>skoro plno</span></div>
    <div class="den-nadpis"><b>${DNY_CELE[d0.getDay()]} ${d0.getDate()}. ${d0.getMonth() + 1}.${dne.length ? ' · ' + pocetText(dne.length) : ''}</b>${dne.length ? `<small>${cena(odhad)}</small>` : ''}</div>
    ${info.some(x => x.segs.some(sg => sg.typ === 'ceka')) ? '<div class="faze-legenda"><span><i class="lg-prace"></i>práce</span><span><i class="lg-ceka"></i>působení – volné ruce</span><span><i class="lg-vl"></i>vloženo</span></div>' : ''}
    <div class="osa">${radky.join('') || '<p class="prazdne">Žádné objednávky.</p>'}</div>`;
  v.querySelectorAll('[data-den]').forEach(b => b.onclick = () => { objDen = b.dataset.den; kresliObjednavky(); });
  $('.osa', v).onclick = async e => {
    const mk = e.target.closest('[data-markuj]');
    if (mk) return namarkujObjednavku(mk.dataset.markuj);
    const vo = e.target.closest('[data-volno]');
    if (vo) {
      const okno = vo.dataset.max ? { max: +vo.dataset.max, rodic: vo.dataset.rodic, text: vo.dataset.okno } : null;
      if (await upravObjednavku({ datum: objDen, cas: vo.dataset.volno, ...(okno ? { okno } : {}) })) kresliObjednavky();
      return;
    }
    const o = e.target.closest('[data-obj]');
    if (o) { const x = await objednavky.get(o.dataset.obj); if (x && await upravObjednavku(x)) kresliObjednavky(); }
  };
}

// Posun kalendáře o měsíc (na dnešek, je-li to aktuální měsíc, jinak na 1.)
function posunMesic(o) {
  const d0 = denDatum(objDen || dnes()), n = new Date(d0.getFullYear(), d0.getMonth() + o, 1, 12), dn = denDatum(dnes());
  objDen = n.getFullYear() === dn.getFullYear() && n.getMonth() === dn.getMonth() ? dnes()
    : `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-01`;
}
// Tah do stran v Objednávkách: po kalendáři = měsíce, po seznamu dne = dny
function navazTahObjednavky() {
  const v = $('#v-objednavky');
  let x0 = null, y0 = 0, t0 = 0, dx = 0, smer = null, oblast = null, el = null;
  v.addEventListener('touchstart', e => {
    x0 = null;
    if (e.touches.length !== 1 || $('.modal-bg')) return;
    const t = e.touches[0];
    if (t.clientX < 30 || t.clientX > innerWidth - 12) return; // okraj patří tahu „zpět“
    const kal = e.target.closest('.kal-mrizka, .kal-hlava, .kal-legenda');
    oblast = kal ? 'mesic' : 'den';
    el = oblast === 'mesic' ? $('.kal-mrizka', v) : $('.osa', v);
    if (!el) return;
    x0 = t.clientX; y0 = t.clientY; t0 = Date.now(); dx = 0; smer = null;
  }, { passive: true });
  v.addEventListener('touchmove', e => {
    if (x0 == null) return;
    const t = e.touches[0]; dx = t.clientX - x0; const dy = t.clientY - y0;
    if (!smer) { if (Math.abs(dx) < 12 && Math.abs(dy) < 12) return; smer = Math.abs(dx) > Math.abs(dy) * 1.3 ? 'x' : 'y'; }
    if (smer !== 'x') return;
    el.style.transition = 'none';
    el.style.transform = `translateX(${dx * 0.5}px)`;
    el.style.opacity = String(1 - Math.min(0.4, Math.abs(dx) / 500));
  }, { passive: true });
  const konec = () => {
    if (x0 == null) return; x0 = null;
    if (smer !== 'x') return;
    const prejit = Math.abs(dx) > 70 || (Math.abs(dx) > 35 && Date.now() - t0 < 250);
    el.style.transition = 'transform .18s ease-out, opacity .18s'; el.style.transform = ''; el.style.opacity = '';
    if (!prejit) return;
    const krok = dx < 0 ? 1 : -1;
    if (oblast === 'mesic') posunMesic(krok); else objDen = denPosun(objDen, krok);
    kresliObjednavky().then(() => {
      const cil = oblast === 'mesic' ? $('.kal-mrizka', v) : $('.osa', v);
      if (cil) { cil.classList.add(krok > 0 ? 'jede-zprava' : 'jede-zleva'); setTimeout(() => cil.classList.remove('jede-zprava', 'jede-zleva'), 300); }
    });
    if (navigator.vibrate) navigator.vibrate(8);
  };
  v.addEventListener('touchend', konec);
  v.addEventListener('touchcancel', konec);
}

// Formulář objednávky; vrací true po uložení/smazání. o.okno = vložení do doby působení {max, rodic, text}
function upravObjednavku(o = {}) {
  return new Promise(async res => {
    let zak = o.zakaznice || null;
    const okno = o.okno || null;
    const vybrane = new Set(o.ukony || []);
    let delkaRucne = !!o.id;
    const rodic = okno && okno.rodic ? await objednavky.get(okno.rodic) : null;
    const delky = [15, 30, 45, 60, 75, 90, 120, 150, 180, 240];
    const vejde = c => !okno || (!casUkonu(c.nazev).faze && casUkonu(c.nazev).delka <= okno.max);
    const m = modal(`<h3>${o.id ? 'Objednávka' : 'Nová objednávka'}</h3>
      ${okno ? `<div class="okno-info"><b>Během působení</b><br>${esc(rodic ? ((rodic.zakaznice && rodic.zakaznice.jmeno) || '') + ' – ' + (rodic.ukony || []).join(' + ').toLowerCase() : '')} · volno ${esc(okno.text || '')} (${delkaText(okno.max)})</div>` : ''}
      <button class="kosik-zak" id="o-zak"></button>
      <div class="dva-vzdy"><label>Datum<input type="date" id="o-datum" value="${esc(o.datum || dnes())}"></label>
      <label>Čas<input type="time" id="o-cas" step="300" value="${esc(o.cas ? o.cas.padStart(5, '0') : '09:00')}"></label></div>
      <label>${okno ? `Úkony, které se vejdou do ${delkaText(okno.max)}` : 'Úkony'}</label><div class="cipy" id="o-ukony">${N.cenik.map(c => {
        const ok = vejde(c), cu = casUkonu(c.nazev);
        return `<button class="cip ${vybrane.has(c.nazev) ? 'akt' : ''} ${ok ? '' : 'nevejde'}" data-u="${esc(c.nazev)}" ${ok ? '' : 'disabled'}>${esc(c.nazev)}${okno && ok ? ` <small>${cu.delka} min</small>` : ''}</button>`;
      }).join('')}</div>
      <label>Délka<select id="o-delka"></select></label>
      <label>Poznámka<input id="o-pozn" value="${esc(o.poznamka)}"></label>
      <p class="info" id="o-odhad"></p>
      <div class="radek-tl">${o.id ? '<button class="tl cervene" data-smaz>Smazat</button>' : ''}<button class="tl sede" data-n>Zrušit</button>
        ${o.id && o.stav !== 'hotovo' ? '<button class="tl sede" data-mark>Namarkovat</button>' : ''}<button class="tl" data-ok>Uložit</button></div>`, { tridy: 'siroky' });
    const sel = $('#o-delka', m.el);
    const nastavDelku = d => {
      const moznosti = [...new Set([...delky, d])].sort((a, b) => a - b);
      sel.innerHTML = moznosti.map(x => `<option value="${x}" ${x === d ? 'selected' : ''}>${delkaText(x)}</option>`).join('');
    };
    nastavDelku(o.delka || (vybrane.size ? prirozenaDelka([...vybrane]) : okno ? Math.min(30, okno.max) : 60));
    sel.onchange = () => { delkaRucne = true; kresliZak(); };
    const kresliZak = () => {
      $('#o-zak', m.el).innerHTML = zak ? `<span class="av mini">${esc(inicialy(zak.jmeno))}</span><b>${esc(zak.jmeno)}</b><small>změnit</small>`
        : '<span class="av mini prazdny">+</span><span>Vybrat zákaznici</span>';
      const konec = naMin($('#o-cas', m.el).value || '9:00') + +sel.value;
      $('#o-odhad', m.el).textContent = (vybrane.size ? 'Odhad: ' + cena(cenaUkonu([...vybrane])) + ' · ' : '') + 'konec ' + naCas(konec)
        + (okno && rodic ? ` (působení končí ${okno.text.split('–')[1]})` : '');
    };
    kresliZak();
    $('#o-cas', m.el).onchange = kresliZak;
    $('#o-zak', m.el).onclick = async () => { const z = await vyberZakaznici(); if (z) { zak = { id: z.id, jmeno: z.jmeno }; kresliZak(); } };
    $('#o-ukony', m.el).onclick = e => {
      const b = e.target.closest('[data-u]'); if (!b || b.disabled) return;
      const n = b.dataset.u; if (vybrane.has(n)) vybrane.delete(n); else vybrane.add(n);
      b.classList.toggle('akt', vybrane.has(n));
      if (!delkaRucne && vybrane.size) nastavDelku(prirozenaDelka([...vybrane]));
      kresliZak();
    };
    const data = () => {
      const { okno: _o, ...zbytek } = o;
      return { ...zbytek, zakaznice: zak, datum: $('#o-datum', m.el).value || dnes(), cas: naCas(naMin($('#o-cas', m.el).value || '9:00')),
        ukony: [...vybrane], delka: +sel.value, poznamka: $('#o-pozn', m.el).value.trim(), stav: o.stav || 'objednano' };
    };
    // kontrola překryvu před uložením; vrací uložitelná data nebo null
    const zkontroluj = async () => {
      let d = data();
      const vse = await objednavky.all();
      const kol = najdiKolizi(d, vse);
      if (!kol) return d;
      const navrh = navrhniCas(d, vse);
      const volba = await oknoKolize(kol, navrh);
      if (volba === 'posun') { d = { ...d, cas: navrh }; $('#o-cas', m.el).value = navrh.padStart(5, '0'); return d; }
      if (volba === 'ulozit') return d;
      return null;
    };
    $('[data-n]', m.el).onclick = () => { m.zavri(); res(false); };
    $('[data-ok]', m.el).onclick = async () => {
      if (!zak) return toast('Vyberte zákaznici', 'chyba');
      const d = await zkontroluj(); if (!d) return;
      const ulozena = await objednavky.put(d); objDen = ulozena.datum;
      m.zavri(); toast('Objednávka uložena', 'ok'); res(true);
    };
    const sm = $('[data-smaz]', m.el);
    if (sm) sm.onclick = async () => { if (await potvrd('Smazat objednávku?')) { await objednavky.smaz(o.id); m.zavri(); res(true); } };
    const mk = $('[data-mark]', m.el);
    if (mk) mk.onclick = async () => { await objednavky.put(data()); m.zavri(); res(true); namarkujObjednavku(o.id); };
  });
}

// Objednávka → košík (úkony s cenami z ceníku + zákaznice)
async function namarkujObjednavku(id) {
  const o = await objednavky.get(id); if (!o) return;
  kosik = (o.ukony || []).map(n => { const c = N.cenik.find(x => x.nazev === n); return { nazev: n, cena: c ? c.cena : 0, mnozstvi: 1 }; });
  kosikZak = o.zakaznice || null; kosikObj = o.id;
  prepni('pokladna');
  kresliKosik();
  if (kosik.length) otevriKosik(true);
  toast(`Namarkováno: ${(o.zakaznice && o.zakaznice.jmeno) || ''}`, 'ok');
}

// ================= SKLAD A NÁKUP MATERIÁLU =================
// Položka skladu: { id, nazev, jednotka: 'ml'|'g'|'ks', baleni (množství v 1 balení), zasoba, min }
// Barvy se vedou jako položky „Barva 7.1“ apod.; spotřeba barvy se počítá z receptury zákaznice.
const VYCHOZI_SKLAD = [
  { id: 'sampon', nazev: 'Šampon', jednotka: 'ml', baleni: 1000, zasoba: 0, min: 500 },
  { id: 'kondic', nazev: 'Kondicionér', jednotka: 'ml', baleni: 1000, zasoba: 0, min: 500 },
  { id: 'oxi6', nazev: 'Oxidant 6 %', jednotka: 'ml', baleni: 1000, zasoba: 0, min: 300 },
  { id: 'zesvet', nazev: 'Zesvětlovač (melír)', jednotka: 'g', baleni: 500, zasoba: 0, min: 100 },
  { id: 'trvala', nazev: 'Sada na trvalou', jednotka: 'ks', baleni: 1, zasoba: 0, min: 1 },
  { id: 'alobal', nazev: 'Alobal – archy', jednotka: 'ks', baleni: 500, zasoba: 0, min: 100 },
  { id: 'rukavice', nazev: 'Rukavice (páry)', jednotka: 'ks', baleni: 50, zasoba: 0, min: 10 },
  { id: 'kura', nazev: 'Regenerační kúra', jednotka: 'ml', baleni: 500, zasoba: 0, min: 100 },
  { id: 'lak', nazev: 'Lak na vlasy', jednotka: 'ml', baleni: 300, zasoba: 0, min: 100 },
  { id: 'olej', nazev: 'Olej na vousy', jednotka: 'ml', baleni: 50, zasoba: 0, min: 10 },
];
const BARVA_ML = 60;          // obvyklá spotřeba barvy na jedno barvení (ml)
const BARVA_TUBA = 60;        // obsah jedné tuby barvy (ml)
// Výchozí spotřeba na 1 úkon podle názvu ('barva' = podle receptury zákaznice)
const VYCHOZI_MATERIAL = [
  [/barv|tón|ton/i, [['barva', BARVA_ML], ['oxi6', 90], ['sampon', 10], ['kondic', 10], ['rukavice', 1]]],
  [/mel[ií]r|balay|odbarv/i, [['zesvet', 30], ['oxi6', 60], ['alobal', 20], ['sampon', 10], ['kondic', 10], ['rukavice', 1]]],
  [/trval/i, [['trvala', 1], ['sampon', 10], ['kondic', 10], ['rukavice', 1]]],
  [/d[aá]msk/i, [['sampon', 10], ['kondic', 10]]],
  [/p[aá]nsk|d[eě]t/i, [['sampon', 8]]],
  [/fouk|myt/i, [['sampon', 10], ['kondic', 10]]],
  [/regener|kúr|kur/i, [['kura', 30], ['sampon', 10]]],
  [/účes|uces|společ|svateb/i, [['lak', 20]]],
  [/vous|holen/i, [['olej', 2]]],
];
const sklad = () => (N.sklad || []);
const polozkaSkladu = id => sklad().find(x => x.id === id);
function materialUkonu(nazev) {
  const c = N.cenik.find(x => x.nazev === nazev) || {};
  if (Array.isArray(c.material)) return c.material;
  const v = VYCHOZI_MATERIAL.find(([re]) => re.test(nazev));
  return v ? v[1].map(([id, mnozstvi]) => ({ id, mnozstvi })) : [];
}
const jednotkaText = j => ({ ml: 'ml', g: 'g', ks: 'ks' })[j] || j;
const mnozText = (n, j) => `${Math.round(n * 10) / 10} ${jednotkaText(j)}`;
// Odstíny z receptury: „7.1 + 8.0 (1 : 1)“ → ['7.1', '8.0']
const odstinyReceptury = r => [...new Set((String(r && r.barva || '').match(/\b\d{1,2}[.,]\d{1,2}\b/g) || []).map(x => x.replace(',', '.')))];
async function posledniReceptura(idZak) {
  const z = idZak ? await zakaznice.get(idZak) : null;
  return z && z.receptury && z.receptury.length ? [...z.receptury].sort((a, b) => b.datum.localeCompare(a.datum))[0] : null;
}
const polozkaBarvy = odstin => sklad().find(x => new RegExp('(^|\\s)' + odstin.replace('.', '\\.') + '(\\s|$)').test(x.nazev) && /barv/i.test(x.nazev));

// Spotřeba za seznam objednávek: { id → {mnozstvi, proc{úkon: počet}} } + odstíny barev
async function spotrebaObjednavek(seznam) {
  const mat = {}, barvy = {};
  const pridej = (id, mn, ukon) => { const m = mat[id] || (mat[id] = { mnozstvi: 0, proc: {} }); m.mnozstvi += mn; m.proc[ukon] = (m.proc[ukon] || 0) + 1; };
  for (const o of seznam) {
    for (const u of o.ukony || []) {
      for (const { id, mnozstvi } of materialUkonu(u)) {
        if (id !== 'barva') { pridej(id, mnozstvi, u); continue; }
        const r = await posledniReceptura(o.zakaznice && o.zakaznice.id);
        const odst = odstinyReceptury(r);
        const jm = (o.zakaznice && o.zakaznice.jmeno) || 'bez jména';
        if (!odst.length) { const b = barvy['?'] || (barvy['?'] = { ml: 0, kdo: [] }); b.ml += mnozstvi; b.kdo.push(jm); continue; }
        for (const od of odst) { const b = barvy[od] || (barvy[od] = { ml: 0, kdo: [] }); b.ml += mnozstvi / odst.length; if (!b.kdo.includes(jm)) b.kdo.push(jm); }
      }
    }
  }
  return { mat, barvy };
}

// Seznam nákupu na příští pracovní týden (po–pá); počítá i se zbytkem tohoto týdne
async function seznamNakupu(ted = new Date()) {
  const dnesD = dnes();
  const posunDoPo = ((8 - ted.getDay()) % 7) || 7;          // nejbližší příští pondělí
  const po = denPosun(dnesD, posunDoPo), pa = denPosun(po, 4);
  const vse = (await objednavky.all()).filter(o => o.stav !== 'zruseno');
  const tyden = vse.filter(o => o.datum >= po && o.datum <= pa);
  const tedMin = ted.getHours() * 60 + ted.getMinutes();
  const zbytek = vse.filter(o => o.stav !== 'hotovo' && o.datum < po && (o.datum > dnesD || (o.datum === dnesD && naMin(o.cas) >= tedMin)));
  const [S1, S2] = [await spotrebaObjednavek(tyden), await spotrebaObjednavek(zbytek)];
  const koupit = [], dochazi = [], barvy = [];
  for (const p of sklad()) {
    if (/barv/i.test(p.nazev) && odstinyReceptury({ barva: p.nazev }).length) continue; // barvy zvlášť
    const potreba = (S1.mat[p.id] ? S1.mat[p.id].mnozstvi : 0), predtim = (S2.mat[p.id] ? S2.mat[p.id].mnozstvi : 0);
    const zbyde = (p.zasoba || 0) - predtim - potreba;
    const proc = S1.mat[p.id] ? Object.entries(S1.mat[p.id].proc).map(([u, n]) => `${n}× ${u.toLowerCase()}`).join(', ') : '';
    const radek = { p, potreba, zbyde, proc };
    if (zbyde < (p.min || 0)) koupit.push({ ...radek, baleni: Math.max(1, Math.ceil(((p.min || 0) - zbyde) / (p.baleni || 1))) });
    else if (potreba > 0 && zbyde < (p.min || 0) + potreba * 0.5) dochazi.push(radek);
  }
  const vsechnyOdstiny = new Set([...Object.keys(S1.barvy), ...Object.keys(S2.barvy)]);
  for (const od of vsechnyOdstiny) {
    const ml = (S1.barvy[od] ? S1.barvy[od].ml : 0), mlPred = (S2.barvy[od] ? S2.barvy[od].ml : 0);
    if (!ml) continue;
    const pol = od === '?' ? null : polozkaBarvy(od);
    const zasobaMl = pol ? (pol.zasoba || 0) : 0;
    const chybi = ml + mlPred - zasobaMl + (pol ? (pol.min || 0) : 0);
    barvy.push({ odstin: od, ml, pol, kdo: S1.barvy[od].kdo, tub: chybi > 0 ? Math.ceil(chybi / (pol ? pol.baleni || BARVA_TUBA : BARVA_TUBA)) : 0 });
  }
  barvy.sort((a, b) => (a.odstin === '?') - (b.odstin === '?') || a.odstin.localeCompare(b.odstin, 'cs', { numeric: true }));
  return { po, pa, objednavek: tyden.length, koupit, dochazi, barvy };
}

// Odečtení / vrácení materiálu ze skladu po zaplacení (storno vrací)
async function odectiMaterial(d) {
  if (d.test || !sklad().length) return;
  const znam = d.celkem < 0 ? -1 : 1;
  let zmena = false;
  for (const pol of d.polozky || []) {
    for (const { id, mnozstvi } of materialUkonu(pol.nazev)) {
      const kolik = mnozstvi * (pol.mnozstvi || 1) * znam;
      if (id === 'barva') {
        const odst = odstinyReceptury(await posledniReceptura(d.zakaznice && d.zakaznice.id));
        for (const od of odst) { const p = polozkaBarvy(od); if (p) { p.zasoba = Math.max(0, (p.zasoba || 0) - kolik / odst.length); zmena = true; } }
        continue;
      }
      const p = polozkaSkladu(id); if (p) { p.zasoba = Math.max(0, (p.zasoba || 0) - kolik); zmena = true; }
    }
  }
  if (zmena) await ulozNastaveni();
}

const datumKratce = den => { const d = denDatum(den); return `${d.getDate()}. ${d.getMonth() + 1}.`; };
function radkyNakupu(n) {
  const R = [], t = (text, o = {}) => R.push({ typ: 'text', text, ...o }), lr = (l, r, o = {}) => R.push({ typ: 'lr', l, r, ...o });
  t('NÁKUP MATERIÁLU', { align: 'center', bold: true, size: 26 });
  t(`na týden ${datumKratce(n.po)}–${datumKratce(n.pa)}${denDatum(n.pa).getFullYear()}`, { align: 'center' });
  t(`${n.objednavek} objednávek`, { align: 'center', size: 20 });
  R.push({ typ: 'cara' });
  if (n.koupit.length) { t('KOUPIT', { bold: true }); for (const k of n.koupit) lr('[ ] ' + k.p.nazev, `${k.baleni}× ${mnozText(k.p.baleni, k.p.jednotka)}`); R.push({ typ: 'cara' }); }
  const b = n.barvy.filter(x => x.tub > 0);
  if (b.length) {
    t('BARVY PODLE RECEPTUR', { bold: true });
    for (const x of b) { lr('[ ] ' + (x.odstin === '?' ? 'odstín neurčen' : 'Barva ' + x.odstin), `${x.tub} tub`); t('    ' + x.kdo.join(', '), { size: 18 }); }
    R.push({ typ: 'cara' });
  }
  if (n.dochazi.length) { t('DOCHÁZÍ (zatím vystačí)', { bold: true }); for (const k of n.dochazi) lr(k.p.nazev, 'zbyde ' + mnozText(Math.max(0, k.zbyde), k.p.jednotka)); R.push({ typ: 'cara' }); }
  if (!n.koupit.length && !b.length) t('Vše je na skladě.', { align: 'center' });
  t('Vytištěno ' + new Date().toLocaleString('cs-CZ'), { align: 'center', size: 18 });
  R.push({ typ: 'mezera', h: 40 });
  return R;
}
function textNakupu(n) {
  const r = [`Nákup materiálu na týden ${datumKratce(n.po)}–${datumKratce(n.pa)}`];
  if (n.koupit.length) { r.push('', 'KOUPIT:'); n.koupit.forEach(k => r.push(`- ${k.p.nazev}: ${k.baleni}× ${mnozText(k.p.baleni, k.p.jednotka)}`)); }
  const b = n.barvy.filter(x => x.tub > 0);
  if (b.length) { r.push('', 'BARVY:'); b.forEach(x => r.push(`- ${x.odstin === '?' ? 'odstín neurčen' : 'Barva ' + x.odstin}: ${x.tub} tub`)); }
  return r.join('\n');
}

async function oknoNakupu(automaticky = false) {
  const n = await seznamNakupu();
  const b = n.barvy;
  const radek = (cls, klic, nazev, vpravo, pod) => `<label class="nak-r ${cls}"><input type="checkbox" data-nk="${klic}">
    <span class="nak-t"><b>${esc(nazev)}</b>${pod ? `<small>${esc(pod)}</small>` : ''}</span><span class="nak-v">${vpravo}</span></label>`;
  const m = modal(`<h3>Nákup na příští týden</h3>
    <p class="info">${DNY_CELE[1]} ${datumKratce(n.po)} – ${DNY_CELE[5].toLowerCase()} ${datumKratce(n.pa)} · ${n.objednavek} objednávek${automaticky ? ' · připraveno automaticky' : ''}</p>
    ${n.koupit.length ? `<div class="nak-sekce">Koupit</div>${n.koupit.map((k, i) => radek('koupit', 'k' + i, k.p.nazev, `${k.baleni}× ${mnozText(k.p.baleni, k.p.jednotka)}`,
      `na skladě ${mnozText(k.p.zasoba || 0, k.p.jednotka)}${k.proc ? ' · ' + k.proc : ''}`)).join('')}` : ''}
    ${b.length ? `<div class="nak-sekce">Barvy podle receptur</div>${b.map((x, i) => radek(x.tub ? 'koupit' : 'ok', 'b' + i, x.odstin === '?' ? 'Barva – odstín neurčen' : 'Barva ' + x.odstin,
      x.tub ? `${x.tub} ${x.tub === 1 ? 'tuba' : x.tub < 5 ? 'tuby' : 'tub'}` : '✓ máte', `${x.kdo.join(', ')}${x.odstin === '?' ? ' – bez receptury' : x.pol ? '' : ' – není ve skladu'}`)).join('')}` : ''}
    ${n.dochazi.length ? `<div class="nak-sekce">Dochází – zatím vystačí</div>${n.dochazi.map(k => `<div class="nak-r dochazi"><span class="nak-t"><b>${esc(k.p.nazev)}</b><small>${esc(k.proc)}</small></span><span class="nak-v">zbyde ${mnozText(Math.max(0, k.zbyde), k.p.jednotka)}</span></div>`).join('')}` : ''}
    ${!n.koupit.length && !b.some(x => x.tub) ? '<p class="prazdne">Vše potřebné je na skladě ✓</p>' : ''}
    <p class="info">Zaškrtnuté položky se po „Nakoupeno“ přičtou do skladu.</p>
    <div class="radek-tl"><button class="tl sede" data-z>Zavřít</button><button class="tl sede" data-sdil>Sdílet</button><button class="tl sede" data-tisk>Vytisknout</button><button class="tl" data-ok>Nakoupeno</button></div>`, { tridy: 'siroky' });
  $('[data-z]', m.el).onclick = m.zavri;
  $('[data-tisk]', m.el).onclick = () => tiskniRadky(radkyNakupu(n));
  $('[data-sdil]', m.el).onclick = async () => {
    const text = textNakupu(n);
    try { if (navigator.share) await navigator.share({ title: 'Nákup materiálu', text }); else { await navigator.clipboard.writeText(text); toast('Seznam zkopírován', 'ok'); } } catch (e) { /* zrušeno */ }
  };
  $('[data-ok]', m.el).onclick = async () => {
    let n2 = 0;
    m.el.querySelectorAll('[data-nk]:checked').forEach(ch => {
      const k = ch.dataset.nk, i = +k.slice(1);
      if (k[0] === 'k') { const x = n.koupit[i]; x.p.zasoba = (x.p.zasoba || 0) + x.baleni * (x.p.baleni || 1); n2++; }
      else { const x = n.barvy[i]; if (x.pol && x.tub) { x.pol.zasoba = (x.pol.zasoba || 0) + x.tub * (x.pol.baleni || BARVA_TUBA); n2++; } }
    });
    if (n2) { await ulozNastaveni(); toast(`Do skladu přidáno ${n2} položek`, 'ok'); }
    m.zavri(); if (vNastaveni()) kresliNastaveni();
  };
}

// Každý čtvrtek v 10:00 (nebo při dalším otevření do neděle) ukázat a vytisknout seznam nákupu
let nakupBezi = false;
async function autoNakup() {
  if (nakupBezi || N.tisk.autoNakup === false || !sklad().length) return;
  const ted = new Date(), den = ted.getDay(), min = ted.getHours() * 60 + ted.getMinutes();
  const poCtvrtku = (den === 4 && min >= naMin(N.tisk.nakupCas || '10:00')) || den === 5 || den === 6 || den === 0;
  if (!poCtvrtku) return;
  const klic = denPosun(dnes(), ((8 - den) % 7) || 7); // pondělí, pro které je seznam
  if ((await kv.get('nakup-posledni')) === klic) return;
  if ($('.modal-bg')) return; // nerušit rozdělanou práci, zkusí se za minutu
  nakupBezi = true;
  try {
    await kv.set('nakup-posledni', klic);
    const n = await seznamNakupu();
    const vytisteno = await tiskniPotichu(radkyNakupu(n)).catch(() => false);
    await oknoNakupu(true);
    if (vytisteno) toast('Seznam nákupu vytištěn', 'ok');
  } finally { nakupBezi = false; }
}

// Karta Sklad v nastavení
function kartaSkladu() {
  const S = sklad();
  return `<p class="info">Zásoba se po zaplacení sama odečítá podle spotřeby úkonů (nastavíte v Úkonech a cenách). Barvy veďte jako „Barva 7.1“ – spotřeba se počítá z receptur zákaznic. Klepnutím na materiál ho upravíte.</p>
    <div id="sklad-ed">${S.map((p, i) => {
      const z = p.zasoba || 0, mn = p.min || 0, malo = z < mn;
      const pct = Math.min(100, Math.round(z / Math.max(mn * 2, p.baleni || 1, 1) * 100));
      return `<div class="sk-r ${malo ? 'malo' : ''}">
        <button class="sk-info" data-sedit="${i}">
          <b>${esc(p.nazev)}</b>
          <small>na skladě <em>${mnozText(z, p.jednotka)}</em> · min. ${mnozText(mn, p.jednotka)} · balení ${mnozText(p.baleni || 1, p.jednotka)}</small>
          <span class="sk-pruh"><i style="width:${pct}%"></i>${mn ? `<u style="left:${Math.min(100, Math.round(mn / Math.max(mn * 2, p.baleni || 1, 1) * 100))}%"></u>` : ''}</span>
        </button>
        <button class="sk-plus" data-splus="${i}" aria-label="Přidat 1 balení">+1</button></div>`;
    }).join('') || '<p class="prazdne">Sklad je prázdný.</p>'}</div>
    <div class="radek-tl vlevo"><button class="tl sede" id="sk-pridat">+ Přidat materiál</button>${S.length ? '' : '<button class="tl sede" id="sk-vychozi">Načíst základní seznam</button>'}</div>
    <label class="ch"><input type="checkbox" data-t="autoNakup" ${N.tisk.autoNakup !== false ? 'checked' : ''}> Každý čtvrtek připravit a vytisknout seznam nákupu na příští týden</label>
    <label>Čas<input type="time" data-t="nakupCas" value="${esc(N.tisk.nakupCas || '10:00')}"></label>
    <div class="radek-tl vlevo"><button class="tl" id="sk-nakup">Nákup na příští týden</button></div>`;
}
// Úprava jedné položky skladu (i = index, nebo null pro novou)
function upravMaterial(i) {
  const nova = i == null, p = nova ? { id: noveIdTest(), nazev: '', jednotka: 'ks', baleni: 1, zasoba: 0, min: 0 } : { ...sklad()[i] };
  const m = modal(`<h3>${nova ? 'Nový materiál' : 'Upravit materiál'}</h3>
    <label>Název<input id="m-naz" value="${esc(p.nazev)}" placeholder="např. Barva 7.1 nebo Šampon"></label>
    <div class="dva-vzdy"><label>Jednotka<select id="m-j">${['ml', 'g', 'ks'].map(j => `<option ${p.jednotka === j ? 'selected' : ''}>${j}</option>`).join('')}</select></label>
    <label>Velikost balení<input id="m-b" inputmode="decimal" value="${p.baleni}"></label></div>
    <div class="dva-vzdy"><label>Na skladě<input id="m-z" inputmode="decimal" value="${Math.round((p.zasoba || 0) * 10) / 10}"></label>
    <label>Minimální zásoba<input id="m-min" inputmode="decimal" value="${p.min || 0}"></label></div>
    <p class="info">Množství zadávejte v jednotkách (ml, g nebo kusy). Pod minimum se materiál objeví v nákupu.</p>
    <div class="radek-tl">${nova ? '' : '<button class="tl cervene" data-smaz>Smazat</button>'}<button class="tl sede" data-n>Zrušit</button><button class="tl" data-ok>Uložit</button></div>`);
  $('[data-n]', m.el).onclick = m.zavri;
  const sm = $('[data-smaz]', m.el);
  if (sm) sm.onclick = async () => { if (await potvrd(`Smazat ze skladu „${p.nazev}“?`)) { N.sklad.splice(i, 1); await ulozNastaveni(); m.zavri(); kresliNastaveni(); } };
  $('[data-ok]', m.el).onclick = async () => {
    const naz = $('#m-naz', m.el).value.trim(); if (!naz) return toast('Vyplňte název', 'chyba');
    const x = { ...p, nazev: naz, jednotka: $('#m-j', m.el).value, baleni: cislo($('#m-b', m.el).value) || 1,
      zasoba: Math.max(0, cislo($('#m-z', m.el).value) || 0), min: Math.max(0, cislo($('#m-min', m.el).value) || 0) };
    N.sklad = N.sklad || [];
    if (nova) N.sklad.push(x); else N.sklad[i] = x;
    await ulozNastaveni(); m.zavri(); kresliNastaveni();
  };
}
function navazSklad(root) {
  root.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.sedit) return upravMaterial(+b.dataset.sedit);
    if (b.dataset.splus) { const p = N.sklad[+b.dataset.splus]; p.zasoba = (p.zasoba || 0) + (p.baleni || 1); await ulozNastaveni(); toast(`${p.nazev}: +1 balení`, 'ok'); return kresliNastaveni(); }
    if (b.id === 'sk-pridat') return upravMaterial(null);
    if (b.id === 'sk-vychozi') { N.sklad = VYCHOZI_SKLAD.map(x => ({ ...x })); await ulozNastaveni(); return kresliNastaveni(); }
    if (b.id === 'sk-nakup') return oknoNakupu();
  });
}

// Materiál na 1 úkon – v detailu úkonu v ceníku
function materialHtml(i) {
  const mat = materialUkonu(N.cenik[i].nazev);
  const moznosti = [{ id: 'barva', nazev: 'Barva podle receptury' }, ...sklad()];
  return `<div class="mat"><b>Materiál na 1 úkon</b>
    ${mat.map((x, k) => `<div class="mat-r"><select data-mi="${i}:${k}">${moznosti.map(p => `<option value="${esc(p.id)}" ${p.id === x.id ? 'selected' : ''}>${esc(p.nazev)}</option>`).join('')}</select>
      <input data-mq="${i}:${k}" inputmode="decimal" value="${x.mnozstvi}" aria-label="Množství"><span>${x.id === 'barva' ? 'ml' : esc(jednotkaText((polozkaSkladu(x.id) || {}).jednotka || ''))}</span>
      <button class="tl-mini cervene" data-mx="${i}:${k}" aria-label="Odebrat">✕</button></div>`).join('') || '<p class="info">Bez materiálu.</p>'}
    <button class="tl-text" data-mplus="${i}">+ přidat materiál</button></div>`;
}
function navazMaterial(root) {
  const mat = i => { const c = N.cenik[i]; if (!Array.isArray(c.material)) c.material = materialUkonu(c.nazev).map(x => ({ ...x })); return c.material; };
  root.addEventListener('change', async e => {
    const t = e.target, d = t.dataset;
    if (d.mi) { const [i, k] = d.mi.split(':').map(Number); mat(i)[k].id = t.value; await ulozNastaveni(); return kresliNastaveni(); }
    if (d.mq) { const [i, k] = d.mq.split(':').map(Number); const c = cislo(t.value); if (c >= 0) { mat(i)[k].mnozstvi = c; await ulozNastaveni(); } }
  });
  root.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.mx) { const [i, k] = b.dataset.mx.split(':').map(Number); mat(i).splice(k, 1); await ulozNastaveni(); return kresliNastaveni(); }
    if (b.dataset.mplus) { const i = +b.dataset.mplus; mat(i).push({ id: (sklad()[0] || { id: 'barva' }).id, mnozstvi: 1 }); await ulozNastaveni(); return kresliNastaveni(); }
  });
}

// ================= TESTOVACÍ DATA =================
async function smazTestovaciData() {
  let zak = 0, obj = 0;
  if ((N.sklad || []).some(x => x.test)) { N.sklad = N.sklad.filter(x => !x.test); await ulozNastaveni(); }
  const tDokl = (await doklady.all()).filter(d => d.test);
  if (tDokl.length) {
    await smazDoklady(tDokl.map(d => d.klic));
    try { await CLOUD.smazDoklady(tDokl.map(d => d.klic)); } catch (e) { /* offline – smaže se příště */ }
  }
  for (const z of (await zakaznice.all()).filter(x => x.test)) { await zakaznice.smaz(z.id); zak++; }
  for (const o of (await objednavky.all()).filter(x => x.test)) { await objednavky.smaz(o.id); obj++; }
  return { zak, obj, dokl: tDokl.length };
}
async function naplnTestovaciData() {
  let sem = 20261209; // stále stejná „náhoda“
  const nah = () => ((sem = (sem * 1103515245 + 12345) % 2147483648) / 2147483648);
  const vyber = a => a[Math.floor(nah() * a.length)];
  const ZENY = ['Jana Nováková', 'Marie Kučerová', 'Eva Dvořáková', 'Lenka Procházková', 'Petra Černá', 'Kateřina Veselá', 'Hana Horáková', 'Lucie Němcová',
    'Veronika Pokorná', 'Tereza Marková', 'Martina Benešová', 'Zuzana Fialová', 'Michaela Kopecká', 'Alena Šimková', 'Ivana Kolářová', 'Monika Urbanová', 'Simona Krejčí', 'Barbora Malá'];
  const MUZI = ['Petr Svoboda', 'Jan Dvořák', 'Tomáš Novotný', 'Martin Král', 'Jiří Růžička', 'František Dohnalík'];
  const DETI = ['Adélka Nováková', 'Kubík Svoboda'];
  const POZN = ['Citlivá pokožka – ochranný krém.', 'Nechce krátké vlasy, jen zastřihnout konce.', 'Alergie na PPD – jen barvy bez PPD.', 'Ráda si povídá, kafe bez cukru.',
    'Jemné vlasy, objem foukáním.', 'Chodí pravidelně každých 6 týdnů.', '', '', ''];
  const BARVY = [['7.1 + 8.0 (1 : 1)', '6 %, 1 : 1,5', '35 min'], ['6.0', '9 %, 1 : 1', '30 min'], ['9.12 + 10.1', '6 %, 1 : 2', '40 min'], ['5.4 + 6.4', '6 %, 1 : 1', '35 min'], ['8.3 + 9.0', '3 %, 1 : 2', '25 min']];
  const telefon = () => '7' + String(Math.floor(nah() * 1e8)).padStart(8, '0').replace(/(\d{2})(\d{3})(\d{3})/, '$1 $2 $3');
  const uk = n => N.cenik.find(c => c.nazev === n) ? n : null;
  const zakaznicky = [];
  for (const [jm, typ] of [...ZENY.map(j => [j, 'z']), ...MUZI.map(j => [j, 'm']), ...DETI.map(j => [j, 'd'])]) {
    const rec = [];
    if (typ === 'z' && nah() < 0.55) {
      const b = vyber(BARVY);
      rec.push({ id: noveIdTest(), datum: `2026-${String(8 + Math.floor(nah() * 4)).padStart(2, '0')}-${String(1 + Math.floor(nah() * 27)).padStart(2, '0')}`, barva: b[0], oxidant: b[1], doba: b[2], poznamka: nah() < 0.5 ? 'Odrosty cca 3 cm, konce přetáhnout posledních 10 min.' : '' });
    }
    const z = await zakaznice.put({ jmeno: jm, telefon: telefon(), poznamka: typ === 'z' ? vyber(POZN) : '', od: new Date(2020 + Math.floor(nah() * 6), Math.floor(nah() * 12), 1).toISOString(), receptury: rec, test: true });
    zakaznicky.push({ ...z, typ });
  }
  // úkony podle typu zákaznice: [úkony, délka v min]
  const NABIDKA = {
    z: [[['Dámský střih'], 45], [['Barvení', 'Dámský střih'], 150], [['Melír'], 120], [['Melír', 'Dámský střih'], 180], [['Mytí + foukaná'], 30], [['Trvalá'], 120], [['Společenský účes'], 60], [['Regenerace vlasů', 'Dámský střih'], 75], [['Barvení'], 90]],
    m: [[['Pánský střih'], 30], [['Pánský střih', 'Úprava vousů'], 45], [['Úprava vousů'], 15]],
    d: [[['Dětský střih'], 30]],
  };
  const dnesek = dnes();
  let obj = 0;
  for (let d = '2026-12-01'; d <= '2027-01-31'; d = denPosun(d, 1)) {
    const dt = denDatum(d), den = dt.getDay();
    if (den === 0 || den === 6) continue;                  // víkend se nepracuje
    if (d >= '2026-12-24' && d <= '2026-12-26') continue;   // Vánoce zavřeno
    if (d === '2027-01-01') continue;
    const cil = vyber([0.25, 0.4, 0.55, 0.7, 0.85, 0.95, 1, 0.5, 0.3]) * (PRAC_DO - PRAC_OD); // vytíženost dne
    let cas = PRAC_OD + (nah() < 0.5 ? 0 : 30), obsazeno = 0, pokusu = 0;
    while (cas < PRAC_DO - 15 && obsazeno < cil && pokusu++ < 60) {
      const z = vyber(zakaznicky);
      let [ukony, delka] = vyber(NABIDKA[z.typ]);
      ukony = ukony.map(uk).filter(Boolean); if (!ukony.length) continue;
      delka = prirozenaDelka(ukony);
      if (cas + delka > PRAC_DO) break;
      const hotovo = d < dnesek;
      const nova = { datum: d, cas: naCas(cas), delka, ukony, zakaznice: { id: z.id, jmeno: z.jmeno }, poznamka: '',
        stav: hotovo ? 'hotovo' : 'objednano', ...(hotovo ? { zaplaceno: cenaUkonu(ukony) } : {}), test: true };
      await objednavky.put(nova);
      obj++; obsazeno += pracovniMinuty(nova);
      // občas krátký úkon během působení (pánský / dětský střih, vousy)
      const okno = segmentyObj(nova).find(sg => sg.typ === 'ceka' && sg.do - sg.od >= 25);
      if (okno && nah() < 0.55) {
        const kratke = zakaznicky.filter(x => x.typ !== 'z'), k = vyber(kratke);
        const moz = NABIDKA[k.typ].map(([u]) => u.map(uk).filter(Boolean)).filter(u => u.length && prirozenaDelka(u) <= okno.do - okno.od - 5);
        if (moz.length) {
          const u2 = vyber(moz);
          await objednavky.put({ datum: d, cas: naCas(okno.od + 5), delka: prirozenaDelka(u2), ukony: u2, zakaznice: { id: k.id, jmeno: k.jmeno }, poznamka: '',
            stav: hotovo ? 'hotovo' : 'objednano', ...(hotovo ? { zaplaceno: cenaUkonu(u2) } : {}), test: true });
          obj++; obsazeno += prirozenaDelka(u2);
        }
      }
      cas += delka + (nah() < 0.35 ? vyber([15, 30, 60]) : 0); // občas mezera
    }
  }
  // Doklady k zaplaceným (minulým) objednávkám – vlastní řada T…, do EET se neodesílají
  const minule = (await objednavky.all()).filter(o => o.test && o.stav === 'hotovo').sort((a, b) => a.datum.localeCompare(b.datum) || naMin(a.cas) - naMin(b.cas));
  let n = 0, dokl = 0;
  for (const o of minule) {
    const polozky = o.ukony.map(nz => { const c = N.cenik.find(x => x.nazev === nz); return { nazev: nz, cena: c ? c.cena : 0, mnozstvi: 1 }; });
    const celkem = polozky.reduce((a, p) => a + p.cena, 0);
    const [r, m, dd] = o.datum.split('-').map(Number);
    const konec = naMin(o.cas) + (o.delka || 60);
    const ted = new Date(r, m - 1, dd, Math.floor(konec / 60), konec % 60, Math.floor(nah() * 60));
    const pl = nah(), platba = pl < 0.6 ? 'hotove' : pl < 0.85 ? 'karta' : 'qr';
    const id = `T${r}-${String(++n).padStart(6, '0')}`;
    const d = await doklady.put({ id, cas: ted.toISOString(), datTrzby: EET.eetCas(ted), polozky, celkem, platba,
      prijato: platba === 'hotove' ? Math.ceil(celkem / 100) * 100 + (nah() < 0.3 ? 100 : 0) : null, storno: null,
      zakaznice: o.zakaznice, eetStav: 'test', test: true,
      eet: { prostredi: N.eet.prostredi, idJednotky: N.eet.idJednotky, idPokl: N.eet.idPokl, pok: null, pokusy: 0, zprava: 'Testovací doklad – neodesílá se do EET' } });
    await objednavky.put({ ...o, dokladKlic: d.klic, zaplaceno: celkem });
    dokl++;
  }
  // ukázkový sklad: zásoby a barvy podle receptur
  N.sklad = VYCHOZI_SKLAD.map(x => ({ ...x, zasoba: Math.round(x.baleni * vyber([0.1, 0.3, 0.6, 1, 1.5, 2])) }));
  const odstiny = new Set();
  for (const z of zakaznicky) for (const r of z.receptury || []) odstinyReceptury(r).forEach(o => odstiny.add(o));
  for (const o of [...odstiny].sort()) N.sklad.push({ id: 'barva-' + o, nazev: 'Barva ' + o, jednotka: 'ml', baleni: BARVA_TUBA, zasoba: BARVA_TUBA * vyber([0, 0, 1, 2]), min: 0, test: true });
  await ulozNastaveni();
  // ať noční automatická uzávěrka netiskne zpětně testovací dny
  const vcera = denPosun(dnes(), -1);
  if (((await kv.get('uzaverka-posledni')) || '') < vcera) await kv.set('uzaverka-posledni', vcera);
  return { zak: zakaznicky.length, obj, dokl };
}
const noveIdTest = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

// ================= ZÁLOHA =================
async function stahniZalohu() {
  const data = { verze: 2, datum: new Date().toISOString(), nastaveni: N, doklady: await doklady.all(),
    zakaznice: await zakaznice.all(), objednavky: await objednavky.all(), citace: {} };
  const rok = new Date().getFullYear();
  for (const r of [rok - 1, rok, rok + 1]) data.citace[r] = (await kv.get('citac-' + r)) || 0;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
  a.download = `pokladna-zaloha-${dnes()}.json`; a.click();
  return data.doklady.length;
}

// ================= PRŮVODCE PŘECHODEM NA OSTRÝ PROVOZ =================
const jeTestovaci = d => !d.eet || d.eet.prostredi !== 'produkce';
// Smaže testovací doklady v zařízení a vynuluje číslování (jen roky bez ostrých dokladů)
async function smazTestovaciMistne() {
  const vse = await doklady.all();
  const test = vse.filter(jeTestovaci);
  await smazDoklady(test.map(d => d.klic));
  const zbyle = vse.filter(d => !jeTestovaci(d));
  const roky = new Set(test.filter(d => /^\d{4}-/.test(d.id)).map(d => d.id.slice(0, 4)));
  for (const r of roky) {
    const max = Math.max(0, ...zbyle.filter(d => d.id.startsWith(r + '-') && d.eet.idPokl === N.eet.idPokl).map(d => parseInt(d.id.slice(5), 10) || 0));
    await kv.set('citac-' + r, max);
  }
  return test;
}
async function pruvodceOstry() {
  let zalohovano = false;
  const m = modal('<div id="pr-obsah"></div>', { tridy: 'siroky pruvodce' });
  const kresli = async () => {
    const vse = await doklady.all();
    const test = vse.filter(jeTestovaci);
    const cert = await EET.nactiCertifikat();
    const ci = cert && cert.info;
    const testDat = (await zakaznice.all()).filter(x => x.test).length + (await objednavky.all()).filter(x => x.test).length;
    const k1 = zalohovano || !test.length, k2 = !test.length && !testDat, k3 = !!ci && !!String(N.eet.idJednotky || '').trim(), k4 = N.eet.prostredi === 'produkce';
    const rok = new Date().getFullYear();
    const krok = (n, hotovo, nadpis, obsah) => `<div class="krok ${hotovo ? 'hotovo' : ''}"><span class="krok-c">${hotovo ? '✓' : n}</span><div><b>${nadpis}</b>${obsah}</div></div>`;
    $('#pr-obsah', m.el).innerHTML = `<h3>Přechod na ostrý provoz</h3>
      ${krok(1, k1, 'Záloha testovacích dat', zalohovano ? '<small>Záloha stažena.</small>'
        : `<small>${test.length} testovacích dokladů. Stáhněte si je pro jistotu do souboru.</small><div class="radek-tl vlevo"><button class="tl sede" id="pr-zaloha">Stáhnout zálohu</button></div>`)}
      ${krok(2, k2, 'Smazat testovací doklady', k2 ? `<small>Hotovo – číslování začne od ${rok}-000001.</small>`
        : `<small>Smaže ${test.length} dokladů z testovacího prostředí ve všech zařízeních a vynuluje číslování. Odstraní i zákaznice a objednávky vytvořené tlačítkem „Naplnit testovacími daty“. Skutečné zákaznice, objednávky a nastavení zůstanou.</small><div class="radek-tl vlevo"><button class="tl cervene" id="pr-smazat" ${k1 ? '' : 'disabled'}>Smazat testovací data</button></div>`)}
      ${krok(3, k3, 'Ostrý certifikát a provozovna', `<small>Certifikát a číslo provozovny vygenerujete v DIS+ (MOJE daně → EET). Testovací certifikát z Playgroundu v ostrém provozu nefunguje.</small>
        ${ci ? `<small class="cert-ok">Nahraný certifikát: <b>${esc(ci.eic || '?')}</b> · vydal ${esc(ci.issuer)} · platný do ${new Date(ci.platnyDo).toLocaleDateString('cs-CZ')}</small>` : ''}
        <label>Číslo evidenční jednotky z DIS+<input id="pr-jedn" inputmode="numeric" value="${esc(N.eet.idJednotky)}"></label>
        <div class="dva"><label>Ostrý certifikát (.p12)<input type="file" id="pr-cert" accept=".p12,.pfx,application/x-pkcs12"></label>
        <label>Heslo k certifikátu<input type="password" id="pr-heslo" autocomplete="off"></label></div>
        <div class="radek-tl vlevo"><button class="tl sede" id="pr-nahrat">${ci ? 'Nahrát jiný certifikát' : 'Nahrát certifikát'}</button></div>`)}
      ${krok(4, k4, 'Přepnout na ostrý provoz', k4 ? '<small>Tržby se evidují u finanční správy.</small>'
        : `<small>Nejdřív se odešle zkušební zpráva do ostrého EET v ověřovacím režimu (nic se neeviduje). Když projde, pokladna se přepne.</small>
        <div class="radek-tl vlevo"><button class="tl" id="pr-prepnout" ${k2 && k3 ? '' : 'disabled'}>Otestovat a přepnout</button></div>`)}
      <div class="radek-tl"><button class="tl sede" data-z>Zavřít</button></div>`;
    $('[data-z]', m.el).onclick = () => { m.zavri(); if (vNastaveni()) kresliNastaveni(); };
    const z = $('#pr-zaloha', m.el); if (z) z.onclick = async () => { await stahniZalohu(); zalohovano = true; kresli(); };
    const s = $('#pr-smazat', m.el);
    if (s) s.onclick = async () => {
      if (!(await potvrd(`Opravdu trvale smazat ${test.length} testovacích dokladů? Nejde to vrátit.`))) return;
      s.disabled = true; s.textContent = 'Mažu…';
      try {
        const smazane = await smazTestovaciMistne();
        await smazTestovaciData();
        await CLOUD.smazDoklady(smazane.map(d => d.klic));
        await CLOUD.oznamReset(Date.now());
        await kv.set('reset-test', Date.now());
        toast(`Smazáno ${smazane.length} testovacích dokladů`, 'ok');
      } catch (e) { toast('Mazání selhalo: ' + e.message, 'chyba'); }
      aktualizujStavEet(); kresli();
    };
    $('#pr-jedn', m.el).onchange = async e => { N.eet.idJednotky = e.target.value.trim(); await ulozNastaveni(); kresli(); };
    $('#pr-nahrat', m.el).onclick = async () => {
      const f = $('#pr-cert', m.el).files[0];
      if (!f) return toast('Vyberte soubor .p12', 'chyba');
      try {
        const bajty = new Uint8Array(await f.arrayBuffer());
        const info = await EET.importujCertifikat(bajty, $('#pr-heslo', m.el).value);
        await kv.set('certifikat-p12', bajty);
        await CLOUD.ulozCertifikat(bajty, info).catch(() => false);
        toast('Certifikát nahrán: ' + (info.eic || info.subject), 'ok');
        aktualizujStavEet(); kresli();
      } catch (err) { toast(err.message, 'chyba'); }
    };
    const p = $('#pr-prepnout', m.el);
    if (p) p.onclick = async () => {
      p.disabled = true; p.textContent = 'Testuji ostré EET…';
      const ted = new Date();
      const r = await EET.odesliTrzbu({ id: 'TEST-' + ted.getTime(), datTrzby: EET.eetCas(ted), celkem: 1 },
        { ...N.eet, prostredi: 'produkce', overovaciRezim: true }, { prvniZaslani: true, timeoutMs: 15000 });
      if (r.stav !== 'overeno') { toast('Ostré EET zprávu nepřijalo: ' + (r.zprava || r.stav), 'chyba'); p.disabled = false; p.textContent = 'Otestovat a přepnout'; return; }
      if (!(await potvrd('Zkušební zpráva prošla ✓. Přepnout na OSTRÝ provoz? Od teď se tržby skutečně evidují u finanční správy.'))) { p.disabled = false; p.textContent = 'Otestovat a přepnout'; return; }
      N.eet.prostredi = 'produkce'; N.eet.overovaciRezim = false;
      await ulozNastaveni(); aktualizujStavEet();
      toast('Ostrý provoz zapnut ✓', 'ok'); kresli();
    };
  };
  kresli();
}

// Klávesnice na telefonu: dialogy se posunou nad ni, ať nejsou překryté
function hlidejKlavesnici() {
  const vv = window.visualViewport; if (!vv) return;
  const html = document.documentElement;
  const uprav = () => {
    html.style.setProperty('--vvh', vv.height + 'px');
    html.style.setProperty('--vvt', vv.offsetTop + 'px');
    const otevrena = window.innerHeight - vv.height > 120;
    html.classList.toggle('klavesnice', otevrena);
    if (otevrena) {
      const a = document.activeElement;
      if (a && a.closest && a.closest('.modal')) setTimeout(() => a.scrollIntoView({ block: 'nearest' }), 50);
    }
  };
  vv.addEventListener('resize', uprav);
  vv.addEventListener('scroll', uprav);
  uprav();
}

// ================= START =================
const VERZE = '1.25.1';
async function start() {
  const uv = document.getElementById('uvod-verze'); if (uv) uv.textContent = 'verze ' + VERZE;
  await nactiNastaveni();
  await nactiQr();
  navazPokladnu();
  $('nav').onclick = e => {
    const b = e.target.closest('button[data-tab]'); if (!b) return;
    // opakované klepnutí na Objednávky = skok na dnešek
    if (b.dataset.tab === 'objednavky' && aktTab === 'objednavky') {
      if (objDen !== dnes()) { objDen = dnes(); kresliObjednavky().then(() => { const o = $('#v-objednavky .osa'); if (o) { o.classList.add('jede-zleva'); setTimeout(() => o.classList.remove('jede-zleva'), 300); } }); }
      $('#v-objednavky').scrollTop = 0; $('main').scrollTop = 0;
      return;
    }
    prepni(b.dataset.tab);
  };
  $('#hl-nastaveni').onclick = () => prepni('nastaveni');
  $('#nav-plus').onclick = nabidkaPlus;
  $('#dokl-den').onchange = kresliDoklady;
  $('#dokl-vse').onclick = () => { $('#dokl-den').value = ''; $('#dokl-den').dataset.vse = '1'; kresliDokladyVse(); };
  $('#dokl-seznam').onclick = e => { const r = e.target.closest('.dokl'); if (r) detailDokladu(r.dataset.id); };
  $('#preh-den').onchange = kresliPrehled;
  $('#uzaverka').onclick = tiskUzaverky;
  $$('[data-seg]').forEach(b => b.onclick = () => { if (aktTab !== b.dataset.seg) { history.replaceState({ tab: b.dataset.seg }, ''); prepni(b.dataset.seg, false); } });
  history.replaceState({ tab: 'pokladna' }, '');
  prepni('pokladna', false);
  navazTahZpet();
  navazTahObjednavky();
  hlidejKlavesnici();
  aktualizujStavEet();
  TISK.obnovSpojeni();
  CLOUD.start();
  window.addEventListener('online', zpracujFrontu);
  setInterval(zpracujFrontu, 60000);
  setInterval(autoUzaverka, 60000);
  navazSklad($('#v-nastaveni')); navazMaterial($('#v-nastaveni'));
  setInterval(autoNakup, 60000); setTimeout(autoNakup, 9000);
  setInterval(() => { if (aktTab === 'pokladna' && !$('.modal-bg') && document.visibilityState === 'visible') kresliPokladnu(); }, 60000);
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
