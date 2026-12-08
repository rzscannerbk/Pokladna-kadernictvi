// Tisk na 58mm termotiskárnu přes Web Bluetooth (ESC/POS, rastrový obrázek).
// Účtenka se vykreslí do obrázku → čeština tiskne správně na každé tiskárně.
const SLUZBY = [
  '000018f0-0000-1000-8000-00805f9b34fb', // GOOJPRT PT-210 a většina levných
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
  '0000ff00-0000-1000-8000-00805f9b34fb',
  '0000ffe0-0000-1000-8000-00805f9b34fb',
  '0000fee7-0000-1000-8000-00805f9b34fb',
];
export const SIRKA_PX = 384; // 58 mm papír = 48 mm tisk při 203 dpi

let zarizeni = null;
let charakteristika = null;

export const podporovano = () => !!(navigator.bluetooth);
export const pripojeno = () => !!(charakteristika && zarizeni && zarizeni.gatt.connected);
export const nazev = () => zarizeni ? zarizeni.name || 'Tiskárna' : '';

async function najdiZapisovaci(server) {
  const sluzby = await server.getPrimaryServices();
  for (const s of sluzby) {
    for (const c of await s.getCharacteristics()) {
      if (c.properties.writeWithoutResponse || c.properties.write) return c;
    }
  }
  throw new Error('Tiskárna nemá zapisovací kanál.');
}

async function spoj(dev) {
  const server = await dev.gatt.connect();
  charakteristika = await najdiZapisovaci(server);
  zarizeni = dev;
}

export async function vyberTiskarnu() {
  const dev = await navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: SLUZBY });
  await spoj(dev);
  return dev.name;
}

// Po restartu zkusí znovu připojit dříve povolenou tiskárnu (Chrome: getDevices).
export async function obnovSpojeni() {
  if (pripojeno()) return true;
  try {
    if (zarizeni) { await spoj(zarizeni); return true; }
    if (navigator.bluetooth && navigator.bluetooth.getDevices) {
      const devs = await navigator.bluetooth.getDevices();
      for (const d of devs) {
        try { await spoj(d); return true; } catch (e) { /* další */ }
      }
    }
  } catch (e) { /* nic */ }
  return false;
}

const pauza = ms => new Promise(r => setTimeout(r, ms));

async function posli(bytes) {
  if (!pripojeno() && !(await obnovSpojeni())) throw new Error('Tiskárna není připojena.');
  const CHUNK = 180;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    const kus = bytes.slice(i, i + CHUNK);
    if (charakteristika.properties.writeWithoutResponse) {
      await charakteristika.writeValueWithoutResponse(kus);
      await pauza(12);
    } else {
      await charakteristika.writeValue(kus);
    }
  }
}

// Převod plátna na ESC/POS rastr (GS v 0) po pruzích.
function canvasNaEscPos(canvas) {
  const w = canvas.width, h = canvas.height;
  const ctx = canvas.getContext('2d');
  const px = ctx.getImageData(0, 0, w, h).data;
  const bw = Math.ceil(w / 8);
  const out = [0x1b, 0x40]; // init
  const PRUH = 128;
  for (let y0 = 0; y0 < h; y0 += PRUH) {
    const ph = Math.min(PRUH, h - y0);
    out.push(0x1d, 0x76, 0x30, 0x00, bw & 0xff, bw >> 8, ph & 0xff, ph >> 8);
    for (let y = y0; y < y0 + ph; y++) {
      for (let bx = 0; bx < bw; bx++) {
        let b = 0;
        for (let bit = 0; bit < 8; bit++) {
          const x = bx * 8 + bit;
          if (x < w) {
            const i = (y * w + x) * 4;
            const lum = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
            if (px[i + 3] > 128 && lum < 140) b |= 0x80 >> bit;
          }
        }
        out.push(b);
      }
    }
  }
  out.push(0x1b, 0x64, 0x04); // posun papíru o 4 řádky
  return new Uint8Array(out);
}

export async function tiskniCanvas(canvas) {
  await posli(canvasNaEscPos(canvas));
}

export async function testTisku(kreslic) {
  await tiskniCanvas(kreslic());
}
