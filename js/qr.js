// Generátor QR kódů (bajtový režim, opravy chyb úrovně M) a QR Platba (SPAYD).
// Podle veřejně popsaného algoritmu ISO/IEC 18004 (inspirováno knihovnou qrcodegen, MIT).

const ECC_M_KODOVYCH = [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28];
const BLOKU_M = [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49];

function pocetModulu(ver) {
  let r = (16 * ver + 128) * ver + 64;
  if (ver >= 2) { const n = Math.floor(ver / 7) + 2; r -= (25 * n - 10) * n - 55; if (ver >= 7) r -= 36; }
  return r;
}
const datovychBajtu = ver => Math.floor(pocetModulu(ver) / 8) - ECC_M_KODOVYCH[ver] * BLOKU_M[ver];

// ---- Reed-Solomon nad GF(256) ----
function rsNasob(x, y) {
  let z = 0;
  for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11D); z ^= ((y >>> i) & 1) * x; }
  return z & 0xFF;
}
function rsDelitel(stupen) {
  const r = new Array(stupen).fill(0); r[stupen - 1] = 1;
  let root = 1;
  for (let i = 0; i < stupen; i++) {
    for (let j = 0; j < r.length; j++) { r[j] = rsNasob(r[j], root); if (j + 1 < r.length) r[j] ^= r[j + 1]; }
    root = rsNasob(root, 0x02);
  }
  return r;
}
function rsZbytek(data, delitel) {
  const r = delitel.map(() => 0);
  for (const b of data) {
    const f = b ^ r.shift(); r.push(0);
    delitel.forEach((c, i) => { r[i] ^= rsNasob(c, f); });
  }
  return r;
}

// Vrací matici modulů (pole řádků s true = černá)
export function qrMatice(text) {
  const data = [...new TextEncoder().encode(text)];
  let ver = 1;
  for (; ver <= 40; ver++) {
    const bitu = 4 + (ver <= 9 ? 8 : 16) + data.length * 8;
    if (bitu <= datovychBajtu(ver) * 8) break;
  }
  if (ver > 40) throw new Error('Text je pro QR kód příliš dlouhý.');
  const kapacita = datovychBajtu(ver) * 8;
  // bitový proud
  const bb = [];
  const pridej = (val, len) => { for (let i = len - 1; i >= 0; i--) bb.push((val >>> i) & 1); };
  pridej(4, 4); pridej(data.length, ver <= 9 ? 8 : 16);
  data.forEach(b => pridej(b, 8));
  pridej(0, Math.min(4, kapacita - bb.length));
  pridej(0, (8 - bb.length % 8) % 8);
  for (let p = 0xEC; bb.length < kapacita; p ^= 0xEC ^ 0x11) pridej(p, 8);
  const bajty = [];
  for (let i = 0; i < bb.length; i += 8) { let v = 0; for (let j = 0; j < 8; j++) v = (v << 1) | bb[i + j]; bajty.push(v); }

  // bloky + opravné kódy, prokládání
  const nBloku = BLOKU_M[ver], eccLen = ECC_M_KODOVYCH[ver];
  const surovych = Math.floor(pocetModulu(ver) / 8);
  const kratkych = nBloku - surovych % nBloku;
  const kratkaDelka = Math.floor(surovych / nBloku);
  const delitel = rsDelitel(eccLen);
  const bloky = [];
  for (let i = 0, k = 0; i < nBloku; i++) {
    const dat = bajty.slice(k, k + kratkaDelka - eccLen + (i < kratkych ? 0 : 1));
    k += dat.length;
    const ecc = rsZbytek(dat, delitel);
    if (i < kratkych) dat.push(0);
    bloky.push(dat.concat(ecc));
  }
  const vysledek = [];
  for (let i = 0; i < bloky[0].length; i++) {
    bloky.forEach((b, j) => { if (i !== kratkaDelka - eccLen || j >= kratkych) vysledek.push(b[i]); });
  }

  // matice
  const size = ver * 4 + 17;
  const M = Array.from({ length: size }, () => new Array(size).fill(false));
  const F = Array.from({ length: size }, () => new Array(size).fill(false));
  const nastav = (x, y, c) => { M[y][x] = c; F[y][x] = true; };
  for (let i = 0; i < size; i++) { nastav(6, i, i % 2 === 0); nastav(i, 6, i % 2 === 0); }
  const vyhledavac = (x, y) => {
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const d = Math.max(Math.abs(dx), Math.abs(dy)), xx = x + dx, yy = y + dy;
      if (xx >= 0 && xx < size && yy >= 0 && yy < size) nastav(xx, yy, d !== 2 && d !== 4);
    }
  };
  vyhledavac(3, 3); vyhledavac(size - 4, 3); vyhledavac(3, size - 4);
  // zarovnávací vzory
  const pozice = [];
  if (ver > 1) {
    const n = Math.floor(ver / 7) + 2;
    const krok = ver === 32 ? 26 : Math.ceil((ver * 4 + 4) / (n * 2 - 2)) * 2;
    pozice.push(6);
    for (let i = 0, p = size - 7; i < n - 1; i++, p -= krok) pozice.splice(1, 0, p);
  }
  pozice.forEach((a, i) => pozice.forEach((b, j) => {
    if ((i === 0 && j === 0) || (i === 0 && j === pozice.length - 1) || (i === pozice.length - 1 && j === 0)) return;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) nastav(a + dx, b + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }));
  const formatBity = maska => {
    const data = (0 << 3) | maska; // úroveň M = 0b00
    let rem = data;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    return ((data << 10) | rem) ^ 0x5412;
  };
  const kresliFormat = maska => {
    const bits = formatBity(maska), b = i => ((bits >>> i) & 1) !== 0;
    for (let i = 0; i <= 5; i++) nastav(8, i, b(i));
    nastav(8, 7, b(6)); nastav(8, 8, b(7)); nastav(7, 8, b(8));
    for (let i = 9; i < 15; i++) nastav(14 - i, 8, b(i));
    for (let i = 0; i < 8; i++) nastav(size - 1 - i, 8, b(i));
    for (let i = 8; i < 15; i++) nastav(8, size - 15 + i, b(i));
    nastav(8, size - 8, true);
  };
  kresliFormat(0); // rezervace
  if (ver >= 7) {
    let rem = ver;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1F25);
    const bits = (ver << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const bit = ((bits >>> i) & 1) !== 0, a = size - 11 + i % 3, bb2 = Math.floor(i / 3);
      nastav(a, bb2, bit); nastav(bb2, a, bit);
    }
  }
  // data cik-cak
  let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) for (let j = 0; j < 2; j++) {
      const x = right - j, upward = ((right + 1) & 2) === 0, y = upward ? size - 1 - vert : vert;
      if (!F[y][x] && i < vysledek.length * 8) { M[y][x] = ((vysledek[i >>> 3] >>> (7 - (i & 7))) & 1) !== 0; i++; }
    }
  }
  // masky
  const maskuj = m => {
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      if (F[y][x]) continue;
      let inv;
      switch (m) {
        case 0: inv = (x + y) % 2 === 0; break;
        case 1: inv = y % 2 === 0; break;
        case 2: inv = x % 3 === 0; break;
        case 3: inv = (x + y) % 3 === 0; break;
        case 4: inv = (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0; break;
        case 5: inv = x * y % 2 + x * y % 3 === 0; break;
        case 6: inv = (x * y % 2 + x * y % 3) % 2 === 0; break;
        default: inv = ((x + y) % 2 + x * y % 3) % 2 === 0;
      }
      if (inv) M[y][x] = !M[y][x];
    }
  };
  const penale = () => {
    let r = 0;
    const radek = get => {
      let run = 0, barva = null;
      const hist = [];
      for (let k = 0; k < size; k++) {
        const c = get(k);
        if (c === barva) { run++; if (run === 5) r += 3; else if (run > 5) r++; }
        else { hist.push(run); barva = c; run = 1; }
      }
      hist.push(run);
      // vzor 1:1:3:1:1 se 4 světlými okolo (zjednodušeně)
      const s = Array.from({ length: size }, (_, k) => get(k) ? 1 : 0).join('');
      r += ((s.match(/(?=10111010000)/g) || []).length + (s.match(/(?=00001011101)/g) || []).length) * 40;
    };
    for (let y = 0; y < size; y++) radek(k => M[y][k]);
    for (let x = 0; x < size; x++) radek(k => M[k][x]);
    for (let y = 0; y < size - 1; y++) for (let x = 0; x < size - 1; x++) {
      const c = M[y][x]; if (c === M[y][x + 1] && c === M[y + 1][x] && c === M[y + 1][x + 1]) r += 3;
    }
    let cerne = 0; M.forEach(rr => rr.forEach(c => { if (c) cerne++; }));
    const celkem = size * size;
    r += (Math.ceil(Math.abs(cerne * 20 - celkem * 10) / celkem) - 1) * 10;
    return r;
  };
  let nejlepsi = 0, min = Infinity;
  for (let m = 0; m < 8; m++) {
    maskuj(m); kresliFormat(m);
    const p = penale(); if (p < min) { min = p; nejlepsi = m; }
    maskuj(m);
  }
  maskuj(nejlepsi); kresliFormat(nejlepsi);
  return M;
}

// Vykreslení na plátno (bílý okraj 4 moduly)
export function qrCanvas(text, modul = 6) {
  const M = qrMatice(text), n = M.length, okraj = 4;
  const c = document.createElement('canvas');
  c.width = c.height = (n + okraj * 2) * modul;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  ctx.fillStyle = '#000';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (M[y][x]) ctx.fillRect((x + okraj) * modul, (y + okraj) * modul, modul, modul);
  return c;
}

// ---- QR Platba (Česká bankovní asociace, formát SPAYD) ----
// Převod českého čísla účtu „předčíslí-číslo/banka“ na IBAN
export function ibanZUctu(ucet) {
  const s = String(ucet || '').replace(/\s/g, '').toUpperCase();
  if (/^CZ\d{22}$/.test(s)) return s;
  const m = s.match(/^(?:(\d{1,6})-)?(\d{2,10})\/(\d{4})$/);
  if (!m) return null;
  const bban = m[3] + (m[1] || '').padStart(6, '0') + m[2].padStart(10, '0');
  const cislo = bban + '123500'; // C=12, Z=35, 00
  let zb = 0; for (const ch of cislo) zb = (zb * 10 + +ch) % 97;
  return 'CZ' + String(98 - zb).padStart(2, '0') + bban;
}
const bezDiakritiky = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[–—]/g, '-').replace(/[^\x20-\x7E]/g, '').replace(/\*/g, ' ').slice(0, 60);
export function spayd({ ucet, castka, vs, zprava }) {
  const iban = ibanZUctu(ucet);
  if (!iban) return null;
  const p = ['SPD', '1.0', 'ACC:' + iban, 'AM:' + Number(castka).toFixed(2), 'CC:CZK'];
  if (vs) p.push('X-VS:' + String(vs).replace(/\D/g, '').slice(0, 10));
  if (zprava) p.push('MSG:' + bezDiakritiky(zprava));
  return p.join('*');
}
