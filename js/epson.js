// Tisk na Epson TM-P20II přes Wi-Fi Direct (ePOS-Print XML, HTTPS POST).
// Postup ověřený v RZ Scanneru a Rodinném nákupu – bez SDK a bez další aplikace.
export const VYCHOZI_IP = '172.16.10.1';
const COLS = 32;

const url = host => {
  const h = String(host || '').trim();
  if (!h) return '';
  const b = /^https?:\/\//i.test(h) ? h.replace(/\/+$/, '') : 'https://' + h;
  return b + '/cgi-bin/epos/service.cgi?devid=local_printer&timeout=10000';
};
const xe = t => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// Nezlomitelné mezery (oddělovač tisíců v češtině) a znak × tiskárna nemusí mít ve fontu.
const cist = t => String(t ?? '').replace(/[  ]/g, ' ').replace(/×/g, 'x');
const tx = (t, o = {}) => `<text align="${o.align || 'left'}" em="${o.em ? 'true' : 'false'}" width="${o.w || 1}" height="${o.h || 1}">${xe(t)}</text>`;

function zalom(t, w = COLS) {
  return String(t).split('\n').map(line => {
    if (line.length <= w) return line;
    const L = []; let c = '';
    line.split(' ').forEach(x => {
      if (!c) c = x;
      else if ((c + ' ' + x).length <= w) c += ' ' + x;
      else { L.push(c); c = x; }
    });
    if (c) L.push(c);
    return L.join('\n');
  }).join('\n');
}
function radek(l, r) {
  if (l.length + r.length + 1 > COLS) return l + '\n' + ' '.repeat(Math.max(0, COLS - r.length)) + r + '\n';
  return l + ' '.repeat(COLS - l.length - r.length) + r + '\n';
}

// Převod řádků účtenky (z uctenka.js) na ePOS-Print XML.
export function radkyNaEpos(R) {
  let out = '';
  for (const r of R) {
    const velke = (r.size || 22) >= 28; // nadpis a CELKEM: dvojitá výška, šířka zůstává 32 znaků
    const st = { em: !!r.bold, h: velke ? 2 : 1 };
    if (r.typ === 'text') out += tx(zalom(cist(r.text)) + '\n', { ...st, align: r.align || 'left' });
    else if (r.typ === 'lr') out += tx(radek(cist(r.l), cist(r.r)), st);
    else if (r.typ === 'cara') out += tx('-'.repeat(COLS) + '\n');
    else if (r.typ === 'mezera' && r.h >= 8) out += tx('\n');
  }
  return out + '<feed unit="130"/>'; // posun papíru k odtržení (tiskárna nemá ořez)
}

export async function posli(host, inner) {
  const u = url(host);
  if (!u) return { ok: false, msg: 'Nejdřív nastav IP adresu tiskárny.' };
  const body = '<?xml version="1.0" encoding="utf-8"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body>'
    + '<epos-print xmlns="http://www.epson-pos.com/schemas/2011/03/epos-print">' + inner
    + '</epos-print></s:Body></s:Envelope>';
  const go = async mode => {
    const c = new AbortController(), t = setTimeout(() => c.abort(), 12000);
    try {
      // text/plain = „jednoduchý“ požadavek bez CORS preflightu, který tiskárna neumí
      const r = await fetch(u, { method: 'POST', mode, headers: { 'Content-Type': 'text/plain' }, body, signal: c.signal });
      clearTimeout(t); return { r };
    } catch (e) { clearTimeout(t); return { e }; }
  };
  const a = await go('cors');
  if (a.r) {
    try {
      const xml = new DOMParser().parseFromString(await a.r.text(), 'text/xml');
      const el = xml.getElementsByTagName('response')[0];
      if (el && /^(1|true)$/i.test(el.getAttribute('success') || '')) return { ok: true, msg: '✓ Vytištěno' };
      if (el) return { ok: false, msg: 'Tiskárna nahlásila chybu ' + (el.getAttribute('code') || '') };
    } catch (e) { /* odpověď nejde přečíst */ }
  }
  const b = await go('no-cors');
  if (b.r) return { ok: true, msg: 'Odesláno na tiskárnu, zkontroluj výtisk' };
  const h = String(host).replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  return {
    ok: false,
    msg: b.e && b.e.name === 'AbortError'
      ? 'Tiskárna neodpověděla. Je zapnutá a zařízení na její Wi-Fi?'
      : `Spojení s tiskárnou selhalo. Otevři v prohlížeči https://${h}/ a potvrď certifikát.`,
  };
}

export const tiskni = (host, R) => posli(host, radkyNaEpos(R));
export const test = host => posli(host, tx('Test spojení – Pokladna Kadeřnictví\n', { align: 'center' }) + '<feed unit="40"/>');
