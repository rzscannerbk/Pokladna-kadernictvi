// Synchronizace s Firebase (Firestore + přihlášení e-mailem).
// Pokladna funguje i bez toho – zdrojem je úložiště v zařízení, cloud se dorovnává.
import { doklady, kv, zakaznice, objednavky, priZmene as priZmeneDb } from './db.js';

// Další sbírky (malé – synchronizují se celé)
const SBIRKY = { zakaznice, objednavky };

const KONFIG = {
  apiKey: 'AIzaSyD3L8seyQOCa7ZdqvJNlrme4D29yJ_S4hU',
  authDomain: 'kadernictvi-rg.firebaseapp.com',
  projectId: 'kadernictvi-rg',
  storageBucket: 'kadernictvi-rg.firebasestorage.app',
  messagingSenderId: '19622827205',
  appId: '1:19622827205:web:3eea2ae13094a7327f8cac',
};
const SDK = 'https://www.gstatic.com/firebasejs/11.0.2/';
const SALON = 'salony/rg';

let F = null;          // načtené funkce Firebase
let db = null, auth = null, uzivatel = null;
let odhlasPosluchace = [];
let odesilam = false, posledniSync = null, chyba = '';
const zmeny = [];      // callbacky aplikace
export const priZmene = fn => zmeny.push(fn);
const ohlas = (typ, x) => zmeny.forEach(f => { try { f(typ, x); } catch (e) { /* nic */ } });

export const stav = () => ({ nacteno: !!F, prihlasen: !!uzivatel, email: uzivatel && uzivatel.email, posledniSync, chyba, odesilam });

async function nacti() {
  if (F) return F;
  const [app, a, fs] = await Promise.all([
    import(SDK + 'firebase-app.js'), import(SDK + 'firebase-auth.js'), import(SDK + 'firebase-firestore.js'),
  ]);
  const aplikace = app.initializeApp(KONFIG);
  auth = a.getAuth(aplikace);
  db = fs.getFirestore(aplikace);
  F = { ...a, ...fs };
  return F;
}

// Spuštění: načte Firebase a počká na přihlášení (přihlášení si zařízení pamatuje)
export async function start() {
  try { await nacti(); } catch (e) { chyba = 'Cloud není dostupný (bez internetu?)'; ohlas('stav'); return; }
  F.onAuthStateChanged(auth, u => {
    uzivatel = u; chyba = '';
    odhlasPosluchace.forEach(f => f()); odhlasPosluchace = [];
    if (u) spustSynchronizaci();
    ohlas('stav');
  });
  addEventListener('online', () => uzivatel && odesliCekajici());
  setInterval(() => uzivatel && odesliCekajici(), 60000);
}

export async function prihlasit(email, heslo) {
  await nacti();
  try { await F.signInWithEmailAndPassword(auth, email.trim(), heslo); }
  catch (e) {
    const k = e.code || '';
    throw new Error(/invalid-credential|wrong-password|user-not-found|invalid-email/.test(k) ? 'Špatný e-mail nebo heslo.'
      : /network/.test(k) ? 'Bez připojení k internetu.' : /too-many/.test(k) ? 'Příliš mnoho pokusů, zkuste to za chvíli.' : 'Přihlášení selhalo: ' + k);
  }
}
export async function odhlasit() { if (F) await F.signOut(auth); }

// ---------------- Synchronizace ----------------
const cista = o => JSON.parse(JSON.stringify(o)); // Firestore nesnese undefined
const kolekce = () => F.collection(db, SALON, 'doklady');

async function spustSynchronizaci() {
  await odesliCekajici();
  // Doklady: vše novější než poslední známá změna (při prvním přihlášení všechno)
  const od = ((await kv.get('cloud-upd')) || 0) - 3600e3;
  odhlasPosluchace.push(F.onSnapshot(F.query(kolekce(), F.where('upd', '>', od)), async snap => {
    let max = (await kv.get('cloud-upd')) || 0, zmeneno = 0;
    for (const ch of snap.docChanges()) {
      if (ch.type === 'removed') continue;
      const d = ch.doc.data();
      const mistni = await doklady.get(d.klic);
      if (!mistni || (d.upd > mistni.upd)) { await doklady.putZCloudu(d); zmeneno++; }
      if (d.upd > max) max = d.upd;
    }
    await kv.set('cloud-upd', max);
    posledniSync = new Date(); chyba = '';
    if (zmeneno) ohlas('doklady');
    ohlas('stav');
  }, e => { chyba = 'Synchronizace dokladů: ' + (e.code || e.message); ohlas('stav'); }));
  for (const [nazev, S] of Object.entries(SBIRKY)) {
    odhlasPosluchace.push(F.onSnapshot(F.collection(db, SALON, nazev), async snap => {
      let zmeneno = 0;
      for (const ch of snap.docChanges()) {
        if (ch.type === 'removed') continue;
        const z = ch.doc.data(), m = await S.get(z.id);
        if (!m || z.upd > m.upd) { await S.putZCloudu(z); zmeneno++; }
      }
      if (zmeneno) ohlas(nazev);
    }, e => { chyba = nazev + ': ' + (e.code || e.message); ohlas('stav'); }));
  }
  // Společné nastavení a certifikát
  odhlasPosluchace.push(F.onSnapshot(F.doc(db, SALON, 'data', 'nastaveni'), s => ohlas(s.exists() ? 'nastaveni' : 'nastaveni-chybi', s.exists() ? s.data() : null),
    e => { chyba = 'Nastavení: ' + (e.code || e.message); ohlas('stav'); }));
  odhlasPosluchace.push(F.onSnapshot(F.doc(db, SALON, 'data', 'reset'), s => { if (s.exists()) ohlas('reset', s.data()); }, () => {}));
  odhlasPosluchace.push(F.onSnapshot(F.doc(db, SALON, 'data', 'certifikat'), s => ohlas(s.exists() ? 'certifikat' : 'certifikat-chybi', s.exists() ? s.data() : null), () => {}));
}

export async function odesliCekajici() {
  if (!uzivatel || odesilam || !navigator.onLine) return;
  odesilam = true;
  try {
    const cekaji = (await doklady.all()).filter(d => !d._sync);
    for (const d of cekaji) {
      const { _sync, ...data } = d;
      await F.setDoc(F.doc(kolekce(), d.klic), cista(data));
      await doklady.oznacOdeslany(d.klic, d.upd);
    }
    let dalsi = 0;
    for (const [nazev, S] of Object.entries(SBIRKY)) {
      for (const z of (await S.vse()).filter(x => !x._sync)) {
        const { _sync, ...data } = z;
        await F.setDoc(F.doc(db, SALON, nazev, z.id), cista(data));
        await S.oznacOdeslany(z.id, z.upd); dalsi++;
      }
    }
    if (cekaji.length || dalsi) { posledniSync = new Date(); chyba = ''; }
  } catch (e) { chyba = 'Odeslání do cloudu: ' + (e.code || e.message); }
  finally { odesilam = false; ohlas('stav'); }
}

// Ruční synchronizace s průběhem: odešle čekající doklady a stáhne vše z cloudu.
// prubeh(podil 0–1, text) – pro animaci v nastavení
export async function synchronizuj(prubeh = () => {}) {
  if (!uzivatel) throw new Error('Nejste přihlášeni.');
  if (!navigator.onLine) throw new Error('Bez připojení k internetu.');
  while (odesilam) await new Promise(r => setTimeout(r, 200));
  odesilam = true; ohlas('stav');
  let odeslano = 0, stazeno = 0;
  try {
    prubeh(0.05, 'Připravuji…');
    const cekaji = (await doklady.all()).filter(d => !d._sync);
    for (const d of cekaji) {
      const { _sync, ...data } = d;
      await F.setDoc(F.doc(kolekce(), d.klic), cista(data));
      await doklady.oznacOdeslany(d.klic, d.upd);
      odeslano++;
      prubeh(0.05 + 0.5 * odeslano / cekaji.length, `Odesílám doklady ${odeslano}/${cekaji.length}…`);
    }
    prubeh(0.55, 'Odesílám zákaznice a objednávky…');
    for (const [nazev, S] of Object.entries(SBIRKY)) {
      for (const z of (await S.vse()).filter(x => !x._sync)) {
        const { _sync, ...data } = z;
        await F.setDoc(F.doc(db, SALON, nazev, z.id), cista(data));
        await S.oznacOdeslany(z.id, z.upd); odeslano++;
      }
    }
    for (const [nazev, S] of Object.entries(SBIRKY)) {
      let zm = 0;
      for (const doc of (await F.getDocs(F.collection(db, SALON, nazev))).docs) {
        const z = doc.data(), m = await S.get(z.id);
        if (!m || z.upd > m.upd) { await S.putZCloudu(z); stazeno++; zm++; }
      }
      if (zm) ohlas(nazev);
    }
    prubeh(0.6, 'Stahuji doklady z cloudu…');
    const snap = await F.getDocs(kolekce());
    let max = (await kv.get('cloud-upd')) || 0, i = 0;
    for (const doc of snap.docs) {
      const d = doc.data();
      const mistni = await doklady.get(d.klic);
      if (!mistni || d.upd > mistni.upd) { await doklady.putZCloudu(d); stazeno++; }
      if (d.upd > max) max = d.upd;
      if (++i % 20 === 0) prubeh(0.6 + 0.35 * i / snap.size, 'Kontroluji doklady…');
    }
    await kv.set('cloud-upd', max);
    posledniSync = new Date(); chyba = '';
    prubeh(1, 'Hotovo');
    if (stazeno) ohlas('doklady');
    return { odeslano, stazeno, celkem: snap.size };
  } catch (e) {
    chyba = 'Synchronizace: ' + (e.code || e.message);
    throw new Error(chyba);
  } finally { odesilam = false; ohlas('stav'); }
}

// Místní změna → odeslat do cloudu za chvíli (víc změn najednou se spojí)
let odesliCasovac = null;
priZmeneDb(() => { if (!uzivatel) return; clearTimeout(odesliCasovac); odesliCasovac = setTimeout(odesliCekajici, 1500); });

// Trvalé smazání dokladů v cloudu (průvodce přechodem na ostrý provoz)
export async function smazDoklady(klice) {
  if (!uzivatel) return 0;
  let n = 0;
  for (const k of klice) { await F.deleteDoc(F.doc(kolekce(), k)); n++; }
  return n;
}

export async function oznamReset(cas) {
  if (!uzivatel) return;
  await F.setDoc(F.doc(db, SALON, 'data', 'reset'), { cas });
}

let casovac = null;
export function ulozNastaveni(spolecne) {
  if (!uzivatel) return;
  clearTimeout(casovac);
  casovac = setTimeout(() => {
    F.setDoc(F.doc(db, SALON, 'data', 'nastaveni'), cista(spolecne)).catch(e => { chyba = 'Uložení nastavení: ' + (e.code || e.message); ohlas('stav'); });
  }, 1200);
}

export async function ulozCertifikat(p12Bytes, info) {
  if (!uzivatel) return false;
  let bin = ''; for (const b of p12Bytes) bin += String.fromCharCode(b);
  await F.setDoc(F.doc(db, SALON, 'data', 'certifikat'), cista({ p12: btoa(bin), info, upd: Date.now() }));
  return true;
}
export const p12ZBase64 = b64 => Uint8Array.from(atob(b64), c => c.charCodeAt(0));
