// Başka programlarla dosya alışverişi: e-Fatura (UBL-TR XML), Excel, CSV ve takvim dosyası.
// Hiçbir yere bağlanmaz; yalnız dosya okur ve dosya üretir. xlsx için dış kütüphane kullanılmaz.
(function (root) {
  const KAT = { "İ": "i", "I": "i", "ı": "i", "Ş": "s", "ş": "s", "Ğ": "g", "ğ": "g", "Ü": "u", "ü": "u", "Ö": "o", "ö": "o", "Ç": "c", "ç": "c" };
  const kat = s => String(s ?? "").replace(/[İIıŞşĞğÜüÖöÇç]/g, h => KAT[h]).toLowerCase().replace(/[^a-z0-9%]+/g, " ").trim();
  const metin = new TextEncoder(), coz = new TextDecoder();

  // ---- zip ve xlsx
  const CRC = (() => { const t = new Uint32Array(256); for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[i] = c; } return t; })();
  const crc = b => { let c = ~0; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };
  function zipYaz(dosyalar) { // sıkıştırmasız
    const yerel = [], merkez = []; let yer = 0;
    for (const [ad, icerik] of dosyalar) {
      const a = metin.encode(ad), v = metin.encode(icerik), h = new DataView(new ArrayBuffer(30)), c = new DataView(new ArrayBuffer(46)), k = crc(v);
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x800, true); h.setUint16(12, 0x21, true); h.setUint32(14, k, true); h.setUint32(18, v.length, true); h.setUint32(22, v.length, true); h.setUint16(26, a.length, true);
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x800, true); c.setUint16(14, 0x21, true); c.setUint32(16, k, true); c.setUint32(20, v.length, true); c.setUint32(24, v.length, true); c.setUint16(28, a.length, true); c.setUint32(42, yer, true);
      yerel.push(new Uint8Array(h.buffer), a, v); merkez.push(new Uint8Array(c.buffer), a); yer += 30 + a.length + v.length;
    }
    const boy = merkez.reduce((t, x) => t + x.length, 0), s = new DataView(new ArrayBuffer(22));
    s.setUint32(0, 0x06054b50, true); s.setUint16(8, dosyalar.length, true); s.setUint16(10, dosyalar.length, true); s.setUint32(12, boy, true); s.setUint32(16, yer, true);
    const hep = [...yerel, ...merkez, new Uint8Array(s.buffer)], o = new Uint8Array(yer + boy + 22); let p = 0;
    for (const x of hep) { o.set(x, p); p += x.length; }
    return o;
  }
  async function zipOku(tampon) {
    const v = new DataView(tampon), o = {}; let e = tampon.byteLength - 22;
    while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw "hata";
    let p = v.getUint32(e + 16, true), toplam = 0;
    for (let i = v.getUint16(e + 10, true); i--;) {
      const yontem = v.getUint16(p + 10, true), sik = v.getUint32(p + 20, true), acik = v.getUint32(p + 24, true), an = v.getUint16(p + 28, true), yer = v.getUint32(p + 42, true), ad = coz.decode(new Uint8Array(tampon, p + 46, an));
      p += 46 + an + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
      if (!/\.(xml|rels)$/.test(ad)) continue;
      if ((toplam += acik) > 80e6) throw "boyut";
      const bas = yer + 30 + v.getUint16(yer + 26, true) + v.getUint16(yer + 28, true), ham = new Uint8Array(tampon, bas, sik);
      o[ad] = async () => coz.decode(yontem ? await new Response(new Blob([ham]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer() : ham);
    }
    return o;
  }
  const xmlOku = s => { const d = new DOMParser().parseFromString(s, "application/xml"); if (d.getElementsByTagName("parsererror").length) throw "xml"; return d; };
  const hepsi = (k, ad) => [...k.getElementsByTagNameNS("*", ad)];
  const sutunNo = r => [...r.match(/^[A-Z]+/)[0]].reduce((t, h) => t * 26 + h.charCodeAt(0) - 64, 0) - 1;
  // Hücre sayısını araçtaki sayı okuyucunun yanlış anlamayacağı yazıya çevirir (1.234 ondalıksa 1.2340 olur).
  const sayiYaz = x => { const s = String(Number(Number(x).toPrecision(12))); return /^-?\d+\.\d{3}$/.test(s) ? s + "0" : s; };
  async function xlsxOku(tampon) {
    const z = await zipOku(tampon); if (!z["xl/workbook.xml"]) throw "tur";
    const ort = z["xl/sharedStrings.xml"] ? hepsi(xmlOku(await z["xl/sharedStrings.xml"]()), "si").map(s => hepsi(s, "t").filter(t => t.parentNode.localName !== "rPh").map(t => t.textContent).join("")) : [];
    const bag = Object.fromEntries(hepsi(xmlOku(await z["xl/_rels/workbook.xml.rels"]()), "Relationship").map(r => [r.getAttribute("Id"), r.getAttribute("Target").replace(/^\/?(xl\/)?/, "xl/")]));
    const l = [];
    for (const s of hepsi(xmlOku(await z["xl/workbook.xml"]()), "sheet").slice(0, 12)) {
      const id = [...s.attributes].find(a => a.localName === "id" && a.name !== "sheetId")?.value, d = z[bag[id]]; if (!d) continue;
      const satir = [];
      hepsi(xmlOku(await d()), "row").slice(0, 5000).forEach((r, i) => {
        const y = (+r.getAttribute("r") || i + 1) - 1, c = [];
        [...r.children].forEach((h, j) => {
          const t = h.getAttribute("t"), v = hepsi(h, "v")[0]?.textContent ?? "", ref = h.getAttribute("r");
          c[ref ? sutunNo(ref) : j] = t === "s" ? ort[v] ?? "" : t === "inlineStr" ? hepsi(h, "t").map(q => q.textContent).join("") : t === "str" || t === "e" || t === "b" || v === "" ? v : sayiYaz(v);
        });
        if (y < 5000) satir[y] = Array.from(c, x => String(x ?? "").trim());
      });
      l.push({ ad: s.getAttribute("name"), satir: Array.from(satir, x => x ?? []) });
    }
    return l;
  }
  const xe = s => String(s ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/[&<>"]/g, h => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[h]);
  const harf = i => (i > 25 ? String.fromCharCode(64 + Math.floor(i / 26)) : "") + String.fromCharCode(65 + i % 26);
  // sayfalar: [{ad, satir: [[değer]], gen: [genişlik], bas: başlık satırı sayısı}]; sayı türündeki değer sayı olarak yazılır
  function xlsxYaz(sayfalar) {
    const kok = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', S = "http://schemas.openxmlformats.org/spreadsheetml/2006/main", P = "http://schemas.openxmlformats.org/package/2006", O = "http://schemas.openxmlformats.org/officeDocument/2006/relationships", T = "application/vnd.openxmlformats-officedocument.spreadsheetml.";
    const sayfa = q => `${kok}<worksheet xmlns="${S}"><sheetViews><sheetView workbookViewId="0">${q.bas ? `<pane ySplit="${q.bas}" topLeftCell="A${q.bas + 1}" activePane="bottomLeft" state="frozen"/>` : ""}</sheetView></sheetViews><cols>${(q.gen ?? [24]).map((g, i) => `<col min="${i + 1}" max="${i + 1}" width="${g}" customWidth="1"/>`).join("")}</cols><sheetData>${q.satir.map((r, y) => `<row r="${y + 1}">${r.map((v, x) => v === "" || v == null ? "" : typeof v === "number" ? `<c r="${harf(x)}${y + 1}" s="${Number.isInteger(v) ? 4 : 2}"><v>${v}</v></c>` : `<c r="${harf(x)}${y + 1}" t="inlineStr" s="${y < (q.bas ?? 0) ? 1 : 3}"><is><t xml:space="preserve">${xe(v)}</t></is></c>`).join("")}</row>`).join("")}</sheetData></worksheet>`;
    return zipYaz([
      ["[Content_Types].xml", `${kok}<Types xmlns="${P}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${T}sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${T}styles+xml"/>${sayfalar.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${T}worksheet+xml"/>`).join("")}</Types>`],
      ["_rels/.rels", `${kok}<Relationships xmlns="${P}/relationships"><Relationship Id="rId1" Type="${O}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
      ["xl/workbook.xml", `${kok}<workbook xmlns="${S}" xmlns:r="${O}"><sheets>${sayfalar.map((q, i) => `<sheet name="${xe(q.ad.replace(/[\\/?*[\]:]/g, " ").slice(0, 31))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`],
      ["xl/_rels/workbook.xml.rels", `${kok}<Relationships xmlns="${P}/relationships">${sayfalar.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${O}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${sayfalar.length + 1}" Type="${O}/styles" Target="styles.xml"/></Relationships>`],
      ["xl/styles.xml", `${kok}<styleSheet xmlns="${S}"><numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.00####"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF1B5268"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="5"><xf/><xf fontId="1" fillId="2" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="164" applyNumberFormat="1" applyAlignment="1"><alignment vertical="top" horizontal="left"/></xf><xf numFmtId="49" applyNumberFormat="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf><xf numFmtId="3" applyNumberFormat="1" applyAlignment="1"><alignment vertical="top" horizontal="left"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`],
      ...sayfalar.map((q, i) => [`xl/worksheets/sheet${i + 1}.xml`, sayfa(q)])
    ]);
  }

  // ---- CSV
  function yaziOku(tampon) { try { return new TextDecoder("utf-8", { fatal: true }).decode(tampon); } catch { return new TextDecoder("windows-1254").decode(tampon); } }
  function csvOku(s) {
    s = s.replace(/^\uFEFF/, "").replace(/^sep=.\r?\n/, "");
    const ilk = s.split(/\r?\n/, 1)[0], a = [";", "\t", ","].sort((x, y) => ilk.split(y).length - ilk.split(x).length)[0], l = [[""]]; let t = false;
    for (let i = 0; i < s.length; i++) {
      const c = s[i], r = l.at(-1);
      if (t) { if (c === '"') s[i + 1] === '"' ? (r[r.length - 1] += '"', i++) : t = false; else r[r.length - 1] += c; }
      else if (c === '"' && r.at(-1) === "") t = true; else if (c === a) r.push(""); else if (c === "\n") l.push([""]); else if (c !== "\r") r[r.length - 1] += c;
    }
    return l.map(r => r.map(x => x.trim()));
  }
  // Excel'de formül sayılabilecek hücreler yazı olarak kalsın
  const csvYaz = l => "\uFEFF" + l.map(r => r.map(v => { let s = String(v ?? ""); if (/^[=+@\t]|^-(?![\d.,]+$)/.test(s)) s = "'" + s; return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(";")).join("\r\n");

  // ---- Excel/CSV satırlarını belgelere çevirme
  // Önce özel ad, sonra genel ad aranır; sıra önemlidir.
  const ADLAR = [
    ["price", /birim fiyat|unit price|net fiyat|\bfiyat\b|\bprice\b/], ["place", /teslim yeri|named place|teslimat yeri/], ["inco", /teslim (sekli|sarti)|incoterm|delivery term/],
    ["hs", /\bgtip\b|\bhs\b|\bgtin\b|tarife|commodity code/], ["org", /mense|origin/], ["cur", /para birimi|doviz (cinsi|turu|kodu|birimi)|islem dovizi|currency|\bcur\b|^doviz$/], ["cont", /konteyner no|container (no|number)|^konteyner$|^container$/],
    ["pol", /yukleme limani|port of loading|cikis limani/], ["pod", /bosaltma limani|port of discharge|varis limani/], ["fcost", /navlun (gideri|tutari|bedeli)|freight (cost|amount)/], ["icost", /sigorta (gideri|tutari|bedeli)|insurance (cost|amount)/],
    ["net", /\bnet (kg|agirlik|weight)|net agirligi/], ["gross", /brut|gross/], ["pack", /koli|\bkap (adedi|sayisi)|paket (adedi|sayisi)|cartons|packages/],
    ["date", /fatura tarihi|belge tarihi|irsaliye tarihi|siparis tarihi|invoice date|^tarih$|^date$/], ["inv", /fatura (no|numarasi|seri)|belge no|invoice (no|number)|^fis no/],
    ["buyer", /alici|musteri|cari (unvan|adi|hesap adi|hesap unvani)|buyer|consignee|customer/], ["seller", /satici|tedarikci|ihracatci|seller|supplier|shipper|exporter/],
    ["desc", /mal tanimi|mal cinsi|malzeme (adi|aciklamasi)|stok adi|urun (adi|aciklamasi)|description|\bgoods\b|^aciklama$/],
    ["qty", /miktar|quantity|\bqty\b|^adet$/], ["amount", /tutar|toplam|bedel|amount|total/]
  ];
  const GUN0 = Date.UTC(1899, 11, 30);
  function deger(v, tur) {
    v = String(v ?? "").trim(); if (!v) return "";
    if (tur === "d") {
      if (/^\d{5}(\.\d+)?$/.test(v)) return new Date(GUN0 + Math.floor(+v) * 864e5).toISOString().slice(0, 10);
      const m = v.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})/), i = v.match(/^\d{4}-\d\d-\d\d/); return m ? `${m[3]}-${m[2].padStart(2, 0)}-${m[1].padStart(2, 0)}` : i ? i[0] : "";
    }
    if (Array.isArray(tur)) return tur.find(o => o[0] && o.some(x => kat(x) === kat(v)))?.[0] ?? "";
    return v;
  }
  const yaz = x => String(Number(x.toFixed(6)));
  // baglam: {belge: {kod: [tr, en]}, alan: [[ad, tr, en, tür]], var: (belge, alan) => bool, sart: [[...]], sayi}
  function tabloOku(sayfalar, B) {
    const sonuc = [], etiket = s => { const k = kat(s); if (!k) return null; return B.alan.find(q => kat(q[1]) === k || kat(q[2]) === k)?.[0] ?? ADLAR.find(q => q[1].test(k))?.[0] ?? null; };
    const kayit = (ad, ham, not) => { const yap = b => ({ alan: Object.fromEntries(Object.entries(ham).filter(([a]) => B.var(b, a)).map(([a, v]) => [`${b}.${a}`, deger(v, B.alan.find(q => q[0] === a)?.[3])]).filter(q => q[1] !== "")), not }); return { yer: ad, yap, ...yap("ci"), b: "ci" }; };
    for (const { ad, satir } of sayfalar) {
      const dolu = satir.filter(r => r.some(Boolean)); if (!dolu.length) continue;
      // 1) aracın kendi tablosu: üst satırda belge adları
      const y = dolu.slice(0, 8).findIndex(r => r.slice(1).filter(c => Object.values(B.belge).some(q => q.some(x => kat(x) === kat(c)))).length >= 2);
      if (y >= 0) {
        dolu[y].forEach((c, x) => {
          const b = x && Object.keys(B.belge).find(k => B.belge[k].some(q => kat(q) === kat(c))); if (!b) return;
          const alan = {}; for (const r of dolu.slice(y + 1)) { const q = B.alan.find(q => kat(q[1]) === kat(r[0]) || kat(q[2]) === kat(r[0])); if (q && B.var(b, q[0])) { const v = deger(r[x], q[3]); if (v) alan[`${b}.${q[0]}`] = v; } }
          if (Object.keys(alan).length) sonuc.push({ b, yer: `${ad}, ${c}`, alan, not: [] });
        });
        continue;
      }
      const sartlar = dolu.map(r => [B.sart.find(q => kat(q[1]) === kat(r[0]) || kat(q[2]) === kat(r[0])), r[1]]).filter(q => q[0] && q[1]);
      if (/^(sartlar|terms)$/.test(kat(ad)) && sartlar.length) { sonuc.push({ b: "sart", yer: ad, alan: Object.fromEntries(sartlar.map(([q, v]) => ["sart." + q[0], deger(v, q[3])]).filter(q => q[1])), not: [] }); continue; }
      // 2) liste: bir satırda en az üç bilinen başlık, altında kalemler
      const h = dolu.slice(0, 15).findIndex(r => new Set(r.map(etiket).filter(Boolean)).size >= 3 && r.filter(Boolean).length >= 3);
      if (h >= 0 && dolu[h + 1]) {
        const kol = {}; dolu[h].forEach((c, x) => { const a = etiket(c); if (a && !(a in kol)) kol[a] = x; });
        const kalem = dolu.slice(h + 1).filter(r => (kol.desc == null || r[kol.desc]) && !/^(genel )?toplam/.test(kat(r[0]))), grup = {};
        for (const r of kalem) (grup[kol.inv != null ? r[kol.inv] || "–" : "–"] ??= []).push(r);
        const adet = Object.keys(grup).length;
        for (const [no, l] of Object.entries(grup).slice(0, 20)) {
          const ham = {}, not = [];
          for (const a in kol) {
            const v = l.map(r => r[kol[a]] ?? "").filter(Boolean);
            if (["qty", "amount", "net", "gross", "pack"].includes(a) && l.length > 1) { const t = v.map(x => B.sayi(x)); if (v.length && t.every(x => x != null)) ham[a] = yaz(t.reduce((p, x) => p + x, 0)); }
            else if (new Set(v).size === 1) ham[a] = v[0];
            else if (v.length) not.push({ tr: `${B.alan.find(q => q[0] === a)?.[1] ?? a} kalemlere göre değişiyor, boş bırakıldı.`, en: `${B.alan.find(q => q[0] === a)?.[2] ?? a} differs between lines, left empty.` });
          }
          if (l.length > 1) not.unshift({ tr: `${l.length} kalem var; miktar, tutar ve ağırlık toplandı.`, en: `${l.length} lines; quantity, amount and weight were added up.` });
          if (adet > 1) not.unshift({ tr: `Dosyada ${adet} ayrı fatura var. Aktarmak istediğini seçili bırak, ötekileri “Aktarma” yap.`, en: `The file holds ${adet} invoices. Keep the one you want and set the others to “Do not import”.` });
          const k = kayit(adet > 1 ? `${ad}, ${no}` : ad, ham, not); if (Object.keys(k.alan).length) { if (sonuc.some(q => q.liste)) Object.assign(k, { b: null, alan: {} }); sonuc.push({ ...k, liste: true }); }
        }
        continue;
      }
      // 3) alt alta "etiket | değer"
      const ham = {}; for (const r of dolu) { const i = r.findIndex(Boolean), a = etiket(r[i]), v = r.slice(i + 1).find(Boolean); if (a && v && !(a in ham)) ham[a] = v; }
      if (Object.keys(ham).length >= 3) sonuc.push(kayit(ad, ham, []));
    }
    return sonuc;
  }

  // ---- e-Fatura (UBL-TR). İhracat profilinde asıl alıcı BuyerCustomerParty içindedir.
  function efatura(s, sayi) {
    const d = xmlOku(s), F = d.documentElement.localName === "Invoice" ? d.documentElement : hepsi(d, "Invoice")[0]; if (!F) throw "efatura";
    const cocuk = (k, ...yol) => yol.reduce((l, ad) => l.flatMap(x => [...x.children].filter(c => c.localName === ad)), [k]), ilk = (k, ...yol) => cocuk(k, ...yol)[0]?.textContent.trim() ?? "";
    const taraf = ad => { const p = cocuk(F, ad, "Party")[0]; if (!p) return ""; return ilk(p, "PartyName", "Name") || ilk(p, "PartyLegalEntity", "RegistrationName") || [ilk(p, "Person", "FirstName"), ilk(p, "Person", "FamilyName")].join(" ").trim(); };
    const kalem = cocuk(F, "InvoiceLine"), alan = {}, not = [], koy = (a, v) => { if (v) alan["ci." + a] = v; }, tek = l => { l = [...new Set(l.filter(Boolean))]; return l.length === 1 ? l[0] : ""; };
    const say = v => /^-?\d+(\.\d+)?$/.test(v) ? sayiYaz(v) : v, topla = l => l.length && l.every(x => /^-?\d+(\.\d+)?$/.test(x)) ? sayiYaz(l.reduce((t, x) => t + Number(x), 0)) : "";
    koy("inv", ilk(F, "ID")); koy("date", ilk(F, "IssueDate").slice(0, 10)); koy("cur", ilk(F, "DocumentCurrencyCode")); koy("seller", taraf("AccountingSupplierParty")); koy("buyer", taraf("BuyerCustomerParty") || taraf("AccountingCustomerParty"));
    koy("amount", say(ilk(F, "LegalMonetaryTotal", "PayableAmount"))); koy("desc", tek(kalem.map(k => ilk(k, "Item", "Name")))); koy("org", tek(kalem.map(k => ilk(k, "Item", "OriginCountry", "Name"))));
    const birim = kalem.map(k => cocuk(k, "InvoicedQuantity")[0]?.getAttribute("unitCode") ?? "");
    if (new Set(birim).size <= 1) koy("qty", topla(kalem.map(k => ilk(k, "InvoicedQuantity")))); else not.push({ tr: "Kalemlerin birimleri farklı, miktar toplanmadı.", en: "Lines use different units, so quantity was not added up." });
    koy("price", tek(kalem.map(k => say(ilk(k, "Price", "PriceAmount")))));
    const tes = [...cocuk(F, "Delivery"), ...kalem.flatMap(k => cocuk(k, "Delivery"))];
    koy("hs", tek(tes.flatMap(t => hepsi(t, "RequiredCustomsID").map(x => x.textContent.trim()))));
    koy("inco", tek(tes.flatMap(t => cocuk(t, "DeliveryTerms", "ID").filter(x => (x.getAttribute("schemeID") ?? "INCOTERMS").toUpperCase() === "INCOTERMS").map(x => x.textContent.trim().toUpperCase()))));
    koy("place", tek(tes.map(t => ilk(t, "DeliveryAddress", "CityName"))));
    const kap = topla(tes.flatMap(t => hepsi(t, "ActualPackage").flatMap(p => cocuk(p, "Quantity").map(x => x.textContent.trim())))), yol = { 1: ["denizyolu", "sea"], 2: ["demiryolu", "rail"], 3: ["karayolu", "road"], 4: ["havayolu", "air"] }[tek(tes.flatMap(t => hepsi(t, "TransportModeCode").map(x => x.textContent.trim())))];
    if (kalem.length > 1) not.push({ tr: `Faturada ${kalem.length} kalem var; miktarlar toplandı, kalemlere göre değişen bilgi boş kaldı.`, en: `The invoice has ${kalem.length} lines; quantities were added up and details that differ were left empty.` });
    if (kap || yol) not.push({ tr: `e-Faturada ayrıca ${[kap && `kap adedi ${kap}`, yol && `taşıma şekli ${yol[0]}`].filter(Boolean).join(", ")} yazıyor; çeki listesi ve taşıma belgesiyle karşılaştır.`, en: `The e-invoice also shows ${[kap && `${kap} packages`, yol && `transport by ${yol[1]}`].filter(Boolean).join(", ")}; compare with the packing list and transport document.` });
    return { b: "ci", yer: "e-Fatura", alan, not, profil: ilk(F, "ProfileID") };
  }

  // ---- Takvim (.ics): tüm gün olay, 2 gün önce hatırlatma
  function ics(olaylar, damga = new Date()) {
    const e = s => String(s).replace(/[\\;,]/g, "\\$&").replace(/\r?\n/g, "\\n"), g = d => new Date(d * 864e5).toISOString().slice(0, 10).replace(/-/g, "");
    const kir = s => { const l = []; let b = ""; for (const h of s) { if (metin.encode(b + h).length > 73) { l.push(b); b = " "; } b += h; } return [...l, b].join("\r\n"); };
    return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Evrak kontrolu//TR", "CALSCALE:GREGORIAN", ...olaylar.flatMap(o => ["BEGIN:VEVENT", `UID:${e(o.id)}@evrak-kontrol`, `DTSTAMP:${damga.toISOString().replace(/[-:]|\.\d+/g, "")}`, `DTSTART;VALUE=DATE:${g(o.gun)}`, `DTEND;VALUE=DATE:${g(o.gun + 1)}`, kir("SUMMARY:" + e(o.ad)), "TRANSP:TRANSPARENT", "BEGIN:VALARM", "ACTION:DISPLAY", kir("DESCRIPTION:" + e(o.ad)), "TRIGGER:-P2D", "END:VALARM", "END:VEVENT"]), "END:VCALENDAR", ""].join("\r\n");
  }
  const API = { xlsxOku, xlsxYaz, csvOku, csvYaz, yaziOku, tabloOku, efatura, ics };
  if (typeof module !== "undefined" && module.exports) module.exports = API; else root.Baglanti = API;
})(typeof globalThis !== "undefined" ? globalThis : this);
