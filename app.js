/* Loan Breakdown app - Hire Purchase Loan. UI, local storage, PDF export */
(function () {
  "use strict";
  var STORE = "breakdown.forms.v1";
  var $ = function (id) { return document.getElementById(id); };

  /* ---------- number helpers ---------- */
  function num(v) {
    var n = parseFloat(String(v === undefined || v === null ? "" : v).replace(/[^0-9.\-]/g, ""));
    return isNaN(n) ? 0 : n;
  }
  function money(n) {
    var neg = n < 0, s = (Math.round(Math.abs(n) * 100) / 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    return neg ? "-" + s : s;
  }
  function rm(n) { return n < 0 ? "(RM " + money(-n) + ")" : "RM " + money(n); }

  /* ---------- calculations (same as the Excel sheet) ---------- */
  function compute(d) {
    var sub1 = num(d.price) + num(d.insurance) + num(d.accessories) + num(d.others) + num(d.color);
    var sub2 = sub1 - num(d.rebate);
    var balance = sub2 - num(d.booking);
    var refund = num(d.loan) - balance;
    return { sub1: sub1, sub2: sub2, balance: balance, refund: refund };
  }
  var DEFAULT_BRANCH = "TOYOTA | Panglima City Motor Sdn. Bhd.";
  function refundLabel(r) { return r < 0 ? "Customer to pay" : "Refund to customer"; }

  /* ---------- storage ---------- */
  function load() { try { return JSON.parse(localStorage.getItem(STORE)) || []; } catch (e) { return []; } }
  /* noSync: the save comes from a Google Drive sync itself (do not start another sync) */
  function saveAll(list, noSync) {
    try { localStorage.setItem(STORE, JSON.stringify(list)); if (!noSync) scheduleSync(); return true; }
    catch (e) { toast("Could not save - phone storage is full."); return false; }
  }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  var forms = load();
  var current = null;
  var dirty = false;  /* only a real edit makes a form newer (opening one must not win over another phone's edit) */
  /* A deleted breakdown stays as a marker {id, updated, deleted: true, data: {}} so the delete also reaches
     the other phones through Google Drive. Everything on screen uses live(). */
  function live() { return forms.filter(function (o) { return !o.deleted; }); }

  /* ---------- schema ----------
     Placeholders show example values only; the form always starts empty. */
  var SECTIONS = [
    { title: "1. Customer & Vehicle Information", open: true, fields: [
      { key: "model", label: "Car Model", ph: "Type or tap ▾ to pick a model", combo: "model" },
      { key: "colour", label: "Car Colour", ph: "Pick the model first, then tap ▾", combo: "colour" },
      { key: "customer", label: "Customer", ph: "Customer name", caps: true },
      { key: "phone", label: "Customer Phone Number", ph: "012-345 6789", mode: "tel", phone: true },
      { key: "sa", label: "Sales Advisor Name", ph: "Wan Jasni", caps: true },
      { key: "branch", label: "Branch", ph: DEFAULT_BRANCH }] },
    { title: "2. Payment Breakdown", open: true, fields: [
      { key: "price", label: "Price", note: "Vehicle price, auto-filled from Toyota Malaysia (Peninsular OTR, before rebate), can edit", ph: "165,000.00", money: true },
      { key: "ncd", label: "NCD %", note: "No Claim Discount, for the PDF only. Key in Insurance Price yourself", choices: ["", "0%", "25%", "30%", "38.33%", "45%", "55%"] },
      { key: "insurance", label: "Insurance Price", note: "Insurance premium after NCD (key in manually)", ph: "2,864.16", money: true },
      { key: "accessories", label: "Car Accessories", note: "Added to subtotal", ph: "1,500.00", money: true },
      { key: "others", label: "Others", note: "Other charges, added to subtotal", ph: "500.00", money: true },
      { key: "color", label: "Car Color", note: "Paint charge, auto-filled from Car Colour (can edit), added to subtotal", ph: "800.00", money: true },
      { calc: "sub1", label: "Subtotal" },
      { key: "rebate", label: "Less: Rebate Promotion", note: "Deducted from subtotal", ph: "10,000.00", money: true },
      { calc: "sub2", label: "Subtotal" },
      { key: "booking", label: "Less: Paid Booking Fee", note: "Already paid by customer", ph: "1,000.00", money: true },
      { calc: "balance", label: "Balance After Rebate & Booking" },
      { key: "loan", label: "Loan amount", note: "Bank loan approved", ph: "158,200.00", money: true },
      { calc: "refund", label: "Refund to customer", big: true },
      { hint: "Refund = Loan amount minus Balance. If the result is negative the customer pays the difference." }] }
  ];

  function el(tag, attrs, kids) {
    var e = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) { if (k === "text") e.textContent = attrs[k]; else e.setAttribute(k, attrs[k]); });
    (kids || []).forEach(function (k) { if (k) e.appendChild(k); });
    return e;
  }
  function fieldEl(f) {
    if (f.hint) return el("div", { class: "hint", text: f.hint });
    if (f.calc) return el("div", { class: "calc" + (f.big ? " big" : "") }, [el("span", { id: "l_" + f.calc, text: f.label }), el("span", { id: "c_" + f.calc, text: "-" })]);
    if (f.choices) {
      return el("div", { class: "money" }, [
        el("div", { class: "lbl" }, [el("span", { text: f.label }), f.note ? el("small", { class: "note", text: f.note }) : null]),
        el("select", { "data-k": f.key, class: "pick" }, f.choices.map(function (c) { return el("option", { value: c, text: c || "Select" }); }))]);
    }
    if (f.money) {
      return el("div", { class: "money" + (f.key === "loan" ? " loan" : "") }, [
        el("div", { class: "lbl" }, [el("span", { text: f.label }), f.note ? el("small", { class: "note", text: f.note }) : null]),
        el("input", { "data-k": f.key, type: "text", inputmode: "decimal", placeholder: f.ph || "0.00", class: "mny" })]);
    }
    if (f.combo) return comboEl(f);
    var input = el("input", { "data-k": f.key, type: "text", placeholder: f.ph || "" });
    if (f.caps) { input.setAttribute("autocapitalize", "characters"); input.className = "caps"; }
    if (f.mode) input.setAttribute("inputmode", f.mode);
    if (f.phone) { input.setAttribute("type", "tel"); input.setAttribute("maxlength", "14"); input.setAttribute("autocomplete", "tel"); input.setAttribute("data-phone", "1"); }
    return el("label", { class: "f" }, [el("span", { text: f.label }), input]);
  }
  function buildForm() {
    var form = $("form"); form.innerHTML = "";
    SECTIONS.forEach(function (s) {
      var d = el("details", { class: "sec" }, [el("summary", { text: s.title }), el("div", { class: "sec-body" }, s.fields.map(fieldEl))]);
      if (s.open) d.open = true;
      form.appendChild(d);
    });
    form.addEventListener("input", onInput);
  }

  /* Car Model: free typing + ▾ picker with every Toyota Malaysia model/variant (models.js) */
  function comboEl(f) {
    var M = window.TOYOTA_MODELS || { groups: [], colours: {} };
    var isModel = f.combo === "model";
    var input = el("input", { "data-k": f.key, type: "text", placeholder: f.ph || "", list: "dl_" + f.key, autocomplete: "off" });
    var sel = el("select", { class: "combo-pick", id: "pick_" + f.key, "aria-label": isModel ? "Pick a Toyota model" : "Pick a colour" },
      [el("option", { value: "", text: isModel ? "Pick a Toyota model" : "Pick the model first" })].concat(!isModel ? [] : M.groups.map(function (g) {
        return el("optgroup", { label: g.model }, g.variants.map(function (v) { return el("option", { value: v, text: v }); }));
      })));
    sel.addEventListener("change", function () {
      if (!sel.value) return;
      input.value = sel.value; input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    var dl = el("datalist", { id: "dl_" + f.key }, !isModel ? [] : [].concat.apply([], M.groups.map(function (g) {
      return g.variants.map(function (v) { return el("option", { value: v }); });
    })));
    return el("label", { class: "f" }, [el("span", { text: f.label }),
      el("div", { class: "combo" }, [input, el("span", { class: "combo-btn", "aria-hidden": "true", text: "▾" }), sel]), dl]);
  }
  /* Car Colour: list follows the picked variant; paint charge goes to the "Car Color" amount */
  function findCI(list, v) { v = String(v || "").trim().toLowerCase(); return list.filter(function (x) { return x.toLowerCase() === v; })[0]; }
  function coloursFor(model) {
    var C = (window.TOYOTA_MODELS || {}).colours || {};
    var key = findCI(Object.keys(C), model);
    return key ? C[key] : null;
  }
  function setColourOptions(model) {
    var sel = $("pick_colour"), dl = $("dl_colour"); if (!sel) return;
    var cols = coloursFor(model) || [];
    sel.innerHTML = ""; dl.innerHTML = "";
    sel.appendChild(el("option", { value: "", text: cols.length ? "Pick a colour" : "Pick the model first" }));
    cols.forEach(function (c) {
      sel.appendChild(el("option", { value: c[0], text: c[0] + (c[1] > 0 ? "  (+RM " + money(c[1]) + ")" : "  (no charge)") }));
      dl.appendChild(el("option", { value: c[0] }));
    });
  }
  function setAmount(key, val) {
    var i = document.querySelector('#form [data-k="' + key + '"]'); if (!i || i.value === val) return;
    i.value = val; i.dispatchEvent(new Event("input", { bubbles: true }));
  }
  function applyPrice() {
    var P = (window.TOYOTA_MODELS || {}).prices || {};
    var key = findCI(Object.keys(P), current && current.data.model);
    if (key) setAmount("price", money(P[key]));                         /* typed model not in list: leave as is */
  }
  function applyColour(modelChanged) {
    if (!current) return;
    var cols = coloursFor(current.data.model); if (!cols) return;       /* typed model not in list: leave as is */
    var name = findCI(cols.map(function (c) { return c[0]; }), current.data.colour);
    if (name) { var p = cols.filter(function (c) { return c[0] === name; })[0][1]; setAmount("color", p > 0 ? money(p) : ""); }
    else if (modelChanged && current.data.colour) { setAmount("colour", ""); setAmount("color", ""); }  /* colour not offered on new model */
  }
  function syncCombos() {
    document.querySelectorAll("#form .combo").forEach(function (c) {
      var i = c.querySelector("input"), s = c.querySelector("select"), v = (i.value || "").trim().toLowerCase();
      var hit = Array.prototype.find.call(s.options, function (o) { return o.value && o.value.toLowerCase() === v; });
      s.value = hit ? hit.value : "";
    });
  }
  function fillForm(data) {
    document.querySelectorAll("#form [data-k]").forEach(function (i) {
      var v = data[i.getAttribute("data-k")]; v = v === undefined || v === null ? "" : v;
      i.value = v;
      if ((i.className === "mny" || i.getAttribute("data-phone")) && v) i.dispatchEvent(new Event("input", { bubbles: true }));
    });
    setColourOptions(data.model); syncCombos(); refreshCalc();
  }
  function onInput(e) {
    var k = e.target.getAttribute && e.target.getAttribute("data-k");
    if (!k || !current) return;
    var t = e.target;
    if (t.getAttribute("data-phone")) {
      var dg = t.value.replace(/\D/g, "").slice(0, 11);
      var cut = 3, mid = dg.indexOf("011") === 0 ? 4 : 3;
      var ph = dg.slice(0, cut);
      if (dg.length > cut) ph += "-" + dg.slice(cut, cut + mid);
      if (dg.length > cut + mid) ph += " " + dg.slice(cut + mid);
      if (ph !== t.value) t.value = ph;
    } else if (t.className === "mny") {
      var pos = t.selectionStart, before = t.value.slice(0, pos).replace(/[^0-9.]/g, "").length;
      var raw = t.value.replace(/[^0-9.]/g, ""), dot = raw.indexOf(".");
      if (dot >= 0) raw = raw.slice(0, dot + 1) + raw.slice(dot + 1).replace(/\./g, "").slice(0, 2);
      var ip = dot >= 0 ? raw.slice(0, dot) : raw, fp = dot >= 0 ? raw.slice(dot) : "";
      var out = ip.replace(/^0+(?=\d)/, "").replace(/\B(?=(\d{3})+(?!\d))/g, ",") + fp;
      if (out !== t.value) {
        t.value = out;
        var n = 0, np = 0; while (np < out.length && n < before) { if (/[0-9.]/.test(out[np])) n++; np++; }
        try { t.setSelectionRange(np, np); } catch (x) { /* ignore */ }
      }
    }
    if (t.className === "caps") {
      var up = t.value.toUpperCase();
      if (up !== t.value) { var p = t.selectionStart; t.value = up; try { t.setSelectionRange(p, p); } catch (x) { /* ignore */ } }
    }
    current.data[k] = t.value; dirty = true; refreshCalc(); scheduleSave();
    if (k === "model") { applyPrice(); setColourOptions(t.value); applyColour(true); syncCombos(); }
    else if (k === "colour") { applyColour(false); syncCombos(); }
  }
  function refreshCalc() {
    if (!current) return;
    var c = compute(current.data);
    ["sub1", "sub2", "balance", "refund"].forEach(function (k) { var n = $("c_" + k); if (n) n.textContent = rm(c[k]); });
    $("l_refund").textContent = refundLabel(c.refund);
    $("dueLbl").textContent = refundLabel(c.refund);
    $("dueVal").textContent = rm(c.refund);
  }
  var saveTimer = null;
  function scheduleSave() { clearTimeout(saveTimer); saveTimer = setTimeout(saveCurrent, 300); }
  function saveCurrent() {
    if (!current || !dirty) return;
    dirty = false;
    current.updated = Date.now();
    var i = forms.findIndex(function (o) { return o.id === current.id; });
    if (i < 0) forms.unshift(current); else forms[i] = current;
    saveAll(forms);
  }

  /* ---------- views ---------- */
  $("searchBox").addEventListener("input", function () { renderList(); });
  function showList() {
    saveCurrent(); current = null;
    $("listView").hidden = false; $("editView").hidden = true; $("editBar").hidden = true;
    $("backBtn").hidden = true; $("title").textContent = "Loan Breakdown";
    renderList(); window.scrollTo(0, 0);
  }
  function renderList() {
    forms.sort(function (a, b) { return b.updated - a.updated; });
    var box = $("orderList"); box.innerHTML = ""; var shown = live(); $("emptyMsg").hidden = shown.length > 0;
    /* Search by customer name (Wan 9 Dec 2026): shown once there is at least one breakdown */
    $("searchWrap").hidden = shown.length === 0;
    var q = ($("searchBox").value || "").trim().toLowerCase();
    if (q) {
      shown = shown.filter(function (o) { return String(o.data.customer || "").toLowerCase().indexOf(q) >= 0; });
      if (!shown.length) box.appendChild(el("p", { class: "empty nomatch", text: "No customer named \"" + $("searchBox").value.trim() + "\"" }));
    }
    if (SYNC.on && window.Drive && !Drive.connected()) {
      var rb = el("button", { type: "button", class: "banner", text: "☁ Reconnect Google Drive to sync" });
      rb.addEventListener("click", function () { syncNow(true); });
      box.appendChild(rb);
    }
    shown.forEach(function (o) {
      var d = o.data, c = compute(d);
      var info = el("div", { class: "info" }, [
        el("div", { class: "name", text: d.customer || "(no customer yet)" }),
        el("div", { class: "meta", text: [d.model, d.phone].filter(Boolean).join(" | ") || "Draft" }),
        el("div", { class: "amt", text: refundLabel(c.refund) + ": " + rm(c.refund) })]);
      var dup = el("button", { class: "small", text: "Copy" });
      var del = el("button", { class: "small danger", text: "Delete" });
      var card = el("div", { class: "order" }, [info, el("div", { class: "acts" }, [dup, del])]);
      info.addEventListener("click", function () { openForm(o.id); });
      dup.addEventListener("click", function () {
        var cp = { id: uid(), updated: Date.now(), data: JSON.parse(JSON.stringify(o.data)) };
        forms.unshift(cp); saveAll(forms); renderList(); toast("Copied");
      });
      del.addEventListener("click", function () {
        if (!confirm("Delete the breakdown for " + (d.customer || "this customer") + "? This cannot be undone.")) return;
        o.deleted = true; o.data = {}; o.updated = Date.now(); saveAll(forms); renderList();
      });
      box.appendChild(card);
    });
  }
  function openForm(id) {
    var o = forms.find(function (x) { return x.id === id && !x.deleted; }); if (!o) return;
    current = o; dirty = false;
    $("listView").hidden = true; $("editView").hidden = false; $("editBar").hidden = false;
    $("backBtn").hidden = false; $("title").textContent = "Loan Breakdown";
    fillForm(o.data); window.scrollTo(0, 0); location.hash = "#edit";
  }
  function newForm() {
    var o = { id: uid(), updated: Date.now(), data: {} };
    var last = live()[0] && live()[0].data;
    if (last && last.sa) o.data.sa = last.sa;         /* remember SA and branch from the last form */
    o.data.branch = DEFAULT_BRANCH;                   /* branch always pre-filled */
    forms.unshift(o); saveAll(forms); openForm(o.id);
  }

  /* ---------- PDF (A4 portrait, laid out like the Excel sheet) ---------- */
  var PAYEE = "PANGLIMA CITY MOTOR SDN. BHD.";
  var PAY_ACCOUNTS = [["PUBLIC BANK", "3136-036-028"], ["RHB BANK", "21241500018921"]];
  function buildPdf(d, target) {
    var doc = target || new window.jspdf.jsPDF({ unit: "mm", format: "a4" });
    var F = target ? "Inter" : "helvetica";   /* Inter (apple.com-like); helvetica if the font file failed to load */
    if (!target && window.INTER_PDF) {
      [["Regular", "normal"], ["Bold", "bold"], ["Italic", "italic"]].forEach(function (s) {
        doc.addFileToVFS("Inter-" + s[0] + ".ttf", window.INTER_PDF[s[0]]); doc.addFont("Inter-" + s[0] + ".ttf", "Inter", s[1]);
      });
      F = "Inter";
    }
    var c = compute(d), L = 15, R = 195, W = R - L;
    var RED = [200, 16, 46], GREY = [240, 240, 242];
    function shown(v) { return v === "" || v === undefined || v === null || !String(v).trim() ? "-" : money(num(v)); }

    doc.setFillColor(RED[0], RED[1], RED[2]); doc.rect(0, 0, 210, 30, "F");
    doc.setTextColor(255); doc.setFont(F, "normal"); doc.setFontSize(13); doc.text("Hire Purchase Loan", 105, 11, { align: "center" });
    doc.setFont(F, "bold"); doc.setFontSize(22); doc.text("Calculation Payment Breakdown", 105, 22.5, { align: "center" });

    doc.setTextColor(30);
    var info = [["Car Model:", d.model], ["Car Colour:", d.colour], ["Customer:", d.customer], ["Customer Phone Number:", d.phone], ["Sales Advisor Name:", d.sa], ["Branch:", d.branch]];
    info.forEach(function (r, i) {
      var y = 44 + i * 9;
      doc.setFont(F, "normal"); doc.setFontSize(10.5); doc.setTextColor(95); doc.text(r[0], L, y); doc.setTextColor(30);
      doc.setFont(F, "bold"); doc.setFontSize(11); doc.text(String(r[1] || "").trim() || "-", L + 56, y);
      doc.setDrawColor(200); doc.setLineWidth(0.2); doc.line(L + 55, y + 1.8, R, y + 1.8);
    });

    var top = 106, h = 11, cx2 = L + 118;   /* column split: item + amount | notes */
    doc.setFillColor(RED[0], RED[1], RED[2]); doc.rect(L, top, W, h, "F");
    doc.setTextColor(255); doc.setFont(F, "bold"); doc.setFontSize(10.5);
    doc.text("Item", L + 3, top + 7.3); doc.text("Amount (RM)", cx2 - 3, top + 7.3, { align: "right" }); doc.text("Notes", cx2 + 3, top + 7.3);
    var rows = [
      { t: "Price", v: shown(d.price), n: "Vehicle price" },
      { t: "Insurance Price", v: shown(d.insurance), n: d.ncd ? "Insurance premium after NCD " + d.ncd : "Insurance premium after NCD" },
      { t: "Car Accessories", v: shown(d.accessories), n: "Added to subtotal" },
      { t: "Others", v: shown(d.others), n: "Other charges" },
      { t: "Car Color", v: shown(d.color), n: d.colour && String(d.colour).trim() ? "Paint: " + String(d.colour).trim() : "Paint charge" },
      { t: "Subtotal", v: money(c.sub1), calc: 1 },
      { t: "Less: Rebate Promotion", v: shown(d.rebate), n: "Deducted from subtotal" },
      { t: "Subtotal", v: money(c.sub2), calc: 1 },
      { t: "Less: Paid Booking Fee", v: shown(d.booking), n: "Already paid by customer" },
      { t: "Balance After Rebate & Booking", v: money(c.balance), calc: 1 },
      { t: "Loan amount", v: shown(d.loan), n: "Bank loan approved", loan: 1 },
      { t: refundLabel(c.refund), v: money(Math.abs(c.refund)), n: c.refund < 0 ? "Balance minus loan" : "Loan minus balance", big: 1 }
    ];
    /* Loan amount: label + number bold, 20% bigger than the Balance row (10.5 -> 12.6).
       Refund / Customer to pay: number bold, 50% bigger than its label (12 -> 18), taller row. */
    var y = top + h;
    rows.forEach(function (r) {
      var rh = r.big ? 15 : h, base = y + rh / 2 + 1.8;
      if (r.big) { doc.setFillColor(253, 236, 239); doc.rect(L, y, W, rh, "F"); }
      else if (r.calc) { doc.setFillColor(GREY[0], GREY[1], GREY[2]); doc.rect(L, y, W, rh, "F"); }
      doc.setDrawColor(200); doc.setLineWidth(0.2); doc.rect(L, y, W, rh, "S"); doc.line(cx2, y, cx2, y + rh);
      var bold = true;                         /* all figures bold (filled-in info) */
      doc.setTextColor(r.big ? RED[0] : 30, r.big ? RED[1] : 30, r.big ? RED[2] : 30);
      doc.setFont(F, bold ? "bold" : "normal"); doc.setFontSize(r.big ? 12 : r.loan ? 12.6 : 10.5);
      doc.setFont(F, (r.calc || r.big || r.loan) ? "bold" : "normal"); doc.text(r.t, L + 3, base);
      doc.setFont(F, "bold");
      if (r.big) { doc.setFontSize(18); doc.text(r.v, cx2 - 3, base + 1.2, { align: "right" }); }
      else doc.text(r.v, cx2 - 3, base, { align: "right" });
      if (r.n) { doc.setFont(F, "italic"); var ns = 9.5; doc.setFontSize(ns); while (ns > 6.5 && doc.getTextWidth(r.n) > R - cx2 - 5) { ns -= 0.25; doc.setFontSize(ns); } doc.setTextColor(95); doc.text(r.n, cx2 + 3, base); }  /* long notes shrink to fit */
      y += rh;
    });
    doc.setTextColor(110); doc.setFont(F, "italic"); doc.setFontSize(8);
    doc.text("Figures are estimates for discussion and are subject to final bank and insurer approval.", L, y + 6);

    /* Payment instructions at the bottom of the page */
    var py = y + 15;
    doc.setTextColor(30); doc.setFont(F, "normal"); doc.setFontSize(9.5);
    doc.text("ALL payment by CHEQUES should be crossed and made payable to ", L, py);
    var pw = doc.getTextWidth("ALL payment by CHEQUES should be crossed and made payable to ");
    doc.setFont(F, "bold"); doc.text(PAYEE, L + pw, py);
    PAY_ACCOUNTS.forEach(function (a, i) {
      var ay = py + 8 + i * 7;
      doc.setTextColor(30); doc.setFont(F, "italic"); doc.setFontSize(10); doc.text("Account No.", L, ay);
      doc.setTextColor(RED[0], RED[1], RED[2]); doc.setFont(F, "bold"); doc.setFontSize(12.5);
      doc.text(a[0], L + 23, ay); doc.text(a[1], L + 58, ay); doc.text("(" + PAYEE + ")", R, ay, { align: "right" });
    });
    doc.setTextColor(95); doc.setFont(F, "normal"); doc.setFontSize(8.5);
    doc.text("~ YOUR KIND ASSISTANCE IS HIGHLY APPRECIATED ~", L, py + 8 + PAY_ACCOUNTS.length * 7 + 1);
    return doc;
  }
  /* ---------- Image (Wan 9 Dec 2026): the same layout drawn on a canvas, max 500 KB ----------
     CanvasDoc answers the handful of jsPDF calls buildPdf uses (mm units, pt font sizes), so the image
     always matches the PDF. */
  var IMG_MAX = 500 * 1024;
  function CanvasDoc(k) {
    var cv = document.createElement("canvas"); cv.width = Math.round(210 * k); cv.height = Math.round(297 * k);
    var g = cv.getContext("2d"), fam = "Inter", sty = "normal", pt = 16, lw = 0.2;
    function col(a) { var r = a[0], gg = a.length > 1 ? a[1] : r, b = a.length > 2 ? a[2] : r; return "rgb(" + r + "," + gg + "," + b + ")"; }
    function font() { g.font = (sty === "italic" ? "italic 400 " : sty === "bold" ? "700 " : "400 ") + (pt * 0.3528 * k) + "px " + fam + ", Helvetica, Arial, sans-serif"; }
    g.fillStyle = "#fff"; g.fillRect(0, 0, cv.width, cv.height); g.textBaseline = "alphabetic"; font();
    var fill = "#000", stroke = "#000", ink = "#000";
    return {
      canvas: cv,
      setFillColor: function () { fill = col(arguments); }, setDrawColor: function () { stroke = col(arguments); },
      setTextColor: function () { ink = col(arguments); }, setLineWidth: function (w) { lw = w; },
      setFont: function (f, st) { sty = st || "normal"; font(); }, setFontSize: function (p) { pt = p; font(); },
      getTextWidth: function (t) { return g.measureText(String(t)).width / k; },
      rect: function (x, y, w, h, st) {
        if (st === "S") { g.strokeStyle = stroke; g.lineWidth = Math.max(1, lw * k); g.strokeRect(x * k, y * k, w * k, h * k); }
        else { g.fillStyle = fill; g.fillRect(x * k, y * k, w * k, h * k); }
      },
      line: function (x1, y1, x2, y2) { g.strokeStyle = stroke; g.lineWidth = Math.max(1, lw * k); g.beginPath(); g.moveTo(x1 * k, y1 * k); g.lineTo(x2 * k, y2 * k); g.stroke(); },
      text: function (t, x, y, o) { g.fillStyle = ink; g.textAlign = o && o.align === "right" ? "right" : o && o.align === "center" ? "center" : "left"; g.fillText(String(t), x * k, y * k); }
    };
  }
  function canvasBlob(cv, type, q) { return new Promise(function (res) { cv.toBlob(res, type, q); }); }
  function buildImage(d) {   /* -> Promise<{blob, ext}> : PNG if it fits, else the best JPEG under 500 KB */
    var ready = document.fonts && document.fonts.load ? Promise.all(["400 40px Inter", "700 40px Inter", "italic 400 40px Inter"].map(function (f) { return document.fonts.load(f); })).catch(function () {}) : Promise.resolve();
    return ready.then(function () {
      function tryScale(k) {
        var cd = CanvasDoc(k); buildPdf(d, cd);
        return canvasBlob(cd.canvas, "image/png").then(function (png) {
          if (png && png.size <= IMG_MAX) return { blob: png, ext: "png" };
          var q = 0.92;
          function jpg() {
            return canvasBlob(cd.canvas, "image/jpeg", q).then(function (b) {
              if (b && b.size <= IMG_MAX) return { blob: b, ext: "jpg" };
              if (q > 0.62) { q -= 0.06; return jpg(); }
              return k > 4 ? tryScale(k - 1) : { blob: b, ext: "jpg" };
            });
          }
          return jpg();
        });
      }
      return tryScale(7);      /* 1470 x 2079 px, sharp on phones and when zoomed */
    });
  }
  function fileName(d) {
    var s = (d.customer || "customer").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "");
    return "Payment_Breakdown_" + s + ".pdf";
  }
  function openSheet() {
    saveCurrent();
    var blob, name;
    try { blob = buildPdf(current.data).output("blob"); name = fileName(current.data); } catch (e) { toast("Could not create PDF: " + e.message); return; }
    var url = URL.createObjectURL(blob), body = $("sheetBody"); body.innerHTML = "";
    $("sheetTitle").textContent = "Export PDF / Image (A4)"; $("sheet").dataset.drive = "";
    body.appendChild(el("div", { class: "fname", text: name + "  (" + Math.round(blob.size / 1024) + " KB, A4 1 page)" }));
    body.appendChild(el("a", { class: "primary act", href: url, download: name, text: "Download PDF" }));
    var file = null; try { file = new File([blob], name, { type: "application/pdf" }); } catch (e) { /* old browser */ }
    if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
      var sh = el("button", { class: "primary act sec2", type: "button", text: "Share (WhatsApp, Email, Drive...)" });
      sh.addEventListener("click", function () { navigator.share({ files: [file], title: name }).catch(function (e) { if (e.name !== "AbortError") toast("Share failed: " + e.message); }); });
      body.appendChild(sh);
    }
    body.appendChild(el("a", { class: "primary act sec2", href: url, target: "_blank", rel: "noopener", text: "Open / Print" }));
    /* Image: made now so Share still counts as the tap (browsers refuse share after a long wait) */
    var imgBox = el("div", { class: "imgbox" }, [el("div", { class: "fname", text: "Preparing image..." })]);
    body.appendChild(imgBox);
    var forData = current.data;
    buildImage(forData).then(function (r) {
      if ($("sheet").hidden || current.data !== forData) return;
      var iname = name.replace(/.pdf$/, "." + r.ext), iurl = URL.createObjectURL(r.blob); imgBox.innerHTML = "";
      imgBox.appendChild(el("div", { class: "fname", text: iname + "  (" + Math.round(r.blob.size / 1024) + " KB, image)" }));
      var ifile = null; try { ifile = new File([r.blob], iname, { type: r.blob.type }); } catch (e) { /* old browser */ }
      if (ifile && navigator.canShare && navigator.canShare({ files: [ifile] })) {
        var ish = el("button", { class: "primary act", type: "button", text: "Share Image (WhatsApp...)" });
        ish.addEventListener("click", function () { navigator.share({ files: [ifile], title: iname }).catch(function (e) { if (e.name !== "AbortError") toast("Share failed: " + e.message); }); });
        imgBox.appendChild(ish);
      }
      imgBox.appendChild(el("a", { class: "primary act sec2", href: iurl, download: iname, text: "Download Image" }));
      $("sheet").dataset.iurl = iurl;
    }).catch(function (e) { imgBox.innerHTML = ""; imgBox.appendChild(el("div", { class: "fname", text: "Could not make image: " + e.message })); });
    $("sheet").hidden = false; $("sheet").dataset.url = url;
  }
  function closeSheet() {
    $("sheet").hidden = true; $("sheet").dataset.drive = ""; var u = $("sheet").dataset.url;
    if (u) setTimeout(function () { URL.revokeObjectURL(u); }, 60000);
    var iu = $("sheet").dataset.iurl; $("sheet").dataset.iurl = "";
    if (iu) setTimeout(function () { URL.revokeObjectURL(iu); }, 60000);
  }
  var toastTimer;
  function toast(msg) { var t = $("toast"); t.textContent = msg; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.hidden = true; }, 2600); }

  /* ---------- Google Drive sync (Wan 9 Dec 2026; same engine as VSO Order) ----------
     Every phone keeps its own copy and the file "Data Payment Breakdown" in the shared Drive folder "SA Hub Data".
     Merge by breakdown id: the newer "updated" wins; deletes travel as markers. A new phone first reads EVERY data file,
     makes a "(backup YYYY-MM-DD)" copy, then writes the merged list. A file that cannot be read stops the sync with
     nothing written. Sync runs ~2.5 s after a change, when the app opens or comes back, and every minute while open. */
  var SK = "breakdown.drive.set";
  var SYNC = (function () { try { return JSON.parse(localStorage.getItem(SK)) || {}; } catch (e) { return {}; } })();
  function saveSet() { try { localStorage.setItem(SK, JSON.stringify(SYNC)); } catch (e) { /* full */ } }
  var syncing = false, syncAgain = false, syncState = "", syncErr = "", syncTimer = null;
  function scheduleSync() {
    if (!SYNC.on || !window.Drive) return;
    clearTimeout(syncTimer); syncTimer = setTimeout(function () { syncNow(false); }, 2500);
  }
  function mergeForms(a, b) {
    var m = {}, out = [];
    (a || []).concat(b || []).forEach(function (o) {
      if (!o || !o.id) return;
      var k = m[o.id];
      if (k === undefined) { m[o.id] = out.length; out.push(o); }
      else if ((o.updated || 0) > (out[k].updated || 0)) out[k] = o;
    });
    return out;
  }
  function sig(list) {
    return list.map(function (o) { return o.id + ":" + (o.updated || 0) + (o.deleted ? "x" : ""); }).sort().join("|");
  }
  var validDoc = function (d) { return d && Array.isArray(d.forms); };
  function today() { var d = new Date(); return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); }
  var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function when(iso) {
    if (!iso) return "never";
    var d = new Date(iso);
    return d.getDate() + " " + MON[d.getMonth()] + " " + d.getFullYear() + ", " + ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2);
  }
  /* put the merged list on this phone; the breakdown that is open stays as it is while it has unsaved typing */
  function adopt(merged) {
    forms = merged;
    if (current) {
      var m = forms.find(function (o) { return o.id === current.id; });
      var typing = document.activeElement && $("form").contains(document.activeElement);
      if (m && m !== current) {
        if (!dirty && !typing && !m.deleted) { current = m; fillForm(m.data); }
        else if (!m.deleted || dirty) forms[forms.indexOf(m)] = current;
      }
    }
    saveAll(forms, true);
    if (!$("listView").hidden) renderList();
  }
  function syncNow(interactive) {
    if (!window.Drive) return Promise.resolve();
    if (syncing) { syncAgain = true; return Promise.resolve(); }
    saveCurrent();
    syncing = true; syncState = "busy"; updateCloud();
    var fileId = SYNC.fileId || "", remoteMod = "";
    return Promise.resolve().then(function () {
      if (Drive.hasToken()) return;
      if (!interactive && !Drive.canRefresh()) throw new Error("NEED_SIGNIN");
      return Drive.getToken(interactive && !SYNC.email, SYNC.email, interactive);
    }).then(function () {
      if (!fileId) return null;
      return Drive.meta(fileId).then(function (m) {
        if (m.trashed) { fileId = ""; return null; }
        remoteMod = m.modifiedTime || "";
        if (remoteMod && remoteMod === SYNC.mod && sig(forms) === SYNC.sig) return "same";
        return Drive.read(fileId).then(function (d) { if (!validDoc(d)) throw new Error("REMOTE_UNREADABLE"); return { remote: d, first: false }; });
      }, function (e) { if (/ 404/.test(e.message)) { fileId = ""; return null; } throw e; });
    }).then(function (st) {
      if (st || fileId) return st;
      /* first link on this phone (or the file was deleted): read every data file in Drive and merge them all */
      return Drive.findFiles().then(function (files) {
        var all = [], best = null, bestN = -1;
        return files.reduce(function (p, fl) {
          return p.then(function () {
            return Drive.read(fl.id).then(function (d) {
              if (!validDoc(d)) throw new Error("REMOTE_UNREADABLE");
              all = mergeForms(all, d.forms);
              if (d.forms.length > bestN) { best = fl; bestN = d.forms.length; }
            });
          });
        }, Promise.resolve()).then(function () {
          if (!best) return null;
          fileId = best.id;
          return { remote: { forms: all }, first: true };
        });
      });
    }).then(function (st) {
      if (st === "same") return null;
      var changed = true;
      if (st) {
        var merged = mergeForms(forms, st.remote.forms);
        var have = {}; merged.forEach(function (o) { have[o.id] = 1; });
        if (st.remote.forms.some(function (o) { return o && o.id && !have[o.id]; })) throw new Error("MERGE_GUARD");
        changed = sig(merged) !== sig(st.remote.forms);
        adopt(merged);
        if (st.first && st.remote.forms.length) {
          return Drive.copy(fileId, Drive.fileName() + " (backup " + today() + ")").then(function () { return true; });
        }
      }
      return changed || !fileId;
    }).then(function (upload) {
      if (!upload) return null;
      var payload = { app: "Loan Breakdown", version: 1, updatedAt: new Date().toISOString(), forms: forms };
      return (fileId ? Drive.update(fileId, payload) : Drive.create(payload)).then(function (r) {
        fileId = r.id || fileId; remoteMod = r.modifiedTime || "";
      });
    }).then(function () {
      if (SYNC.folderFor === fileId) return;
      return Drive.toFolder(fileId).then(function () { SYNC.folderFor = fileId; }, function (e) { if (e.message === "AUTH_EXPIRED") throw e; });
    }).then(function () {
      SYNC.fileId = fileId; SYNC.mod = remoteMod; SYNC.sig = sig(forms); SYNC.lastSync = new Date().toISOString();
      return SYNC.email ? "" : Drive.email();
    }).then(function (em) {
      if (em) SYNC.email = em;
      saveSet(); syncState = ""; syncErr = "";
      if (interactive) toast("Synced with Google Drive");
    }).catch(function (e) {
      syncState = e.message === "NEED_SIGNIN" ? "" : "err"; syncErr = e.message;
      if (interactive) toast(e.message === "NO_CLIENT_ID" ? "Google Drive is not set up (no client ID)"
        : /REMOTE_UNREADABLE|MERGE_GUARD/.test(e.message) ? "Sync stopped to keep your data safe - nothing was written. Try again later."
        : "Sync failed: " + e.message);
    }).then(function () {
      syncing = false; updateCloud();
      if (!$("listView").hidden) renderList();
      if (!$("sheet").hidden && $("sheet").dataset.drive) driveSheet();
      if (syncAgain) { syncAgain = false; setTimeout(function () { syncNow(false); }, 200); }
    });
  }
  function signIn() {
    SYNC.on = true; saveSet();
    return syncNow(true).then(function () {
      if (!Drive.connected()) { SYNC.on = false; saveSet(); }
      updateCloud(); driveSheet();
    });
  }
  function disconnect() {
    if (!confirm("Disconnect Google Drive on this phone? Your breakdowns stay on this phone and in Google Drive.")) return;
    Drive.forget();
    SYNC = {}; saveSet(); updateCloud(); renderList(); driveSheet();
  }
  function updateCloud() {
    var b = $("cloudBtn"); if (!b) return;
    b.hidden = !window.Drive;
    var st = !SYNC.on ? "" : syncState === "busy" ? "busy" : syncState === "err" ? "err" : window.Drive && Drive.connected() ? "on" : "off";
    b.className = "iconbtn cloudbtn " + st;
    b.title = !SYNC.on ? "Google Drive: not connected" : st === "on" ? "Google Drive: connected" : st === "busy" ? "Syncing..." : st === "err" ? "Sync problem" : "Google Drive: reconnect";
  }
  function driveSheet() {
    var ok = SYNC.on && Drive.connected(), n = live().length;
    $("sheetTitle").textContent = "Google Drive sync";
    var body = $("sheetBody"); body.innerHTML = "";
    $("sheet").dataset.url = ""; $("sheet").dataset.drive = "1";
    var info = el("div", { class: "drv" });
    if (!SYNC.on) {
      info.appendChild(el("p", { text: "Keep every payment breakdown in your own Google Drive, the same as VSO Order and Follow Up Cust. Sign in on each phone or tablet with the same Google account and the breakdowns stay the same on all of them." }));
      info.appendChild(el("p", { class: "muted", text: "Lost or changed phone? Sign in again and all breakdowns come back. Saved in Drive folder \"" + Drive.folderName() + "\", together with the other apps." }));
      body.appendChild(info);
      var si = el("button", { type: "button", class: "primary act", text: "Sign in with Google" });
      si.addEventListener("click", signIn);
      body.appendChild(si);
    } else {
      info.appendChild(el("p", {}, [el("b", { text: ok ? "Connected" : "Needs reconnect" }), document.createTextNode(SYNC.email ? " · " + SYNC.email : "")]));
      if (ok && Drive.canRefresh()) info.appendChild(el("p", { class: "muted", text: "Permanent key on - no more reconnecting." }));
      info.appendChild(el("p", {}, [el("b", { text: "Last sync: " + when(SYNC.lastSync) })]));
      if (syncState === "err") info.appendChild(el("p", { class: "bad", text: "Last try failed: " + syncErr }));
      info.appendChild(el("p", { class: "muted", text: n + (n === 1 ? " breakdown" : " breakdowns") + " · Drive folder \"" + Drive.folderName() + "\"" }));
      body.appendChild(info);
      var sn = el("button", { type: "button", class: "primary act", text: syncing ? "Syncing..." : ok ? "Sync now" : "Reconnect Google Drive" });
      sn.addEventListener("click", function () { syncNow(true); });
      body.appendChild(sn);
      if (ok && Drive.hasServer() && !Drive.canRefresh()) {
        var pk = el("button", { type: "button", class: "primary act sec2", text: "🔑 Turn on permanent key" });
        pk.addEventListener("click", function () {
          Drive.grantKey(SYNC.email).then(function () {
            toast(Drive.canRefresh() ? "Permanent key on. No more reconnecting." : "Google did not give a permanent key.");
            syncNow(false);
          }).catch(function (e) { toast("Could not turn on: " + e.message); });
        });
        body.appendChild(pk);
      }
      var dc = el("button", { type: "button", class: "primary act sec2", text: "Disconnect Google Drive" });
      dc.addEventListener("click", disconnect);
      body.appendChild(dc);
    }
    $("sheet").hidden = false;
  }
  var silentTry = 0;
  /* the 1-hour key ran out and there is no permanent key: the first tap reconnects quietly (Google needs a tap) */
  document.addEventListener("click", function (e) {
    if (!window.Drive || !SYNC.on || !SYNC.email || Drive.connected() || syncing || Date.now() - silentTry < 60000) return;
    if (e.target.closest && e.target.closest("#cloudBtn,.banner,#sheet")) return;
    silentTry = Date.now();
    Drive.getToken(false, SYNC.email).then(function () { syncNow(false); }).catch(function () { /* stays "reconnect" */ });
  });
  function autoPull() { if (SYNC.on && window.Drive && Drive.connected() && !document.hidden && !syncing) syncNow(false); }

  /* ---------- wire up ---------- */
  buildForm();
  $("newBtn").addEventListener("click", newForm);
  $("backBtn").addEventListener("click", function () { if (location.hash === "#edit") history.back(); else showList(); });
  $("pdfBtn").addEventListener("click", openSheet);
  $("sheetClose").addEventListener("click", closeSheet);
  if ($("cloudBtn")) $("cloudBtn").addEventListener("click", function () { if (window.Drive) driveSheet(); });
  document.addEventListener("visibilitychange", autoPull);
  setInterval(autoPull, 60000);
  updateCloud();
  if (SYNC.on && window.Drive && Drive.connected()) setTimeout(autoPull, 800); /* fetch the latest breakdowns when the app opens */
  $("sheet").addEventListener("click", function (e) { if (e.target.id === "sheet") closeSheet(); });
  window.addEventListener("hashchange", function () { if (location.hash !== "#edit" && current) showList(); });
  window.addEventListener("pagehide", saveCurrent);
  document.addEventListener("visibilitychange", function () { if (document.hidden) saveCurrent(); });
  if (location.hash === "#edit") history.replaceState(null, "", location.pathname);
  showList();
  if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) navigator.serviceWorker.register("sw.js").catch(function () {});
  window.__bd = { buildPdf: buildPdf, compute: compute, forms: function () { return forms; }, syncNow: syncNow };
})();
