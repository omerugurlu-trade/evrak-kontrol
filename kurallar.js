// Evrak kontrol kuralları. Sayfadan bağımsızdır: kontrolEt(dosya) her kural için bir sonuç döndürür.
// durum: "ok" | "rezerv" (banka rezervi riski) | "uyari" (düzeltilmeli/teyit edilmeli) | "bilgi" | "yok" (veri eksik ya da kural geçerli değil)
(function (root) {
  const BELGE = {
    lc: { tr: "Akreditif", en: "Letter of credit" }, pi: { tr: "Proforma", en: "Proforma" },
    ci: { tr: "Ticari fatura", en: "Commercial invoice" }, pl: { tr: "Çeki listesi", en: "Packing list" },
    bl: { tr: "Konşimento", en: "Bill of lading" }, ins: { tr: "Sigorta", en: "Insurance" }
  };

  // "54.000,50", "54,000.50" ve "54000.5" aynı sayıdır. Tek ayırıcıdan sonra 3 hane varsa binliktir (birim fiyat hariç).
  function sayi(v, birimFiyat) {
    let s = String(v ?? "").replace(/[^\d.,-]/g, "");
    if (!/\d/.test(s)) return null;
    const i = Math.max(s.lastIndexOf("."), s.lastIndexOf(","));
    if (i >= 0) {
      const ayirici = s[i], son = s.length - i - 1;
      const tek = s.split(/[.,]/).length === 2, tekrar = s.split(ayirici).length > 2;
      const binlik = tekrar || (tek && son === 3 && !birimFiyat && !/^-?(0|\d{4,})[.,]/.test(s));
      s = binlik ? s.replace(/[.,]/g, "") : s.slice(0, i).replace(/[.,]/g, "") + "." + s.slice(i + 1);
    }
    const n = Number(s);
    return Number.isFinite(n) ? n : null;
  }
  const HARF = { "İ": "I", "ı": "I", "Ş": "S", "ş": "S", "Ğ": "G", "ğ": "G", "Ü": "U", "ü": "U", "Ö": "O", "ö": "O", "Ç": "C", "ç": "C" };
  const sade = v => String(v ?? "").replace(/[İıŞşĞğÜüÖöÇç]/g, h => HARF[h]).toUpperCase().replace(/[^A-Z0-9%]+/g, " ").trim();
  const bitisik = v => sade(v).replace(/ /g, "");
  const gun = v => /^\d{4}-\d\d-\d\d$/.test(v || "") ? Date.parse(v + "T00:00:00Z") / 864e5 : null;
  const tarih = g => new Date(g * 864e5).toISOString().slice(0, 10);
  const esit = (a, b, pay = 0.005) => Math.abs(a - b) <= pay;

  // ISO 6346: 4 harf + 6 rakam + kontrol hanesi
  function konteynerGecerli(no) {
    const s = bitisik(no);
    if (!/^[A-Z]{3}[UJZ]\d{7}$/.test(s)) return false;
    let t = 0;
    for (let i = 0; i < 10; i++) {
      let d = s.charCodeAt(i) - 48;
      if (d > 9) { d = s.charCodeAt(i) - 55; d += Math.floor((d - 1) / 10); } // 11 ve katları atlanır
      t += d * 2 ** i;
    }
    return t % 11 % 10 === Number(s[10]);
  }

  // İbraz için son gün: yükleme + ibraz süresi ile akreditif vadesinden erken olanı (UCP 600 md. 14(c))
  function sonIbraz(d) {
    const yuk = gun(d.bl.date), vade = gun(d.sart.expiry), sure = sayi(d.sart.days) ?? 21;
    if (d.sart.pay !== "lc" || yuk == null) return null;
    return vade == null ? yuk + sure : Math.min(yuk + sure, vade);
  }

  // Konşimento alıcısı: "TO ORDER OF SHIPPER" -> { emir: true, kim: "SHIPPER" }. "TO ORDER" tek başına yükletenin emrine sayılır (ISBP 745 E13)
  function konsinye(v) {
    const s = sade(v); if (!s) return null;
    const emir = /\b(TO (THE )?ORDER|OR ORDER|EMRINE)\b/.test(s);
    let kim = s.replace(/\b(MADE OUT|CONSIGNED|ISSUED)\b/g, " ").replace(/\b(TO )?(THE )?ORDER( OF)?\b|\bOR ORDER\b|\bEMRINE\b|\b(AND )?(BLANK ENDORSED|ENDORSED IN BLANK|BEYAZ CIROLU)\b/g, " ").replace(/\s+/g, " ").replace(/^ ?(TO|THE) /, "").trim();
    if (emir && (!kim || /^(THE )?(SHIPPER|BENEFICIARY|YUKLETEN|LEHTAR|IHRACATCI)(IN)?$/.test(kim))) kim = "SHIPPER";
    if (/^(THE )?(APPLICANT|BUYER|AMIR|ALICI)(IN)?$/.test(kim)) kim = "APPLICANT";
    if (/^(THE )?(ISSUING BANK|OPENING BANK|AMIR BANKA)(NIN)?$/.test(kim)) kim = "BANK";
    return { emir, kim };
  }
  const listeOku = v => { try { const l = JSON.parse(v || "[]"); return Array.isArray(l) ? l.filter(q => q && typeof q.ad === "string").slice(0, 40).map(q => ({ b: String(q.b ?? ""), ad: q.ad, o: String(q.o ?? 0), k: String(q.k ?? 0), h: q.h ? "1" : "" })) : []; } catch { return []; } };
  const nushaYaz = (q, dil) => { const o = sayi(q.o) ?? 0, k = sayi(q.k) ?? 0, l = []; if (o) l.push(dil === "tr" ? `${o} asıl` : `${o} original${o > 1 ? "s" : ""}`); if (k) l.push(dil === "tr" ? `${k} kopya` : `${k} cop${k > 1 ? "ies" : "y"}`); return l.join(dil === "tr" ? ", " : " and ") || (dil === "tr" ? "tam takım" : "full set"); };

  function kontrolEt(d) {
    const S = d.sart, LC = S.pay === "lc", ref = LC ? "lc" : "pi";
    const sonuc = [];
    const N = (b, a) => sayi(d[b][a], a === "price");
    const f = (n, dil) => n == null ? "–" : n.toLocaleString(dil === "tr" ? "tr-TR" : "en-GB", { maximumFractionDigits: 2 });
    const T = (g, dil) => g == null ? "–" : new Date(g * 864e5).toLocaleDateString(dil === "tr" ? "tr-TR" : "en-GB", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });
    // m: dil => metin; duzelt: dil => öneri
    const ekle = (id, ad, dayanak, durum, m, hucre = [], duzelt) => sonuc.push({ id, ad, dayanak, durum, m, hucre, duzelt });
    const yok = (id, ad, dayanak) => ekle(id, ad, dayanak, "yok", dil => dil === "tr" ? "Bu dosyada veri yok ya da kural geçerli değil." : "No data in this file, or the rule does not apply.");
    const iki = (tr, en) => dil => dil === "tr" ? tr(x => f(x, "tr"), g => T(g, "tr")) : en(x => f(x, "en"), g => T(g, "en"));
    const refAd = dil => BELGE[ref][dil];

    // 1 Tutar
    {
      const ad = { tr: "Fatura tutarı limiti aşmıyor", en: "Invoice amount within the credit" }, k = LC ? "UCP 600 md. 18(b), 30" : "Proforma";
      const a = N("ci", "amount"), l = N(ref, "amount"), tol = LC && S.about === "10" ? 0.10 : 0;
      if (a == null || l == null) yok("tutar", ad, k);
      else if (a > l * (1 + tol) + 0.005) ekle("tutar", ad, k, LC ? "rezerv" : "uyari",
        iki((n) => `Fatura ${n(a)}, izin verilen en fazla ${n(l * (1 + tol))}. Fark ${n(a - l * (1 + tol))}.`, (n) => `Invoice is ${n(a)}, the maximum allowed is ${n(l * (1 + tol))}. Over by ${n(a - l * (1 + tol))}.`),
        ["ci.amount", ref + ".amount"], iki(() => LC ? "Faturayı akreditif tutarına indir ya da tutar için akreditif değişikliği iste." : "Fiyatı alıcıyla onaylanan proformaya göre düzelt.", () => LC ? "Reduce the invoice to the credit amount or request an amendment." : "Correct the price to the agreed proforma."));
      else ekle("tutar", ad, k, "ok", iki(n => `Fatura ${n(a)}, limit ${n(l * (1 + tol))}.`, n => `Invoice ${n(a)}, limit ${n(l * (1 + tol))}.`));
    }
    // 2 Hesap
    {
      const ad = { tr: "Miktar × birim fiyat toplamı tutuyor", en: "Quantity × unit price equals the total" }, k = { tr: "Aritmetik", en: "Arithmetic" };
      const kotu = [], bakilan = [];
      for (const b of ["pi", "ci"]) {
        const q = N(b, "qty"), p = N(b, "price"), a = N(b, "amount");
        if (q == null || p == null || a == null) continue;
        bakilan.push(b); if (!esit(q * p, a, 0.011)) kotu.push([b, q * p, a]);
      }
      if (!bakilan.length) yok("hesap", ad, k);
      else if (kotu.length) ekle("hesap", ad, k, "rezerv", dil => kotu.map(([b, h, a]) => dil === "tr" ? `${BELGE[b].tr}: çarpım ${f(h, dil)}, yazan toplam ${f(a, dil)}.` : `${BELGE[b].en}: product is ${f(h, dil)}, stated total is ${f(a, dil)}.`).join(" "),
        kotu.flatMap(([b]) => [b + ".qty", b + ".price", b + ".amount"]), iki(() => "Miktarı, birim fiyatı ya da toplamı düzelt.", () => "Correct the quantity, unit price or total."));
      else ekle("hesap", ad, k, "ok", iki(() => "Toplamlar doğru.", () => "Totals are correct."));
    }
    // 3 Birim fiyat
    {
      const ad = { tr: "Birim fiyat anlaşılan fiyatla aynı", en: "Unit price matches the agreed price" }, k = LC ? "UCP 600 md. 14(d), 18(c)" : "Proforma";
      const p = N("ci", "price"), kars = ["lc", "pi"].filter(b => (LC || b !== "lc") && N(b, "price") != null);
      const kotu = kars.filter(b => !esit(N(b, "price"), p ?? 0, 0.00001));
      if (p == null || !kars.length) yok("fiyat", ad, k);
      else if (kotu.length) ekle("fiyat", ad, k, LC && kotu.includes("lc") ? "rezerv" : "uyari", dil => (dil === "tr" ? `Faturada ${f(p, dil)}; ` : `Invoice shows ${f(p, dil)}; `) + kotu.map(b => `${BELGE[b][dil]} ${f(N(b, "price"), dil)}`).join(", ") + ".",
        ["ci.price", ...kotu.map(b => b + ".price")], iki(() => "Hangi fiyatın geçerli olduğunu satışla netleştir, belgeleri ona göre düzelt.", () => "Confirm the valid price with sales and align the documents."));
      else ekle("fiyat", ad, k, "ok", iki(n => `Hepsinde ${n(p)}.`, n => `All show ${n(p)}.`));
    }
    // 4 Para birimi
    metinEsit("para", { tr: "Para birimi aynı", en: "Same currency" }, "UCP 600 md. 18(a)(iii), 28(f)(i)", "cur", LC ? ["lc", "pi", "ci", "ins"] : ["pi", "ci", "ins"],
      { tr: "Fatura ve sigorta, akreditifin para biriminde olmalı.", en: "The invoice and insurance must be in the currency of the credit." });
    // 5 Miktar: belgeler arası
    {
      const ad = { tr: "Miktar faturada ve çeki listesinde aynı", en: "Same quantity on invoice and packing list" }, k = "UCP 600 md. 14(d)";
      const a = N("ci", "qty"), b = N("pl", "qty");
      if (a == null || b == null) yok("miktar", ad, k);
      else if (!esit(a, b)) ekle("miktar", ad, k, "rezerv", iki(n => `Faturada ${n(a)}, çeki listesinde ${n(b)}. Fark ${n(Math.abs(a - b))}.`, n => `Invoice ${n(a)}, packing list ${n(b)}. Difference ${n(Math.abs(a - b))}.`), ["ci.qty", "pl.qty"],
        iki(() => "Depodan yüklenen miktarı teyit et, yanlış olan belgeyi yeniden düzenle.", () => "Confirm the loaded quantity with the warehouse and reissue the wrong document."));
      else ekle("miktar", ad, k, "ok", iki(n => `İkisinde de ${n(a)}.`, n => `Both show ${n(a)}.`));
    }
    // 6 Miktar: akreditif/proforma
    {
      const ad = { tr: "Miktar siparişe uyuyor", en: "Quantity matches the order" }, k = LC ? "UCP 600 md. 30, 31(a)" : "Proforma";
      const a = N("ci", "qty"), l = N(ref, "qty");
      const tol = !LC ? 0 : S.about === "10" ? 0.10 : S.unit === "kg" ? 0.05 : 0;
      if (a == null || l == null) yok("siparis", ad, k);
      else if (a > l * (1 + tol) + 0.005) ekle("siparis", ad, k, LC ? "rezerv" : "uyari", iki(n => `Faturada ${n(a)}, en fazla ${n(l * (1 + tol))} olabilir.`, n => `Invoice shows ${n(a)}, the maximum is ${n(l * (1 + tol))}.`), ["ci.qty", ref + ".qty"], iki(() => "Fazla miktarı çıkar ya da değişiklik iste.", () => "Remove the excess or request an amendment."));
      else if (a < l * (1 - tol) - 0.005) {
        const serbest = LC && S.partial === "yes";
        ekle("siparis", ad, k, serbest ? "bilgi" : LC ? "rezerv" : "uyari", iki(n => `Faturada ${n(a)}, ${refAd("tr").toLowerCase()} ${n(l)}. ` + (serbest ? "Kısmi sevkiyat serbest, kalan için takip gerekir." : LC ? "Kısmi sevkiyat yasak." : "Eksik sevkiyat."), n => `Invoice ${n(a)}, ${refAd("en").toLowerCase()} ${n(l)}. ` + (serbest ? "Partial shipment is allowed; track the balance." : LC ? "Partial shipment is prohibited." : "Short shipment.")), ["ci.qty", ref + ".qty"],
          serbest ? null : iki(() => "Eksik malı yükle ya da alıcıyla değişiklik üzerinde anlaş.", () => "Ship the balance or agree an amendment with the buyer."));
      } else ekle("siparis", ad, k, "ok", iki(n => `Faturada ${n(a)}, siparişte ${n(l)}.`, n => `Invoice ${n(a)}, order ${n(l)}.`));
    }
    // 7-9 Ağırlık, koli, konteyner
    {
      const ad = { tr: "Brüt ağırlık konşimentoyla aynı", en: "Gross weight matches the bill of lading" }, k = "UCP 600 md. 14(d)";
      const a = N("pl", "gross"), b = N("bl", "gross");
      const devrik = a != null && b != null && a !== b && [...String(a)].sort().join("") === [...String(b)].sort().join("");
      if (a == null || b == null) yok("brut", ad, k);
      else if (!esit(a, b)) ekle("brut", ad, k, "rezerv", iki(n => `Çeki listesinde ${n(a)} kg, konşimentoda ${n(b)} kg.` + (devrik ? " Rakamlar yer değiştirmiş olabilir." : ""), n => `Packing list ${n(a)} kg, bill of lading ${n(b)} kg.` + (devrik ? " Two digits may be swapped." : "")), ["pl.gross", "bl.gross"],
        iki(() => "Tartı kaydına bak; konşimento yanlışsa acenteden düzeltme iste.", () => "Check the weighing record; if the B/L is wrong, ask the carrier's agent to correct it."));
      else ekle("brut", ad, k, "ok", iki(n => `İkisinde de ${n(a)} kg.`, n => `Both show ${n(a)} kg.`));
    }
    {
      const ad = { tr: "Net ağırlık brütten küçük", en: "Net weight is below gross" }, k = { tr: "Mantık kontrolü", en: "Logic check" };
      const a = N("pl", "net"), b = N("pl", "gross");
      if (a == null || b == null) yok("net", ad, k);
      else if (a >= b) ekle("net", ad, k, "uyari", iki(n => `Net ${n(a)} kg, brüt ${n(b)} kg.`, n => `Net ${n(a)} kg, gross ${n(b)} kg.`), ["pl.net", "pl.gross"], iki(() => "Net ve brüt yer değiştirmiş olabilir.", () => "Net and gross may be swapped."));
      else ekle("net", ad, k, "ok", iki(n => `Net ${n(a)} kg, brüt ${n(b)} kg.`, n => `Net ${n(a)} kg, gross ${n(b)} kg.`));
    }
    {
      const ad = { tr: "Koli sayısı konşimentoyla aynı", en: "Package count matches the bill of lading" }, k = "UCP 600 md. 14(d)";
      const a = N("pl", "pack"), b = N("bl", "pack");
      if (a == null || b == null) yok("koli", ad, k);
      else if (a !== b) ekle("koli", ad, k, "rezerv", iki(n => `Çeki listesinde ${n(a)}, konşimentoda ${n(b)}.`, n => `Packing list ${n(a)}, bill of lading ${n(b)}.`), ["pl.pack", "bl.pack"], iki(() => "Yükleme tutanağına bak, yanlış belgeyi düzelt.", () => "Check the loading record and correct the wrong document."));
      else ekle("koli", ad, k, "ok", iki(n => `İkisinde de ${n(a)}.`, n => `Both show ${n(a)}.`));
    }
    metinEsit("konteyner", { tr: "Konteyner numarası aynı", en: "Same container number" }, "UCP 600 md. 14(d)", "cont", ["pl", "bl"], { tr: "Mühür ve yükleme kaydından doğru numarayı teyit et.", en: "Confirm the right number from the seal and loading record." });
    {
      const ad = { tr: "Konteyner numarası geçerli", en: "Container number is valid" }, k = { tr: "ISO 6346 kontrol hanesi", en: "ISO 6346 check digit" };
      const dolu = ["pl", "bl"].filter(b => d[b].cont.trim()), kotu = dolu.filter(b => !konteynerGecerli(d[b].cont));
      if (!dolu.length) yok("hane", ad, k);
      else if (kotu.length) ekle("hane", ad, k, "uyari", dil => kotu.map(b => `${BELGE[b][dil]}: ${d[b].cont}`).join(", ") + (dil === "tr" ? ". Son hane numarayla uyuşmuyor, yazım hatası olabilir." : ". The last digit does not fit the number; likely a typo."), kotu.map(b => b + ".cont"), iki(() => "Numarayı konteyner fotoğrafından yeniden yaz.", () => "Retype the number from the container photo."));
      else ekle("hane", ad, k, "ok", iki(() => "Kontrol hanesi doğru.", () => "Check digit is correct."));
    }
    // 10-11 Mal tanımı
    {
      const ad = { tr: "Mal tanımı faturada karşılık buluyor", en: "Goods description on the invoice corresponds" }, k = LC ? "UCP 600 md. 18(c)" : "Proforma";
      const yuz = v => sade(v).replace(/(\d) ?(PCT|PERCENT|PER CENT)\b/g, "$1%"), l = yuz(d[ref].desc).replace(/\b(OF|AND|THE)\b/g, " "), c = yuz(d.ci.desc);
      const eksik = l.split(" ").filter(w => w && !c.split(" ").includes(w));
      if (!l || !c) yok("tanim", ad, k);
      else if (eksik.length) ekle("tanim", ad, k, LC ? "rezerv" : "uyari", dil => dil === "tr" ? `Faturada bulunmayan sözcükler: ${eksik.join(", ")}.` : `Words missing from the invoice: ${eksik.join(", ")}.`, ["ci.desc", ref + ".desc"], iki(() => "Faturadaki tanımı akreditifteki gibi yaz.", () => "Word the invoice description as in the credit."));
      else ekle("tanim", ad, k, "ok", iki(() => "Tanım uyuyor.", () => "Description corresponds."));
    }
    {
      const ad = { tr: "Diğer belgelerin mal tanımı çelişmiyor", en: "Other descriptions do not conflict" }, k = "UCP 600 md. 14(e)";
      const c = sade(d.ci.desc).split(" ").filter(w => w.length > 2), dolu = ["pl", "bl"].filter(b => sade(d[b].desc));
      const kotu = dolu.filter(b => !sade(d[b].desc).split(" ").some(w => c.includes(w)));
      if (!c.length || !dolu.length) yok("genel", ad, k);
      else if (kotu.length) ekle("genel", ad, k, "uyari", dil => kotu.map(b => BELGE[b][dil]).join(", ") + (dil === "tr" ? ": faturayla ortak bir sözcük yok." : ": no word in common with the invoice."), kotu.map(b => b + ".desc"), iki(() => "Genel ifade kullanılabilir ama aynı malı anlatmalı.", () => "General terms are fine, but must describe the same goods."));
      else ekle("genel", ad, k, "ok", iki(() => "Çelişki yok.", () => "No conflict."));
    }
    // 12-14 Taraflar, referanslar
    metinEsit("satici", { tr: "Satıcı adı aynı", en: "Same seller name" }, LC ? "UCP 600 md. 18(a)(i)" : "Proforma", "seller", LC ? ["lc", "pi", "ci", "pl"] : ["pi", "ci", "pl"], { tr: "Faturayı lehtar, akreditifteki adıyla düzenlemeli.", en: "The beneficiary must issue the invoice under its name in the credit." });
    metinEsit("alici", { tr: "Alıcı adı aynı", en: "Same buyer name" }, LC ? "UCP 600 md. 18(a)(ii)" : "Proforma", "buyer", LC ? ["lc", "pi", "ci", "pl"] : ["pi", "ci", "pl"], { tr: "Fatura, akreditif amirinin adına düzenlenmeli.", en: "The invoice must be made out to the applicant." });
    metinEsit("fatno", { tr: "Fatura numarası aynı", en: "Same invoice number" }, "UCP 600 md. 14(d)", "inv", ["ci", "pl"], { tr: "Çeki listesindeki fatura numarasını düzelt.", en: "Correct the invoice number on the packing list." });
    // 15 GTİP
    metinEsit("gtip", { tr: "GTİP / HS kodu aynı", en: "Same HS code" }, { tr: "Gümrük beyanı tutarlılığı", en: "Customs declaration consistency" }, "hs", ["pi", "ci"], { tr: "Doğru kodu gümrük müşaviriyle teyit et.", en: "Confirm the right code with the customs broker." }, "uyari");
    // 16 Incoterms
    metinEsit("teslim", { tr: "Teslim şekli aynı", en: "Same delivery term" }, LC ? "UCP 600 md. 14(d), 18(c)" : "Incoterms 2020", "inco", LC ? ["lc", "pi", "ci"] : ["pi", "ci"], { tr: "Faturadaki teslim şeklini anlaşmaya göre düzelt.", en: "Correct the term on the invoice to the agreement." });
    metinEsit("yer", { tr: "Teslim yeri aynı", en: "Same named place" }, LC ? "UCP 600 md. 14(d), 18(c)" : "Incoterms 2020", "place", LC ? ["lc", "pi", "ci"] : ["pi", "ci"], { tr: "Teslim yerini belgelerde aynı yaz.", en: "Show the same named place on all documents." });
    const inco = d.ci.inco || d[ref].inco;
    {
      const ad = { tr: "Navlun ibaresi teslim şekline uyuyor", en: "Freight clause fits the delivery term" }, k = "Incoterms 2020";
      const pesin = /^(C|D)/.test(inco);
      if (!inco || !d.bl.freight) yok("navlun", ad, k);
      else if (pesin !== (d.bl.freight === "prepaid")) ekle("navlun", ad, k, "rezerv", iki(() => `${inco} teslimde navlunu ${pesin ? "satıcı" : "alıcı"} öder; konşimentoda "freight ${d.bl.freight}" yazıyor.`, () => `Under ${inco} the ${pesin ? "seller" : "buyer"} pays freight; the B/L says "freight ${d.bl.freight}".`), ["bl.freight", "ci.inco"],
        iki(() => `Acenteden "freight ${pesin ? "prepaid" : "collect"}" ibareli konşimento iste.`, () => `Ask the agent for a B/L marked "freight ${pesin ? "prepaid" : "collect"}".`));
      else ekle("navlun", ad, k, "ok", iki(() => `${inco} ile "freight ${d.bl.freight}" uyumlu.`, () => `"Freight ${d.bl.freight}" fits ${inco}.`));
    }
    {
      const ad = { tr: "Teslim şekli konteyner yüküne uygun", en: "Delivery term suits container cargo" }, k = "Incoterms 2020";
      const yerine = { FOB: "FCA", FAS: "FCA", CFR: "CPT", CIF: "CIP" }[inco];
      if (!inco || !(d.bl.cont.trim() || d.pl.cont.trim())) yok("konteynerli", ad, k);
      else if (yerine) ekle("konteynerli", ad, k, "bilgi", iki(() => `${inco} deniz yoluna özeldir ve konteyner yükü için önerilmez; sonraki satışta ${yerine} düşünülebilir.`, () => `${inco} is a sea-only term and not recommended for containers; consider ${yerine} for the next sale.`), ["ci.inco"]);
      else ekle("konteynerli", ad, k, "ok", iki(() => `${inco} uygun.`, () => `${inco} is suitable.`));
    }
    // 17 Sigorta
    {
      const ad = { tr: "Sigorta bedeli en az %110", en: "Insured for at least 110%" }, k = "UCP 600 md. 28(f)(ii), Incoterms 2020";
      const a = N("ci", "amount"), s = N("ins", "amount"), asil = N(ref, "amount");
      const yeter = asil != null && s != null && asil < a && s >= asil * 1.1 - 0.005; // sorun poliçede değil faturada
      if (!/^CI[FP]$/.test(inco) || a == null) yok("sigorta", ad, k);
      else if (s == null) ekle("sigorta", ad, k, "rezerv", iki(() => `${inco} teslimde sigortayı satıcı yaptırır; dosyada sigorta bedeli yok.`, () => `Under ${inco} the seller insures the goods; no insured value in the file.`), ["ins.amount"], iki(n => `En az ${n(a * 1.1)} tutarında poliçe düzenlet.`, n => `Obtain a policy for at least ${n(a * 1.1)}.`));
      else if (s < a * 1.1 - 0.005) ekle("sigorta", ad, k, "rezerv", iki(n => `Poliçe ${n(s)}, gereken en az ${n(a * 1.1)}.`, n => `Policy is ${n(s)}, at least ${n(a * 1.1)} is required.`), ["ins.amount", "ci.amount"], yeter
          ? iki(n => `Önce fatura tutarını düzelt: ${n(asil)} olursa mevcut poliçe yeterli. Tutar kalacaksa poliçeyi en az ${n(a * 1.1)} yap.`, n => `Fix the invoice amount first: at ${n(asil)} the current policy is enough. If the amount stays, raise the policy to at least ${n(a * 1.1)}.`)
          : iki(n => `Sigortacıdan bedeli ${n(a * 1.1)} ya da üstüne çıkaran zeyilname iste.`, n => `Ask the insurer for an endorsement raising cover to ${n(a * 1.1)} or more.`)), sonuc.at(-1).bekle = yeter;
      else ekle("sigorta", ad, k, "ok", iki(n => `Poliçe ${n(s)}, gereken ${n(a * 1.1)}.`, n => `Policy ${n(s)}, required ${n(a * 1.1)}.`));
    }
    {
      const ad = { tr: "Sigorta teminatı teslim şekline uygun", en: "Insurance cover fits the delivery term" }, k = "Incoterms 2020";
      const c = d.ins.clause;
      if (!/^CI[FP]$/.test(inco) || !c) yok("teminat", ad, k);
      else if (inco === "CIP" && c !== "A") ekle("teminat", ad, k, "uyari", iki(() => `CIP için ICC (A) gerekir, poliçede ICC (${c}) var.`, () => `CIP calls for ICC (A); the policy has ICC (${c}).`), ["ins.clause"], iki(() => "Aksi kararlaştırılmadıysa teminatı ICC (A) yap.", () => "Upgrade to ICC (A) unless agreed otherwise."));
      else ekle("teminat", ad, k, "ok", iki(() => `${inco} için ICC (${c}) yeterli.`, () => `ICC (${c}) is sufficient for ${inco}.`));
    }
    {
      const ad = { tr: "Sigorta yüklemeden sonra başlamıyor", en: "Insurance not dated after shipment" }, k = "UCP 600 md. 28(e)";
      const s = gun(d.ins.date), y = gun(d.bl.date);
      if (s == null || y == null) yok("sigtarih", ad, k);
      else if (s > y) ekle("sigtarih", ad, k, "rezerv", iki((n, t) => `Poliçe ${t(s)}, yükleme ${t(y)}.`, (n, t) => `Policy dated ${t(s)}, shipped ${t(y)}.`), ["ins.date", "bl.date"], iki(() => "Teminatın yükleme gününden önce başladığını gösteren poliçe al.", () => "Obtain a policy showing cover from no later than shipment."));
      else ekle("sigtarih", ad, k, "ok", iki((n, t) => `Poliçe ${t(s)}, yükleme ${t(y)}.`, (n, t) => `Policy ${t(s)}, shipped ${t(y)}.`));
    }
    // 18 Konşimento
    if (LC) {
      metinEsit("yukleme", { tr: "Yükleme limanı akreditifle aynı", en: "Port of loading as in the credit" }, "UCP 600 md. 20(a)(iii)", "pol", ["lc", "bl"], { tr: "Konşimentoda akreditifteki liman yazmalı.", en: "The B/L must show the port named in the credit." });
      metinEsit("bosaltma", { tr: "Boşaltma limanı akreditifle aynı", en: "Port of discharge as in the credit" }, "UCP 600 md. 20(a)(iii)", "pod", ["lc", "bl"], { tr: "Konşimentoda akreditifteki liman yazmalı.", en: "The B/L must show the port named in the credit." });
    }
    {
      const ad = { tr: "Konşimento temiz", en: "Clean bill of lading" }, k = "UCP 600 md. 27";
      if (!d.bl.clean) yok("temiz", ad, k);
      else if (d.bl.clean === "no") ekle("temiz", ad, k, "rezerv", iki(() => "Konşimentoda mal ya da ambalaj kusuru şerhi var.", () => "The B/L carries a clause on defective goods or packaging."), ["bl.clean"], iki(() => "Kusurlu kolileri değiştirip temiz konşimento iste.", () => "Replace the damaged packages and ask for a clean B/L."));
      else ekle("temiz", ad, k, "ok", iki(() => "Kusur şerhi yok.", () => "No defect clause."));
    }
    // 19 Tarihler
    {
      const ad = { tr: "Yükleme son tarihten önce", en: "Shipped by the latest date" }, k = { tr: "Akreditif şartı, UCP 600 md. 29(c)", en: "Credit terms, UCP 600 art. 29(c)" };
      const y = gun(d.bl.date), s = gun(S.latest);
      if (!LC || y == null || s == null) yok("yuktarih", ad, k);
      else if (y > s) ekle("yuktarih", ad, k, "rezerv", iki((n, t) => `Yükleme ${t(y)}, son tarih ${t(s)}. ${y - s} gün gecikme.`, (n, t) => `Shipped ${t(y)}, latest date ${t(s)}. ${y - s} day${y - s > 1 ? "s" : ""} late.`), ["bl.date", "sart.latest"], iki(() => "İbrazdan önce alıcıdan akreditif değişikliği ya da rezerv kabulü iste.", () => "Ask the buyer for an amendment or a waiver before presentation."));
      else ekle("yuktarih", ad, k, "ok", iki((n, t) => `Yükleme ${t(y)}, son tarih ${t(s)}.`, (n, t) => `Shipped ${t(y)}, latest date ${t(s)}.`));
    }
    {
      const ad = { tr: "Belgeler süresinde ibraz ediliyor", en: "Documents presented in time" }, k = "UCP 600 md. 6(d), 14(c)";
      const son = sonIbraz(d), i = gun(S.present);
      if (son == null || i == null) yok("ibraz", ad, k);
      else if (i > son) ekle("ibraz", ad, k, "rezerv", iki((n, t) => `Planlanan ibraz ${t(i)}, son gün ${t(son)}.`, (n, t) => `Planned for ${t(i)}, the last day is ${t(son)}.`), ["sart.present"], iki(() => "İbrazı öne çek ya da vade uzatımı iste.", () => "Present earlier or request an extension."));
      else ekle("ibraz", ad, k, "ok", iki((n, t) => `Planlanan ibraz ${t(i)}, son gün ${t(son)}.`, (n, t) => `Planned for ${t(i)}, the last day is ${t(son)}.`));
    }
    {
      const ad = { tr: "Son ibraz günü iş günü", en: "Last presentation day is a working day" }, k = "UCP 600 md. 29(a)";
      const son = sonIbraz(d);
      if (son == null) yok("hafta", ad, k);
      else if ([0, 6].includes(new Date(son * 864e5).getUTCDay())) ekle("hafta", ad, k, "bilgi", iki((n, t) => `${t(son)} hafta sonu. Süre bankanın açık olduğu ilk güne uzar ama riske girme, önceki cumaya yetiştir.`, (n, t) => `${t(son)} is a weekend. The deadline moves to the next banking day, but aim for the Friday before.`), ["sart.expiry"]);
      else ekle("hafta", ad, k, "ok", iki(() => "Hafta içi. Resmî tatiller kontrol edilmez.", () => "A weekday. Public holidays are not checked."));
    }
    // Akreditifin konşimento şartları, akreditif numarası ve istenen belge listesi
    const tur = d.bl.tur || "bl", TM = { bl: "20(c)", swb: "21(c)", awb: "23(c)", cmr: "24(e)", cim: "24(e)" }[tur];
    const icerir = (a, b) => { a = bitisik(a); b = bitisik(b); return !!a && !!b && (a.includes(b) || b.includes(a)); };
    {
      const ad = { tr: "Konşimento akreditifte istenen alıcıya düzenlenmiş", en: "Bill of lading consigned as the credit requires" }, k = "UCP 600 md. 14(d)" + (tur === "bl" ? ", ISBP 745 E12-E13" : "");
      const l = konsinye(d.lc.cons), b = konsinye(d.bl.cons), h = ["bl.cons", "lc.cons"], TR = (tr, en) => dil => dil === "tr" ? tr : en;
      const iste = iki(() => `Acenteden alıcı kutusu “${d.lc.cons}” olan konşimento iste.`, () => `Ask the agent for a B/L with “${d.lc.cons}” in the consignee box.`);
      if (!LC || !l || !b) yok("konsinye", ad, k);
      else {
        const ayni = l.kim === "SHIPPER" ? b.kim === "SHIPPER" || icerir(b.kim, d.ci.seller || d.lc.seller) : l.kim === "APPLICANT" ? b.kim === "APPLICANT" || icerir(b.kim, d.lc.buyer) : l.kim === "BANK" ? null : icerir(b.kim, l.kim);
        if (tur === "bl" && l.emir !== b.emir) ekle("konsinye", ad, k, "rezerv", TR(`Akreditif “${d.lc.cons}” istiyor, konşimentoda “${d.bl.cons}” yazıyor. ` + (l.emir ? "Belge emre değil, ada düzenlenmiş." : "Belge ada olmalıyken emre düzenlenmiş."), `The credit calls for “${d.lc.cons}”, the B/L shows “${d.bl.cons}”. ` + (l.emir ? "It is a straight consignment, not to order." : "It is to order, but should name the party directly.")), h, iste);
        else if (tur !== "bl" && l.emir) ekle("konsinye", ad, k, "bilgi", TR(`Akreditif “${d.lc.cons}” istiyor ama bu tür taşıma belgesi emre düzenlenmez. Şartı bankayla netleştir.`, `The credit calls for “${d.lc.cons}”, but this type of transport document is not issued to order. Settle the term with the bank.`), h);
        else if (ayni === null) ekle("konsinye", ad, k, "bilgi", TR(`Akreditif amir bankayı istiyor, konşimentoda “${d.bl.cons}” yazıyor. Adın akreditifi açan banka olduğunu gözle doğrula.`, `The credit names the issuing bank, the B/L shows “${d.bl.cons}”. Check by eye that this is the issuing bank.`), h);
        else if (!ayni) ekle("konsinye", ad, k, "rezerv", TR(`Akreditif “${d.lc.cons}” istiyor, konşimentoda “${d.bl.cons}” yazıyor.`, `The credit calls for “${d.lc.cons}”, the B/L shows “${d.bl.cons}”.`), h, iste);
        else ekle("konsinye", ad, k, "ok", () => d.bl.cons);
      }
      const ad2 = { tr: "Emre yazılı konşimento ciro edilmiş", en: "Order bill of lading is endorsed" }, k2 = "ISBP 745 E13";
      if (tur !== "bl"); else if (!LC || !b?.emir || !(b.kim === "SHIPPER" || icerir(b.kim, d.ci.seller || d.lc.seller))) yok("ciro", ad2, k2);
      else if (d.bl.ciro === "yes") ekle("ciro", ad2, k2, "ok", TR("Yükletenin cirosu var.", "Endorsed by the shipper."));
      else ekle("ciro", ad2, k2, d.bl.ciro === "no" ? "rezerv" : "uyari", d.bl.ciro === "no" ? TR("Konşimento yükletenin emrine düzenlenmiş ama arkası ciro edilmemiş.", "The B/L is to the shipper’s order but is not endorsed.") : TR("Konşimento yükletenin emrine düzenlenmiş. Arkasındaki ciro ön yüzden görülemez.", "The B/L is to the shipper’s order. The endorsement on the back cannot be seen from the front."), ["bl.ciro"],
        TR("Asıl konşimentoların arkasını firma kaşesi ve imzasıyla ciro et, sonra “Arka ciro”yu “Var” yap.", "Endorse the back of the original B/Ls with the company stamp and signature, then set “Endorsement” to “Yes”."));
    }
    {
      const ad = { tr: "İhbar tarafı akreditifteki gibi", en: "Notify party as the credit requires" }, k = "UCP 600 md. 14(d), 14(j)" + (tur === "bl" ? ", ISBP 745 E14" : "");
      const adi = v => { const x = sade(v).replace(/^THE /, ""); return /^(APPLICANT|BUYER|AMIR|ALICI)$/.test(x) ? d.lc.buyer || "APPLICANT" : v; };
      const p = String(d.lc.notify ?? "").split(/\s+(?:and|ve)\s+|\s*[+;]\s*/i), l = p.length > 1 && p.some(x => adi(x) !== x) ? p.map(adi) : [adi(d.lc.notify ?? "")], b = /^SAME AS CONSIGNEE/.test(sade(d.bl.notify)) ? d.bl.cons : d.bl.notify;
      if (!LC || !bitisik(d.lc.notify) || (!bitisik(b) && !bitisik(d.bl.cons))) yok("ihbar", ad, k);
      else {
        const eksik = l.filter(x => !icerir(b, x) && !(sade(x) === "APPLICANT" && bitisik(b)));
        if (eksik.length) ekle("ihbar", ad, k, "rezerv", dil => bitisik(b) ? (dil === "tr" ? `Akreditif ihbar tarafı olarak ${eksik.join(", ")} istiyor, konşimentoda ${b} yazıyor.` : `The credit requires ${eksik.join(", ")} as notify party, the B/L shows ${b}.`) : (dil === "tr" ? `Akreditif ihbar tarafı olarak ${eksik.join(", ")} istiyor, konşimentoda bu kutu boş.` : `The credit requires ${eksik.join(", ")} as notify party; the box on the B/L is empty.`), ["bl.notify", "lc.notify"],
          iki(() => "Acenteden ihbar kutusunun düzeltilmesini iste. Alıcının adresi yazılıyorsa o da akreditifteki gibi olmalı.", () => "Ask the agent to correct the notify box. If the applicant’s address is shown, it must also match the credit."));
        else ekle("ihbar", ad, k, "ok", () => b);
      }
    }
    {
      const ad = { tr: "Aktarma akreditif şartına uyuyor", en: "Transhipment fits the credit" }, k = `UCP 600 md. ${TM}`, kont = !!(d.bl.cont || "").trim();
      if (!LC || S.trans !== "no" || !d.bl.trans) yok("aktarma", ad, k);
      else if (d.bl.trans === "no") ekle("aktarma", ad, k, "ok", iki(() => "Aktarma yok.", () => "No transhipment."));
      else if (!["bl", "swb"].includes(tur)) ekle("aktarma", ad, k, "ok", iki(() => "Akreditif aktarmayı yasaklasa da bu tür taşıma belgesinde aktarma kaydı kabul edilir. Bütün yol tek belgede olmalı.", () => "Even if the credit prohibits it, transhipment is acceptable on this type of transport document, provided one document covers the whole carriage."));
      else if (kont) ekle("aktarma", ad, k, "ok", iki(() => "Akreditif aktarmayı yasaklıyor ama yük konteynerde. Bütün yol tek konşimentodaysa aktarma kaydı kabul edilir.", () => "The credit prohibits transhipment, but the cargo is in a container. It is acceptable if one B/L covers the whole carriage."));
      else ekle("aktarma", ad, k, "rezerv", iki(() => "Akreditif aktarmayı yasaklıyor, konşimentoda aktarma var ve konteyner numarası görünmüyor.", () => "The credit prohibits transhipment, the B/L shows it, and no container number appears."), ["bl.trans", "sart.trans"], iki(() => "Yük konteynerdeyse numarasını konşimentoya yazdır. Değilse alıcıdan akreditif değişikliği iste.", () => "If the cargo is in a container, have its number shown on the B/L. If not, ask the buyer for an amendment."));
    }
    {
      const ad = { tr: "Akreditif numarası belgelerde doğru", en: "Credit number is right on the documents" }, k = { tr: "Akreditif şartı, UCP 600 md. 14(d)", en: "Credit terms, UCP 600 art. 14(d)" };
      const B = ["ci", "pl", "bl", "ins"], ana = bitisik(d.lc.lcno), iste = S.lcnoreq === "yes", dolu = B.filter(b => Object.entries(d[b]).some(([a, v]) => a !== "tur" && a !== "lcno" && v)), var_ = B.filter(b => bitisik(d[b].lcno));
      const yanlis = var_.filter(b => bitisik(d[b].lcno) !== ana), eksik = iste ? dolu.filter(b => !bitisik(d[b].lcno)) : [];
      if (!LC || !ana || (!var_.length && !eksik.length)) yok("lcno", ad, k);
      else if (yanlis.length || eksik.length) ekle("lcno", ad, k, iste ? "rezerv" : "uyari", dil => [yanlis.length && `${dil === "tr" ? "Akreditif" : "Credit"} ${d.lc.lcno}; ` + yanlis.map(b => `${BELGE[b][dil]} ${d[b].lcno}`).join(", ") + ".", eksik.length && (dil === "tr" ? `Akreditif numaranın bütün belgelerde yazmasını istiyor. Yazmayan: ${eksik.map(b => BELGE[b].tr).join(", ")}.` : `The credit wants its number on all documents. Missing on: ${eksik.map(b => BELGE[b].en).join(", ")}.`)].filter(Boolean).join(" "),
        ["lc.lcno", ...yanlis, ...eksik].map(b => b.includes(".") ? b : b + ".lcno"), iki(() => "Belgeyi düzenleyenden numarayı akreditifteki gibi yazmasını iste.", () => "Have the issuer show the number exactly as in the credit."));
      else ekle("lcno", ad, k, "ok", () => d.lc.lcno);
    }
    {
      const ad = { tr: "Akreditifin istediği belgeler hazır", en: "Documents required by the credit are ready" }, k = "UCP 600 md. 17", l = listeOku(S.liste), e = l.filter(q => !q.h);
      const kisa = (q, dil) => (BELGE[q.b] ?? E_EK()[q.b])?.[dil] ?? (q.ad.length > 60 ? q.ad.slice(0, 57) + "..." : q.ad || (dil === "tr" ? "adsız belge" : "unnamed document"));
      if (!LC || !l.length) yok("evrak", ad, k);
      else if (e.length) ekle("evrak", ad, k, "uyari", dil => (dil === "tr" ? e.length === l.length ? `Listedeki ${l.length} belgenin hiçbiri henüz hazır işaretlenmedi.` : `${l.length} belgeden ${e.length} tanesi hazır değil: ` : e.length === l.length ? `None of the ${l.length} listed documents is ticked yet.` : `${e.length} of ${l.length} not ready: `) + (e.length === l.length ? "" : e.map(q => `${kisa(q, dil)} (${nushaYaz(q, dil)})`).join(", ") + "."), ["sart.liste"], iki(() => "Belgeyi istenen asıl ve kopya sayısıyla hazırla, sonra listede işaretle.", () => "Prepare the document in the required number of originals and copies, then tick it in the list."));
      else ekle("evrak", ad, k, "ok", iki(() => `${l.length} belgenin hepsi hazır.`, () => `All ${l.length} documents are ready.`));
    }
    // 20 Dolaşım belgesi
    {
      const ad = { tr: "Dolaşım belgesi varış ülkesine uygun", en: "Movement certificate fits the destination" }, k = { tr: "Gümrük Birliği ve STA kuralları", en: "Customs Union and FTA rules" };
      const m = (durum, tr, en) => ekle("dolasim", ad, k, durum, iki(() => tr, () => en), durum === "ok" ? [] : ["sart.cert"], durum === "ok" ? null : iki(() => "Belge türünü gümrük müşaviriyle teyit et.", () => "Confirm the document type with the customs broker."));
      if (!S.cert || !S.dest || !S.goods) yok("dolasim", ad, k);
      else if (S.dest === "eu" && S.goods === "ind") S.cert === "atr" ? m("ok", "AB'ye giden sanayi ürününde A.TR kullanılır.", "A.TR is used for industrial goods to the EU.") : m("uyari", "AB'ye giden sanayi ürününde gümrük vergisi muafiyeti için A.TR beklenir.", "For industrial goods to the EU, an A.TR is expected for duty-free entry.");
      else if (S.dest === "eu") S.cert === "eur1" ? m("ok", "Temel tarım ve kömür-çelik ürünlerinde EUR.1 kullanılır.", "EUR.1 is used for basic agricultural and coal and steel products.") : m("uyari", "Temel tarım ve kömür-çelik ürünleri Gümrük Birliği dışındadır; tercihli vergi için EUR.1 gerekir.", "Basic agricultural and coal and steel products are outside the Customs Union; EUR.1 is needed for preference.");
      else if (S.cert === "atr") m("uyari", "A.TR yalnızca Türkiye ile AB arasındaki Gümrük Birliği için geçerlidir.", "A.TR is only valid for the Türkiye–EU Customs Union.");
      else m("ok", "A.TR kullanılmamış. Anlaşmaya özel belgeyi müşavirle teyit et.", "No A.TR used. Confirm the agreement-specific document with the broker.");
    }
    return sonuc;

    function metinEsit(id, ad, k, alan, belgeler, oneri, durum = "rezerv") {
      const dolu = belgeler.filter(b => bitisik(d[b][alan]));
      if (dolu.length < 2) return yok(id, ad, k);
      const ana = bitisik(d[dolu[0]][alan]), farkli = dolu.filter(b => bitisik(d[b][alan]) !== ana);
      if (!farkli.length) return ekle(id, ad, k, "ok", () => d[dolu[0]][alan]);
      ekle(id, ad, k, durum, dil => [dolu[0], ...farkli].map(b => `${BELGE[b][dil]}: ${d[b][alan]}`).join("; ") + ".", [dolu[0], ...farkli].map(b => b + "." + alan), dil => oneri[dil]);
    }
  }

  // Uydurma örnekler
  const bos = () => ({
    sart: { pay: "lc", unit: "pcs", latest: "", expiry: "", days: "21", present: "", about: "0", partial: "no", dest: "", goods: "", cert: "", trans: "", lcnoreq: "", liste: "" },
    lc: { date: "", seller: "", buyer: "", desc: "", qty: "", price: "", amount: "", cur: "", inco: "", place: "", pol: "", pod: "", lcno: "", cons: "", notify: "" },
    pi: { date: "", seller: "", buyer: "", desc: "", hs: "", qty: "", price: "", amount: "", cur: "", inco: "", place: "" },
    ci: { date: "", inv: "", seller: "", buyer: "", desc: "", hs: "", qty: "", price: "", amount: "", cur: "", inco: "", place: "", lcno: "" },
    pl: { date: "", inv: "", seller: "", buyer: "", desc: "", qty: "", net: "", gross: "", pack: "", cont: "", lcno: "" },
    bl: { date: "", desc: "", gross: "", pack: "", cont: "", pol: "", pod: "", freight: "", clean: "", lcno: "", cons: "", notify: "", ciro: "", trans: "" },
    ins: { date: "", amount: "", cur: "", clause: "", lcno: "" }
  });
  function temiz() {
    const d = bos(), ortak = { seller: "Örnek Havlu Tekstil A.Ş.", buyer: "Muster Handels GmbH", desc: "100% cotton terry towels" };
    const ticari = { qty: "12000", price: "4.5", amount: "54000", cur: "EUR", inco: "CIF", place: "Hamburg" };
    Object.assign(d.sart, { latest: "2026-12-20", expiry: "2027-01-15", present: "2027-01-06", dest: "eu", goods: "ind", cert: "atr", trans: "no", lcnoreq: "yes", liste: JSON.stringify([["ci", "SIGNED COMMERCIAL INVOICE IN 3 ORIGINALS", 3, 0], ["pl", "PACKING LIST IN 1 ORIGINAL AND 2 COPIES", 1, 2], ["bl", "FULL SET (3/3) OF CLEAN ON BOARD OCEAN BILLS OF LADING MADE OUT TO ORDER OF SHIPPER AND BLANK ENDORSED, NOTIFY APPLICANT", 3, 0], ["ins", "INSURANCE CERTIFICATE IN DUPLICATE FOR 110 PCT OF INVOICE VALUE", 1, 1], ["atr", "A.TR MOVEMENT CERTIFICATE, 1 ORIGINAL", 1, 0]].map(([b, ad, o, k]) => ({ b, ad, o, k, h: "1" }))) });
    Object.assign(d.lc, ortak, ticari, { date: "2026-11-16", pol: "Ambarlı", pod: "Hamburg" });
    Object.assign(d.pi, ortak, ticari, { date: "2026-11-05", hs: "6302.60" });
    Object.assign(d.ci, ortak, ticari, { date: "2026-12-15", hs: "6302.60", inv: "EXP-2026-014" });
    Object.assign(d.pl, ortak, { date: "2026-12-15", inv: "EXP-2026-014", qty: "12000", net: "4800", gross: "5280", pack: "240", cont: "ORNU3047188" });
    Object.assign(d.bl, { date: "2026-12-18", desc: "Cotton towels", gross: "5280", pack: "240", cont: "ORNU3047188", pol: "Ambarlı", pod: "Hamburg", freight: "prepaid", clean: "yes" });
    Object.assign(d.ins, { date: "2026-12-17", amount: "59400", cur: "EUR", clause: "C" });
    for (const b of ["lc", "ci", "pl", "bl", "ins"]) d[b].lcno = "LC-ORNEK-0100";
    Object.assign(d.lc, { cons: "TO ORDER OF SHIPPER", notify: "APPLICANT" }); Object.assign(d.bl, { cons: "TO ORDER OF SHIPPER", notify: "Muster Handels GmbH", ciro: "yes", trans: "no" });
    return d;
  }
  function hatali() {
    const d = temiz();
    d.ci.price = "4.6"; d.ci.amount = "55200";
    d.pl.qty = "11800";
    Object.assign(d.bl, { date: "2026-12-22", gross: "5820", cont: "ORNU3041788", freight: "collect", cons: "Muster Handels GmbH", ciro: "" });
    { const l = JSON.parse(d.sart.liste); l[4].h = ""; d.sart.liste = JSON.stringify(l); }
    return d;
  }
  const E_EK = () => API.EK?.EK ?? {};
  const API = { listeOku, nushaYaz, konsinye, kontrolEt, sonIbraz, konteynerGecerli, sayi, gun, tarih, BELGE, ORNEK: { hatali, temiz, bos } };
  if (typeof module !== "undefined" && module.exports) module.exports = API; else root.Evrak = API;
})(globalThis);
