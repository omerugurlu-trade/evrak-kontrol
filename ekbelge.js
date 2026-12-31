// Ek belgeler ve taşıma belgesi türleri. kurallar.js ile ithalat.js'in kontrolEt çıktısına eklenir.
// Her ek belge, ortak alanları (ağırlık, koli, fatura no, menşe...) ana belgelerle karşılaştırılarak tek satırlık sonuç üretir.
(function (root) {
  const E = root.Evrak ?? require("./kurallar.js"), I = E.ITH ?? require("./ithalat.js"), { sayi, gun } = E;
  // f: alanlar; ihr / ith: düzeltmeyi yapacak birim (yoksa o yönde sunulmaz)
  const B = (tr, en, f, ihr, ith) => ({ tr, en, f: f.split(" "), ihr, ith });
  const EK = {
    soz: B("Satış sözleşmesi", "Sales contract", "date seller buyer desc org qty price amount cur inco place", "satis", "satinalma"),
    gb: B("Gümrük beyannamesi", "Customs declaration", "date inv seller buyer desc hs org qty amount cur inco net gross pack cont", "gumruk"),
    exd: B("AB çıkış beyannamesi", "EU export declaration", "date inv seller buyer desc hs org qty amount cur inco net gross pack cont", null, "tedarikci"),
    atr: B("A.TR", "A.TR", "date inv seller buyer desc gross pack", "gumruk", "tedarikci"),
    eur: B("EUR.1", "EUR.1", "date inv seller buyer desc org gross pack", "gumruk", "tedarikci"),
    co: B("Menşe şahadetnamesi", "Certificate of origin", "date inv seller buyer desc hs org qty gross pack", "gumruk", "tedarikci"),
    sup: B("Tedarikçi beyanı", "Supplier's declaration", "date inv desc org", "satis", "tedarikci"),
    phy: B("Bitki sağlık sertifikası", "Phytosanitary certificate", "date seller buyer desc org net pack cont", "gumruk", "tedarikci"),
    hlt: B("Sağlık sertifikası", "Health certificate", "date seller buyer desc org net gross pack cont", "gumruk", "tedarikci"),
    ana: B("Analiz / kalite sertifikası", "Analysis / quality certificate", "date inv desc qty net", "depo", "tedarikci"),
    gzt: B("Gözetim raporu", "Inspection certificate", "date inv desc qty net gross pack cont", "depo", "tedarikci"),
    vgm: B("Tartı belgesi (VGM)", "Weight certificate (VGM)", "date gross cont", "depo", "tedarikci"),
    fum: B("Fumigasyon belgesi", "Fumigation certificate", "date desc pack cont", "depo", "tedarikci"),
    ce: B("Uygunluk beyanı (CE)", "Declaration of conformity (CE)", "date seller desc", "satis", "tedarikci"),
    nav: B("Navlun faturası", "Freight invoice", "date amount cur gross cont pol pod", "acente", "acente"),
    arr: B("Varış ihbarı", "Arrival notice", "date desc gross pack cont pol pod", null, "acente"),
    ord: B("Ordino (teslim emri)", "Delivery order", "date desc gross pack cont", null, "acente"),
    ben: B("Lehtar beyanı", "Beneficiary's certificate", "date inv desc", "finans", "tedarikci"),
    pol: B("Kambiyo poliçesi", "Bill of exchange", "date inv amount cur", "finans", "finans")
  };
  const TASIMA = {
    bl: { tr: "Konşimento", en: "Bill of lading", yol: "sea", md: "20(a)(iii)" }, swb: { tr: "Deniz yük senedi", en: "Sea waybill", yol: "sea", md: "21(a)(iii)" }, awb: { tr: "Hava konşimentosu", en: "Air waybill", yol: "air", md: "23(a)(iv)" },
    cmr: { tr: "CMR (karayolu)", en: "CMR (road)", yol: "road", md: "24(a)(iii)" }, cim: { tr: "CIM (demiryolu)", en: "CIM (rail)", yol: "rail", md: "24(a)(iii)" }
  };
  const AD = { inv: ["Fatura no", "Invoice no"], seller: ["Satıcı", "Seller"], buyer: ["Alıcı", "Buyer"], desc: ["Mal tanımı", "Goods"], hs: ["GTİP", "HS code"], org: ["Menşe", "Origin"], qty: ["Miktar", "Quantity"], price: ["Birim fiyat", "Unit price"], amount: ["Tutar", "Amount"], cur: ["Para birimi", "Currency"], inco: ["Teslim şekli", "Delivery term"], place: ["Teslim yeri", "Named place"], net: ["Net kg", "Net kg"], gross: ["Brüt kg", "Gross kg"], pack: ["Koli", "Packages"], cont: ["Konteyner", "Container"], pol: ["Yükleme yeri", "Place of loading"], pod: ["Boşaltma yeri", "Place of discharge"] };
  const SAYI = ["qty", "price", "amount", "net", "gross", "pack"], HAFIF = ["seller", "buyer", "desc", "pol", "pod", "place"];
  const KAYNAK = { net: ["pl"], gross: ["pl", "bl"], pack: ["pl", "bl"], cont: ["pl", "bl"], pol: ["bl"], pod: ["bl"] };
  const sade = v => String(v ?? "").replace(/[İı]/g, "I").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9%]+/g, " ").trim(), bit = v => sade(v).replace(/ /g, "");
  const secili = d => (d.sart.ek ?? "").split(",").filter(k => EK[k]);
  const iz = dil => ({ tr: dil === "tr", n: x => x.toLocaleString(dil === "tr" ? "tr-TR" : "en-GB", { maximumFractionDigits: 4 }), t: g => new Date(g * 864e5).toLocaleDateString(dil === "tr" ? "tr-TR" : "en-GB", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" }) });
  const TUT = { tr: "Belgeler arası tutarlılık", en: "Consistency between documents" };
  const cikti = (id, ad, durum, m, hucre, duzelt, dep, dayanak = TUT) => ({ id, ad, dayanak, durum, hucre, dep, m: dil => m(iz(dil)), duzelt: duzelt ? dil => duzelt(iz(dil)) : null });

  function ekKontrol(d, yon) {
    const set = yon === "ith" ? I : E, ek = secili(d).filter(k => EK[k][yon]), l = [], ad = b => EK[b] && !(b === "gb" && yon === "ith") ? EK[b] : set.BELGE[b];
    const N = (b, a) => sayi(d[b]?.[a], a === "price"), dolu = (b, a) => d[b] && a in d[b] && (SAYI.includes(a) ? N(b, a) != null : bit(d[b][a]));
    const kelime = v => sade(v).split(" ").filter(w => w.length > 2);
    for (const k of ek) {
      const fark = [], notlar = []; let bakilan = 0;
      for (const a of EK[k].f) {
        if (a === "date" || !dolu(k, a) || (k === "vgm" && a === "gross") || (k === "nav" && ["amount", "cur"].includes(a))) continue;
        const ref = (KAYNAK[a] ?? ["ci", "pi", ...(a === "org" ? ["gb", "co", "eur", "sup", "phy"].filter(x => ek.includes(x) || (x === "gb" && yon === "ith")) : [])]).find(b => b !== k && dolu(b, a)); if (!ref) continue;
        if (a === "buyer" && /TO ORDER|EMRINE/.test(sade(d[k].buyer))) continue;
        bakilan++;
        const x = d[k][a], y = d[ref][a], h = v => v.replace(/\D/g, "");
        const ayni = SAYI.includes(a) ? Math.abs(N(k, a) - N(ref, a)) <= 0.005 : a === "desc" ? kelime(x).some(w => kelime(y).includes(w)) : a === "org" ? I.ulke(x) === I.ulke(y) : a === "hs" ? (u => h(x).slice(0, u) === h(y).slice(0, u))(Math.min(6, h(x).length, h(y).length)) : bit(x) === bit(y);
        if (!ayni) fark.push([a, ref]);
      }
      const t = gun(d[k].date), y = gun(d.bl.date), uy = (hucre, m, f) => notlar.push({ hucre, m, f });
      if (t != null && y != null && t > y) {
        if (["atr", "eur"].includes(k)) uy([k + ".date", "bl.date"], L => L.tr ? `Belge ${L.t(t)}, yükleme ${L.t(y)}.` : `Dated ${L.t(t)}, shipped ${L.t(y)}.`, L => L.tr ? "Yüklemeden sonra düzenlenen belgede “Sonradan Verilmiştir” ibaresi olmalı; müşavire kontrol ettir." : "A certificate issued after shipment should be marked “Issued Retrospectively”; have the broker check.");
        if (["phy", "hlt", "gzt", "vgm", "fum"].includes(k)) uy([k + ".date", "bl.date"], L => L.tr ? `Belge ${L.t(t)}, yükleme ${L.t(y)}.` : `Dated ${L.t(t)}, shipped ${L.t(y)}.`, L => L.tr ? "Bu işlem yüklemeden önce yapılmış olmalı; tarihi belgeyi veren kuruma teyit ettir." : "This is done before shipment; confirm the date with the issuer.");
      }
      if (k === "vgm" && dolu("vgm", "gross") && dolu("pl", "gross")) { bakilan++; if (N("vgm", "gross") <= N("pl", "gross")) uy(["vgm.gross", "pl.gross"], L => L.tr ? `VGM ${L.n(N("vgm", "gross"))} kg, yükün brütü ${L.n(N("pl", "gross"))} kg.` : `VGM ${L.n(N("vgm", "gross"))} kg, cargo gross ${L.n(N("pl", "gross"))} kg.`, L => L.tr ? "VGM, yükle birlikte boş konteynerin ağırlığını da içerir; yükün brütünden büyük olmalı." : "VGM includes the empty container, so it must exceed the cargo's gross weight."); }
      if (k === "nav" && yon === "ith" && dolu("nav", "amount") && dolu("gb", "fcost")) { bakilan++; if ((!d.nav.cur || !d.gb.cur || d.nav.cur === d.gb.cur) && Math.abs(N("nav", "amount") - N("gb", "fcost")) > 0.005) uy(["nav.amount", "gb.fcost"], L => L.tr ? `Navlun faturası ${L.n(N("nav", "amount"))}, beyannamedeki navlun ${L.n(N("gb", "fcost"))}.` : `Freight invoice ${L.n(N("nav", "amount"))}, freight on the declaration ${L.n(N("gb", "fcost"))}.`, L => L.tr ? "Faturayı müşavire gönder; giriş yerinden sonraki taşıma ayrı yazıldıysa kıymete eklenmez." : "Send the invoice to the broker; carriage after the place of entry is not added when shown separately."); }
      const A = { tr: EK[k].tr + " diğer belgelerle uyuşuyor", en: EK[k].en + " agrees with the other documents" };
      if (!fark.length && !notlar.length) { l.push(bakilan ? cikti("ek_" + k, A, "ok", L => L.tr ? `${bakilan} bilgi karşılaştırıldı, fark yok.` : `${bakilan} detail(s) compared, no difference.`, []) : { ...cikti("ek_" + k, A, "yok", L => L.tr ? "Karşılaştırılacak ortak bilgi yok." : "No shared details to compare.", []) }); continue; }
      const kendi = k === "nav" && notlar.length && !fark.length ? "gumruk" : EK[k][yon];
      l.push(cikti("ek_" + k, A, fark.some(([a]) => !HAFIF.includes(a)) ? "rezerv" : "uyari",
        L => [...fark.map(([a, r]) => { const v = b => SAYI.includes(a) ? L.n(N(b, a)) : d[b][a]; return `${AD[a][L.tr ? 0 : 1]}: ${L.tr ? "bu belgede" : "here"} ${v(k)}, ${ad(r)[L.tr ? "tr" : "en"].toLocaleLowerCase(L.tr ? "tr" : "en")}${L.tr ? " kaydında" : ""} ${v(r)}.`; }), ...notlar.map(q => q.m(L))].join(" "),
        [...fark.flatMap(([a, r]) => [k + "." + a, r + "." + a]), ...notlar.flatMap(q => q.hucre)],
        L => [fark.length ? (L.tr ? "Hangisinin doğru olduğunu netleştir, yanlış belgeyi yeniden düzenlet." : "Settle which is right and have the wrong document reissued.") : "", ...notlar.map(q => q.f(L))].filter(Boolean).join(" "), kendi));
    }
    const b = { atr: "atr", eur: "eur1", co: "coo" }, var_ = ["atr", "eur"].filter(k => ek.includes(k) && EK[k].f.some(a => d[k][a]));
    if (var_.length && d.sart.cert && !var_.some(k => b[k] === d.sart.cert)) l.push(cikti("ekcert", { tr: "Seçilen dolaşım belgesi dosyadakiyle aynı", en: "Selected certificate matches the one in the file" }, "uyari", L => L.tr ? `Dosyada ${var_.map(k => EK[k].tr).join(", ")} var, dosya şartlarındaki seçim farklı.` : `The file has ${var_.map(k => EK[k].en).join(", ")}, but the selection under Terms of the file differs.`, ["sart.cert"], L => L.tr ? "Seçimi dosyadaki belgeye göre düzelt." : "Set it to the document in the file.", "gumruk"));
    // Teslim şekli taşıma yoluna uygun mu
    const T = TASIMA[d.bl.tur], inco = d.ci.inco || d.pi.inco, yer = { FOB: "FCA", FAS: "FCA", CFR: "CPT", CIF: "CIP" }[inco];
    if (T && T.yol !== "sea" && inco) l.push(cikti("yoluygun", { tr: "Teslim şekli taşıma yoluna uygun", en: "Delivery term suits the transport mode" }, yer ? "uyari" : "ok", L => yer ? (L.tr ? `${inco} yalnızca deniz ve iç su taşımasında kullanılır, dosyadaki taşıma belgesi: ${T.tr}.` : `${inco} is only for sea and inland waterway transport; the document here is: ${T.en}.`) : L.tr ? `${inco} her taşıma yolunda kullanılabilir.` : `${inco} can be used for any mode.`, yer ? ["ci.inco", "bl.tur"] : [], yer ? L => L.tr ? `Bu taşımada karşılığı ${yer}. Sonraki işlemde böyle anlaş, bu dosyayı karşı tarafla netleştir.` : `The equivalent here is ${yer}. Use it next time and clarify this file with the other party.` : null, yon === "ith" ? "satinalma" : "satis", "Incoterms 2020"));
    return l;
  }
  // Konşimento dışındaki taşıma belgelerinde metin ve dayanak buna göre değişir
  const TR_ = [[/konşimentoda/gi, "taşıma belgesinde"], [/konşimentoyla/gi, "taşıma belgesiyle"], [/konşimentoyu/gi, "taşıma belgesini"], [/konşimentonun/gi, "taşıma belgesinin"], [/konşimento(?!su)/gi, "taşıma belgesi"], [/limanındaki/gi, "yerindeki"], [/liman(ı|lar)?\b/gi, "yer$1"]];
  const cevir = (s, tr) => { if (!tr) return s.replace(/\b(the |a |A |The )?(B\/L|bill of lading)\b/gi, "$1transport document"); for (const [a, b] of TR_) s = s.replace(a, (m, g) => { const y = b.replace("$1", g === "ı" ? "i" : g === "lar" ? "ler" : ""); return m[0] === m[0].toLocaleUpperCase("tr") ? y[0].toLocaleUpperCase("tr") + y.slice(1) : y; }); return s; };
  function sar(set, yon) {
    const eski = set.kontrolEt, O = { ...set.ORNEK }, bl = set.BELGE.bl, ilk = { ...bl };
    const ekbos = () => Object.fromEntries(Object.entries(EK).filter(([k, q]) => q[yon]).map(([k, q]) => [k, Object.fromEntries(q.f.map(a => [a, ""]))]));
    const tam = d => { d = { ...ekbos(), ...d }; d.sart = { ek: "", ...d.sart }; d.bl = { tur: "bl", ...d.bl }; return d; };
    for (const k in O) set.ORNEK[k] = () => tam(O[k]());
    set.kontrolEt = d => {
      const T = TASIMA[d.bl.tur] ?? TASIMA.bl, asil = T === TASIMA.bl; bl.tr = asil ? ilk.tr : T.tr; bl.en = asil ? ilk.en : T.en;
      let x = d; if (yon === "ith" && !asil) x = { ...d, sart: { ...d.sart, mode: T.yol === "sea" ? "sea" : "other", blst: d.sart.blst ? "hand" : "" } };
      const R = eski(x).map(r => { const dy = typeof r.dayanak === "string" ? r.dayanak.replace("20(a)(iii)", T.md) : r.dayanak; if (asil || r.durum === "yok") return { ...r, dayanak: dy };
        return { ...r, dayanak: dy, ad: { tr: cevir(r.ad.tr, true), en: cevir(r.ad.en) }, m: dil => cevir(r.m(dil), dil === "tr"), duzelt: r.duzelt ? dil => cevir(r.duzelt(dil), dil === "tr") : null }; });
      return [...R, ...ekKontrol(d, yon)];
    };
  }
  sar(E, "ihr"); sar(I, "ith");
  const KONU = { ...Object.fromEntries(Object.entries(EK).map(([k, q]) => ["ek_" + k, [q.tr, q.en]])), ekcert: ["Dolaşım belgesi seçimi", "Certificate selection"], yoluygun: ["Taşıma yolu", "Transport mode"] };
  Object.assign(I.KONU, KONU);
  const API = { EK, TASIMA, KONU, secili };
  E.EK = API;
  if (typeof module !== "undefined" && module.exports) module.exports = API;
})(globalThis);
