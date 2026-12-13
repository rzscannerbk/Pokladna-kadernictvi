// Vykreslení účtenky – do plátna pro termotiskárnu i do HTML pro systémový tisk.
import { SIRKA_PX } from './printer.js';

export const kc = n => (Math.round(n * 100) / 100).toLocaleString('cs-CZ', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' Kč';
const PLATBY = { hotove: 'Hotově', karta: 'Kartou', qr: 'QR / převodem' };
export const nazevPlatby = p => PLATBY[p] || p;

export function casText(iso) {
  const d = new Date(iso);
  return d.toLocaleDateString('cs-CZ') + ' ' + d.toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

// Obsah účtenky jako seznam řádků (společné pro obě varianty).
// Rozdělení názvu na malý horní řádek a velký spodní („Kadeřnictví“ / „Radka Grénarová“)
export function rozdelNazev(nazev) {
  const m = String(nazev || '').trim().match(/^(Kadeřnictví|Kadeřnice|Holičství|Salon|Studio)\s+(.+)$/i);
  const velky = m ? m[2] : String(nazev || '').trim();
  // do hlavičky s logem jen první slovo (křestní jméno), celé jméno se vypíše pod ní
  return { maly: m ? m[1].toUpperCase() : '', velky, jmeno: m ? velky.split(/\s+/)[0] : velky };
}

// Hlavička účtenky: logo vlevo, vpravo dva řádky textu (vykreslí se jako obrázek → stejně na všech tiskárnách)
export function hlavickaCanvas(logo, maly, velky, W = SIRKA_PX) {
  const LH = 76, lw = logo && logo.naturalWidth ? Math.round(logo.naturalWidth * LH / logo.naturalHeight) : 0;
  const mer = document.createElement('canvas').getContext('2d');
  let vs = 32, ms = 19;
  const sirkaTextu = () => {
    mer.font = `bold ${vs}px ${FONT}`; const a = mer.measureText(velky).width;
    mer.font = `${ms}px ${FONT}`; const b = mer.measureText(maly).width + maly.length * 1.5;
    return Math.max(a, b);
  };
  const MEZERA = 14;
  while (lw + MEZERA + sirkaTextu() > W - 8 && vs > 18) { vs -= 1; ms = Math.max(14, Math.round(vs * 0.6)); }
  const tw = sirkaTextu(), celk = lw + (lw ? MEZERA : 0) + tw;
  const c = document.createElement('canvas'); c.width = W; c.height = LH + 8;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, c.height);
  let x = Math.max(4, (W - celk) / 2);
  if (lw) { ctx.drawImage(logo, x, 4, lw, LH); x += lw + MEZERA; }
  ctx.fillStyle = '#000'; ctx.textBaseline = 'alphabetic';
  const stred = 4 + LH / 2;
  if (maly) {
    ctx.font = `${ms}px ${FONT}`;
    let xx = x; for (const ch of maly) { ctx.fillText(ch, xx, stred - 6); xx += ctx.measureText(ch).width + 1.5; }
    ctx.font = `bold ${vs}px ${FONT}`; ctx.fillText(velky, x, stred + vs * 0.85);
  } else {
    ctx.font = `bold ${vs}px ${FONT}`; ctx.fillText(velky, x, stred + vs * 0.35);
  }
  return c;
}

export function radkyUctenky(d, f, obr = {}) {
  const qrImg = obr.qr || null, logoImg = obr.logo || null;
  const R = [];
  const t = (text, o = {}) => R.push({ typ: 'text', text, ...o });
  const lr = (l, r, o = {}) => R.push({ typ: 'lr', l, r, ...o });
  const cara = () => R.push({ typ: 'cara' });
  const mezera = (h = 8) => R.push({ typ: 'mezera', h });

  if (logoImg && f.logoNaUctence !== false) {
    const { maly, velky, jmeno } = rozdelNazev(f.nazev || 'Kadeřnictví');
    R.push({ typ: 'hlavicka', img: logoImg, maly, velky: jmeno });
    R.push({ typ: 'mezera', h: 6 });
    const cele = (f.jmeno || '').trim() || (jmeno !== velky ? velky : '');
    if (cele) t(cele, { align: 'center' });
  } else t(f.nazev || 'Kadeřnictví', { align: 'center', size: 30, bold: true });
  (f.adresa || '').split('\n').filter(Boolean).forEach(r => t(r, { align: 'center' }));
  if (f.ico) t('IČO: ' + f.ico, { align: 'center' });
  if (f.telefon) t('Tel.: ' + f.telefon, { align: 'center' });
  t('Neplátce DPH', { align: 'center', size: 18 });
  cara();
  if (d.storno) t('STORNO dokladu ' + d.storno, { bold: true, align: 'center' });
  lr('Doklad č.', d.id);
  lr('Datum', casText(d.cas));
  cara();
  for (const p of d.polozky) {
    t(p.nazev, { bold: true });
    lr(`  ${p.mnozstvi} × ${kc(p.cena)}`, kc(p.cena * p.mnozstvi));
  }
  cara();
  lr('CELKEM', kc(d.celkem), { size: 30, bold: true });
  mezera(4);
  lr('Platba', nazevPlatby(d.platba));
  if (d.platba === 'hotove' && d.prijato != null && d.prijato > 0) {
    lr('Přijato', kc(d.prijato));
    lr('Vráceno', kc(d.prijato - d.celkem));
  }
  cara();
  t('Evidence tržeb', { bold: true, size: 20 });
  lr('Provozovna', String(d.eet.idJednotky), { size: 20 });
  lr('Pokladna', d.eet.idPokl, { size: 20 });
  if (d.eet.pok) {
    t('POK:', { size: 20 });
    t(d.eet.pok, { size: 18, wrap: true });
  } else if (d.test) {
    t('Testovací doklad – neevidováno.', { size: 20 });
  } else {
    t('Tržba bude zaevidována dodatečně.', { size: 20 });
  }
  if (d.eet.prostredi !== 'produkce') t('*** TESTOVACÍ REŽIM ***', { align: 'center', bold: true });
  if (f.ucet) { mezera(6); t('Číslo účtu: ' + f.ucet, { align: 'center' }); }
  if (obr.qrPlatba) {
    // QR Platba s přesnou částkou a VS = číslo dokladu
    mezera(6); t('QR Platba ' + kc(d.celkem), { align: 'center', bold: true, size: 20 });
    R.push({ typ: 'obrazek', img: obr.qrPlatba, src: obr.qrPlatba.toDataURL('image/png'), sirka: 220 });
  } else if (qrImg && f.qr && (!f.qrJenPrevod || d.platba === 'qr')) {
    mezera(6); R.push({ typ: 'obrazek', img: qrImg, src: f.qr, sirka: 200 });
  }
  if (f.paticka) { mezera(10); f.paticka.split('\n').forEach(r => t(r, { align: 'center' })); }
  mezera(20);
  return R;
}

// ---------- Plátno pro termotiskárnu ----------
const FONT = '"Roboto", "Noto Sans", Arial, sans-serif';
function zalom(ctx, text, max) {
  const slova = String(text).split(' ');
  const out = [];
  let rad = '';
  for (const s of slova) {
    const zk = rad ? rad + ' ' + s : s;
    if (ctx.measureText(zk).width <= max) rad = zk;
    else {
      if (rad) out.push(rad);
      // příliš dlouhé slovo (např. POK) rozsekat po znacích
      let kus = '';
      for (const ch of s) {
        if (ctx.measureText(kus + ch).width > max) { out.push(kus); kus = ''; }
        kus += ch;
      }
      rad = kus;
    }
  }
  if (rad) out.push(rad);
  return out;
}

export function uctenkaNaCanvas(R) {
  const W = SIRKA_PX, M = 4;
  const measure = document.createElement('canvas').getContext('2d');
  // 1. průchod – výška
  const plan = [];
  let h = 6;
  for (const r of R) {
    const size = r.size || 22;
    measure.font = `${r.bold ? 'bold ' : ''}${size}px ${FONT}`;
    const lh = Math.round(size * 1.3);
    if (r.typ === 'text') {
      const lines = zalom(measure, r.text, W - 2 * M);
      plan.push({ ...r, size, lines, lh }); h += lines.length * lh;
    } else if (r.typ === 'lr') {
      plan.push({ ...r, size, lh }); h += lh;
    } else if (r.typ === 'cara') { plan.push(r); h += 14; }
    else if (r.typ === 'hlavicka') {
      const hc = hlavickaCanvas(r.img, r.maly, r.velky, W);
      plan.push({ ...r, hc }); h += hc.height;
    }
    else if (r.typ === 'obrazek') {
      const ih = r.img && r.img.naturalWidth ? Math.round(r.img.naturalHeight * r.sirka / r.img.naturalWidth) : 0;
      plan.push({ ...r, ih }); h += ih + 8;
    }
    else { plan.push(r); h += r.h; }
  }
  const c = document.createElement('canvas');
  c.width = W; c.height = h;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, h);
  ctx.fillStyle = '#000'; ctx.textBaseline = 'top';
  let y = 6;
  for (const r of plan) {
    if (r.typ === 'text') {
      ctx.font = `${r.bold ? 'bold ' : ''}${r.size}px ${FONT}`;
      for (const l of r.lines) {
        const w = ctx.measureText(l).width;
        const x = r.align === 'center' ? (W - w) / 2 : M;
        ctx.fillText(l, x, y); y += r.lh;
      }
    } else if (r.typ === 'lr') {
      ctx.font = `${r.bold ? 'bold ' : ''}${r.size}px ${FONT}`;
      const rw = ctx.measureText(r.r).width;
      ctx.fillText(r.l, M, y);
      ctx.fillText(r.r, W - M - rw, y); y += r.lh;
    } else if (r.typ === 'cara') {
      ctx.fillRect(M, y + 6, W - 2 * M, 2); y += 14;
    } else if (r.typ === 'hlavicka') {
      ctx.drawImage(r.hc, 0, y); y += r.hc.height;
    } else if (r.typ === 'obrazek') {
      if (r.ih) { ctx.imageSmoothingEnabled = false; ctx.drawImage(r.img, (W - r.sirka) / 2, y + 4, r.sirka, r.ih); }
      y += r.ih + 8;
    } else y += r.h;
  }
  return c;
}

// ---------- HTML pro systémový tisk (záložní varianta) ----------
const esc = s => String(s).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
export function uctenkaNaHtml(R) {
  return R.map(r => {
    const st = `font-size:${((r.size || 22) / 22).toFixed(2)}em;${r.bold ? 'font-weight:700;' : ''}`;
    if (r.typ === 'text') return `<div style="${st}text-align:${r.align || 'left'};${r.wrap ? 'word-break:break-all;' : ''}">${esc(r.text)}</div>`;
    if (r.typ === 'lr') return `<div style="${st}display:flex;justify-content:space-between;gap:8px"><span>${esc(r.l)}</span><span>${esc(r.r)}</span></div>`;
    if (r.typ === 'cara') return '<hr>';
    if (r.typ === 'hlavicka') return `<img src="${hlavickaCanvas(r.img, r.maly, r.velky).toDataURL()}" alt="${esc(r.maly + ' ' + r.velky)}" style="width:100%;display:block">`;
    if (r.typ === 'obrazek') return `<div style="text-align:center;margin:4px 0"><img src="${esc(r.src)}" alt="QR" style="width:32mm;image-rendering:pixelated"></div>`;
    return `<div style="height:${r.h / 2}px"></div>`;
  }).join('');
}
