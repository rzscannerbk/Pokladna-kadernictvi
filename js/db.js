// Úložiště nad IndexedDB – pokladna funguje i bez internetu, cloud (Firebase) se jen dorovnává.
const DB_NAME = 'kadernictvi-pokladna';
const DB_VER = 2;
let dbPromise;

// Jednoznačný klíč dokladu napříč zařízeními: označení pokladny + číslo dokladu
export const klicDokladu = d => ((d.eet && d.eet.idPokl) || 'POKLADNA') + '|' + d.id;

function open() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VER);
      req.onupgradeneeded = e => {
        const db = req.result;
        if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
        if (!db.objectStoreNames.contains('dokladyK')) {
          const s = db.createObjectStore('dokladyK', { keyPath: 'klic' });
          s.createIndex('cas', 'cas');
        }
        // převod dokladů z verze 1 (klíč jen číslo dokladu)
        if (e.oldVersion >= 1 && db.objectStoreNames.contains('doklady')) {
          const t = req.transaction;
          const stary = t.objectStore('doklady'), novy = t.objectStore('dokladyK');
          stary.openCursor().onsuccess = ev => {
            const c = ev.target.result; if (!c) return;
            const d = c.value; novy.put({ ...d, klic: klicDokladu(d), _sync: false, upd: d.upd || Date.parse(d.cas) || Date.now() });
            c.continue();
          };
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

function tx(store, mode, fn) {
  return open().then(db => new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let out;
    Promise.resolve(fn(s)).then(r => { out = r; });
    t.oncomplete = () => resolve(out instanceof IDBRequest ? out.result : out);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }));
}

// Posluchači změn (synchronizace do cloudu)
const posluchaci = [];
export const priZmene = fn => posluchaci.push(fn);
const ohlas = (typ, x) => posluchaci.forEach(f => { try { f(typ, x); } catch (e) { /* nic */ } });

export const kv = {
  get: (k) => tx('kv', 'readonly', s => s.get(k)),
  set: (k, v) => tx('kv', 'readwrite', s => s.put(v, k)),
  del: (k) => tx('kv', 'readwrite', s => s.delete(k)),
};

export const doklady = {
  // místní změna → označit k odeslání do cloudu
  put: async (d) => {
    const z = { ...d, klic: d.klic || klicDokladu(d), upd: Date.now(), _sync: false };
    await tx('dokladyK', 'readwrite', s => s.put(z));
    ohlas('doklad', z);
    return z;
  },
  // doklad přišel z cloudu (už je tam uložený)
  putZCloudu: (d) => tx('dokladyK', 'readwrite', s => s.put({ ...d, _sync: true })),
  oznacOdeslany: async (klic, upd) => {
    const d = await doklady.get(klic);
    if (d && d.upd === upd) await tx('dokladyK', 'readwrite', s => s.put({ ...d, _sync: true }));
  },
  get: (klic) => tx('dokladyK', 'readonly', s => s.get(klic)),
  all: () => tx('dokladyK', 'readonly', s => s.getAll()),
};

// Atomické navýšení pořadového čísla dokladu (v rámci roku); `min` = nejmenší povolená hodnota
export function dalsiCislo(rok, min = 0) {
  return open().then(db => new Promise((resolve, reject) => {
    const t = db.transaction('kv', 'readwrite');
    const s = t.objectStore('kv');
    const key = 'citac-' + rok;
    let n;
    const r = s.get(key);
    r.onsuccess = () => { n = Math.max((r.result || 0) + 1, min); s.put(n, key); };
    t.oncomplete = () => resolve(n);
    t.onerror = () => reject(t.error);
  }));
}
