'use strict';
// Stok mantığı: ekran ve veritabanından bağımsız, Node'da da test edilebilir.
const Core = (function () {
  const S = { products: {}, lots: {}, people: {}, moves: [], meta: {} };
  const DEFAULTS = { soonDays: 30, remindDays: 3 };
  let commit = function () {};

  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const negId = (b) => 'neg-' + b;
  const z = (n) => String(n).padStart(2, '0');
  function todayISO(d) { d = d || new Date(); return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()); }
  function addDays(iso, n) { const p = iso.split('-').map(Number); return todayISO(new Date(p[0], p[1] - 1, p[2] + n)); }
  function fmtDate(iso) { if (!iso) return ''; const p = iso.split('-'); return p[2] + '.' + p[1] + '.' + p[0]; }
  function ageOf(birth, now) {
    if (!birth) return null; now = now || new Date();
    const p = birth.split('-').map(Number);
    let a = now.getFullYear() - p[0];
    if (now.getMonth() + 1 < p[1] || (now.getMonth() + 1 === p[1] && now.getDate() < p[2])) a--;
    return a;
  }
  const newCh = () => ({ products: [], lots: [], people: [], moves: [], meta: [] });
  const touch = (ch, store, o) => { if (!ch[store].includes(o)) ch[store].push(o); };

  function lotsOf(b) { return Object.values(S.lots).filter((l) => l.barcode === b); }
  function stockOf(b) { return lotsOf(b).reduce((a, l) => a + l.qty, 0); }
  function sortFEFO(a, b) {
    if (a.skt && b.skt) return a.skt < b.skt ? -1 : a.skt > b.skt ? 1 : a.created - b.created;
    if (a.skt) return -1; if (b.skt) return 1; return a.created - b.created;
  }
  function setting(k) { const s = S.meta.settings || {}; return s[k] != null ? s[k] : DEFAULTS[k]; }
  function setMeta(k, v) { S.meta[k] = v; const ch = newCh(); ch.meta.push({ k, v }); commit(ch); }
  function setSetting(k, v) { setMeta('settings', Object.assign({}, S.meta.settings || {}, { [k]: v })); }

  // Kod → ürün. Ürünün asıl barkodu ya da ona bağlanan ek kodlar (aliases) eşleşir.
  function findProduct(code) {
    code = String(code == null ? '' : code).trim(); if (!code) return null;
    if (S.products[code]) return S.products[code];
    return Object.values(S.products).find((p) => (p.aliases || []).indexOf(code) >= 0) || null;
  }
  function addAlias(barcode, code) {
    const p = S.products[barcode]; if (!p) throw new Error('Ürün bulunamadı');
    code = String(code || '').trim(); if (!code) throw new Error('Kod boş');
    const ex = findProduct(code); if (ex) throw new Error('Bu kod zaten kayıtlı: ' + ex.name);
    p.aliases = (p.aliases || []).concat(code);
    const ch = newCh(); ch.products.push(p); commit(ch); return p;
  }
  // Okunan koda benzeyen kayıtlı ürünler: baştaki sıfır farkı, bir kodun diğerini içermesi, tek hane farkı
  function similarProducts(code) {
    code = String(code || '').trim(); const norm = (c) => c.replace(/^0+/, ''); const out = [];
    for (const p of Object.values(S.products)) {
      let best = 0;
      for (const k of [p.barcode].concat(p.aliases || [])) {
        if (p.manual && k === p.barcode) continue;
        if (norm(k) === norm(code)) best = Math.max(best, 3);
        else if (/^\d+$/.test(k) && /^\d+$/.test(code)) {
          if (Math.min(k.length, code.length) >= 6 && (k.indexOf(code) >= 0 || code.indexOf(k) >= 0)) best = Math.max(best, 2);
          else if (k.length === code.length) { let d = 0; for (let i = 0; i < k.length; i++) if (k[i] !== code[i]) d++; if (d <= 1) best = Math.max(best, 2); }
        }
      }
      if (best) out.push({ p, best });
    }
    return out.sort((a, b) => b.best - a.best).map((x) => x.p);
  }
  const newManualCode = () => 'M-' + uid();
  const codeLabel = (b) => (S.products[b] && S.products[b].manual ? 'Barkodsuz' : b);
  function createProduct(barcode, name, opts) {
    barcode = String(barcode || '').trim(); name = String(name || '').trim();
    if (!barcode) throw new Error('Barkod boş');
    if (!name) throw new Error('Ürün adı boş');
    if (S.products[barcode] || findProduct(barcode)) throw new Error('Bu barkod zaten kayıtlı');
    const dup = Object.values(S.products).find((x) => x.name.toLocaleLowerCase('tr') === name.toLocaleLowerCase('tr'));
    if (opts && opts.manual && dup) throw new Error('Bu isimde bir ürün zaten var: ' + dup.name);
    const p = { barcode, name, created: Date.now() };
    if (opts && opts.manual) p.manual = true;
    S.products[barcode] = p; const ch = newCh(); ch.products.push(p); commit(ch); return p;
  }
  function renameProduct(barcode, name) {
    name = String(name || '').trim(); if (!name) throw new Error('Ürün adı boş');
    const p = S.products[barcode]; p.name = name; const ch = newCh(); ch.products.push(p); commit(ch); return p;
  }
  function mkMove(type, p, qty, extra) {
    return Object.assign({ id: uid(), ts: Date.now(), type, barcode: p.barcode, name: p.name, qty, undone: false }, extra);
  }
  function posQty(q) {
    q = Math.floor(Number(q));
    if (!(q > 0)) throw new Error('Adet 1 veya daha büyük olmalı');
    return q;
  }

  function checkSkt(skt) {
    if (!skt || !/^\d{4}-\d{2}-\d{2}$/.test(skt) || skt < '2000-01-01') throw new Error('Son kullanma tarihi (SKT) girilmeden stok eklenemez');
  }
  // Giriş: önce varsa eksi bakiyeyi kapatır, kalanı lot+SKT'ye göre partiye ekler.
  function allocIn(ch, barcode, qty, lot, skt) {
    const allocs = [], neg = S.lots[negId(barcode)];
    let rest = qty;
    if (neg && neg.qty < 0) {
      const a = Math.min(rest, -neg.qty); neg.qty += a; rest -= a;
      allocs.push({ lotId: neg.id, qty: a }); touch(ch, 'lots', neg);
    }
    if (rest > 0) {
      let l = lotsOf(barcode).find((x) => x.id !== negId(barcode) && x.lot === lot && (x.skt || null) === skt);
      if (!l) { l = { id: uid(), barcode, lot, skt, qty: 0, created: Date.now() }; S.lots[l.id] = l; }
      l.qty += rest; allocs.push({ lotId: l.id, qty: rest }); touch(ch, 'lots', l);
    }
    return allocs;
  }
  function addIn(barcode, qty, opt) {
    opt = opt || {}; qty = posQty(qty);
    const p = S.products[barcode]; if (!p) throw new Error('Ürün kayıtlı değil');
    const lot = String(opt.lot || '').trim(), skt = opt.skt || null;
    checkSkt(skt);
    const ch = newCh(), allocs = allocIn(ch, barcode, qty, lot, skt);
    const m = mkMove('in', p, qty, { lot, skt, allocs });
    S.moves.push(m); touch(ch, 'moves', m); commit(ch);
    return { move: m };
  }

  // Çıkış/zayi: SKT'si en yakın partiden başlar (FEFO). Yetmezse eksiye düşer.
  function allocOut(ch, barcode, qty, lotId) {
    let cand = lotsOf(barcode).filter((l) => l.id !== negId(barcode) && l.qty > 0);
    if (lotId) {
      const s = cand.find((l) => l.id === lotId);
      if (!s) throw new Error('Seçilen partide stok yok');
      if (qty > s.qty) throw new Error('Bu partide yalnızca ' + s.qty + ' adet var');
      cand = [s];
    }
    cand.sort(sortFEFO);
    const allocs = []; let rest = qty;
    for (const l of cand) {
      if (rest <= 0) break;
      const t = Math.min(l.qty, rest); l.qty -= t; rest -= t;
      allocs.push({ lotId: l.id, qty: t }); touch(ch, 'lots', l);
    }
    let deficit = 0;
    if (rest > 0) {
      let n = S.lots[negId(barcode)];
      if (!n) { n = { id: negId(barcode), barcode, lot: '', skt: null, qty: 0, created: Date.now() }; S.lots[n.id] = n; }
      n.qty -= rest; deficit = rest; allocs.push({ lotId: n.id, qty: rest }); touch(ch, 'lots', n);
    }
    return { allocs, deficit };
  }
  function takeOut(type, barcode, qty, extra) {
    extra = extra || {}; qty = posQty(qty);
    const p = S.products[barcode]; if (!p) throw new Error('Ürün kayıtlı değil');
    const ch = newCh(), r = allocOut(ch, barcode, qty, extra.lotId);
    const info = { allocs: r.allocs };
    if (extra.person) { info.personId = extra.person.id; info.personName = extra.person.name + ' ' + extra.person.surname; }
    if (extra.reason) info.reason = extra.reason;
    if (extra.note) info.note = String(extra.note).trim();
    const m = mkMove(type, p, qty, info);
    S.moves.push(m); touch(ch, 'moves', m); commit(ch);
    return { move: m, deficit: r.deficit };
  }
  const out = (b, q, person) => takeOut('out', b, q, { person });
  const waste = (b, q, o) => takeOut('waste', b, q, { reason: o.reason, note: o.note, lotId: o.lotId });

  // Son okutmanın adedini DEĞİŞTİRİR (üstüne eklemez): okutup "5 adet" derseniz toplam 5 olur.
  function setLastQty(qty) {
    qty = posQty(qty);
    const m = lastActive(); if (!m) throw new Error('Düzeltilecek işlem yok');
    if (m.type === 'waste') throw new Error('Elle düşme sonradan değiştirilemez; geri alıp yeniden girin');
    const ch = newCh();
    for (const a of m.allocs) {
      const l = S.lots[a.lotId]; if (!l) continue;
      l.qty += (m.type === 'in' ? -a.qty : a.qty); touch(ch, 'lots', l);
    }
    let deficit = 0;
    if (m.type === 'in') m.allocs = allocIn(ch, m.barcode, qty, m.lot || '', m.skt || null);
    else { const r = allocOut(ch, m.barcode, qty); m.allocs = r.allocs; deficit = r.deficit; }
    m.qty = qty; m.edited = true; touch(ch, 'moves', m); commit(ch);
    return { move: m, deficit };
  }

  function lastActive() { for (let i = S.moves.length - 1; i >= 0; i--) if (!S.moves[i].undone && !S.moves[i].locked) return S.moves[i]; return null; }
  function undoLast() {
    const m = lastActive(); if (!m) throw new Error('Geri alınacak işlem yok');
    const ch = newCh();
    for (const a of m.allocs) {
      const l = S.lots[a.lotId]; if (!l) continue;
      l.qty += (m.type === 'in' ? -a.qty : a.qty); touch(ch, 'lots', l);
    }
    m.undone = true; m.undoneAt = Date.now(); touch(ch, 'moves', m); commit(ch);
    return m;
  }

  function expiryInfo(barcode, soonDays) {
    const t = todayISO(), lim = addDays(t, soonDays == null ? setting('soonDays') : soonDays);
    let soon = 0, expired = 0, next = null;
    for (const l of lotsOf(barcode)) {
      if (l.qty <= 0 || !l.skt) continue;
      if (l.skt < t) expired += l.qty; else if (l.skt <= lim) soon += l.qty;
      if (!next || l.skt < next) next = l.skt;
    }
    return { soon, expired, next };
  }

  // Ürünü tamamen siler (stok 0 olsa da olmasa da). keepHistory: hareket kayıtları kalır ama geri alınamaz.
  function deleteProduct(barcode, opt) {
    const p = S.products[barcode]; if (!p) throw new Error('Ürün bulunamadı');
    const ch = newCh(); ch.deleted = { products: [barcode], lots: [], moves: [] };
    for (const l of lotsOf(barcode)) { delete S.lots[l.id]; ch.deleted.lots.push(l.id); }
    delete S.products[barcode];
    if (opt && opt.keepHistory) {
      for (const m of S.moves) if (m.barcode === barcode && !m.locked) { m.locked = true; touch(ch, 'moves', m); }
    } else {
      S.moves = S.moves.filter((m) => { if (m.barcode !== barcode) return true; ch.deleted.moves.push(m.id); return false; });
    }
    commit(ch);
  }
  const movesOf = (b) => S.moves.filter((m) => m.barcode === b).length;

  // Kişiler
  function personData(d) {
    const o = {
      name: String(d.name || '').trim(), surname: String(d.surname || '').trim(),
      birth: d.birth || '', idType: d.idType === 'Pasaport' ? 'Pasaport' : 'TC',
      idNo: String(d.idNo || '').trim().replace(/\s+/g, ''),
    };
    if (!o.name || !o.surname) throw new Error('Ad ve soyad gerekli');
    if (o.birth && o.birth > todayISO()) throw new Error('Doğum tarihi gelecekte olamaz');
    if (o.idNo && o.idType === 'TC' && !/^\d{11}$/.test(o.idNo)) throw new Error('T.C. kimlik numarası 11 haneli rakam olmalı');
    return o;
  }
  function dupId(o, exceptId) {
    if (!o.idNo) return null;
    return Object.values(S.people).find((x) => x.id !== exceptId && x.idNo && x.idNo.toLowerCase() === o.idNo.toLowerCase());
  }
  function addPerson(d) {
    const o = personData(d); if (dupId(o)) throw new Error('Bu numarayla kayıtlı kişi var: ' + dupId(o).name + ' ' + dupId(o).surname);
    const p = Object.assign({ id: uid(), created: Date.now() }, o);
    S.people[p.id] = p; const ch = newCh(); ch.people.push(p); commit(ch); return p;
  }
  function updatePerson(id, d) {
    const o = personData(d); if (dupId(o, id)) throw new Error('Bu numarayla başka kişi kayıtlı');
    const p = Object.assign(S.people[id], o); const ch = newCh(); ch.people.push(p); commit(ch); return p;
  }
  function deletePerson(id) {
    delete S.people[id]; const ch = newCh(); ch.deleted = { people: [id] }; commit(ch);
  }

  // Yedek
  function exportAll() {
    return {
      app: 'stoktakip', version: 1, exportedAt: new Date().toISOString(),
      products: Object.values(S.products), lots: Object.values(S.lots), people: Object.values(S.people),
      moves: S.moves, meta: Object.entries(S.meta).map(([k, v]) => ({ k, v })),
    };
  }
  function importAll(o) {
    if (!o || o.app !== 'stoktakip' || !Array.isArray(o.products) || !Array.isArray(o.lots) ||
        !Array.isArray(o.people) || !Array.isArray(o.moves)) throw new Error('Bu dosya Stok Takip yedeği değil');
    for (const p of o.products) if (!p || typeof p.barcode !== 'string' || typeof p.name !== 'string') throw new Error('Yedekte bozuk ürün kaydı var');
    for (const l of o.lots) if (!l || typeof l.id !== 'string' || typeof l.barcode !== 'string' || typeof l.qty !== 'number') throw new Error('Yedekte bozuk parti kaydı var');
    for (const p of o.people) if (!p || typeof p.id !== 'string' || typeof p.name !== 'string') throw new Error('Yedekte bozuk kişi kaydı var');
    for (const m of o.moves) if (!m || typeof m.id !== 'string' || typeof m.barcode !== 'string' || !Array.isArray(m.allocs)) throw new Error('Yedekte bozuk hareket kaydı var');
    S.products = {}; S.lots = {}; S.people = {}; S.moves = []; S.meta = {};
    o.products.forEach((p) => (S.products[p.barcode] = p));
    o.lots.forEach((l) => (S.lots[l.id] = l));
    o.people.forEach((p) => (S.people[p.id] = p));
    S.moves = o.moves.slice().sort((a, b) => a.ts - b.ts);
    (o.meta || []).forEach((r) => { if (r && typeof r.k === 'string') S.meta[r.k] = r.v; });
    const ch = newCh(); ch.replaceAll = true;
    ch.products = Object.values(S.products); ch.lots = Object.values(S.lots); ch.people = Object.values(S.people);
    ch.moves = S.moves.slice(); ch.meta = Object.entries(S.meta).map(([k, v]) => ({ k, v }));
    commit(ch);
  }

  // CSV (Türkçe Excel için ; ayracı ve BOM)
  function cell(v) {
    let s = v == null ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return '"' + s.replace(/"/g, '""') + '"';
  }
  const toCSV = (rows) => '﻿' + rows.map((r) => r.map(cell).join(';')).join('\r\n');
  const fmtTs = (ts) => { const d = new Date(ts); return todayISO(d).split('-').reverse().join('.') + ' ' + z(d.getHours()) + ':' + z(d.getMinutes()); };
  const TYPE_TR = { in: 'Giriş', out: 'Çıkış', waste: 'Elle düşüldü' };
  function stockCSV() {
    const rows = [['Barkod', 'Ürün', 'Lot', 'SKT', 'Parti adedi', 'Ürün toplamı']];
    Object.values(S.products).sort((a, b) => a.name.localeCompare(b.name, 'tr')).forEach((p) => {
      const ls = lotsOf(p.barcode).filter((l) => l.qty !== 0).sort(sortFEFO), tot = stockOf(p.barcode);
      if (!ls.length) rows.push([codeLabel(p.barcode), p.name, '', '', 0, tot]);
      ls.forEach((l, i) => rows.push([codeLabel(p.barcode), p.name, l.lot, fmtDate(l.skt), l.qty, i === 0 ? tot : '']));
    });
    return toCSV(rows);
  }
  function movesCSV() {
    const rows = [['Tarih', 'İşlem', 'Barkod', 'Ürün', 'Adet', 'Kişi', 'Neden', 'Not', 'Lot', 'SKT', 'Geri alındı']];
    S.moves.slice().reverse().forEach((m) => rows.push([fmtTs(m.ts), TYPE_TR[m.type], codeLabel(m.barcode), m.name, m.qty,
      m.personName || '', m.reason || '', m.note || '', m.lot || '', fmtDate(m.skt), m.undone ? 'Evet' : '']));
    return toCSV(rows);
  }
  function peopleCSV() {
    const rows = [['Ad', 'Soyad', 'Doğum tarihi', 'Yaş', 'Kimlik türü', 'Kimlik/Pasaport no']];
    Object.values(S.people).sort((a, b) => (a.name + a.surname).localeCompare(b.name + b.surname, 'tr'))
      .forEach((p) => rows.push([p.name, p.surname, fmtDate(p.birth), ageOf(p.birth), p.idNo ? (p.idType === 'TC' ? 'T.C. Kimlik' : 'Pasaport') : '', p.idNo]));
    return toCSV(rows);
  }

  function dueBackup(now) {
    now = now || Date.now();
    const has = Object.keys(S.products).length || Object.keys(S.people).length || S.moves.length;
    if (!has) return false;
    const last = S.meta.lastBackup;
    if (!last) return true;
    return (now - last) / 86400000 >= setting('remindDays');
  }

  return {
    S, setCommit: (f) => { commit = f; }, uid, todayISO, addDays, fmtDate, fmtTs, ageOf, setting, setSetting, setMeta,
    lotsOf, stockOf, createProduct, findProduct, addAlias, similarProducts, renameProduct, deleteProduct, movesOf, newManualCode, codeLabel, addIn, out, waste, setLastQty, undoLast, lastActive, expiryInfo,
    addPerson, updatePerson, deletePerson, exportAll, importAll, stockCSV, movesCSV, peopleCSV, dueBackup, negId, TYPE_TR,
  };
})();
if (typeof module !== 'undefined') module.exports = Core;
