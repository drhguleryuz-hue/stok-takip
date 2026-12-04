'use strict';
(function () {
  const S = Core.S;
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const trSort = (a, b) => a.localeCompare(b, 'tr');
  const APP_VERSION = 'v6';
  const STORES = ['products', 'lots', 'people', 'moves', 'meta'];
  let db;

  // ---------- Veritabanı (telefonda, internetsiz) ----------
  function openDB() {
    return new Promise((res, rej) => {
      const r = indexedDB.open('stoktakip', 1);
      r.onupgradeneeded = () => {
        const d = r.result;
        d.createObjectStore('products', { keyPath: 'barcode' });
        d.createObjectStore('lots', { keyPath: 'id' });
        d.createObjectStore('people', { keyPath: 'id' });
        d.createObjectStore('moves', { keyPath: 'id' });
        d.createObjectStore('meta', { keyPath: 'k' });
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  }
  const readAll = (n) => new Promise((res, rej) => { const q = db.transaction(n).objectStore(n).getAll(); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
  async function loadAll() {
    (await readAll('products')).forEach((p) => (S.products[p.barcode] = p));
    (await readAll('lots')).forEach((l) => (S.lots[l.id] = l));
    (await readAll('people')).forEach((p) => (S.people[p.id] = p));
    S.moves = (await readAll('moves')).sort((a, b) => a.ts - b.ts);
    (await readAll('meta')).forEach((r) => (S.meta[r.k] = r.v));
  }
  Core.setCommit((ch) => {
    try {
      const t = db.transaction(STORES, 'readwrite');
      if (ch.replaceAll) STORES.forEach((n) => t.objectStore(n).clear());
      STORES.forEach((n) => (ch[n] || []).forEach((o) => t.objectStore(n).put(o)));
      if (ch.deleted) Object.keys(ch.deleted).forEach((n) => ch.deleted[n].forEach((k) => t.objectStore(n).delete(k)));
      t.onerror = t.onabort = () => { toast('Kayıt hatası! Sayfa yenileniyor.', 'err'); setTimeout(() => location.reload(), 1800); };
    } catch (e) { toast('Kayıt hatası: ' + e.message, 'err'); }
  });

  // ---------- Telefonun geri tuşu ----------
  // Her pencere/ekran bir "katman". Geri tuşu en üstteki katmanı kapatır; katman kalmayınca uygulamadan çıkar.
  const Nav = (function () {
    const layers = [], q = []; let busy = false, waiting = false, timer = null;
    function pump() {
      if (busy || !q.length) return;
      const op = q.shift();
      if (op === 'push') { history.pushState({ l: 1 }, ''); pump(); }
      else {
        busy = true; waiting = true; history.back();
        timer = setTimeout(() => { if (waiting) { waiting = false; busy = false; pump(); } }, 600);
      }
    }
    function push(onBack) { const l = { onBack }; layers.push(l); q.push('push'); pump(); return l; }
    function drop(l) { if (!l) return; const i = layers.indexOf(l); if (i < 0) return; layers.splice(i, 1); q.push('back'); pump(); }
    window.addEventListener('popstate', () => {
      if (waiting) { waiting = false; busy = false; clearTimeout(timer); pump(); return; }
      const l = layers.pop(); if (l) l.onBack();
    });
    return { push, drop, depth: () => layers.length };
  })();

  // ---------- Küçük yardımcılar ----------
  function toast(msg, kind) {
    const d = document.createElement('div'); d.textContent = msg; if (kind) d.className = kind;
    $('#toast').appendChild(d); setTimeout(() => d.remove(), kind === 'err' ? 4500 : 2200);
  }
  let audioCtx;
  function beep(freq) {
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.frequency.value = freq || 880; g.gain.value = 0.15; o.connect(g); g.connect(audioCtx.destination);
      o.start(); o.stop(audioCtx.currentTime + 0.12);
    } catch (e) { /* ses yoksa sessiz geç */ }
    if (navigator.vibrate) navigator.vibrate(60);
  }
  function overlay(html, top, onBack) {
    const o = document.createElement('div'); o.className = 'ov' + (top ? ' top' : '');
    o.innerHTML = '<div class="sheet">' + html + '</div>';
    $('#modals').appendChild(o);
    const layer = Nav.push(() => { o.remove(); if (onBack) onBack(); });
    o.close = () => { o.remove(); Nav.drop(layer); };
    return o;
  }
  // Form penceresi: değerleri verir, vazgeçilirse null
  function formModal(cfg) {
    return new Promise((resolve) => {
      const f = cfg.fields.map((x) => {
        const id = 'f_' + x.k; let inp;
        if (x.type === 'select') inp = '<select id="' + id + '">' + x.options.map((o) => '<option value="' + esc(o.v) + '"' + (o.v === x.value ? ' selected' : '') + '>' + esc(o.t) + '</option>').join('') + '</select>';
        else inp = '<input id="' + id + '" type="' + (x.type || 'text') + '" value="' + esc(x.value || '') + '"' + (x.inputmode ? ' inputmode="' + x.inputmode + '"' : '') + (x.max ? ' max="' + x.max + '"' : '') + ' autocomplete="off">';
        return '<label for="' + id + '">' + esc(x.label) + '</label>' + inp;
      }).join('');
      const o = overlay('<h2>' + esc(cfg.title) + '</h2>' + (cfg.intro ? '<div class="mu">' + esc(cfg.intro) + '</div>' : '') + f +
        '<div class="err-t" id="f_err"></div><button class="btn" id="f_ok">' + esc(cfg.ok || 'Tamam') + '</button><button class="btn sec" id="f_no">Vazgeç</button>', true, () => resolve(null));
      const first = o.querySelector('input,select'); if (first) setTimeout(() => first.focus(), 50);
      const done = (v) => { o.close(); resolve(v); };
      o.querySelector('#f_no').onclick = () => done(null);
      const submit = () => {
        const v = {}; cfg.fields.forEach((x) => (v[x.k] = o.querySelector('#f_' + x.k).value));
        try { if (cfg.validate) cfg.validate(v); } catch (e) { o.querySelector('#f_err').textContent = e.message; return; }
        done(v);
      };
      o.querySelector('#f_ok').onclick = submit;
      o.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
    });
  }
  function confirmBox(title, text, ok, danger) {
    return new Promise((resolve) => {
      const o = overlay('<h2>' + esc(title) + '</h2><div>' + esc(text) + '</div><button class="btn' + (danger ? ' dng' : '') + '" id="c_ok">' + esc(ok || 'Evet') + '</button><button class="btn sec" id="c_no">Vazgeç</button>', true, () => resolve(false));
      o.querySelector('#c_ok').onclick = () => { o.close(); resolve(true); };
      o.querySelector('#c_no').onclick = () => { o.close(); resolve(false); };
    });
  }
  function choiceBox(title, text, buttons) {
    return new Promise((resolve) => {
      const o = overlay('<h2>' + esc(title) + '</h2><div>' + esc(text) + '</div>' + buttons.map((b, i) => '<button class="btn ' + (b.cls || '') + '" data-i="' + i + '">' + esc(b.t) + '</button>').join('') + '<button class="btn sec" id="ch_no">Vazgeç</button>', true, () => resolve(null));
      o.querySelectorAll('[data-i]').forEach((b) => (b.onclick = () => { o.close(); resolve(buttons[Number(b.dataset.i)].v); }));
      o.querySelector('#ch_no').onclick = () => { o.close(); resolve(null); };
    });
  }
  const fmtDT = (ts) => Core.fmtTs(ts);
  const sktText = (skt) => (skt ? Core.fmtDate(skt) : 'SKT yok');

  // ---------- Durum ----------
  let tab = 'stok', personId = null, stokFilter = 'all', stokQ = '', kisiQ = '', hFilter = 'all', hLimit = 100;
  let tabLayer = null, personLayer = null;
  function goTab(t) {
    if (personLayer) { Nav.drop(personLayer); personLayer = null; }
    personId = null;
    if (t === 'stok') { if (tabLayer) { Nav.drop(tabLayer); tabLayer = null; } }
    else if (!tabLayer) tabLayer = Nav.push(() => { tab = 'stok'; tabLayer = null; render(); });
    tab = t; render();
  }
  function enterPerson(id) { personId = id; personLayer = Nav.push(() => { personLayer = null; personId = null; render(); }); render(); }
  function leavePerson() { if (personLayer) { Nav.drop(personLayer); personLayer = null; } personId = null; render(); }
  const TITLES = { stok: 'Genel Stok', giris: 'Stok Girişi', kisi: 'Kişiler', hareket: 'Hareket Geçmişi', yedek: 'Yedek ve Ayarlar' };

  function render() {
    document.querySelectorAll('#nav button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
    const v = $('#view');
    $('#ttl').textContent = tab === 'kisi' && personId && S.people[personId] ? 'Kişi' : TITLES[tab];
    if (tab === 'stok') { v.innerHTML = viewStok(); updateStokList(); }
    else if (tab === 'giris') v.innerHTML = viewGiris();
    else if (tab === 'kisi') { v.innerHTML = personId && S.people[personId] ? viewPerson() : viewKisi(); if (!(personId && S.people[personId])) updateKisiList(); }
    else if (tab === 'hareket') v.innerHTML = viewHareket();
    else v.innerHTML = viewYedek();
    $('[data-act="undo"]').style.display = Core.lastActive() ? '' : 'none';
  }
  const backupBanner = () => Core.dueBackup() ? '<div class="banner">⏰ <b>Yedek zamanı.</b> Son yedekten bu yana ' + Core.setting('remindDays') + ' günden fazla geçti.<div><button class="btn sm" data-tab-go="yedek" style="margin-top:8px">Yedek al</button></div></div>' : '';

  // ---------- Genel stok ----------
  function stokRows() {
    const soonDays = Core.setting('soonDays');
    return Object.values(S.products).map((p) => ({ p, tot: Core.stockOf(p.barcode), ex: Core.expiryInfo(p.barcode, soonDays) }));
  }
  function viewStok() {
    const rows = stokRows();
    const neg = rows.filter((r) => r.tot < 0).length, soon = rows.reduce((a, r) => a + r.ex.soon, 0), exp = rows.reduce((a, r) => a + r.ex.expired, 0);
    return backupBanner() +
      '<div class="stats"><div><b>' + rows.length + '</b><span>ürün çeşidi</span></div><div><b class="' + (neg ? 'red' : '') + '">' + neg + '</b><span>eksi stok</span></div><div><b class="' + (soon + exp ? 'org' : '') + '">' + (soon + exp) + '</b><span>SKT sorunlu adet</span></div></div>' +
      '<input id="stok-q" placeholder="Ürün adı veya barkod ara" value="' + esc(stokQ) + '">' +
      '<div class="chips">' + [['all', 'Tümü'], ['neg', 'Eksi stok'], ['exp', 'SKT yaklaşan/geçen']].map((c) => '<button class="chip' + (stokFilter === c[0] ? ' on' : '') + '" data-act="stok-f" data-f="' + c[0] + '">' + c[1] + '</button>').join('') + '</div>' +
      '<div id="stok-list"></div>';
  }
  function updateStokList() {
    const el = $('#stok-list'); if (!el) return;
    const q = stokQ.trim().toLocaleLowerCase('tr');
    let rows = stokRows().filter((r) => !q || r.p.name.toLocaleLowerCase('tr').includes(q) || r.p.barcode.toLowerCase().includes(q));
    if (stokFilter === 'neg') rows = rows.filter((r) => r.tot < 0);
    if (stokFilter === 'exp') rows = rows.filter((r) => r.ex.soon + r.ex.expired > 0);
    rows.sort((a, b) => (a.tot < 0 !== b.tot < 0 ? (a.tot < 0 ? -1 : 1) : trSort(a.p.name, b.p.name)));
    if (!rows.length) { el.innerHTML = '<div class="card mu">' + (Object.keys(S.products).length ? 'Eşleşen ürün yok.' : 'Henüz ürün yok. "Giriş" sekmesinden barkod okutarak başlayın.') + '</div>'; return; }
    el.innerHTML = rows.map((r) => {
      let b = '';
      if (r.ex.expired) b += '<span class="badge br">⛔ ' + r.ex.expired + ' adedin SKT\'si geçti</span>';
      if (r.ex.soon) b += '<span class="badge bo">⏳ ' + r.ex.soon + ' adedin SKT\'si yaklaşıyor</span>';
      if (r.tot < 0) b += '<span class="badge br">Eksi stok</span>';
      return '<div class="row' + (r.tot < 0 ? ' neg' : '') + '" data-act="prod" data-b="' + esc(r.p.barcode) + '"><div class="grow"><b>' + esc(r.p.name) + '</b><small>' + esc(r.p.manual ? 'Barkodsuz ürün' : r.p.barcode) + '</small><div>' + b + '</div></div><div class="qty' + (r.tot < 0 ? ' red' : '') + '">' + r.tot + '</div></div>';
    }).join('');
  }
  function lotTable(code) {
    const ls = Core.lotsOf(code).filter((l) => l.qty !== 0).sort((a, b) => (a.skt || '9999').localeCompare(b.skt || '9999'));
    if (!ls.length) return '<div class="mu">Partisi olan stok yok.</div>';
    const t = Core.todayISO(), lim = Core.addDays(t, Core.setting('soonDays'));
    return '<table><tr><th>Lot</th><th>SKT</th><th>Adet</th></tr>' + ls.map((l) => {
      const cls = l.id === Core.negId(code) ? 'red' : l.skt && l.skt < t ? 'red' : l.skt && l.skt <= lim ? 'org' : '';
      return '<tr class="' + cls + '"><td>' + (l.id === Core.negId(code) ? 'Eksik (açık bakiye)' : esc(l.lot || '—')) + '</td><td>' + (l.skt ? Core.fmtDate(l.skt) + (l.skt < t ? ' (geçti)' : '') : '—') + '</td><td><b>' + l.qty + '</b></td></tr>';
    }).join('') + '</table>';
  }
  // Son 20 çıkış: hastaya kullanıldı mı, zayi mi
  function useLines(code) {
    const mv = S.moves.filter((m) => m.barcode === code && !m.undone && (m.type === 'out' || m.type === 'waste')).slice(-20).reverse();
    if (!mv.length) return '<div class="card mu">Bu ürün için henüz çıkış hareketi yok.</div>';
    const used = mv.filter((m) => m.type === 'out').reduce((x, m) => x + m.qty, 0), lost = mv.filter((m) => m.type === 'waste').reduce((x, m) => x + m.qty, 0);
    const lotTxt = (m) => {
      const ls = (m.allocs || []).map((a) => S.lots[a.lotId]).filter((l) => l && l.id.indexOf('neg-') !== 0);
      return ls.length ? ' · Lot ' + esc(ls.map((l) => (l.lot || '—') + (l.skt ? ' (SKT ' + Core.fmtDate(l.skt) + ')' : '')).join(', ')) : '';
    };
    return '<div class="mu" style="margin:4px 0 8px">Son ' + mv.length + ' çıkış (en fazla 20) · hastaya kullanılan: <b>' + used + '</b> adet · zayi: <b>' + lost + '</b> adet</div>' +
      mv.map((m) => {
        const waste = m.type === 'waste';
        return '<div class="row"><div class="grow"><b class="' + (waste ? 'org' : '') + '">' + (waste ? '🗑 Zayi: ' + esc(m.reason || 'belirtilmedi') : '👤 Hastaya kullanıldı: ' + esc(m.personName || 'kişi belirtilmedi')) + '</b>' +
          '<div class="mv">' + fmtDT(m.ts) + lotTxt(m) + (m.note ? ' · Not: ' + esc(m.note) : '') + '</div></div><div class="qty ' + (waste ? 'org' : '') + '" style="font-size:20px">−' + m.qty + '</div></div>';
      }).join('');
  }
  function openProduct(code) {
    if (!S.products[code]) return;
    let sub = 'genel';
    const o = overlay('');
    const sheet = o.querySelector('.sheet');
    o.onclick = (e) => { if (e.target === o) o.close(); };
    function draw() {
      const p = S.products[code]; if (!p) { o.close(); return; }
      const tot = Core.stockOf(code);
      const tabs = '<div class="chips"><button class="chip' + (sub === 'genel' ? ' on' : '') + '" data-sub="genel">Genel</button><button class="chip' + (sub === 'detay' ? ' on' : '') + '" data-sub="detay">Ayrıntılar</button></div>';
      const head = '<h2>' + esc(p.name) + '</h2><div class="mu">' + esc(p.manual ? 'Barkodsuz ürün' : code) + '</div>' + ((p.aliases || []).length ? '<div class="mu">Bağlı ek kodlar: ' + esc(p.aliases.join(', ')) + '</div>' : '');
      const body = sub === 'detay' ? useLines(code) + '<button class="btn sec" id="p_c">Kapat</button>'
        : '<div style="margin:8px 0;font-size:20px">Toplam: <b class="' + (tot < 0 ? 'red' : '') + '">' + tot + '</b></div>' + lotTable(code) +
          '<button class="btn" id="p_w">Elle düş (kırıldı / zayi)</button><button class="btn sec" id="p_r">Adı düzenle</button><button class="btn dng" id="p_d">Ürünü sil</button><button class="btn sec" id="p_c">Kapat</button>';
      sheet.innerHTML = head + tabs + body;
    }
    sheet.onclick = async (e) => {
      const b = e.target.closest('button'); if (!b) return;
      const p = S.products[code]; if (!p) return;
      if (b.dataset.sub) { sub = b.dataset.sub; draw(); return; }
      if (b.id === 'p_c') { o.close(); return; }
      if (b.id === 'p_r') {
        const v = await formModal({ title: 'Ürün adı', fields: [{ k: 'name', label: 'Ürün adı', value: p.name }], ok: 'Kaydet', validate: (v) => { if (!v.name.trim()) throw new Error('Ad boş olamaz'); } });
        if (v) { Core.renameProduct(code, v.name); o.close(); render(); toast('Ad güncellendi'); }
      } else if (b.id === 'p_d') {
        const n = Core.movesOf(code), t = Core.stockOf(code);
        const btns = n ? [{ v: 'keep', t: 'Sil, hareket geçmişi kalsın', cls: 'dng' }, { v: 'all', t: 'Sil, hareket geçmişiyle birlikte', cls: 'dng' }] : [{ v: 'all', t: 'Evet, sil', cls: 'dng' }];
        const c = await choiceBox('Ürün silinsin mi?', p.name + ' tamamen silinecek.' + (t !== 0 ? ' Stokta görünen ' + t + ' adet de silinir.' : '') + (n ? ' Bu ürüne ait ' + n + ' hareket kaydı var. "Geçmiş kalsın" derseniz kayıtlar listelerde görünür ama geri alınamaz.' : '') + ' Bu işlem geri alınamaz.', btns);
        if (!c) return;
        try { Core.deleteProduct(code, { keepHistory: c === 'keep' }); o.close(); render(); toast('Ürün silindi'); } catch (err) { toast(err.message, 'err'); }
      } else if (b.id === 'p_w') {
        const lots = Core.lotsOf(code).filter((l) => l.qty > 0 && l.id !== Core.negId(code)).sort((x, y) => (x.skt || '9999').localeCompare(y.skt || '9999'));
        const v = await formModal({
          title: 'Elle düş: ' + p.name, intro: 'Hareket geçmişinde "Elle düşüldü" olarak görünür.',
          fields: [
            { k: 'qty', label: 'Adet', type: 'number', inputmode: 'numeric', value: '1' },
            { k: 'reason', label: 'Neden', type: 'select', value: 'Kırıldı', options: ['Kırıldı', 'Zayi oldu', 'SKT geçti', 'Sayım farkı', 'Diğer'].map((x) => ({ v: x, t: x })) },
            { k: 'lotId', label: 'Hangi partiden', type: 'select', value: '', options: [{ v: '', t: 'Otomatik (SKT\'si yakın olandan)' }].concat(lots.map((l) => ({ v: l.id, t: 'Lot ' + (l.lot || '—') + ' · ' + sktText(l.skt) + ' · ' + l.qty + ' adet' }))) },
            { k: 'note', label: 'Not (isteğe bağlı)', value: '' },
          ], ok: 'Düş',
          validate: (v) => { const q = Math.floor(Number(v.qty)); if (!(q > 0)) throw new Error('Adet 1 veya daha büyük olmalı'); },
        });
        if (!v) return;
        try {
          const r = Core.waste(code, Number(v.qty), { reason: v.reason, note: v.note, lotId: v.lotId || undefined });
          o.close(); render(); toast(r.move.qty + ' adet düşüldü (' + v.reason + ')', r.deficit ? 'warn' : '');
          if (r.deficit) toast('Stok yetmedi, ' + r.deficit + ' adet eksiye düştü', 'warn');
        } catch (err) { toast(err.message, 'err'); }
      }
    };
    draw();
  }

  // ---------- Giriş ----------
  function viewGiris() {
    return backupBanner() + '<div class="card"><b>Bu seferki ürünlerin parti bilgisi</b><div class="mu">SKT\'yi buraya yazarsanız okuttuğunuz her ürün bu parti bilgisiyle eklenir. <b>Boş bırakırsanız</b> her ürünü okutunca lot/SKT ekranı kendiliğinden açılır. SKT girilmeden stok eklenemez.</div>' +
      '<label for="in-lot">Seri / Lot no</label><input id="in-lot" autocomplete="off" value="' + esc(giris.lot) + '">' +
      '<label for="in-skt">Son kullanma tarihi (SKT)</label><input id="in-skt" type="date" value="' + esc(giris.skt) + '"></div>' +
      '<button class="btn" data-act="start-in">📷 Kamerayı aç, okutarak stok ekle</button><button class="btn sec" data-act="manual-in">✍️ Barkodsuz ürün ekle / elle ürün seç</button>' +
      '<div class="mu" style="margin:6px 2px">Her okutma 1 adet ekler. Aynı ürünü art arda saymak için kodu kameradan bir an uzaklaştırıp tekrar gösterin. Çok adet için okutmadan sonra çıkan "Adet gir" düğmesini kullanın: yazdığınız sayı o okutmanın adedi olur, üstüne eklenmez.</div>';
  }
  const giris = { lot: '', skt: '' };

  // ---------- Kişiler ----------
  const ID_OPTS = [{ v: 'TC', t: 'T.C. Kimlik No' }, { v: 'Pasaport', t: 'Pasaport No' }];
  function personFields(p) {
    p = p || {};
    return [
      { k: 'name', label: 'Ad *', value: p.name }, { k: 'surname', label: 'Soyad *', value: p.surname },
      { k: 'birth', label: 'Doğum tarihi (isteğe bağlı)', type: 'date', value: p.birth, max: Core.todayISO() },
      { k: 'idType', label: 'Belge türü (isteğe bağlı)', type: 'select', value: p.idType || 'TC', options: ID_OPTS },
      { k: 'idNo', label: 'Kimlik / pasaport numarası (isteğe bağlı)', value: p.idNo },
    ];
  }
  function viewKisi() {
    return '<button class="btn" data-act="add-person">+ Yeni kişi ekle</button><input id="kisi-q" placeholder="Ad, soyad veya numara ara" value="' + esc(kisiQ) + '" style="margin-top:4px"><div id="kisi-list" style="margin-top:10px"></div>';
  }
  function updateKisiList() {
    const el = $('#kisi-list'); if (!el) return;
    const q = kisiQ.trim().toLocaleLowerCase('tr');
    const ps = Object.values(S.people).filter((p) => !q || (p.name + ' ' + p.surname + ' ' + p.idNo).toLocaleLowerCase('tr').includes(q)).sort((a, b) => trSort(a.name + a.surname, b.name + b.surname));
    el.innerHTML = ps.length ? ps.map((p) => '<div class="row" data-act="open-person" data-id="' + esc(p.id) + '"><div class="grow"><b>' + esc(p.name + ' ' + p.surname) + '</b><small>' + personSub(p) + '</small></div><span class="mu">›</span></div>').join('')
      : '<div class="card mu">' + (Object.keys(S.people).length ? 'Eşleşen kişi yok.' : 'Henüz kişi yok. Yukarıdan ekleyin.') + '</div>';
  }
  function personSub(p) {
    const a = Core.ageOf(p.birth), parts = [];
    if (a != null) parts.push(a + ' yaş');
    if (p.idNo) parts.push((p.idType === 'TC' ? 'T.C.' : 'Pasaport') + ' ' + esc('•••' + p.idNo.slice(-4)));
    return parts.length ? parts.join(' · ') : 'Ek bilgi girilmedi';
  }
  function moveLine(m, showPerson) {
    const sign = m.type === 'in' ? '+' : '−', cls = m.type === 'in' ? 'grn' : m.type === 'waste' ? 'org' : '';
    let sub = Core.TYPE_TR[m.type];
    if (m.type === 'waste') sub += ' · ' + esc(m.reason || '') + (m.note ? ' · ' + esc(m.note) : '');
    if (showPerson && m.personName) sub += ' · ' + esc(m.personName);
    if (m.type === 'in' && (m.lot || m.skt)) sub += ' · Lot ' + esc(m.lot || '—') + ' · ' + sktText(m.skt);
    return '<div class="row' + (m.undone ? ' struck' : '') + '"><div class="grow"><b>' + esc(m.name) + '</b><div class="mv">' + sub + (m.undone ? ' · GERİ ALINDI' : '') + (!S.products[m.barcode] ? ' · ürün silindi' : '') + '</div><div class="mv">' + fmtDT(m.ts) + '</div></div><div class="qty ' + cls + '" style="font-size:20px">' + sign + m.qty + '</div></div>';
  }
  function viewPerson() {
    const p = S.people[personId];
    const mv = S.moves.filter((m) => m.personId === p.id).slice().reverse();
    return '<button class="back" data-act="back-people">‹ Kişiler</button><div class="card"><div style="font-size:20px;font-weight:700">' + esc(p.name + ' ' + p.surname) + '</div>' +
      (p.birth ? '<div class="mu">' + esc(Core.fmtDate(p.birth)) + ' · ' + Core.ageOf(p.birth) + ' yaş</div>' : '') + (p.idNo ? '<div class="mu">' + (p.idType === 'TC' ? 'T.C. Kimlik No' : 'Pasaport No') + ': ' + esc(p.idNo) + '</div>' : '') + (!p.birth && !p.idNo ? '<div class="mu">Doğum tarihi ve kimlik bilgisi girilmedi. "Düzenle" ile ekleyebilirsiniz.</div>' : '') + '</div>' +
      '<button class="btn" data-act="start-out">📷 Kamerayla ürün çıkar</button><button class="btn sec" data-act="manual-out">✍️ Barkodsuz / elle ürün seçip çıkar</button><button class="btn sec sm" data-act="edit-person">Düzenle</button><button class="btn dng sm" data-act="del-person">Sil</button>' +
      '<h3>Bu kişiye verilenler</h3>' + (mv.length ? mv.map((m) => moveLine(m, false)).join('') : '<div class="card mu">Henüz hareket yok.</div>');
  }

  // ---------- Hareketler ----------
  function viewHareket() {
    let mv = S.moves.slice().reverse();
    if (hFilter !== 'all') mv = mv.filter((m) => m.type === hFilter);
    const shown = mv.slice(0, hLimit);
    return '<div class="chips">' + [['all', 'Hepsi'], ['in', 'Giriş'], ['out', 'Çıkış'], ['waste', 'Elle düşülen']].map((c) => '<button class="chip' + (hFilter === c[0] ? ' on' : '') + '" data-act="h-f" data-f="' + c[0] + '">' + c[1] + '</button>').join('') + '</div>' +
      (shown.length ? shown.map((m) => moveLine(m, true)).join('') : '<div class="card mu">Hareket yok.</div>') +
      (mv.length > hLimit ? '<button class="btn sec" data-act="h-more">Daha fazla göster</button>' : '');
  }

  // ---------- Yedek / Ayarlar ----------
  function viewYedek() {
    const last = S.meta.lastBackup;
    return '<div class="card"><b>Son yedek:</b> ' + (last ? fmtDT(last) : '<span class="red">Hiç alınmadı</span>') +
      '<div class="mu">Veriler yalnızca bu telefonda durur. Telefon bozulur ya da Chrome verileri silinirse yedeksiz geri gelmez.</div></div>' +
      '<button class="btn" data-act="share-backup">✉️ Yedeği Gmail / WhatsApp ile gönder</button>' +
      '<div class="mu" style="margin:-2px 2px 8px">Açılan listeden Gmail\'i seçin, kendi adresinizi yazıp gönderin. Mail kendiliğinden gitmez, siz "gönder"e basarsınız.</div>' +
      '<button class="btn sec" data-act="dl-backup">Yedeği telefona indir (.json)</button>' +
      '<button class="btn sec" data-act="dl-csv" data-w="stock">Excel için: Güncel stok (.csv)</button>' +
      '<button class="btn sec" data-act="dl-csv" data-w="moves">Excel için: Hareketler (.csv)</button>' +
      '<button class="btn sec" data-act="dl-csv" data-w="people">Excel için: Kişiler (.csv)</button>' +
      '<button class="btn dng" data-act="restore">Yedekten geri yükle</button><input id="restore-file" type="file" accept=".json,application/json,text/plain" hidden>' +
      '<div class="card" style="margin-top:12px"><b>Uygulama sürümü: ' + APP_VERSION + '</b><div class="mu">Yeni özellik eklediğimde ekranda görünmüyorsa internet açıkken aşağıdaki düğmeye basın. Verileriniz silinmez.</div><button class="btn sec" data-act="update-app">🔄 Uygulamayı güncelle</button></div>' +
      '<div class="card" style="margin-top:12px"><b>Son okutulan kodlar</b><div class="mu">Okuyucunun gördüğü kodlar. Bir ürün tanınmazsa buraya bakıp bana gönderin.</div>' + scanLogHtml() + '</div>' +
      '<div class="card" style="margin-top:12px"><b>Ayarlar</b><label for="set-remind">Kaç günde bir yedek hatırlatılsın</label><input id="set-remind" type="number" inputmode="numeric" min="1" value="' + Core.setting('remindDays') + '">' +
      '<label for="set-soon">SKT kaç gün kala "yaklaşıyor" sayılsın</label><input id="set-soon" type="number" inputmode="numeric" min="1" value="' + Core.setting('soonDays') + '"></div>';
  }
  function scanLogHtml() {
    const log = (S.meta.scanLog || []).slice().reverse().slice(0, 15);
    if (!log.length) return '<div class="mu" style="margin-top:6px">Henüz okutma yok.</div>';
    return '<table>' + log.map((x) => '<tr><td>' + esc(Core.fmtTs(x.t).replace(/\.\d{4}/, '')) + '</td><td><b>' + esc(x.c) + '</b></td><td>' + esc(x.f) + '</td><td>' + (x.k ? '<span class="grn">kayıtlı</span>' : '<span class="org">yeni</span>') + '</td></tr>').join('') + '</table>';
  }
  function download(name, text, type) {
    const a = document.createElement('a'); const url = URL.createObjectURL(new Blob([text], { type }));
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
  async function shareBackup() {
    const json = JSON.stringify(Core.exportAll()), name = 'stok-yedek-' + Core.todayISO() + '.json';
    let f = new File([json], name, { type: 'application/json' });
    if (!(navigator.canShare && navigator.canShare({ files: [f] }))) f = new File([json], name, { type: 'text/plain' });
    if (navigator.canShare && navigator.canShare({ files: [f] })) {
      try {
        await navigator.share({ files: [f], title: 'Stok yedeği ' + Core.todayISO(), text: 'Stok Takip yedeği, ' + Core.todayISO() });
        Core.setMeta('lastBackup', Date.now()); toast('Yedek paylaşıldı'); render(); return;
      } catch (e) { if (e.name === 'AbortError') return; }
    }
    download(name, json, 'application/json'); Core.setMeta('lastBackup', Date.now()); toast('Paylaşım açılamadı, yedek telefona indirildi', 'warn'); render();
  }

  // ---------- Kamera okuyucu ----------
  const Scanner = (function () {
    let stream, det, timer, busy = false, lastCode = '', lastAt = 0, handler = null, track = null, cand = null;
    const eanOk = (s) => { if (!/^\d+$/.test(s)) return false; const d = s.split('').map(Number), chk = d.pop(); let sum = 0; d.reverse().forEach((x, i) => (sum += x * (i % 2 === 0 ? 3 : 1))); return (10 - (sum % 10)) % 10 === chk; };
    const validCode = (v, f) => (f === 'ean_13' || f === 'ean_8' || f === 'upc_a' ? eanOk(v) : true);
    const video = $('#sc-video');
    const msg = (t) => { const m = $('#sc-msg'); m.hidden = !t; m.textContent = t || ''; };
    async function open(title, onCode) {
      handler = onCode; $('#sc').hidden = false; $('#sc-title').textContent = title; $('#sc-info').innerHTML = ''; msg('');
      $('#sc-manual').value = ''; $('#sc-torch').hidden = true; lastCode = ''; lastAt = 0;
      if (!window.isSecureContext) return msg('Kamera için güvenli (https) bağlantı gerekiyor. Alttan barkodu elle yazabilirsiniz.');
      if (!('BarcodeDetector' in window)) return msg('Bu Chrome sürümü barkod okumayı desteklemiyor. Alttan barkodu elle yazabilirsiniz.');
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
      } catch (e) {
        return msg(e.name === 'NotAllowedError' ? 'Kamera izni verilmedi. Chrome adres çubuğundaki ayarlardan kamerayı "İzin ver" yapın.' : 'Kamera açılamadı: ' + e.name);
      }
      video.srcObject = stream; await video.play().catch(() => {});
      track = stream.getVideoTracks()[0];
      try { if (track.getCapabilities && track.getCapabilities().torch) $('#sc-torch').hidden = false; } catch (e) { /* fener yok */ }
      // ITF/Codabar/Code39 gibi türler çizgili etiketlerde yanlış kısa kod üretebildiği için kapalı
      let formats = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'qr_code', 'data_matrix'];
      try { const sup = await BarcodeDetector.getSupportedFormats(); formats = formats.filter((f) => sup.includes(f)); } catch (e) { /* hepsini dene */ }
      det = new BarcodeDetector({ formats });
      timer = setInterval(tick, 180);
    }
    async function tick() {
      if (busy || video.readyState < 2) return;
      try {
        const r = await det.detect(video); if (!r.length) return;
        const v = String(r[0].rawValue || '').trim(), fmt = r[0].format || '?'; if (!v || !validCode(v, fmt)) return;
        const now = Date.now();
        if (v === lastCode && now - lastAt < 2000) { lastAt = now; return; }
        // Yanlış okumayı önlemek için aynı kod üst üste iki karede görülmeli
        if (!cand || cand.v !== v || now - cand.t > 900) { cand = { v, t: now }; return; }
        cand = null; lastCode = v; lastAt = now; await feed(v, fmt);
      } catch (e) { /* bir kare okunamadı, devam */ }
    }
    async function feed(v, fmt) {
      if (busy) return; busy = true;
      try { await handler(v, fmt || 'elle'); } catch (e) { toast(e.message, 'err'); }
      busy = false; lastAt = Date.now();
    }
    function close() {
      clearInterval(timer); timer = null;
      if (stream) stream.getTracks().forEach((t) => t.stop());
      stream = null; track = null; video.srcObject = null; $('#sc').hidden = true; handler = null;
    }
    async function torch() { try { const on = !torch.on; await track.applyConstraints({ advanced: [{ torch: on }] }); torch.on = on; } catch (e) { toast('Fener açılamadı', 'err'); } }
    return { open, close, feed, torch, isOpen: () => !$('#sc').hidden };
  })();

  let ctx = null;
  async function resolveProduct(code, fmt) {
    const known = Core.findProduct(code); if (known) return known;
    const sim = Core.similarProducts(code), simIds = new Set(sim.map((x) => x.barcode));
    const rest = Object.values(S.products).filter((x) => !simIds.has(x.barcode)).sort((x, y) => trSort(x.name, y.name));
    const opts = [{ v: '', t: 'Yeni ürün (adını aşağıya yazın)' }].concat(sim.map((x) => ({ v: x.barcode, t: 'Benzer: ' + x.name })), rest.map((x) => ({ v: x.barcode, t: x.name })));
    const v = await formModal({
      title: 'Bu kod kayıtlı değil', intro: 'Okunan kod: ' + code + ' · tür: ' + (fmt || '?') + ' · ' + code.length + ' karakter. Daha önce kaydettiğiniz bir ürünse listeden seçin, yeni ürünse adını yazın.',
      fields: [{ k: 'link', label: 'Bu kod hangi ürüne ait?', type: 'select', value: '', options: opts }, { k: 'name', label: 'Yeni ürünse adı', value: '' }], ok: 'Kaydet',
      validate: (v) => { if (!v.link && !v.name.trim()) throw new Error('Yeni ürün için ad yazın ya da listeden bir ürün seçin'); },
    });
    if (!v) return null;
    if (v.link) { Core.addAlias(v.link, code); toast('Kod "' + S.products[v.link].name + '" ürününe bağlandı'); return S.products[v.link]; }
    return Core.createProduct(code, v.name);
  }
  function logScan(code, fmt, known) {
    const log = (S.meta.scanLog || []).slice(-29); log.push({ t: Date.now(), c: code, f: fmt || '?', k: !!known });
    Core.setMeta('scanLog', log);
  }
  function setInfo(html, cls) { $('#sc-info').innerHTML = '<div class="info ' + (cls || '') + '">' + html + '</div>'; }
  function infoHtml() {
    const l = ctx.last, tot = Core.stockOf(l.barcode), isIn = ctx.mode === 'in';
    return '<div class="nm">' + esc(l.name) + '</div>' + (isIn ? '<div class="mv">Lot ' + esc(l.lot || '—') + ' · SKT ' + Core.fmtDate(l.skt) + '</div>' : '') +
      '<div>Bu okutmada: <b>' + (isIn ? '+' : '−') + l.qty + ' adet</b> ' + (isIn ? 'eklendi' : '(' + esc(ctx.person.name + ' ' + ctx.person.surname) + ' için düşüldü)') + ' · Toplam stok: <b class="' + (tot < 0 ? 'red' : '') + '">' + tot + '</b></div>' +
      (l.deficit ? '<div class="red"><b>⚠ Stok yetersizdi, ' + l.deficit + ' adet eksiye düştü.</b></div>' : '') +
      '<div class="mv">Adedi değiştirmek için seçin (üstüne eklenmez, bu okutmanın adedi olur):</div>' +
      '<div class="mini">' + [2, 5, 10].map((n) => '<button data-act="sc-set" data-n="' + n + '">' + n + ' adet</button>').join('') + '<button data-act="sc-qty">Adet gir</button>' + (isIn ? '<button data-act="sc-batch">Lot/SKT değiştir</button>' : '') + '<button data-act="sc-undo">↩ Geri al</button></div>' +
      '<div class="mv">Bu oturumda ' + ctx.count + ' okutma</div>';
  }
  function setLast(n) {
    if (!ctx || !ctx.last) return;
    const la = Core.lastActive();
    if (!la || la.id !== ctx.last.id) { toast('Bu işlem artık değiştirilemiyor', 'err'); return; }
    try {
      const r = Core.setLastQty(n); ctx.last = Object.assign({}, r.move, { deficit: r.deficit || 0 });
      beep(r.deficit ? 330 : 880); setInfo(infoHtml(), r.deficit ? 'warn' : ctx.mode === 'in' ? '' : 'u');
    } catch (e) { toast(e.message, 'err'); }
  }
  // SKT kendiliğinden gelmiyorsa parti ekranı açılır; doldurulmadan ekleme yapılmaz.
  function askBatch(p, cur) {
    cur = cur || {};
    return formModal({
      title: 'Parti bilgisi', intro: p.name + ' · SKT girilmeden stok eklenemez.',
      fields: [
        { k: 'lot', label: 'Seri / Lot no', value: cur.lot != null ? cur.lot : ctx.lot || '' },
        { k: 'skt', label: 'Son kullanma tarihi (SKT) *', type: 'date', value: cur.skt || '' },
      ], ok: 'Kaydet ve ekle',
      validate: (v) => { if (!v.skt) throw new Error('SKT zorunlu, boş bırakılamaz'); if (v.skt < '2000-01-01') throw new Error('SKT geçersiz görünüyor, yılı kontrol edin'); },
    }).then((v) => (v ? { lot: v.lot.trim(), skt: v.skt } : null));
  }
  async function scanHandler(code, fmt) {
    logScan(code, fmt, !!Core.findProduct(code));
    const p = await resolveProduct(code, fmt); if (!p) return;
    if (ctx.mode === 'in' && !ctx.batch[p.barcode]) {
      const b = ctx.skt ? { lot: ctx.lot, skt: ctx.skt } : await askBatch(p);
      if (!b) { toast('SKT girilmediği için eklenmedi', 'warn'); return; }
      ctx.batch[p.barcode] = b;
    }
    applyQty(p.barcode, 1);
  }
  function applyQty(barcode, n) {
    let r;
    if (ctx.mode === 'in') r = Core.addIn(barcode, n, ctx.batch[barcode]);
    else r = Core.out(barcode, n, ctx.person);
    ctx.last = Object.assign({}, r.move, { deficit: r.deficit || 0 }); ctx.count++;
    beep(r.deficit ? 330 : 880);
    setInfo(infoHtml(), r.deficit ? 'warn' : ctx.mode === 'in' ? '' : 'u');
  }
  // Ürün seçici: ad ile arar; barkodsuz ürün için yeni kayıt açılabilir.
  function pickProduct(allowNew) {
    return new Promise((resolve) => {
      const o = overlay('<h2>Ürün seç</h2><input id="pk-q" placeholder="Ürün adı ara" autocomplete="off"><div id="pk-list" style="margin-top:8px"></div>' +
        (allowNew ? '<button class="btn" id="pk-new">+ Yeni barkodsuz ürün oluştur</button>' : '') + '<button class="btn sec" id="pk-no">Vazgeç</button>', true, () => resolve(null));
      const list = o.querySelector('#pk-list');
      const draw = () => {
        const q = o.querySelector('#pk-q').value.trim().toLocaleLowerCase('tr');
        const ps = Object.values(S.products).filter((p) => !q || p.name.toLocaleLowerCase('tr').includes(q) || p.barcode.toLowerCase().includes(q)).sort((a, b) => trSort(a.name, b.name));
        list.innerHTML = ps.length ? ps.map((p) => '<div class="row" data-pk="' + esc(p.barcode) + '"><div class="grow"><b>' + esc(p.name) + '</b><small>' + (p.manual ? 'Barkodsuz ürün' : esc(p.barcode)) + '</small></div><div class="qty" style="font-size:20px">' + Core.stockOf(p.barcode) + '</div></div>').join('')
          : '<div class="mu">' + (Object.keys(S.products).length ? 'Eşleşen ürün yok.' : 'Henüz ürün yok.') + '</div>';
      };
      list.onclick = (e) => { const r = e.target.closest('[data-pk]'); if (r) { o.close(); resolve(S.products[r.dataset.pk]); } };
      o.querySelector('#pk-q').oninput = draw; draw();
      o.querySelector('#pk-no').onclick = () => { o.close(); resolve(null); };
      const nb = o.querySelector('#pk-new');
      if (nb) nb.onclick = async () => {
        const v = await formModal({ title: 'Yeni barkodsuz ürün', intro: 'Barkodu olmayan ürün için ad yazın. Bu ürün listeden seçilerek eklenir/çıkarılır.', fields: [{ k: 'name', label: 'Ürün adı', value: o.querySelector('#pk-q').value.trim() }], ok: 'Oluştur',
          validate: (v) => { if (!v.name.trim()) throw new Error('Ürün adı gerekli'); const d = Object.values(S.products).find((x) => x.name.toLocaleLowerCase('tr') === v.name.trim().toLocaleLowerCase('tr')); if (d) throw new Error('Bu isimde ürün var: ' + d.name + '. Listeden seçin.'); } });
        if (!v) return;
        try { const p = Core.createProduct(Core.newManualCode(), v.name, { manual: true }); o.close(); resolve(p); } catch (e) { toast(e.message, 'err'); }
      };
      setTimeout(() => o.querySelector('#pk-q').focus(), 50);
    });
  }
  const adetField = (v) => ({ k: 'qty', label: 'Adet', type: 'number', inputmode: 'numeric', value: v || '1' });
  const adetCheck = (v) => { if (!(Math.floor(Number(v.qty)) > 0)) throw new Error('Adet 1 veya daha büyük olmalı'); };
  async function manualIn() {
    const p = await pickProduct(true); if (!p) return;
    const lotEl = $('#in-lot'), sktEl = $('#in-skt');
    const v = await formModal({ title: 'Stok ekle: ' + p.name, intro: 'SKT girilmeden stok eklenemez.', ok: 'Ekle', fields: [adetField(), { k: 'lot', label: 'Seri / Lot no', value: lotEl ? lotEl.value.trim() : '' }, { k: 'skt', label: 'Son kullanma tarihi (SKT) *', type: 'date', value: sktEl ? sktEl.value : '' }],
      validate: (v) => { adetCheck(v); if (!v.skt) throw new Error('SKT zorunlu, boş bırakılamaz'); if (v.skt < '2000-01-01') throw new Error('SKT geçersiz görünüyor, yılı kontrol edin'); } });
    if (!v) { if (p.manual && !Core.lotsOf(p.barcode).length) toast('Ürün oluşturuldu, stok eklenmedi', 'warn'); render(); return; }
    try { const r = Core.addIn(p.barcode, Number(v.qty), { lot: v.lot, skt: v.skt }); toast(r.move.qty + ' adet eklendi: ' + p.name); } catch (e) { toast(e.message, 'err'); }
    render();
  }
  async function manualOut() {
    const person = S.people[personId]; if (!person) return;
    const p = await pickProduct(false); if (!p) return;
    const v = await formModal({ title: 'Çıkar: ' + p.name, intro: person.name + ' ' + person.surname + ' için · mevcut stok ' + Core.stockOf(p.barcode), ok: 'Düş', fields: [adetField()], validate: adetCheck });
    if (!v) return;
    try {
      const r = Core.out(p.barcode, Number(v.qty), person); toast(r.move.qty + ' adet düşüldü: ' + p.name, r.deficit ? 'warn' : '');
      if (r.deficit) toast('Stok yetmedi, ' + r.deficit + ' adet eksiye düştü', 'warn');
    } catch (e) { toast(e.message, 'err'); }
    render();
  }
  function startIn() {
    giris.lot = $('#in-lot').value.trim(); giris.skt = $('#in-skt').value || '';
    ctx = { mode: 'in', lot: giris.lot, skt: giris.skt || null, last: null, count: 0, batch: {} };
    scLayer = Nav.push(() => closeScanner(true));
    Scanner.open('Stok girişi' + (giris.lot || giris.skt ? ' · ' + (giris.lot ? 'Lot ' + giris.lot : '') + (giris.skt ? ' SKT ' + Core.fmtDate(giris.skt) : '') : ''), scanHandler);
  }
  function startOut() {
    const p = S.people[personId];
    ctx = { mode: 'out', person: p, last: null, count: 0 };
    scLayer = Nav.push(() => closeScanner(true));
    Scanner.open('Çıkış: ' + p.name + ' ' + p.surname, scanHandler);
  }
  let scLayer = null;
  function closeScanner(fromBack) { Scanner.close(); ctx = null; if (!fromBack) Nav.drop(scLayer); scLayer = null; render(); }

  // ---------- Tıklamalar ----------
  const actions = {
    'stok-f': (d) => { stokFilter = d.f; render(); },
    prod: (d) => openProduct(d.b),
    'start-in': startIn,
    'manual-in': manualIn,
    'manual-out': manualOut,
    'start-out': startOut,
    'sc-close': () => closeScanner(false),
    'sc-torch': () => Scanner.torch(),
    'sc-manual': () => { const i = $('#sc-manual'), v = i.value.trim(); if (!v) return; i.value = ''; Scanner.feed(v); },
    'sc-set': (d) => setLast(Number(d.n)),
    'sc-qty': async () => {
      if (!ctx || !ctx.last) return;
      const v = await formModal({ title: 'Bu okutmanın adedi', intro: ctx.last.name + ' · şu an ' + ctx.last.qty + ' adet. Yazdığınız sayı toplam adet olur, üstüne eklenmez.', fields: [{ k: 'n', label: 'Adet', type: 'number', inputmode: 'numeric', value: String(ctx.last.qty) }], ok: 'Adedi ayarla', validate: (v) => { if (!(Math.floor(Number(v.n)) > 0)) throw new Error('Adet 1 veya daha büyük olmalı'); } });
      if (v) setLast(Number(v.n));
    },
    'sc-batch': async () => {
      if (!ctx || !ctx.last) return;
      const p = S.products[ctx.last.barcode];
      const b = await askBatch(p, ctx.batch[p.barcode]);
      if (b) { ctx.batch[p.barcode] = b; toast('Sonraki okutmalar yeni lot/SKT ile eklenecek'); }
    },
    'sc-undo': () => {
      try {
        const m = Core.undoLast(); beep(500); toast('Geri alındı: ' + m.name + ' ' + (m.type === 'in' ? '−' : '+') + m.qty);
        if (ctx) { ctx.last = null; $('#sc-info').innerHTML = '<div class="info u">↩ Geri alındı: ' + esc(m.name) + '</div>'; }
      } catch (e) { toast(e.message, 'err'); }
    },
    undo: async () => {
      const m = Core.lastActive(); if (!m) return;
      const ok = await confirmBox('Son işlem geri alınsın mı?', Core.TYPE_TR[m.type] + ': ' + m.name + ' × ' + m.qty + (m.personName ? ' (' + m.personName + ')' : '') + ' · ' + fmtDT(m.ts), 'Geri al');
      if (ok) { Core.undoLast(); toast('Geri alındı'); render(); }
    },
    'add-person': async () => {
      const v = await formModal({ title: 'Yeni kişi', fields: personFields(), ok: 'Kaydet', validate: validatePerson });
      if (!v) return;
      try { const p = Core.addPerson(v); toast('Kişi kaydedildi'); enterPerson(p.id); } catch (e) { toast(e.message, 'err'); }
    },
    'open-person': (d) => enterPerson(d.id),
    'back-people': leavePerson,
    'edit-person': async () => {
      const p = S.people[personId];
      const v = await formModal({ title: 'Kişiyi düzenle', fields: personFields(p), ok: 'Kaydet', validate: validatePerson });
      if (!v) return;
      try { Core.updatePerson(personId, v); toast('Güncellendi'); render(); } catch (e) { toast(e.message, 'err'); }
    },
    'del-person': async () => {
      const p = S.people[personId];
      if (await confirmBox('Kişi silinsin mi?', p.name + ' ' + p.surname + ' silinecek. Hareket geçmişindeki kayıtları ad olarak kalır.', 'Sil', true)) { Core.deletePerson(personId); toast('Silindi'); leavePerson(); }
    },
    'h-f': (d) => { hFilter = d.f; hLimit = 100; render(); },
    'h-more': () => { hLimit += 200; render(); },
    'share-backup': shareBackup,
    'dl-backup': () => { download('stok-yedek-' + Core.todayISO() + '.json', JSON.stringify(Core.exportAll()), 'application/json'); Core.setMeta('lastBackup', Date.now()); toast('Yedek indirildi'); render(); },
    'dl-csv': (d) => {
      const m = { stock: ['guncel-stok', Core.stockCSV], moves: ['hareketler', Core.movesCSV], people: ['kisiler', Core.peopleCSV] }[d.w];
      download(m[0] + '-' + Core.todayISO() + '.csv', m[1](), 'text/csv;charset=utf-8'); toast('Dosya indirildi');
    },
    restore: () => $('#restore-file').click(),
    'update-app': async () => {
      if (!navigator.onLine) { toast('İnternet kapalı, güncelleme indirilemiyor', 'err'); return; }
      try {
        const names = (await caches.keys()).filter((k) => k.indexOf('stoktakip-') === 0), files = ['./', 'index.html', 'core.js', 'app.js', 'sw.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];
        const fresh = await Promise.all(files.map((f) => fetch(f, { cache: 'reload' }).then((r) => { if (!r.ok) throw new Error(f + ' indirilemedi'); return r; })));
        for (const n of names) { const c = await caches.open(n); await Promise.all(files.map((f, i) => c.put(f, fresh[i].clone()))); }
        const reg = await navigator.serviceWorker.getRegistration(); if (reg) await reg.update();
        toast('Güncellendi, yeniden başlatılıyor'); setTimeout(() => location.reload(), 600);
      } catch (e) { toast('Güncelleme olmadı: ' + e.message, 'err'); }
    },
  };
  function validatePerson(v) {
    if (!v.name.trim() || !v.surname.trim()) throw new Error('Ad ve soyad gerekli');
    if (v.idNo.trim() && v.idType === 'TC' && !/^\d{11}$/.test(v.idNo.replace(/\s+/g, ''))) throw new Error('T.C. kimlik numarası 11 haneli rakam olmalı');
  }

  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-act],[data-tab],[data-tab-go]'); if (!t) return;
    if (t.dataset.tab || t.dataset.tabGo) { goTab(t.dataset.tab || t.dataset.tabGo); $('#view').scrollTop = 0; return; }
    const f = actions[t.dataset.act]; if (f) f(t.dataset, e);
  });
  document.addEventListener('input', (e) => {
    if (e.target.id === 'stok-q') { stokQ = e.target.value; updateStokList(); }
    else if (e.target.id === 'kisi-q') { kisiQ = e.target.value; updateKisiList(); }
  });
  document.addEventListener('change', async (e) => {
    if (e.target.id === 'set-remind' || e.target.id === 'set-soon') {
      const n = Math.floor(Number(e.target.value)); if (!(n > 0)) { toast('1 veya daha büyük bir sayı girin', 'err'); render(); return; }
      Core.setSetting(e.target.id === 'set-remind' ? 'remindDays' : 'soonDays', n); toast('Kaydedildi');
    } else if (e.target.id === 'restore-file') {
      const f = e.target.files[0]; e.target.value = ''; if (!f) return;
      try {
        const o = JSON.parse(await f.text());
        if (!(await confirmBox('Yedek yüklensin mi?', 'Şu anki TÜM veriler silinip yedekteki verilerle değiştirilecek.', 'Evet, yükle', true))) return;
        Core.importAll(o); toast('Yedek yüklendi'); render();
      } catch (err) { toast(err.message.startsWith('Bu dosya') || err.message.startsWith('Yedekte') ? err.message : 'Dosya okunamadı', 'err'); }
    }
  });
  $('#sc-manual').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); actions['sc-manual'](); } });

  // ---------- Başlat ----------
  (async function init() {
    try { db = await openDB(); await loadAll(); } catch (e) {
      $('#view').innerHTML = '<div class="card red">Veritabanı açılamadı: ' + esc(e.message) + '. Chrome\'da gizli sekmede olmadığınızdan emin olun.</div>'; return;
    }
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    render();
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  })();
  window.__app = { render, Core }; // test için
})();
