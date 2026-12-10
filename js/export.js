// Export dokladů do PDF (A4) a Excelu (xlsx) – bez knihoven, vše se skládá přímo v zařízení.
import { hlavickaCanvas, rozdelNazev, nazevPlatby } from './uctenka.js';

// ================= Pomocné =================
const enc = new TextEncoder();
const pad = n => String(n).padStart(2, '0');
const denText = d => `${d.getDate()}. ${d.getMonth() + 1}. ${d.getFullYear()}`;
const casText = d => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const lokalniDen = iso => { const d = new Date(iso); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const castka = n => (Math.round(n * 100) / 100).toLocaleString('cs-CZ', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/[  ]/g, ' ') + ' Kč';
const STAV_EET = { test: 'testovací', ok: 'zaevidováno', ceka: 'čeká', nedostupne: 'čeká', chyba: 'odmítnuto', overeno: 'ověřovací režim' };

// Souhrn dokladů za období
export function souhrn(doklady) {
  const dny = {};
  const s = { vystaveno: 0, storna: 0, stornoKc: 0, hotove: 0, karta: 0, qr: 0, celkem: 0 };
  for (const d of doklady) {
    const k = lokalniDen(d.cas);
    const den = dny[k] = dny[k] || { den: k, pocet: 0, storna: 0, hotove: 0, karta: 0, qr: 0, celkem: 0 };
    if (d.storno) { s.storna++; s.stornoKc += d.celkem; den.storna++; } else { s.vystaveno++; den.pocet++; }
    s[d.platba] = (s[d.platba] || 0) + d.celkem; den[d.platba] = (den[d.platba] || 0) + d.celkem;
    s.celkem += d.celkem; den.celkem += d.celkem;
  }
  s.platne = s.vystaveno - s.storna;
  return { ...s, dny: Object.values(dny).sort((a, b) => a.den.localeCompare(b.den)) };
}

// Uložení / sdílení souboru (iPhone: nabídka Sdílet → Uložit do Souborů, Mail…)
export async function nabidniSoubor(blob, nazev) {
  const soubor = new File([blob], nazev, { type: blob.type });
  if (navigator.canShare && navigator.canShare({ files: [soubor] })) {
    try { await navigator.share({ files: [soubor], title: nazev }); return; }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = nazev;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

// ================= ZIP (bez komprese) =================
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = b => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function zip(soubory) { // [{nazev, data:Uint8Array}]
  const casti = [], centralni = []; let offset = 0;
  const u16 = n => [n & 255, (n >> 8) & 255], u32 = n => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];
  for (const f of soubory) {
    const jm = enc.encode(f.nazev), crc = crc32(f.data), vel = f.data.length;
    const hl = new Uint8Array([0x50, 0x4b, 3, 4, ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(vel), ...u32(vel), ...u16(jm.length), ...u16(0)]);
    casti.push(hl, jm, f.data);
    centralni.push(new Uint8Array([0x50, 0x4b, 1, 2, ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(vel), ...u32(vel), ...u16(jm.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(offset)]), jm);
    offset += hl.length + jm.length + vel;
  }
  const velC = centralni.reduce((a, b) => a + b.length, 0);
  const konec = new Uint8Array([0x50, 0x4b, 5, 6, ...u16(0), ...u16(0), ...u16(soubory.length), ...u16(soubory.length), ...u32(velC), ...u32(offset), ...u16(0)]);
  return new Blob([...casti, ...centralni, konec], { type: 'application/zip' });
}

// ================= XLSX =================
const xe = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const sloupec = i => { let s = ''; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
const excelDatum = d => (Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()) - Date.UTC(1899, 11, 30)) / 864e5;
// styly: 0 běžný, 1 tučná hlavička, 2 částka, 3 datum+čas, 4 datum, 5 tučná částka
function list(radky, sirky) { // radky: [[{v, s}|hodnota]]
  const r = radky.map((radek, ri) => `<row r="${ri + 1}">` + radek.map((b, ci) => {
    const bunka = (b && typeof b === 'object' && !(b instanceof Date)) ? b : { v: b };
    const ref = sloupec(ci) + (ri + 1);
    const s = bunka.s ? ` s="${bunka.s}"` : '';
    if (bunka.v == null || bunka.v === '') return `<c r="${ref}"${s}/>`;
    if (typeof bunka.v === 'number') return `<c r="${ref}"${s}><v>${bunka.v}</v></c>`;
    return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${xe(bunka.v)}</t></is></c>`;
  }).join('') + '</row>').join('');
  const cols = sirky ? '<cols>' + sirky.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('') + '</cols>' : '';
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>${cols}<sheetData>${r}</sheetData></worksheet>`;
}
function xlsx(listy) { // [{nazev, xml}]
  const S = s => enc.encode(s);
  const soubory = [
    { nazev: '[Content_Types].xml', data: S(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${listy.map((l, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`) },
    { nazev: '_rels/.rels', data: S(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`) },
    { nazev: 'xl/workbook.xml', data: S(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${listy.map((l, i) => `<sheet name="${xe(l.nazev)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`) },
    { nazev: 'xl/_rels/workbook.xml.rels', data: S(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${listy.map((l, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${listy.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`) },
    { nazev: 'xl/styles.xml', data: S(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="3"><numFmt numFmtId="164" formatCode="d.m.yyyy h:mm"/><numFmt numFmtId="165" formatCode="d.m.yyyy"/><numFmt numFmtId="166" formatCode="#,##0.00 &quot;Kč&quot;"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEDE4FF"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="6"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="166" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="166" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`) },
    ...listy.map((l, i) => ({ nazev: `xl/worksheets/sheet${i + 1}.xml`, data: S(l.xml) })),
  ];
  return new Blob([zip(soubory)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

export function exportXlsx(doklady) {
  const H = t => ({ v: t, s: 1 }), K = v => ({ v: Math.round(v * 100) / 100, s: 2 });
  const so = souhrn(doklady);
  const souhrnRadky = [[H('Datum'), H('Platných dokladů'), H('Storna'), H('Hotově'), H('Kartou'), H('QR / převod'), H('Celkem')]];
  for (const d of so.dny) {
    const [r, m, dd] = d.den.split('-').map(Number);
    souhrnRadky.push([{ v: excelDatum(new Date(r, m - 1, dd)), s: 4 }, d.pocet - d.storna, d.storna, K(d.hotove), K(d.karta), K(d.qr), K(d.celkem)]);
  }
  souhrnRadky.push(['Celkem', so.platne, so.storna, { v: so.hotove, s: 5 }, { v: so.karta, s: 5 }, { v: so.qr, s: 5 }, { v: so.celkem, s: 5 }]);

  const dokRadky = [[H('Doklad'), H('Datum a čas'), H('Platba'), H('Částka'), H('Storno dokladu'), H('EET'), H('POK'), H('Provozovna'), H('Pokladna')]];
  const polRadky = [[H('Doklad'), H('Datum a čas'), H('Služba'), H('Množství'), H('Cena za kus'), H('Celkem')]];
  for (const d of doklady) {
    const dt = { v: excelDatum(new Date(d.cas)), s: 3 };
    dokRadky.push([d.id, dt, nazevPlatby(d.platba), K(d.celkem), d.storno || '', STAV_EET[d.eetStav] || d.eetStav, d.eet.pok || '', d.eet.idJednotky, d.eet.idPokl]);
    for (const p of d.polozky) polRadky.push([d.id, dt, p.nazev, p.mnozstvi, K(p.cena), K(p.cena * p.mnozstvi)]);
  }
  return xlsx([
    { nazev: 'Souhrn po dnech', xml: list(souhrnRadky, [14, 16, 9, 15, 15, 15, 16]) },
    { nazev: 'Doklady', xml: list(dokRadky, [15, 17, 15, 14, 15, 16, 42, 11, 11]) },
    { nazev: 'Položky', xml: list(polRadky, [15, 17, 28, 10, 14, 14]) },
  ]);
}

// ================= PDF (stránky A4 vykreslené do obrázku) =================
const PW = 1240, PH = 1754, M = 90; // A4 při 150 dpi
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif';

function pdzObrazku(jpegy) { // [{data:Uint8Array, w, h}]
  const casti = []; let delka = 0; const offs = [];
  const pis = x => { const b = typeof x === 'string' ? enc.encode(x) : x; casti.push(b); delka += b.length; };
  const obj = (n, telo) => { offs[n] = delka; pis(`${n} 0 obj\n`); telo(); pis('\nendobj\n'); };
  const n = jpegy.length, A4W = 595.28, A4H = 841.89;
  pis('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  obj(1, () => pis('<< /Type /Catalog /Pages 2 0 R >>'));
  obj(2, () => pis(`<< /Type /Pages /Count ${n} /Kids [${jpegy.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] >>`));
  jpegy.forEach((j, i) => {
    const p = 3 + i * 3, c = p + 1, im = p + 2;
    obj(p, () => pis(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4W} ${A4H}] /Resources << /XObject << /Im0 ${im} 0 R >> >> /Contents ${c} 0 R >>`));
    const obsah = `q ${A4W} 0 0 ${A4H} 0 0 cm /Im0 Do Q`;
    obj(c, () => pis(`<< /Length ${obsah.length} >>\nstream\n${obsah}\nendstream`));
    obj(im, () => { pis(`<< /Type /XObject /Subtype /Image /Width ${j.w} /Height ${j.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${j.data.length} >>\nstream\n`); pis(j.data); pis('\nendstream'); });
  });
  const xref = delka, pocet = 3 + n * 3;
  let x = `xref\n0 ${pocet}\n0000000000 65535 f \n`;
  for (let i = 1; i < pocet; i++) x += String(offs[i]).padStart(10, '0') + ' 00000 n \n';
  pis(x + `trailer\n<< /Size ${pocet} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  return new Blob(casti, { type: 'application/pdf' });
}
const naJpeg = c => new Promise(res => c.toBlob(b => b.arrayBuffer().then(a => res({ data: new Uint8Array(a), w: c.width, h: c.height })), 'image/jpeg', 0.9));

export async function exportPdf(doklady, firma, logo, obdobiText) {
  const so = souhrn(doklady);
  const stranky = [];
  let c, ctx, y;
  const nova = () => {
    c = document.createElement('canvas'); c.width = PW; c.height = PH;
    ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, PW, PH);
    ctx.fillStyle = '#111'; ctx.textBaseline = 'alphabetic'; y = M; stranky.push(c);
  };
  const text = (t, x, o = {}) => { ctx.font = `${o.bold ? 'bold ' : ''}${o.size || 22}px ${FONT}`; ctx.fillStyle = o.barva || '#111'; ctx.textAlign = o.align || 'left'; ctx.fillText(t, x, y); ctx.textAlign = 'left'; };
  const cara = (tl = 2, barva = '#999') => { ctx.fillStyle = barva; ctx.fillRect(M, y, PW - 2 * M, tl); };
  const misto = h => { if (y + h > PH - M - 40) { paticka(); nova(); hlavickaTabulky && hlavickaTabulky(); } };
  let hlavickaTabulky = null;
  const paticka = () => {
    const yy = y; y = PH - M + 10;
    text(`${firma.nazev || ''} · ${obdobiText}`, M, { size: 17, barva: '#777' });
    text(`strana ${stranky.length}`, PW - M, { size: 17, barva: '#777', align: 'right' }); y = yy;
  };

  nova();
  // hlavička s logem
  const { maly, velky } = rozdelNazev(firma.nazev || 'Kadeřnictví');
  if (logo) { const h = hlavickaCanvas(logo, maly, velky, 520); ctx.drawImage(h, M - 6, y - 10, 520 * 1.25, h.height * 1.25); }
  else { y += 30; text(firma.nazev || 'Kadeřnictví', M, { size: 40, bold: true }); }
  let yy = M + 10;
  const vpravo = [...(firma.adresa || '').split('\n').filter(Boolean), firma.ico ? 'IČO: ' + firma.ico : '', firma.telefon ? 'Tel.: ' + firma.telefon : '', 'Neplátce DPH'].filter(Boolean);
  for (const r of vpravo) { y = yy; text(r, PW - M, { size: 20, align: 'right', barva: '#444' }); yy += 28; }
  y = Math.max(M + 125, yy + 10);
  cara(3, '#2b1d3a'); y += 60;
  text('Přehled tržeb', M, { size: 40, bold: true }); y += 42;
  text(obdobiText, M, { size: 24, barva: '#555' }); y += 50;

  // souhrn – dlaždice
  const dl = [['Tržba celkem', castka(so.celkem)], ['Platných dokladů', String(so.platne)], ['Hotově', castka(so.hotove)], ['Kartou', castka(so.karta)], ['QR / převod', castka(so.qr)], ['Storna', `${so.storna} (${castka(so.stornoKc)})`]];
  const sw = (PW - 2 * M - 40) / 3;
  dl.forEach(([k, v], i) => {
    const x = M + (i % 3) * (sw + 20), yt = y + Math.floor(i / 3) * 120;
    ctx.fillStyle = '#f4f0fa'; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, yt, sw, 100, 14) : ctx.rect(x, yt, sw, 100); ctx.fill();
    const y0 = y; y = yt + 38; text(k, x + 22, { size: 19, barva: '#666' }); y = yt + 78; text(v, x + 22, { size: 28, bold: true }); y = y0;
  });
  y += 300;

  // tabulka po dnech
  const tab = (nadpis, sloupce, radky) => {
    misto(140);
    text(nadpis, M, { size: 28, bold: true }); y += 24;
    hlavickaTabulky = () => {
      y += 16; ctx.fillStyle = '#ede4ff'; ctx.fillRect(M, y - 30, PW - 2 * M, 44);
      for (const s of sloupce) text(s.t, s.x, { size: 19, bold: true, align: s.a });
      y += 6;
    };
    hlavickaTabulky();
    radky.forEach((r, i) => {
      misto(40);
      y += 34;
      if (r.tucne) { ctx.fillStyle = '#2b1d3a'; ctx.fillRect(M, y - 28, PW - 2 * M, 2); }
      else if (i % 2) { ctx.fillStyle = '#faf8fc'; ctx.fillRect(M, y - 26, PW - 2 * M, 36); }
      sloupce.forEach((s, ci) => text(r.b[ci], s.x, { size: 19, align: s.a, bold: r.tucne, barva: r.barva }));
    });
    hlavickaTabulky = null; y += 60;
  };
  const P = PW - M - 8;
  tab('Tržby po dnech', [
    { t: 'Datum', x: M + 10 }, { t: 'Dokladů', x: M + 270, a: 'right' }, { t: 'Storna', x: M + 370, a: 'right' },
    { t: 'Hotově', x: M + 545, a: 'right' }, { t: 'Kartou', x: M + 715, a: 'right' }, { t: 'QR / převod', x: M + 885, a: 'right' }, { t: 'Celkem', x: P, a: 'right' }],
    [...so.dny.map(d => { const [r, m, dd] = d.den.split('-').map(Number); return { b: [denText(new Date(r, m - 1, dd)), String(d.pocet - d.storna), String(d.storna), castka(d.hotove), castka(d.karta), castka(d.qr), castka(d.celkem)] }; }),
     { tucne: true, b: ['Celkem', String(so.platne), String(so.storna), castka(so.hotove), castka(so.karta), castka(so.qr), castka(so.celkem)] }]);

  tab('Doklady', [
    { t: 'Doklad', x: M + 10 }, { t: 'Datum', x: M + 300 }, { t: 'Čas', x: M + 455 }, { t: 'Platba', x: M + 540 },
    { t: 'EET', x: M + 745 }, { t: 'Částka', x: P, a: 'right' }],
    doklady.map(d => { const dt = new Date(d.cas); return { barva: d.celkem < 0 ? '#c0392b' : undefined, b: [d.id + (d.storno ? ' (storno)' : ''), denText(dt), casText(dt), nazevPlatby(d.platba), STAV_EET[d.eetStav] || d.eetStav, castka(d.celkem)] }; }));

  y = PH - M; paticka();
  // patička jen na stránkách, kde ještě není (poslední)
  const jpegy = [];
  for (const s of stranky) jpegy.push(await naJpeg(s));
  return pdzObrazku(jpegy);
}
