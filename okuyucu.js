// PDF okuyucu: metin katmanındaki parçaları satır ve hücrelere ayırır, belge türünü ve alanları etiketlerinden bulur.
// Girdi: sayfalar = [[{s, x, y, w, h}]] (y yukarıdan aşağı artar). Çıktı: [{b, sayfa, alan: {"ci.qty": "12000", ...}, not: [...]}]
(function (root) {
  const E = root.Evrak ?? (typeof require !== "undefined" ? require("./kurallar.js") : null);
  const KAT = { "İ": "i", "I": "i", "ı": "i", "Ş": "s", "ş": "s", "Ğ": "g", "ğ": "g", "Ü": "u", "ü": "u", "Ö": "o", "ö": "o", "Ç": "c", "ç": "c" };
  const kat = s => s.replace(/[İIıŞşĞğÜüÖöÇç]/g, h => KAT[h]).toLowerCase(); // uzunluk değişmez
  const PARA = /\b(EUR(?!\.\s?1\b)|USD|GBP|TRY|CHF)\b/, INCO = /\b(EXW|FCA|FAS|FOB|CFR|CIF|CPT|CIP|DAP|DPU|DDP)\b/;
  const AY = { oca: 1, jan: 1, sub: 2, feb: 2, mar: 3, nis: 4, apr: 4, may: 5, haz: 6, jun: 6, tem: 7, jul: 7, agu: 8, aug: 8, eyl: 9, sep: 9, eki: 10, oct: 10, kas: 11, nov: 11, ara: 12, dec: 12 };

  function satirlar(p) {
    const l = [];
    for (const i of p.filter(i => i.s.trim()).sort((a, b) => a.y - b.y || a.x - b.x)) {
      const r = l.find(r => Math.abs(r.y - i.y) < Math.min(r.h, i.h) * 0.45);
      r ? (r.p.push(i), r.h = Math.max(r.h, i.h)) : l.push({ y: i.y, h: i.h, p: [i] });
    }
    return l.sort((a, b) => a.y - b.y).map(r => {
      const c = [];
      for (const i of r.p.sort((a, b) => a.x - b.x)) {
        const o = c.at(-1), ara = o ? i.x - o.x2 : 0;
        if (o && ara < i.h * 0.75) { o.s += (ara > i.h * 0.12 && !/\s$/.test(o.s) ? " " : "") + i.s; o.x2 = Math.max(o.x2, i.x + i.w); }
        else c.push({ s: i.s, x: i.x, x2: i.x + i.w });
      }
      // sabit aralıklı metinde sütunlar boşlukla ayrılır
      const h = c.flatMap(q => { const en = (q.x2 - q.x) / Math.max(q.s.length, 1); let k = 0; return q.s.split(/(\s{3,})/).map(t => { const x = q.x + k * en; k += t.length; return { s: t.trim(), x, x2: x + t.length * en }; }).filter(t => t.s); });
      return { y: r.y, h: r.h, c: h, t: h.map(q => q.s).join("  ") };
    });
  }

  function tarihOku(s) {
    const k = kat(s); let m, y, a, g;
    if ((m = k.match(/\b(\d{4})[-./](\d{1,2})[-./](\d{1,2})\b/))) [, y, a, g] = m;
    else if ((m = k.match(/\b(\d{1,2})[-./](\d{1,2})[-./](\d{4}|\d\d)\b/))) { [, g, a, y] = m; if (+a > 12) [g, a] = [a, g]; }
    else if ((m = k.match(/\b(\d{1,2})(?:st|nd|rd|th)?[\s.-]+([a-z]{3})[a-z]*[\s.,-]+(\d{4})\b/)) && AY[m[2]]) [g, a, y] = [m[1], AY[m[2]], m[3]];
    else if ((m = k.match(/\b([a-z]{3})[a-z]*\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/)) && AY[m[1]]) [a, g, y] = [AY[m[1]], m[2], m[3]];
    else return null;
    if (+y < 100) y = 2000 + +y;
    const t = new Date(Date.UTC(+y, +a - 1, +g));
    return t.getUTCMonth() === +a - 1 && t.getUTCDate() === +g ? t.toISOString().slice(0, 10) : null;
  }
  function sayiOku(s, birim) {
    const m = String(s).match(/\d[\d.,' ]*\d|\d/); if (!m) return null;
    const n = E.sayi(m[0].replace(/[' ]/g, ""), birim); return n == null ? null : String(+n.toFixed(birim ? 6 : 2));
  }

  const BASLIK = [["exd", /export (accompanying|declaration)|cikis beyannamesi/], ["gb", /gumruk beyannamesi|beyanname taslagi|customs declaration|import declaration/], ["co", /certificate of origin|mense sahadetnamesi|\bform a\b/], ["atr", /\ba\.? ?tr\b/], ["eur", /\beur[. -]?(1|med)\b/], ["sup", /supplier.?s.? declaration|tedarikci beyani/],
    ["phy", /phytosanitary|bitki saglik/], ["hlt", /(health|veterinary|sanitary) certificate|saglik sertifikasi/], ["ana", /(certificate of|test) analysis|analysis (certificate|report)|quality certificate|certificate of quality|analiz (raporu|sertifikasi|belgesi)|kalite sertifikasi/], ["vgm", /verified gross mass|\bvgm\b|weight (certificate|note)|tarti (belgesi|fisi)|kantar/], ["fum", /fumigation|fumigasyon|ilaclama/], ["gzt", /inspection (certificate|report)|certificate of inspection|gozetim/],
    ["ce", /(declaration|certificate) of conformity|uygunluk (beyani|belgesi)/], ["nav", /freight invoice|navlun faturasi/], ["arr", /arrival notice|varis ihbari/], ["ord", /delivery order|\bordino\b|teslim emri/], ["ben", /beneficiary.?s.? (certificate|declaration)|lehtar beyani/], ["pol", /bill of exchange|kambiyo policesi/], ["soz", /(sales|sale|purchase) contract|satis sozlesmesi/], ["gr", /goods rece(ived|ipt)|warehouse count|depo (sayim|teslim|kabul|giris)|mal kabul/], ["pi", /pro ?-?forma|purchase order|siparis (formu|belgesi|emri)/], ["pl", /packing list|ceki listesi|paketleme listesi/], ["bl", /bill of lading|konsimento|sea ?waybill|air ?waybill|\bcmr\b|\bcim\b|consignment note|hava yuk senedi|deniz yuk senedi|tasima senedi/], ["ins", /insurance (policy|certificate)|certificate of insurance|sigorta (police|sertifika)|insurance/], ["lc", /letter of credit|documentary credit|akreditif|\bmt ?700\b/], ["ci", /commercial invoice|ticari fatura|\binvoice\b|\bfatura\b/]];
  const TASIMA = [["awb", /air ?waybill|hava (konsimento|yuk senedi)/], ["cim", /\bcim\b|rail(way)? consignment|demiryolu/], ["cmr", /\bcmr\b|road consignment|karayolu/], ["swb", /sea ?waybill|deniz yuk senedi/]];
  // Sayfanın büyük puntolu ilk satırı: tanınmayan belge öncekinin devamı sanılmasın
  function baslik(R) { const h = R.map(r => r.h).sort((a, b) => a - b)[R.length >> 1] ?? 0, r = R.slice(0, 5).filter(r => r.h > h * 1.3 && /\p{L}{3}/u.test(r.t) && r.t.length < 90).sort((a, b) => b.h - a.h)[0]; return r?.t.replace(/\s+/g, " ").trim() ?? null; }
  function tur(R) {
    const ust = R.slice(0, 25), en = Math.max(0, ...ust.map(r => r.h));
    for (const l of [ust.filter(r => r.h > en * 0.9 && r.t.length < 90).slice(0, 4), R.slice(0, 6).filter(r => r.t.length < 70)])
      for (const r of l) for (const [b, d] of BASLIK) if (d.test(kat(r.t)) && !/\b(no|number|date|tarih|numara\w*)\b/.test(kat(r.t))) return b;
    return R.filter(r => /^:?\d\d[a-z]?:/i.test(r.t)).length > 5 ? "lc" : null;
  }

  const L = {
    lcdate: /^(date of issue|issue date|issued on|duzenleme tarihi|acilis tarihi|date)\b/, date: /^(invoice date|declaration date|beyanname tarihi|order date|siparis tarihi|count date|sayim tarihi|fatura tarihi|issue date|date of issue|duzenleme tarihi|police tarihi|date|tarih)\b/,
    onboard: /^(shipped on board|flight date|date of taking over|taking over date|on board date|laden on board|date of shipment|shipment date|yukleme tarihi)\b/,
    inv: /^(commercial invoice|invoice|fatura)( ref(erence)?)?\s*(no|number|nr|numarasi|#)\b/, seller: /^(seller|exporter|consignor|manufacturer|uretici|shipper|beneficiary|satici|ihracatci|gonderen|lehtar)\b/, buyer: /^(buyer|importer|applicant|consignee|bill to|sold to|alici|ithalatci|amir)\b/,
    hs: /^(hs|h\.s\.|gtip|g\.t\.i\.p\.?|customs tariff|tariff)\b/, amount: /^(total amount|grand total|invoice total|credit amount|insured (value|amount)|sum insured|amount insured|sigorta bedeli|genel toplam|toplam tutar|currency,? amount|total value|invoice amount|fatura (tutari|bedeli)|declared value|amount|tutar)\b/,
    inco: /^(delivery terms?|terms of delivery|incoterms?|teslim sekli|price terms?|shipping terms?)\b/, net: /^(total )?(net mass|net weight|net agirlik|net kg|net)\b/, gross: /^(total )?(verified gross mass|gross mass|gross weight|brut agirlik|brut kg|gross)\b/,
    pack: /^(total )?(no\.? of packages|number of packages|number of pieces|no\.? of pieces|packages|cartons|koli( sayisi| adedi)?|kap( adedi| sayisi)?|pallets|ctns?)\b/, qty: /^(total )?(quantity|qty|miktar|adet)\b/, price: /^(unit price|birim fiyat|price)\b/,
    cont: /^(container|konteyner)\b/, pol: /^(port of loading|airport of departure|place of (loading|taking over|departure)|teslim alma yeri|loading port|yukleme limani|pol)\b/, pod: /^(port of discharge|airport of destination|place of (delivery|destination)|discharge port|bosaltma limani|varis limani|pod)\b/,
    desc: /^(description of goods|name of produce|product( name)?|goods description|description|goods|mal tanimi|malin cinsi|urun|aciklama|commodity)\b/,
    latest: /^(latest (date of )?shipment|last shipment|son yukleme)\b/, expiry: /^(expiry|date of expiry|expiration|vade|gecerlilik)\b/, days: /^(presentation period|period for presentation|ibraz suresi)\b/, partial: /^(partial shipments?|kismi sevkiyat)\b/, tol: /^(tolerance|tolerans|percentage credit)\b/, cert: /^(movement certificate|dolasim belgesi)\b/,
    org: /^(country of origin|origin country|origin|mense( ulkesi| ulke)?)\b/, fcost: /^(freight (cost|amount|charges?)|navlun (gideri|tutari|bedeli))\b/, icost: /^(insurance (cost|premium)|sigorta (gideri|primi|tutari))\b/, hasar: /^(condition|damage|hasar|durum)\b/
  };
  const DIGER = /^(freight|navlun|notify|vessel|gemi|voyage|payment|odeme|b\/l no|place of|marks|item|phone|tel|address|adres|country)\b/;
  const etiketMi = s => DIGER.test(kat(s)) || Object.values(L).some(d => d.test(kat(s)));

  function bul(R, d, uygun = s => s.trim() || null) {
    for (let i = 0; i < R.length; i++) for (let j = 0; j < R[i].c.length; j++) {
      const c = R[i].c[j], m = kat(c.s).match(d); if (!m) continue;
      const kalan = c.s.slice(m[0].length).replace(/^[^:]{0,24}:\s*|^\s*[#.:-]+\s*|^\s*\([^)]*\)\s*/, "").trim();
      if (kalan && uygun(kalan) != null) return uygun(kalan);
      const sag = R[i].c[j + 1];
      if (sag && !etiketMi(sag.s)) { const u = uygun(sag.s.replace(/^:\s*/, "")); if (u != null) return u; continue; }
      if (sag && j === 0 && R[i].c.length > 2) continue; // tablo başlığı: tablo() okur
      for (const r of R.slice(i + 1, i + 4)) { // değer etiketin altında olabilir
        if (r.y - R[i].y > R[i].h * 5) break;
        const a = r.c.find(q => q.x < c.x2 + 4 && q.x2 > c.x - 4 && Math.abs(q.x - c.x) < 60);
        if (a) { if (etiketMi(a.s)) break; const u = uygun(a.s); if (u != null) return u; }
      }
    }
    return null;
  }

  function tablo(R) {
    const T = [["desc", L.desc], ["hs", L.hs], ["price", L.price], ["qty", L.qty], ["net", L.net], ["gross", L.gross], ["pack", L.pack], ["amount", /^(line total|total|amount|toplam|tutar)\b/]];
    const i = R.findIndex(r => r.c.filter(c => T.some(t => t[1].test(kat(c.s)))).length >= 3); if (i < 0) return null;
    const S = R[i].c.map(c => ({ k: T.find(t => t[1].test(kat(c.s)))?.[0], x: c.x, x2: c.x2, s: c.s })), kolon = c => { const o = S.filter(s => c.x < s.x2 && c.x2 > s.x); return (o.length === 1 ? o[0] : [...S].sort((a, b) => Math.abs((a.x + a.x2 - c.x - c.x2) / 2) - Math.abs((b.x + b.x2 - c.x - c.x2) / 2))[0]).k; };
    const say = ["qty", "price", "amount", "net", "gross", "pack"], kalem = []; let top = null, son = R[i].y, basHs = false;
    for (const r of R.slice(i + 1)) {
      if (r.y - son > r.h * 6) break;
      const toplam = /^(grand )?(total|toplam|genel toplam)\b/.test(kat(r.c[0].s)), o = {};
      for (const c of r.c) { const k = kolon(c); if (!k) continue; const v = say.includes(k) ? (/^[^\d]{0,6}\d[\d.,' ]*\s*[a-z%]*\.?$/i.test(c.s) ? sayiOku(c.s, k === "price") : null) : c.s; if (v != null) o[k] = o[k] && !say.includes(k) ? o[k] + " " + v : v; if (say.includes(k)) o["_" + k] = c.s; }
      const adet = say.filter(k => o[k] != null).length;
      if (toplam) { top = o; const n = r.c.filter(c => /\d/.test(c.s)); if (n.length && S.some(s => s.k === "amount")) top.amount = sayiOku(n.at(-1).s); break; }
      if (adet && adet >= S.filter(s => say.includes(s.k)).length / 2) { kalem.push(o); son = r.y; }
      else if (kalem.length && o.desc && r.c.length === 1 && r.y - son < r.h * 3 && !etiketMi(o.desc)) { kalem.at(-1).desc = (kalem.at(-1).desc ?? "") + " " + o.desc; son = r.y; }
      else if (kalem.length) break;
    }
    if (!kalem.length) return null;
    const f = { n: kalem.length, metin: S.map(s => s.s).join(" ") + " " + kalem.map(k => Object.values(k).join(" ")).join(" ") };
    for (const k of say) { const v = kalem.map(o => o[k]).filter(x => x != null); if (!v.length && !top?.[k]) continue; if (k === "price") { if (new Set(v).size === 1) f.price = v[0]; } else f[k] = top?.[k] ?? String(+v.reduce((a, b) => a + +b, 0).toFixed(2)); }
    f.desc = kalem.map(o => o.desc).filter(Boolean).join(" + "); f.hs = [...new Set(kalem.map(o => o.hs).filter(Boolean))].join(", ");
    return f;
  }

  const birim = s => /\b(kgs?|kilogram|kilo)\b/.test(kat(s)) ? "kg" : /\b(pcs?|pieces?|adet)\b/.test(kat(s)) ? "pcs" : null;
  function swift(R) { // MT700: ":32B:" ya da "32B:" ile başlayan alanlar
    const a = {}; let k = null;
    for (const r of R) { const m = r.t.match(/^\s*:?F?(\d\d[A-Z]?)\s*:\s*(.*)$/i); if (m) { k = m[1].toUpperCase(); a[k] = [m[2].trim()].filter(Boolean); } else if (k) a[k].push(r.t.trim()); }
    if (Object.keys(a).length < 5) return null;
    // "32B: Currency Code, Amount" gibi açıklama satırı varsa değer onun altındadır
    for (const q in a) if (a[q].length > 1 && /^(date|currency|applicant|beneficiary|port|latest|description|period|partial|percentage|form|documentary|sequence|available|place|goods|loading|additional|documents)\b/i.test(a[q][0])) a[q] = a[q].slice(1);
    return a;
  }
  const swiftTarih = s => { const m = (s ?? "").match(/\b(\d\d)(\d\d)(\d\d)(?!\d)/); return m ? tarihOku(`20${m[1]}-${m[2]}-${m[3]}`) : tarihOku(s ?? ""); };

  const EK = E.EK?.EK ?? {};
  function belge(b, R) {
    if (EK[b] && b !== "gb") return ekOku(b, R);
    const f = {}, not = [], koy = (k, v) => { if (v != null && v !== "" && f[k] == null) f[k] = v; };
    const tum = R.map(r => r.t).join("\n"), ad = s => s.replace(/^(name|unvan)\s*:\s*/i, "").replace(/\s{2,}.*$/, "").trim() || null;
    const teslim = s => { const m = s.match(new RegExp(INCO.source + "[\\s,]+(?!incoterms)([\\p{L}][\\p{L} .'-]*)?", "iu")); return m ? [m[1].toUpperCase(), (m[2] ?? "").trim().replace(/\s+(incoterms|port|limani?)\b.*$/i, "")] : null; };
    const w = b === "lc" ? swift(R) : null;
    if (w) {
      koy("lc.date", swiftTarih(w["31C"]?.join(" "))); koy("sart.expiry", swiftTarih(w["31D"]?.join(" "))); koy("sart.latest", swiftTarih(w["44C"]?.join(" ")));
      koy("lc.seller", w["59"]?.find(x => !/^\//.test(x))); koy("lc.buyer", w["50"]?.[0]); koy("lc.pol", w["44E"]?.[0]); koy("lc.pod", w["44F"]?.[0]);
      const t = w["32B"]?.join(" ") ?? "", c = t.match(/(EUR|USD|GBP|TRY|CHF)\s*([\d.,]+)/); if (c) { koy("lc.cur", c[1]); koy("lc.amount", sayiOku(c[2].replace(/,$/, ""))); }
      const p = w["43P"]?.join(" "); if (p) koy("sart.partial", /not|prohib|forbid/i.test(p) ? "no" : "yes");
      const g = w["48"]?.join(" ").match(/\d+/); if (g) koy("sart.days", g[0]);
      if (w["39A"]) koy("sart.about", /\b10\s*\/\s*10\b/.test(w["39A"].join(" ")) ? "10" : "0");
      const mal = w["45A"] ?? []; koy("lc.desc", mal[0]?.replace(/^\+\s*/, "")); malMetni(mal.join("\n"));
    } else {
      if (b === "bl") koy("bl.date", bul(R, L.onboard, tarihOku) ?? bul(R, L.date, tarihOku)); else koy(b + ".date", bul(R, b === "lc" ? L.lcdate : L.date, tarihOku));
      if (["ci", "pl", "gb"].includes(b)) koy(b + ".inv", bul(R, L.inv, s => /\d/.test(s) && tarihOku(s) == null ? s.split(/\s{2,}/)[0].trim() : null));
      if (["lc", "pi", "ci", "pl", "gb"].includes(b)) { koy(b + ".seller", bul(R, L.seller, ad)); koy(b + ".buyer", bul(R, L.buyer, ad)); }
      const t = b === "ins" ? null : tablo(R);
      if (t) {
        for (const k of { pi: ["desc", "hs", "qty", "price", "amount"], ci: ["desc", "hs", "qty", "price", "amount"], pl: ["desc", "qty", "net", "gross", "pack"], bl: ["desc", "gross", "pack"], lc: ["desc", "qty", "price", "amount"], gb: ["desc", "hs", "qty", "amount", "net", "gross", "pack"], gr: ["qty", "pack"] }[b]) koy(b + "." + k, t[k]);
        if (["ci", "pi"].includes(b)) koy("sart.unit", birim(t.metin));
        if (t.n > 1) not.push({ tr: `${t.n} kalem var; miktar ve tutar toplandı, birim fiyat yalnızca hepsi aynıysa alındı.`, en: `${t.n} line items; quantities and amounts were summed, the unit price is kept only if all match.` });
      }
      if (["lc", "pi", "ci", "gb"].includes(b)) {
        const i = bul(R, L.inco, s => teslim(s)) ?? teslim(tum); if (i) { koy(b + ".inco", i[0]); koy(b + ".place", i[1]); }
        koy(b + ".cur", (bul(R, L.amount, s => s.match(PARA)?.[0] ?? null) ?? tum.match(PARA)?.[0]));
      }
      if (["pi", "ci", "lc", "ins", "gb"].includes(b)) koy(b + ".amount", bul(R, L.amount, s => /\d/.test(s) ? sayiOku(s) : null));
      if (["pi", "ci", "gb"].includes(b)) koy(b + ".org", bul(R, L.org, s => s.replace(/[^\p{L} .']/gu, "").trim() || null));
      if (["pi", "ci", "gb"].includes(b)) koy(b + ".hs", bul(R, L.hs, s => s.match(/\d{4}[\d. ]*/)?.[0].trim() ?? null));
      if (["pl", "bl", "gb"].includes(b)) { koy(b + ".gross", bul(R, L.gross, s => sayiOku(s))); koy(b + ".pack", bul(R, L.pack, s => sayiOku(s))); koy(b + ".cont", (tum.match(/\b[A-Z]{3}[UJZ][ -]?\d{6}[ -]?\d\b/)?.[0] ?? null)); }
      if (b === "pl" || b === "gb") { koy(b + ".net", bul(R, L.net, s => sayiOku(s))); koy(b + ".qty", bul(R, L.qty, s => sayiOku(s))); }
      if (b === "gb") for (const k of ["fcost", "icost"]) koy("gb." + k, bul(R, L[k], s => sayiOku(s)));
      if (b === "gr") { koy("gr.qty", bul(R, L.qty, s => sayiOku(s))); koy("gr.pack", bul(R, L.pack, s => sayiOku(s))); const h = bul(R, L.hasar); if (h) koy("gr.clean", /hasarsiz|no damage|undamaged|good|yok|none/.test(kat(h)) ? "yes" : /hasar|damage/.test(kat(h)) ? "no" : null); }
      if (b === "lc" || b === "bl") { const lim = s => s.split(/,|\s{2,}/)[0].trim() || null; koy(b + ".pol", bul(R, L.pol, lim)); koy(b + ".pod", bul(R, L.pod, lim)); }
      if (b !== "ins" && b !== "gr") koy(b + ".desc", bul(R, L.desc));
      if (b === "bl") { const u = R.slice(0, 8).map(r => kat(r.t)).join("\n"); koy("bl.tur", TASIMA.find(q => q[1].test(u))?.[0] ?? "bl"); koy("bl.freight", kat(tum).match(/freight[\s:]+(prepaid|collect)/)?.[1]); if (/clean on board|clean shipped|apparent good order/.test(kat(tum))) koy("bl.clean", "yes"); }
      if (b === "ins") { koy("ins.cur", tum.match(PARA)?.[0]); koy("ins.clause", (tum.match(/clauses?\s*\(?\s*([ABC])\b\)?/i) ?? tum.match(/\bICC\s*\(?\s*([ABC])\b/i))?.[1].toUpperCase()); }
      if (b === "ci") { const c = bul(R, L.cert); if (c) koy("sart.cert", /a\.?tr/i.test(c) ? "atr" : /eur\.?\s?1/i.test(c) ? "eur1" : null); }
      if (b === "lc") {
        koy("sart.latest", bul(R, L.latest, tarihOku)); koy("sart.expiry", bul(R, L.expiry, tarihOku)); koy("sart.days", bul(R, L.days, s => s.match(/\d+/)?.[0] ?? null));
        koy("sart.partial", bul(R, L.partial, s => /not|prohib|forbid|yasak/.test(kat(s)) ? "no" : /allow|permit|serbest/.test(kat(s)) ? "yes" : null));
        koy("sart.about", bul(R, L.tol, s => /\b10\b/.test(s) ? "10" : /none|yok|\b0\b/.test(kat(s)) ? "0" : null)); malMetni(tum);
      }
    }
    if (b === "lc") koy("sart.pay", "lc");
    return { alan: f, not };
    function malMetni(t) {
      const u = "(kgs?|kilograms?|pcs?|pieces?|adet)", q = t.match(new RegExp("(\\d[\\d.,]*)\\s*" + u + "\\b", "i")), p = t.match(new RegExp("(?:EUR|USD|GBP|TRY|CHF)\\s*(\\d[\\d.,]*\\d|\\d)\\s*(?:per|\\/)\\s*" + u, "i"));
      if (q) { koy("lc.qty", sayiOku(q[1])); koy("sart.unit", birim(q[2])); } if (p) koy("lc.price", sayiOku(p[1], true));
      const i = teslim(t); if (i) { koy("lc.inco", i[0]); koy("lc.place", i[1]); }
    }
  }

  const OKU = {
    date: R => bul(R, L.date, tarihOku), inv: R => bul(R, L.inv, s => /\d/.test(s) && tarihOku(s) == null ? s.split(/\s{2,}/)[0].trim() : null), hs: R => bul(R, L.hs, s => s.match(/\d{4}[\d. ]*/)?.[0].trim() ?? null), org: R => bul(R, L.org, s => s.replace(/[^\p{L} .']/gu, "").trim() || null),
    qty: R => bul(R, L.qty, s => sayiOku(s)), net: R => bul(R, L.net, s => sayiOku(s)), gross: R => bul(R, L.gross, s => sayiOku(s)), pack: R => bul(R, L.pack, s => sayiOku(s)), price: R => bul(R, L.price, s => sayiOku(s, true)), amount: R => bul(R, L.amount, s => /\d/.test(s) ? sayiOku(s) : null),
    cur: (R, t) => bul(R, L.amount, s => s.match(PARA)?.[0] ?? null) ?? t.match(PARA)?.[0], cont: (R, t) => t.match(/\b[A-Z]{3}[UJZ][ -]?\d{6}[ -]?\d\b/)?.[0], desc: R => bul(R, L.desc), pol: R => bul(R, L.pol, s => s.split(/,|\s{2,}/)[0].trim() || null), pod: R => bul(R, L.pod, s => s.split(/,|\s{2,}/)[0].trim() || null)
  };
  function ekOku(b, R) {
    const t = R.map(r => r.t).join("\n"), f = {}, T = tablo(R) ?? {}, ad = s => s.replace(/^(name|unvan)\s*:\s*/i, "").replace(/\s{2,}.*$/, "").trim() || null, i = t.match(new RegExp(INCO.source + "[\\s,]+(?!incoterms)([\\p{L}][\\p{L} .'-]*)?", "iu"));
    for (const a of EK[b].f) { const v = T[a] || (a === "seller" || a === "buyer" ? bul(R, L[a], ad) : a === "inco" ? i?.[1].toUpperCase() : a === "place" ? i?.[2]?.trim().replace(/\s+(incoterms|port|limani?)\b.*$/i, "") : OKU[a](R, t)); if (v != null && v !== "") f[b + "." + a] = v; }
    return { alan: f, not: T.n > 1 ? [{ tr: `${T.n} kalem var; miktar ve ağırlıklar toplandı.`, en: `${T.n} line items; quantities and weights were summed.` }] : [] };
  }

  function oku(sayfalar, yon) {
    const g = [];
    sayfalar.forEach((p, i) => {
      const R = satirlar(p); if (!R.length) return;
      let b = tur(R); if (b === "exd" && yon !== "ith") b = "gb"; const o = g.at(-1), bs = baslik(R);
      const tt = r => TASIMA.find(q => q[1].test(r.slice(0, 8).map(x => kat(x.t)).join("\n")))?.[0], no = r => bul(r, L.inv, s => /\d/.test(s) && tarihOku(s) == null ? s.split(/\s{2,}/)[0].trim() : null);
      const ayri = o && b && b === o.b && ((b === "bl" && tt(R) && tt(o.R) && tt(R) !== tt(o.R)) || (no(R) && no(o.R) && no(R) !== no(o.R))); // aynı türden ikinci belge
      if (o && !ayri && (b ? b === o.b : !bs || bs === o.baslik)) { const y = (o.R.at(-1)?.y ?? 0) + 200; o.R.push(...R.map(r => ({ ...r, y: r.y + y }))); o.sayfa.push(i + 1); }
      else g.push({ b, R, baslik: bs, sayfa: [i + 1] });
    });
    return g.map(o => ({ b: o.b, baslik: o.baslik, sayfa: o.sayfa, R: o.R, ...(o.b ? belge(o.b, o.R) : { alan: {}, not: [] }) }));
  }
  const API = { oku, belge, tarihOku, satirlar };
  if (typeof module !== "undefined" && module.exports) module.exports = API; else root.Okuyucu = API;
})(globalThis);
