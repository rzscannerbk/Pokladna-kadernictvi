// Napojení na EET 2.0 – podpis zprávy a odeslání přímo z tabletu.
// Využívá knihovnu @finitoapp/eet-client (MIT), převedenou do čistého JS ve /vendor/eet.
import { createEetClient, createCryptoKeySigner } from '../vendor/eet/index.js';
import { parsePkcs12, pickPrivateKeyCertificate } from '../vendor/eet/pkcs12/index.js';
import { parseEetReceiptData } from '../vendor/eet/builtin/index.js';
import { readTlv, readChildren, readObjectIdentifier, fullBytes, contentBytes } from '../vendor/eet/pkcs12/der.js';
import { kv } from './db.js';

export const ENDPOINTY = {
  playground: 'https://pg.trzbyeet.gov.cz/eet/services/EETServiceSOAP/v4',
  produkce: 'https://trzbyeet.gov.cz/eet/services/EETServiceSOAP/v4',
};

const RSA = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };

// ---------- Čtení údajů z certifikátu (X.509) ----------
function tbsChildren(der) {
  const cert = readTlv(der, 0);
  const tbs = readChildren(der, cert.contentStart, cert.contentEnd)[0];
  let ch = readChildren(der, tbs.contentStart, tbs.contentEnd);
  if (ch[0].tagClass === 2) ch = ch.slice(1); // [0] verze
  return ch; // serial, sigAlg, issuer, validity, subject, spki, ...
}
function nameToText(der, node) {
  const parts = [];
  for (const rdn of readChildren(der, node.contentStart, node.contentEnd)) {
    for (const atv of readChildren(der, rdn.contentStart, rdn.contentEnd)) {
      const [oidN, valN] = readChildren(der, atv.contentStart, atv.contentEnd);
      const oid = readObjectIdentifier(der, oidN);
      const val = new TextDecoder().decode(contentBytes(der, valN));
      const label = { '2.5.4.3': 'CN', '2.5.4.10': 'O', '2.5.4.6': 'C', '2.5.4.13': 'Description' }[oid] || oid;
      parts.push(label + '=' + val);
    }
  }
  return parts.join(', ');
}
function readTime(der, node) {
  const s = new TextDecoder().decode(contentBytes(der, node));
  // UTCTime YYMMDDHHMMSSZ nebo GeneralizedTime YYYYMMDDHHMMSSZ
  const full = node.tag === 0x17 ? ((+s.slice(0, 2) < 50 ? '20' : '19') + s) : s;
  return new Date(Date.UTC(+full.slice(0, 4), +full.slice(4, 6) - 1, +full.slice(6, 8),
    +full.slice(8, 10), +full.slice(10, 12), +full.slice(12, 14)));
}
export function infoCertifikatu(der) {
  const ch = tbsChildren(der);
  const subject = nameToText(der, ch[4]);
  const [nb, na] = readChildren(der, ch[3].contentStart, ch[3].contentEnd);
  const cn = (subject.match(/CN=([^,]+)/) || [])[1] || '';
  return {
    subject,
    issuer: nameToText(der, ch[2]),
    platnyOd: readTime(der, nb).toISOString(),
    platnyDo: readTime(der, na).toISOString(),
    eic: /^CZ[0-9]{8,10}$/.test(cn) ? cn : '',
  };
}
function spkiZCertifikatu(der) {
  return fullBytes(der, tbsChildren(der)[5]);
}

// ---------- Import pokladního certifikátu ----------
export async function importujCertifikat(souborBytes, heslo) {
  const r = await parsePkcs12(souborBytes, heslo);
  if (!r.ok) {
    const n = (r.error && r.error.type) || '';
    throw new Error(n === 'Pkcs12InvalidMacError' ? 'Špatné heslo k certifikátu.' : 'Soubor se nepodařilo přečíst: ' + (r.error.message || n));
  }
  const cert = pickPrivateKeyCertificate(r.value);
  if (!cert || !r.value.privateKey) throw new Error('V souboru chybí certifikát nebo soukromý klíč.');
  // Klíč se uloží jako neexportovatelný CryptoKey – z tabletu ho nikdo nevytáhne.
  const klic = await crypto.subtle.importKey('pkcs8', r.value.privateKey.der, RSA, false, ['sign']);
  const info = infoCertifikatu(cert.der);
  await kv.set('certifikat', { klic, der: cert.der, info, importovan: new Date().toISOString() });
  return info;
}
export async function smazCertifikat() { await kv.del('certifikat'); }
export async function nactiCertifikat() { return kv.get('certifikat'); }

// Ověřovač podpisu odpovědi: ověří RSA-SHA256 podpis klíčem certifikátu přiloženého v odpovědi.
// Pravost serveru zajišťuje HTTPS (TLS) spojení na doménu finanční správy.
const overovac = {
  async verify({ signature }) {
    const leaf = signature.certificates[0];
    if (!leaf) return false;
    const pub = await crypto.subtle.importKey('spki', spkiZCertifikatu(leaf), RSA, false, ['verify']);
    return crypto.subtle.verify(RSA, pub, signature.signatureValue, signature.signedInfoCanonical);
  },
};

// ---------- Formáty ----------
const pad = (n, l = 2) => String(n).padStart(l, '0');
export function eetCas(d) {
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? '+' : '-';
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
    + `${sign}${pad(Math.floor(Math.abs(off) / 60))}:${pad(Math.abs(off) % 60)}`;
}
export function eetCastka(kc) {
  return (Math.round(kc * 100) / 100).toFixed(2);
}

// ---------- Odeslání tržby ----------
/**
 * @param doklad uložený doklad (id, cas, celkem)
 * @param nast nastavení EET { prostredi, idJednotky, idPokl, overovaciRezim }
 * @returns {stav:'ok'|'chyba'|'nedostupne', pok?, test?, varovani?, zprava?}
 */
export async function odesliTrzbu(doklad, nast, { prvniZaslani, timeoutMs = 5000 } = {}) {
  const cert = await nactiCertifikat();
  if (!cert) return { stav: 'nedostupne', neodeslano: true, zprava: 'Není nahrán pokladní certifikát.' };
  const data = parseEetReceiptData({
    eic_popl: cert.info.eic,
    id_jednotky: String(nast.idJednotky),
    id_pokl: nast.idPokl,
    porad_cis: doklad.id,
    dat_trzby: doklad.datTrzby,
    celk_trzba: eetCastka(doklad.celkem),
  });
  if (!data.ok) return { stav: 'chyba', neodeslano: true, zprava: 'Neplatná data: ' + JSON.stringify(data.error.issues || []) };

  const client = createEetClient({
    endpoint: ENDPOINTY[nast.prostredi] || ENDPOINTY.playground,
    signer: createCryptoKeySigner(cert.der, cert.klic),
    responseSignatureVerifier: overovac,
    fetch: window.fetch.bind(window),
    timeoutMs,
  });
  let r;
  try {
    r = await client.submit(data.value, { firstSubmission: prvniZaslani, verification: !!nast.overovaciRezim });
  } catch (e) {
    return { stav: 'nedostupne', zprava: String(e && e.message || e) };
  }
  if (!r.ok) {
    const t = r.error.type || '';
    // Síť, timeout, chyba serveru → zkusit znovu později
    const docasna = ['EetNetworkError', 'EetTimeoutError', 'EetHttpError'].includes(t);
    return { stav: docasna ? 'nedostupne' : 'chyba', zprava: `${t}: ${r.error.message || ''}`.trim() };
  }
  const v = r.value;
  const varovani = (v.warnings || []).map(w => w.code + (w.message ? ' ' + w.message : ''));
  if (v.status === 'accepted') return { stav: 'ok', pok: v.pok, test: v.test, varovani, prijato: v.receivedAt };
  if (v.status === 'verification') return { stav: 'overeno', test: v.test, varovani };
  // kód -1 = dočasná technická chyba → poslat znovu později
  if (v.code === -1) return { stav: 'nedostupne', zprava: 'Dočasná chyba EET (-1): ' + v.message };
  return { stav: 'chyba', zprava: `Chyba ${v.code}: ${v.message}`, varovani };
}
