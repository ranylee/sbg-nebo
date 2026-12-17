/* Небо проекта · Пульт SBG. Этап 1. Без библиотек. */
'use strict';
(function () {
  var APP_SALT = 'sbg-nebo/v1';
  var ITER = 310000;
  var KEEP_DAYS = 30;
  var $ = function (id) { return document.getElementById(id); };
  var app = $('app');
  var RM = window.matchMedia('(prefers-reduced-motion: reduce)');
  var reduced = function () { return RM.matches; };
  var enc = new TextEncoder();

  // ---------- хранилище ключа (IndexedDB, ключ неизвлекаемый) ----------
  function idb() {
    return new Promise(function (res, rej) {
      var r = indexedDB.open('nebo', 1);
      r.onupgradeneeded = function () { r.result.createObjectStore('kv'); };
      r.onsuccess = function () { res(r.result); };
      r.onerror = function () { rej(r.error); };
    });
  }
  function kv(mode, fn) {
    return idb().then(function (db) {
      return new Promise(function (res, rej) {
        var tx = db.transaction('kv', mode), st = tx.objectStore('kv'), out = fn(st);
        tx.oncomplete = function () { res(out && out.result); };
        tx.onerror = function () { rej(tx.error); };
      });
    });
  }
  var keyGet = function () { return kv('readonly', function (s) { return s.get('k'); }).catch(function () { return null; }); };
  var keyPut = function (v) { return kv('readwrite', function (s) { s.put(v, 'k'); }).catch(function () {}); };
  var keyDel = function () { return kv('readwrite', function (s) { s.delete('k'); }).catch(function () {}); };

  // ---------- крипто ----------
  function b64(s) { var b = atob(s), u = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
  function hex(buf) { return Array.prototype.map.call(new Uint8Array(buf), function (x) { return ('0' + x.toString(16)).slice(-2); }).join(''); }
  function derive(pw) {
    var s = crypto.subtle;
    return s.importKey('raw', enc.encode(pw.normalize('NFC')), 'PBKDF2', false, ['deriveBits'])
      .then(function (base) { return s.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(APP_SALT), iterations: ITER }, base, 512); })
      .then(function (bits) {
        var u = new Uint8Array(bits);
        return Promise.all([
          s.digest('SHA-256', u.slice(0, 32)),
          s.importKey('raw', u.slice(32, 64), { name: 'AES-GCM' }, false, ['decrypt'])
        ]);
      })
      .then(function (r) { return { fid: hex(r[0]).slice(0, 24), key: r[1] }; });
  }
  function loadData(k) {
    return fetch('data/' + k.fid + '.enc', { cache: 'no-cache' }).then(function (r) {
      if (r.status === 404) { var e = new Error('nokey'); e.code = 'nokey'; throw e; }
      if (!r.ok) { var e2 = new Error('net'); e2.code = 'net'; throw e2; }
      return r.json();
    }, function () { var e = new Error('net'); e.code = 'net'; throw e; })
      .then(function (f) {
        return crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(f.iv), additionalData: enc.encode(k.fid) }, k.key, b64(f.ct));
      })
      .then(function (pt) { return JSON.parse(new TextDecoder().decode(pt)); });
  }

  // ---------- состояние ----------
  var D = null;          // данные роли
  var V = {};            // производные
  var S = { lvl: 0, dive: null, sel: null, hall: false, hot: null };
  var hallTimer = 0;
  var geo = { W: 1200, H: 700, port: false, s: 1 };

  function store(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function load(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } }
  function plural(n, a, b, c) { var m = n % 10, h = n % 100; return (m === 1 && h !== 11) ? a : (m >= 2 && m <= 4 && (h < 10 || h >= 20)) ? b : c; }
  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
  function css(e, o) { for (var k in o) e.style.setProperty(k, o[k]); return e; }
  function ms(v) { return Math.round(v) + 'ms'; }
  function daysSince(d) { if (!d) return 0; var t = Date.parse(d); return isNaN(t) ? 0 : Math.floor((Date.now() - t) / 864e5); }

  function prep(data) {
    D = data;
    var g = D.goals.filter(function (x) { return x.status === 'active'; })[0] || D.goals[0];
    var steps = g ? g.steps : [];
    var lit = steps.filter(function (p) { return p.state === 'done'; }).length;
    var now = steps.filter(function (p) { return p.state === 'now'; })[0] || null;
    var seenKey = 'nebo.seen.' + D.role;
    var seen = load(seenKey);
    var fresh = {};
    var freshN = 0;
    if (seen && seen.done) steps.forEach(function (p) { if (p.state === 'done' && seen.done.indexOf(p.id) < 0) { fresh[p.id] = 1; freshN++; } });
    store(seenKey, { done: steps.filter(function (p) { return p.state === 'done'; }).map(function (p) { return p.id; }) });
    V = { goal: g, steps: steps, lit: lit, total: steps.length, now: now, fresh: fresh, freshN: freshN, owner: D.role === 'owner' };
    var line;
    if (D.role === 'anvar') line = 'Анвар, здесь видно, что уже работает и что запускаем.';
    else if (D.role === 'alexey') line = 'Алексей, здесь боты и планы Mertech.';
    else {
      line = freshN ? 'С прошлого входа ' + plural(freshN, 'зажглась ', 'зажглись ', 'зажглись ') + freshN + ' ' + plural(freshN, 'звезда', 'звезды', 'звёзд') + '.' : 'С прошлого входа новых звёзд нет.';
      if (now && now.who) line += ' Сейчас ход: ' + now.who + '.';
    }
    V.gateLine = line;
    store('nebo.gate', { lit: lit, total: steps.length, line: D.role === 'owner' && now ? 'Сейчас ход: ' + now.who + '.' : '' });
  }

  function leonLine() {
    if (S.dive) return 'Закрой плашку — вернёмся к небу.';
    if (!V.owner) return D.role === 'anvar' ? 'Нажми на созвездие, чтобы посмотреть, что это. Цифры — в дашборде.' : 'Нажми на созвездие, чтобы посмотреть, что это.';
    var n = V.now;
    if (!n) return V.lit === V.total ? 'Созвездие горит целиком. Ждём подтверждения награды.' : 'Нажми на созвездие, чтобы влететь внутрь.';
    var d = daysSince(n.since);
    var s = d > 3 ? 'Звезда «' + n.title + '» стоит ' + d + ' ' + plural(d, 'день', 'дня', 'дней') + ', ход: ' + n.who + '.' : 'Сейчас ход: ' + n.who + ' — «' + n.title + '». Мигает эта звезда.';
    return s;
  }

  // ---------- геометрия ----------
  function measure() {
    var w = app.clientWidth, h = app.clientHeight;
    var port = w / h < 0.9;
    geo.port = port; geo.W = port ? 700 : 1200; geo.H = port ? 1200 : 700;
    // в портрете оставляем место под верхнюю панель и реплику Леона
    var pt = port ? 64 : 0, pb = port ? 132 : 0;
    geo.s = Math.min(w / geo.W, (h - pt - pb) / geo.H);
    geo.ox = (w - geo.W * geo.s) / 2; geo.oy = pt + (h - pt - pb - geo.H * geo.s) / 2;
    geo.vw = w; geo.vh = h;
    var fit = $('fit');
    css(fit, { width: geo.W + 'px', height: geo.H + 'px', transform: 'translate(' + geo.ox + 'px,' + geo.oy + 'px) scale(' + geo.s + ')', '--inv': String(1 / geo.s) });
  }
  function P(p) { return geo.port ? [700 - p[1], p[0]] : [p[0], p[1]]; }  // портрет: поворот кадра на 90°

  // ---------- небо ----------
  var cons = [];
  function build() {
    var root = $('cons');
    root.textContent = '';
    cons = [];
    var base = 500;
    var g = V.goal;
    var order = 0;
    if (g) {
      var c = { id: g.id, main: true, name: g.name, pts: V.steps.map(function (p) { return P(p.pos); }), lab: P(g.lab || [0, 0]) };
      c.el = el('div', 'con main');
      var lastFresh = 0;
      V.steps.forEach(function (p, i) {
        if (!i) return;
        var a = V.steps[i - 1], on = a.state === 'done' && p.state === 'done';
        c.el.appendChild(line(P(a.pos), P(p.pos), on ? '#f5c451' : '#3a4170', on ? 2 : 1.5, on, base + 300 + i * 70));
      });
      var nFresh = 0;
      V.steps.forEach(function (p, i) {
        var cls = 'star st-' + p.state + (i === V.steps.length - 1 ? ' st-last' : '');
        var d = base + 200 + i * 70;
        if (V.fresh[p.id]) { cls += ' fresh'; d = base + 1900 + (nFresh++) * 250; lastFresh = d; }
        var b = el('button', cls);
        b.type = 'button';
        b.setAttribute('aria-label', 'Звезда ' + (i + 1) + ': ' + p.title + ', ' + stateName(p.state));
        b.dataset.step = p.id;
        b.appendChild(el('span', 'dot'));
        var q = P(p.pos);
        css(b, { left: q[0] + 'px', top: q[1] + 'px', '--d': ms(d), '--d2': ms(Math.max(d, lastFresh) + 900) });
        b.addEventListener('click', function (ev) { tap(ev, c, p.id); });
        hover(b, c);
        c.el.appendChild(b);
      });
      addLab(c, V.lit + ' из ' + V.total + ' · главная цель', base + 900);
      addRing(c, true);
      root.appendChild(c.el); cons.push(c); order++;
    }
    (D.zones || []).forEach(function (z, zi) {
      var on = z.state === 'on';
      var c = { id: z.id, main: false, zone: z, name: z.name, pts: z.pts.map(P), lab: P(z.lab) };
      c.el = el('div', 'con' + (on ? ' on' : ''));
      var pts = z.loop ? c.pts.concat([c.pts[0]]) : c.pts;
      for (var i = 1; i < pts.length; i++) c.el.appendChild(line(pts[i - 1], pts[i], on ? '#7dd3c8' : '#2e3466', 1, false, base + 700 + zi * 120 + i * 60, !on));
      c.pts.forEach(function (q, i) {
        var b = el('button', 'star ' + (on ? 'z-on' : 'z-off'));
        b.type = 'button';
        b.setAttribute('aria-label', z.name + ', звезда ' + (i + 1));
        b.appendChild(el('span', 'dot'));
        css(b, { left: q[0] + 'px', top: q[1] + 'px', '--d': ms(base + 600 + zi * 120 + i * 50) });
        b.addEventListener('click', function (ev) { tap(ev, c, null); });
        hover(b, c);
        c.el.appendChild(b);
      });
      addLab(c, on ? 'работает' : 'впереди', base + 900 + (zi + 1) * 90);
      addRing(c, false);
      root.appendChild(c.el); cons.push(c);
    });
  }
  function stateName(s) { return { done: 'сделано', now: 'сейчас', review: 'ждёт подтверждения', wait: 'впереди' }[s] || s; }
  function line(a, b, col, bw, on, d, dashedZone) {
    var dx = b[0] - a[0], dy = b[1] - a[1];
    var w = el('span', 'ln' + (on ? ' on' : ''));
    css(w, { left: a[0] + 'px', top: a[1] + 'px', width: Math.hypot(dx, dy) + 'px', transform: 'rotate(' + (Math.atan2(dy, dx) * 180 / Math.PI).toFixed(2) + 'deg)', '--lc': col, '--bw': bw + 'px', '--d': ms(d) });
    var i = el('span'); w.appendChild(i);
    if (!dashedZone && col === '#7dd3c8') css(i, { 'border-top-style': 'solid' });
    return w;
  }
  function labPos(c) {
    if (!geo.port) return c.lab;
    var b = bbox(c), x, y;
    if (c.main) { var p0 = c.pts[0]; x = p0[0] + 100 / geo.s; y = p0[1] - 18 / geo.s; }
    else { x = (b.x0 + b.x1) / 2; y = b.y1 + 18; }
    var m = 80 / geo.s;
    return [Math.max(m, Math.min(geo.W - m, x)), Math.min(geo.H - 44 / geo.s, y)];
  }
  function addLab(c, sub, d) {
    c.lab = labPos(c);
    var b = el('button', 'lab');
    b.type = 'button';
    b.appendChild(el('b', null, c.name));
    b.appendChild(el('small', null, sub));
    css(b, { left: c.lab[0] + 'px', top: c.lab[1] + 'px', '--d': ms(d) });
    b.addEventListener('click', function (ev) { tap(ev, c, null); });
    hover(b, c);
    c.el.appendChild(b);
  }
  function bbox(c) {
    var xs = c.pts.map(function (p) { return p[0]; }), ys = c.pts.map(function (p) { return p[1]; });
    return { x0: Math.min.apply(0, xs), x1: Math.max.apply(0, xs), y0: Math.min.apply(0, ys), y1: Math.max.apply(0, ys) };
  }
  function addRing(c, main) {
    var b = bbox(c), r = el('span', 'ring');
    var d = Math.max(b.x1 - b.x0, b.y1 - b.y0) + (main ? 90 : 70);
    css(r, { left: (b.x0 + b.x1) / 2 + 'px', top: (b.y0 + b.y1) / 2 + 'px', width: d + 'px', height: d + 'px' });
    if (main) { var h = el('span', 'halo'); css(h, { left: (b.x0 + b.x1) / 2 - d * 0.7 + 'px', top: (b.y0 + b.y1) / 2 - d * 0.7 + 'px', width: d * 1.4 + 'px', height: d * 1.4 + 'px' }); c.el.insertBefore(h, c.el.firstChild); }
    c.el.insertBefore(r, c.el.firstChild);
  }
  function hover(node, c) {
    node.addEventListener('pointerenter', function (e) { if (e.pointerType === 'mouse' && !S.dive) setHot(c.id); });
    node.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse' && !S.dive) setHot(null); });
    node.addEventListener('focus', function () { if (!S.dive) setHot(c.id); });
    node.addEventListener('pointerdown', function (e) { node._pt = e.pointerType; });
  }
  function setHot(id) { S.hot = id; cons.forEach(function (c) { c.el.classList.toggle('hot', c.id === id); }); }

  // касание: первое — подсветка, второе — влёт (на телефоне); мышь и клавиатура — сразу
  function tap(ev, c, stepId) {
    var touch = ev.currentTarget._pt === 'touch' || ev.currentTarget._pt === 'pen';
    ev.currentTarget._pt = null;
    if (S.dive) {
      if (S.dive === c.id && stepId && V.owner) selectStep(stepId);
      return;
    }
    if (touch && S.hot !== c.id) { setHot(c.id); return; }
    diveTo(c.id, V.owner && c.main ? stepId : null);
  }

  // ---------- камера ----------
  function camFor(c) {
    var b = bbox(c), W = geo.W, H = geo.H;
    var y1 = Math.max(b.y1, c.lab[1] + 30);
    var bw = Math.max(b.x1 - b.x0, 1), bh = Math.max(y1 - b.y0, 1);
    var fw = geo.port ? 0.8 : 0.6, fh = geo.port ? 0.34 : 0.42;
    var k = Math.max(geo.port ? 0.55 : 0.8, Math.min(fw * W / bw, fh * H / bh, 2.6));
    var cx = (b.x0 + b.x1) / 2, cy = (b.y0 + y1) / 2;
    // центр экрана над плашкой, в координатах мира
    var sy = geo.port ? (geo.vh * 0.25 - geo.oy) / geo.s : H * 0.3;
    var top = (Math.max(geo.oy, 0) + 64) / geo.s - geo.oy / geo.s;
    var ty = sy - cy * k;
    if (b.y0 * k + ty < top) ty = top - b.y0 * k;   // верх созвездия не уходит за край
    return 'translate(' + (W * 0.5 - cx * k).toFixed(1) + 'px,' + ty.toFixed(1) + 'px) scale(' + k.toFixed(3) + ')';
  }
  function applyCam() {
    var cam = $('cam');
    var c = S.dive && cons.filter(function (q) { return q.id === S.dive; })[0];
    cam.style.transform = c ? camFor(c) : 'none';
    cons.forEach(function (q) { q.el.classList.toggle('dim', !!S.dive && q.id !== S.dive); });
    app.classList.toggle('diving', !!S.dive);
    document.querySelectorAll('.star.sel').forEach(function (n) { n.classList.remove('sel'); });
    if (S.sel) { var n = document.querySelector('.star[data-step="' + S.sel + '"]'); if (n) n.classList.add('sel'); }
    $('leonTxt').textContent = leonLine();
  }

  // ---------- уровни и «назад» ----------
  function diveTo(id, stepId) {
    setHot(null);
    closeHall();
    S.dive = id; S.sel = stepId || null;
    history.pushState({ lvl: 1, dive: id }, '');
    if (S.sel) history.pushState({ lvl: 2, dive: id, sel: S.sel }, '');
    S.lvl = S.sel ? 2 : 1;
    applyCam();
    openSheet(true);
  }
  function selectStep(id) {
    if (S.sel === id) return;
    if (S.lvl === 2) history.replaceState({ lvl: 2, dive: S.dive, sel: id }, '');
    else history.pushState({ lvl: 2, dive: S.dive, sel: id }, '');
    S.sel = id; S.lvl = 2;
    applyCam(); renderSheet();
  }
  function up() { if (S.lvl > 0) history.back(); }
  function exitDive() { if (S.lvl > 0) history.go(-S.lvl); }
  window.addEventListener('popstate', function (e) {
    var st = e.state || { lvl: 0 };
    if (!D) return;
    var was = S.lvl;
    S.lvl = st.lvl || 0;
    if (S.lvl === 0) {
      S.dive = null; S.sel = null;
      closeSheet();
      applyCam();
      if (was > 0) openHall(true);
    } else if (S.lvl === 1) {
      S.sel = null; applyCam(); renderSheet();
    } else {
      S.sel = st.sel; S.dive = st.dive; applyCam(); renderSheet();
    }
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape' || !D) return;
    if (S.lvl > 0) { e.preventDefault(); up(); }
    else if (S.hall) closeHall();
  });

  // ---------- плашка ----------
  function openSheet(fromDive) {
    var sh = $('sheet');
    S.fresh = true; renderSheet(); S.fresh = false;
    sh.hidden = false;
    sh.classList.remove('tall');
    css(sh, { '--sd': fromDive && !reduced() ? '.55s' : '0s' });
    void sh.offsetWidth;
    sh.classList.add('open');
  }
  function closeSheet() {
    var sh = $('sheet');
    sh.classList.remove('open', 'tall');
    setTimeout(function () { if (!sh.classList.contains('open')) sh.hidden = true; }, reduced() ? 220 : 320);
  }
  function renderSheet() {
    var c = cons.filter(function (q) { return q.id === S.dive; })[0];
    if (!c) return;
    var body = $('shBody'), sh = $('sheet');
    body.textContent = '';
    $('shBack').hidden = true;
    sh.classList.toggle('gold', !!c.main);
    var tag = $('shTag');
    if (c.main) {
      var p = S.sel && V.steps.filter(function (x) { return x.id === S.sel; })[0];
      if (p) {
        var i = V.steps.indexOf(p);
        setHead('Звезда ' + (i + 1) + ' из ' + V.total, p.title, stateName(p.state), p.state, colorOf(p.state));
        $('shBack').hidden = false;
        var g = el('div', 'grid3');
        [['Что сделать', p.act, '#7dd3c8'], ['Что мешает', p.block, '#ff9b7e'], ['Готово, когда', p.done, '#f5c451']].forEach(function (r) {
          var cell = el('div', 'cell');
          cell.appendChild(css(el('span', 'kick', r[0]), { color: r[2] }));
          cell.appendChild(el('span', 'txt', r[1] || '—'));
          g.appendChild(cell);
        });
        body.appendChild(g);
        body.appendChild(el('span', 'who', 'Отвечает: ' + (p.who || '—')));
      } else if (V.owner) {
        var rest = V.steps.filter(function (x) { return x.state !== 'done'; });
        setHead('Главная цель · ' + V.lit + ' из ' + V.total + ' звёзд', rest.length ? 'Нужно доделать' : 'Созвездие горит целиком', rest.length ? 'осталось ' + rest.length : 'готово', 'done', '#f5c451');
        var rows = el('div', 'rows');
        rest.forEach(function (x, j) {
          var r = el('button', 'row' + (x.state === 'now' ? ' now' : ''));
          r.type = 'button';
          css(r, { '--d': ms((S.fresh && !reduced() ? 650 : 0) + j * 50), '--sc': colorOf(x.state) });
          r.appendChild(el('span', 'rd'));
          r.appendChild(el('span', 'rn', String(V.steps.indexOf(x) + 1)));
          r.appendChild(el('span', 'rt', x.title));
          r.appendChild(el('span', 'rw', x.who || ''));
          r.addEventListener('click', function () { selectStep(x.id); });
          rows.appendChild(r);
        });
        body.appendChild(rows);
      } else {
        setHead('Главная цель', c.name, V.lit + ' из ' + V.total, 'done', '#f5c451');
        body.appendChild(el('p', 'txtp', V.goal.text || ''));
      }
    } else {
      var z = c.zone, on = z.state === 'on';
      setHead('Созвездие', z.name, on ? 'работает' : 'впереди', on ? 'on' : 'wait', '#7dd3c8');
      body.appendChild(el('p', 'txtp', z.text || ''));
      if (z.links && z.links.length) {
        var L = el('div', 'links');
        z.links.forEach(function (k) {
          if (!/^https:\/\//.test(k.u)) return;
          var a = el('a', 'btn ghost small', k.t); a.href = k.u; a.target = '_blank'; a.rel = 'noopener noreferrer';
          L.appendChild(a);
        });
        body.appendChild(L);
      }
    }
    function setHead(kick, title, t, cls, kc) {
      var k = $('shKick'); k.textContent = kick; k.style.color = kc;
      $('shTitle').textContent = title;
      tag.textContent = t; tag.className = 'tag ' + cls;
    }
  }
  function colorOf(s) { return { done: '#f5c451', now: '#ff7a59', review: '#f5c451', wait: '#5b6399' }[s] || '#5b6399'; }
  $('shClose').addEventListener('click', exitDive);
  $('shBack').addEventListener('click', up);

  // тянуть плашку на телефоне: вверх — 90%, вниз — на уровень выше
  (function () {
    var y0 = null, sh = $('sheet');
    function start(e) { if (window.innerWidth > 700) return; if (e.target.closest('button')) return; y0 = e.clientY; sh.classList.add('drag'); }
    function move(e) { if (y0 == null) return; var dy = e.clientY - y0; if (dy > 0) sh.style.transform = 'translateY(' + dy + 'px)'; }
    function end(e) {
      if (y0 == null) return;
      var dy = e.clientY - y0; y0 = null;
      sh.classList.remove('drag'); sh.style.transform = '';
      if (dy < -40) sh.classList.add('tall');
      else if (dy > 60) { if (sh.classList.contains('tall')) sh.classList.remove('tall'); else up(); }
    }
    ['grip', 'shHead'].forEach(function (id) {
      var n = $(id);
      n.addEventListener('pointerdown', start);
    });
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  })();

  // ---------- зал наград ----------
  function starPts() {
    var a = [];
    for (var i = 0; i < 16; i++) { var r = i % 2 ? 21 : 44, t = (-90 + i * 22.5) * Math.PI / 180; a.push((48 + r * Math.cos(t)).toFixed(1) + ',' + (52 + r * Math.sin(t)).toFixed(1)); }
    return a.join(' ');
  }
  var TI = { gold: ['#3a2e10', '#f5c451', 'Золото'], silver: ['#1d2440', '#c3ceda', 'Серебро'], bronze: ['#33221a', '#d08a5c', 'Бронза'], off: ['#0a0d1f', '#2e3466', ''] };
  function renderHall() {
    var M = D.medals || [], box = $('medals'), pts = starPts();
    box.textContent = '';
    var got = M.filter(function (m) { return m.got; }).length;
    M.forEach(function (m, i) {
      var T = m.got ? TI[m.tier] || TI.bronze : TI.off;
      var d = el('div', 'medal' + (m.got ? '' : ' off'));
      css(d, { '--d': ms(150 + i * 60) });
      var NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('viewBox', '0 0 96 104'); svg.setAttribute('aria-hidden', 'true');
      var pg = document.createElementNS(NS, 'polygon');
      pg.setAttribute('points', pts); pg.setAttribute('fill', T[0]); pg.setAttribute('stroke', T[1]); pg.setAttribute('stroke-width', '3'); pg.setAttribute('stroke-linejoin', 'round');
      var ci = document.createElementNS(NS, 'circle');
      ci.setAttribute('cx', '48'); ci.setAttribute('cy', '52'); ci.setAttribute('r', '18'); ci.setAttribute('fill', 'none'); ci.setAttribute('stroke', T[1]); ci.setAttribute('stroke-width', '2'); ci.setAttribute('opacity', '.7');
      svg.appendChild(pg); svg.appendChild(ci);
      d.appendChild(svg);
      d.appendChild(el('span', null, m.name));
      d.setAttribute('aria-label', m.name + (m.got ? ', открыта, ' + T[2] : ', ещё закрыта'));
      box.appendChild(d);
    });
    var line = 'Открыто ' + got + ' из ' + M.length + '.';
    var g = V.goal;
    if (g && g.medal && V.lit < V.total) {
      var left = V.total - V.lit;
      line += ' Ближайшая — «' + g.medal.name + '»: ' + plural(left, 'осталась ', 'осталось ', 'осталось ') + left + ' ' + plural(left, 'звезда', 'звезды', 'звёзд') + '.';
    }
    $('hallLine').textContent = line;
    $('hallN').textContent = String(got);
  }
  function openHall(auto) {
    var h = $('hall');
    clearTimeout(hallTimer);
    h.classList.remove('open'); void h.offsetWidth;
    h.classList.add('open'); h.setAttribute('aria-hidden', 'false'); S.hall = true;
    if (auto) hallTimer = setTimeout(closeHall, 6500);
  }
  function closeHall() { clearTimeout(hallTimer); var h = $('hall'); h.classList.remove('open'); h.setAttribute('aria-hidden', 'true'); S.hall = false; }
  $('hall').addEventListener('pointerdown', function () { clearTimeout(hallTimer); });
  $('hall').addEventListener('wheel', function () { clearTimeout(hallTimer); }, { passive: true });
  $('hallClose').addEventListener('click', closeHall);
  $('hallBtn').addEventListener('click', function () { if (S.hall) closeHall(); else openHall(false); });

  // ---------- фон ----------
  function dust() {
    var seed = 11, rnd = function () { return (seed = (seed * 16807) % 2147483647) / 2147483647; };
    [['dustFar', 110, 0.45], ['dustNear', 40, 0.7]].forEach(function (L) {
      var box = $(L[0]);
      for (var i = 0; i < L[1]; i++) {
        var s = L[0] === 'dustNear' ? (rnd() > 0.6 ? 2 : 1.5) : (rnd() > 0.88 ? 1.6 : 1);
        box.appendChild(css(el('i'), { left: (rnd() * 100).toFixed(2) + '%', top: (rnd() * 100).toFixed(2) + '%', width: s + 'px', height: s + 'px', opacity: (0.12 + rnd() * L[2]).toFixed(2) }));
      }
    });
  }
  function warp() {
    if (reduced()) return;
    var w = $('warp'), seed = 7, rnd = function () { return (seed = (seed * 16807) % 2147483647) / 2147483647; };
    for (var i = 0; i < 44; i++) {
      var s = el('span'), b = el('i');
      css(s, { transform: 'rotate(' + (rnd() * 360).toFixed(1) + 'deg)' });
      css(b, { width: Math.round(120 + rnd() * 260) + 'px', height: (rnd() > 0.7 ? 2 : 1) + 'px', '--du': ms(700 + rnd() * 500), '--d': ms(rnd() * 350) });
      s.appendChild(b); w.appendChild(s);
    }
    setTimeout(function () { w.textContent = ''; }, 1700);
  }
  // параллакс от мыши (до 12 px): пыль медленнее, созвездия быстрее
  (function () {
    var raf = 0, tx = 0, ty = 0;
    window.addEventListener('pointermove', function (e) {
      if (e.pointerType !== 'mouse' || reduced() || !D) return;
      tx = (e.clientX / window.innerWidth - 0.5) * 2; ty = (e.clientY / window.innerHeight - 0.5) * 2;
      if (!raf) raf = requestAnimationFrame(function () {
        raf = 0;
        $('dustFar').style.translate = (-tx * 4).toFixed(1) + 'px ' + (-ty * 4).toFixed(1) + 'px';
        $('dustNear').style.translate = (-tx * 8).toFixed(1) + 'px ' + (-ty * 8).toFixed(1) + 'px';
        $('par').style.transform = 'translate(' + (-tx * 12).toFixed(1) + 'px,' + (-ty * 12).toFixed(1) + 'px)';
      });
    });
  })();

  // ---------- вход ----------
  function showSky() {
    measure();
    build();
    renderHall();
    $('lvlNo').textContent = String(D.level || 1);
    $('lvlTxt').textContent = (D.levelName || 'Искра') + ' · ' + V.lit + ' из ' + V.total + ' ' + plural(V.total, 'звезды', 'звёзд', 'звёзд');
    var dash = D.dashUrl && /^https:\/\//.test(D.dashUrl) ? D.dashUrl : null;
    $('dashBtn').hidden = !dash; if (dash) $('dashBtn').href = dash;
    css(document.documentElement, { '--neb': String(0.35 + 0.65 * (V.total ? V.lit / V.total : 0)) });
    $('leonTxt').textContent = leonLine();
    history.replaceState({ lvl: 0 }, '');
    var gate = $('gate'), sky = $('sky');
    sky.hidden = false; $('hud').hidden = false;
    app.classList.add('go-sky', 'go-hud');
    sky.classList.add('enter');
    $('cons').classList.add('go');
    warp();
    gate.classList.add('out');
    setTimeout(function () { gate.classList.add('gone'); app.classList.remove('go-sky'); }, reduced() ? 300 : 1400);
  }
  function setGateNumbers(lit, total) {
    if (total) { $('gNum').textContent = lit + '/' + total; $('gSub').textContent = 'звёзд горит'; }
  }
  function err(t) {
    $('gErr').textContent = t;
    var pw = $('pw'); pw.classList.remove('shake'); void pw.offsetWidth; pw.classList.add('shake');
  }
  function unlockWith(k, remember) {
    return loadData(k).then(function (data) {
      prep(data);
      if (remember) keyPut({ fid: k.fid, key: k.key, exp: Date.now() + KEEP_DAYS * 864e5 });
      setGateNumbers(V.lit, V.total);
      $('gLine').textContent = V.gateLine;
      return data;
    });
  }
  $('gForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var pw = $('pw').value, btn = $('goBtn');
    if (!pw) return;
    btn.disabled = true; $('gErr').textContent = '';
    btn.classList.remove('flash'); void btn.offsetWidth; btn.classList.add('flash');
    derive(pw).then(function (k) { return unlockWith(k, true); })
      .then(function () { $('pw').value = ''; setTimeout(showSky, 150); })
      .catch(function (x) {
        btn.disabled = false; btn.classList.remove('flash');
        err(x && x.code === 'net' ? 'Нет связи, а на этом устройстве небо ещё не открывали.' : 'Не тот ключ');
      });
  });
  $('outBtn').addEventListener('click', function () {
    keyDel().then(function () {
      try { Object.keys(localStorage).forEach(function (k) { if (k.indexOf('nebo.') === 0) localStorage.removeItem(k); }); } catch (e) {}
      location.replace(location.pathname);
    });
  });
  window.addEventListener('resize', function () {
    if (!D) return;
    var was = geo.port; measure();
    if (was !== geo.port) { build(); $('cons').classList.remove('go'); }
    applyCam();
  });

  function boot() {
    dust();
    var g = load('nebo.gate');
    if (g) { setGateNumbers(g.lit, g.total); if (g.line) $('gLine').textContent = g.line; }
    if (!window.crypto || !crypto.subtle) { $('gErr').textContent = 'Этот браузер не умеет шифрование. Открой в Safari или Chrome.'; return; }
    keyGet().then(function (k) {
      if (!k || !k.key || k.exp < Date.now()) { if (k) keyDel(); return; }
      app.classList.add('splash');
      var t0 = Date.now();
      return unlockWith(k, false).then(function () {
        setTimeout(function () { app.classList.remove('splash'); showSky(); }, Math.max(0, 1200 - (Date.now() - t0)));
      }, function (x) {
        app.classList.remove('splash');
        if (x && x.code === 'nokey') keyDel();
        else if (x && x.code === 'net') $('gErr').textContent = 'Нет связи, а сохранённой версии нет.';
      });
    });
    if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(function () {});
  }
  boot();
})();
