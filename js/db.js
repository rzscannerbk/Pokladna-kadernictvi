// Jednoduché úložiště nad IndexedDB – vše zůstává v tabletu.
const DB_NAME = 'kadernictvi-pokladna';
const DB_VER = 1;
let dbPromise;

function open() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VER);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
        if (!db.objectStoreNames.contains('doklady')) {
          const s = db.createObjectStore('doklady', { keyPath: 'id' });
          s.createIndex('cas', 'cas');
          s.createIndex('eetStav', 'eetStav');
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

export const kv = {
  get: (k) => tx('kv', 'readonly', s => s.get(k)),
  set: (k, v) => tx('kv', 'readwrite', s => s.put(v, k)),
  del: (k) => tx('kv', 'readwrite', s => s.delete(k)),
};

export const doklady = {
  put: (d) => tx('doklady', 'readwrite', s => s.put(d)),
  get: (id) => tx('doklady', 'readonly', s => s.get(id)),
  all: () => tx('doklady', 'readonly', s => s.getAll()),
  clear: () => tx('doklady', 'readwrite', s => s.clear()),
};

// Atomické navýšení pořadového čísla dokladu (v rámci roku).
export function dalsiCislo(rok) {
  return open().then(db => new Promise((resolve, reject) => {
    const t = db.transaction('kv', 'readwrite');
    const s = t.objectStore('kv');
    const key = 'citac-' + rok;
    let n;
    const r = s.get(key);
    r.onsuccess = () => { n = (r.result || 0) + 1; s.put(n, key); };
    t.oncomplete = () => resolve(n);
    t.onerror = () => reject(t.error);
  }));
}
