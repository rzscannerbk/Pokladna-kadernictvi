# Pokladna Kadeřnictví (PWA s EET 2.0)

Pokladna pro malé kadeřnictví běží na Android tabletu v Chromu. Umí markování z ceníku, hotovost, kartu i QR a tisk účtenek. Tržby rovnou eviduje v EET 2.0.

## Jak to funguje
- **Data:** vše leží jen v tabletu (IndexedDB). Zálohu stáhnete v Nastavení → Záloha dat.
- **EET:** tablet zprávu sám podepíše pokladním certifikátem a odešle ji finanční správě. Rozhraní EET 2.0 dovoluje volání přímo z prohlížeče, takže není potřeba žádný server.
- **Bez internetu:** doklad se uloží a do EET se dopošle automaticky, jakmile je spojení zpět. Hlavička hlídá zákonnou lhůtu 48 hodin.
- **Tisk:** Bluetooth termotiskárna 58 mm (ESC/POS, např. GOOJPRT PT-210). Účtenka se tiskne jako obrázek, takže diakritika vyjde správně. Náhradní cestou je systémový tisk Androidu.
- **Soukromý klíč** certifikátu se uloží jako neexportovatelný klíč WebCrypto, z tabletu ho nejde vytáhnout.

## Zprovoznění
1. Nasaďte na HTTPS (GitHub Pages / Firebase Hosting). Bluetooth i offline režim vyžadují HTTPS.
2. Na tabletu otevřete v Chromu a zvolte „Přidat na plochu“.
3. Podnikatelka v DIS+ (MOJE daně → Online finanční úřad → EET) aktivuje EET, založí evidenční jednotku (provozovnu) a vygeneruje pokladní certifikát (.p12 + heslo).
4. V Nastavení vyplní hlavičku účtenky, číslo evidenční jednotky a nahraje certifikát.
5. Klepne na „Otestovat spojení“ (ověřovací režim, nic se neeviduje). Potom přepne Prostředí na **Ostrý provoz**.
6. Spáruje tiskárnu: Nastavení → Vybrat tiskárnu → Zkušební tisk.

## Termíny EET 2.0
Pilotní provoz začíná 1. 1. 2027, ostrý provoz s pokutami 1. 2. 2027.

## Struktura
- `index.html`: rozhraní a styly
- `js/app.js`: pokladna, doklady, přehled, nastavení, fronta EET
- `js/eet.js`: import certifikátu, podpis a odeslání tržby
- `js/printer.js`: Web Bluetooth + ESC/POS rastr
- `js/uctenka.js`: vykreslení účtenky
- `js/db.js`: IndexedDB
- `vendor/eet/`: knihovna [@finitoapp/eet-client](https://github.com/finitoapp/eet-client) (MIT), převedená z TypeScriptu do JS
- `sw.js`: offline cache (při změně souborů zvyšte verzi `CACHE`)
