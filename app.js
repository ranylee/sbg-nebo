/* Небо проекта · Пульт SBG. Этап 2: живое обновление, очередь целей, квесты, уровни, боты, церемония. Без библиотек. */
'use strict';
(function () {
  var APP_SALT = 'sbg-nebo/v1';
  var ITER = 310000;
  var KEEP_DAYS = 30;
  var POLL_MS = 30000;
  var ME = 'Руслан';
  var $ = function (id) { return document.getElementById(id); };
  var app = $('app');
  var RM = window.matchMedia('(prefers-reduced-motion: reduce)');
  var reduced = function () { return RM.matches; };
  var enc = new TextEncoder();
  var NS = 'http://www.w3.org/2000/svg';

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
  function decryptText(k, t) {
    var f = JSON.parse(t);
    return crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(f.iv), additionalData: enc.encode(k.fid) }, k.key, b64(f.ct))
      .then(function (pt) { return JSON.parse(new TextDecoder().decode(pt)); });
  }
  function fetchEnc(k, mode) {
    return fetch('data/' + k.fid + '.enc', { cache: mode || 'no-cache' }).then(function (r) {
      if (r.status === 404) { var e = new Error('nokey'); e.code = 'nokey'; throw e; }
      if (!r.ok) { var e2 = new Error('net'); e2.code = 'net'; throw e2; }
      return r.text();
    }, function () { var e = new Error('net'); e.code = 'net'; throw e; });
  }

  // ---------- состояние ----------
  var D = null;          // данные роли
  var V = {};            // производные
  var K = null;          // ключ сессии (для опроса)
  var lastText = null;   // последний зашифрованный файл
  var S = { lvl: 0, dive: null, sel: null, hall: false, hot: null, pane: null, bot: null, soon: {}, formed: {} };
  var hallTimer = 0, navLock = 0, toastTimer = 0;
  var geo = { W: 1200, H: 700, port: false, s: 1 };

  function store(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function load(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } }
  function plural(n, a, b, c) { var m = n % 10, h = n % 100; return (m === 1 && h !== 11) ? a : (m >= 2 && m <= 4 && (h < 10 || h >= 20)) ? b : c; }
  // неразрывные пробелы: короткие слова и числа не остаются в конце строки, тире не уходит в начало
  function nb(s) {
    return String(s)
      .replace(/(^|[\s(«])([^\s]{1,2}) (?=\S)/g, '$1$2\u00a0')
      .replace(/(^|[\s(«])([^\s]{1,2}) (?=\S)/g, '$1$2\u00a0')
      .replace(/(\d) (?=\S)/g, '$1\u00a0')
      .replace(/ ([—·])/g, '\u00a0$1');
  }
  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = nb(txt); return e; }
  function css(e, o) { for (var k in o) e.style.setProperty(k, o[k]); return e; }
  function ms(v) { return Math.round(v) + 'ms'; }
  function daysSince(d) { if (!d) return 0; var t = Date.parse(d); return isNaN(t) ? 0 : Math.floor((Date.now() - t) / 864e5); }
  function svg(tag, attrs) { var e = document.createElementNS(NS, tag); for (var k in attrs) e.setAttribute(k, attrs[k]); return e; }
  function fmtDate(d) { var t = Date.parse(d); if (isNaN(t)) return ''; var x = new Date(t); return x.getDate() + '\u00a0' + ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'][x.getMonth()]; }
  // «Ничего» в поле «что мешает» (в том числе с пояснением через запятую) — значит шаг свободен
  function blocked(p) { var t = (p.block || '').trim(); return !!t && !/^ничего\s*([.,!;—-].*)?$/i.test(t); }
  function stars(n) { return n + ' ' + plural(n, 'звезда', 'звезды', 'звёзд'); }

  // ---------- данные → вид ----------
  function prep(data) {
    D = data;
    var goals = (D.goals || []).slice().sort(function (a, b) { return (a.order || 0) - (b.order || 0); });
    var g = goals.filter(function (x) { return x.status === 'active'; })[0] || null;
    var steps = g ? g.steps : [];
    // локальные отметки «Готово» (только на этом устройстве) — пока Леон не подтвердил
    var pk = 'nebo.pend.' + D.role, pend = load(pk) || {}, all = {};
    goals.forEach(function (x) { x.steps.forEach(function (p) { all[p.id] = p; }); });
    Object.keys(pend).forEach(function (id) {
      var p = all[id];
      if (!p || p.state === 'done' || p.state === 'review') delete pend[id];
      else p.mine = 1;
    });
    store(pk, pend);
    var lit = steps.filter(function (p) { return p.state === 'done'; }).length;
    var now = steps.filter(function (p) { return p.state === 'now'; })[0] || null;
    var seenKey = 'nebo.seen.' + D.role;
    var seen = load(seenKey);
    var fresh = {}, freshN = 0;
    if (seen && seen.done) steps.forEach(function (p) { if (p.state === 'done' && seen.done.indexOf(p.id) < 0) { fresh[p.id] = 1; freshN++; } });
    store(seenKey, { done: steps.filter(function (p) { return p.state === 'done'; }).map(function (p) { return p.id; }) });
    var owner = D.role === 'owner';
    var open = function (p) { return p.state !== 'done' && p.state !== 'review' && !p.mine; };
    V = {
      goal: g, steps: steps, lit: lit, total: steps.length, now: now, fresh: fresh, freshN: freshN, owner: owner,
      done: goals.filter(function (x) { return x.status === 'done'; }),
      next: goals.filter(function (x) { return x.status === 'next'; }),
      my: owner ? steps.filter(function (p) { return p.who === ME && open(p) && !blocked(p); }) : [],
      team: owner ? steps.filter(function (p) { return open(p) && p.who !== ME && !blocked(p); }) : [],
      hold: owner ? steps.filter(function (p) { return open(p) && blocked(p); }) : [],
      rev: steps.filter(function (p) { return p.state === 'review' || p.mine; }),
      levels: (D.levels || []).slice().sort(function (a, b) { return a.at - b.at; }),
      comet: V.comet || {}
    };
    V.closed = D.closed != null ? D.closed : V.done.length;
    var line;
    if (D.role === 'anvar') line = 'Анвар, здесь видно, что уже работает и что запускаем.';
    else if (D.role === 'alexey') line = 'Алексей, здесь боты и планы Mertech.';
    else {
      line = freshN ? 'С прошлого входа ' + plural(freshN, 'зажглась ', 'зажглись ', 'зажглись ') + stars(freshN) + '.' : 'С прошлого входа новых звёзд нет.';
      if (V.my.length) line += ' Твой ход: ' + V.my.length + '.';
      else if (now && now.who) line += ' Сейчас ход: ' + now.who + '.';
    }
    V.gateLine = line;
    store('nebo.gate', { lit: lit, total: steps.length, line: owner && V.my.length ? 'Твой ход: ' + V.my.length + '.' : '' });
  }

  function leonLine() {
    if (S.dive) return 'Закрой плашку — вернёмся к небу.';
    if (!V.goal) return V.done.length ? 'Все цели закрыты. Леон готовит следующую.' : 'Целей пока нет.';
    if (!V.owner) return D.role === 'anvar' ? 'Нажми на созвездие, чтобы посмотреть, что это. Цифры — в дашборде.' : 'Нажми на созвездие, чтобы посмотреть, что это.';
    if (V.my.length) {
      var m = V.my[0];
      return 'Твой ход: «' + m.title + '»' + (V.my.length > 1 ? ' и ещё ' + (V.my.length - 1) : '') + '. Всё по порядку — в «Квестах».';
    }
    var n = V.now;
    if (!n) return V.lit === V.total ? 'Созвездие горит целиком. Ждём подтверждения награды.' : (V.rev.length ? 'Леон проверяет: ' + V.rev.length + '. Как подтвердит — звезда загорится сама.' : 'Нажми на созвездие, чтобы влететь внутрь.');
    var d = daysSince(n.since);
    return d > 3 ? 'Звезда «' + n.title + '» стоит ' + d + ' ' + plural(d, 'день', 'дня', 'дней') + ', ход: ' + n.who + '.' : 'Сейчас ход: ' + n.who + ' — «' + n.title + '». Мигает эта звезда.';
  }

  // ---------- геометрия ----------
  function measure() {
    var w = app.clientWidth, h = app.clientHeight;
    var port = w / h < 0.9;
    geo.port = port; geo.W = port ? 700 : 1200; geo.H = port ? 1200 : 700;
    var pt = port ? 64 : 0, pb = port ? 132 : 0;
    geo.s = Math.min(w / geo.W, (h - pt - pb) / geo.H);
    geo.ox = (w - geo.W * geo.s) / 2; geo.oy = pt + (h - pt - pb - geo.H * geo.s) / 2;
    geo.vw = w; geo.vh = h;
    css($('fit'), { width: geo.W + 'px', height: geo.H + 'px', transform: 'translate(' + geo.ox + 'px,' + geo.oy + 'px) scale(' + geo.s + ')', '--inv': String(1 / geo.s) });
  }
  function P(p) { return geo.port ? [700 - p[1], p[0]] : [p[0], p[1]]; }

  // ---------- небо ----------
  var cons = [];
  var SLOTS = [[845, 560], [875, 400], [330, 330], [160, 345], [1150, 370]];  // «галактика сделанного»
  function conById(id) { return cons.filter(function (q) { return q.id === id; })[0]; }
  function build(mode) {
    var root = $('cons');
    root.textContent = '';
    cons = [];
    var live = mode === 'live';
    var base = live ? -1400 : 500;
    var g = V.goal;
    if (g) {
      var c = { id: g.id, main: true, name: g.name, pts: V.steps.map(function (p) { return P(p.pos); }), lab: P(g.lab || [0, 0]) };
      c.el = el('div', 'con main');
      var lastFresh = 0, nFresh = 0, nComet = 0;
      V.steps.forEach(function (p, i) {
        if (!i) return;
        var a = V.steps[i - 1], on = a.state === 'done' && p.state === 'done';
        c.el.appendChild(line(P(a.pos), P(p.pos), on ? '#f5c451' : '#3a4170', on ? 2 : 1.5, on, base + 300 + i * 70));
      });
      V.steps.forEach(function (p, i) {
        var st = p.mine ? 'review' : p.state;
        var cls = 'star st-' + st + (p.mine ? ' mine' : '') + (i === V.steps.length - 1 ? ' st-last' : '') + (p.who === ME && V.owner && st !== 'done' && st !== 'review' && !blocked(p) ? ' my' : '');
        var d = base + 200 + i * 70;
        if (V.fresh[p.id]) { cls += ' fresh'; d = base + 1900 + (nFresh++) * 250; lastFresh = d; }
        if (V.comet[p.id]) { cls += ' comet'; d = (live ? 200 : base + 1600) + (nComet++) * 160; }
        var b = el('button', cls);
        b.type = 'button';
        b.setAttribute('aria-label', 'Звезда ' + (i + 1) + ': ' + p.title + ', ' + stateName(st));
        b.dataset.step = p.id;
        b.appendChild(el('span', 'dot'));
        var q = P(p.pos);
        css(b, { left: q[0] + 'px', top: q[1] + 'px', '--d': ms(Math.max(d, 0)), '--d2': ms(Math.max(d, lastFresh, 0) + 900) });
        b.addEventListener('click', function (ev) { tap(ev, c, p.id); });
        hover(b, c);
        c.el.appendChild(b);
      });
      addLab(c, V.lit + ' из ' + V.total + ' · главная цель', base + 900);
      addRing(c, true);
      root.appendChild(c.el); cons.push(c);
    }
    V.done.slice(-SLOTS.length).forEach(function (dg, di) { buildDone(root, dg, SLOTS[di], base + 1000 + di * 120); });
    (D.zones || []).forEach(function (z, zi) {
      var on = z.state === 'on';
      var c = { id: 'z:' + z.id, main: false, zone: z, name: z.name, pts: z.pts.map(P), lab: P(z.lab) };
      c.el = el('div', 'con' + (on ? ' on' : ''));
      var pts = z.loop ? c.pts.concat([c.pts[0]]) : c.pts;
      for (var i = 1; i < pts.length; i++) c.el.appendChild(line(pts[i - 1], pts[i], on ? '#7dd3c8' : '#2e3466', 1, false, base + 700 + zi * 120 + i * 60, !on));
      c.pts.forEach(function (q, i) {
        var b = el('button', 'star ' + (on ? 'z-on' : 'z-off'));
        b.type = 'button';
        b.setAttribute('aria-label', z.name + ', звезда ' + (i + 1));
        b.appendChild(el('span', 'dot'));
        css(b, { left: q[0] + 'px', top: q[1] + 'px', '--d': ms(Math.max(0, base + 600 + zi * 120 + i * 50)) });
        b.addEventListener('click', function (ev) { tap(ev, c, null); });
        hover(b, c);
        c.el.appendChild(b);
      });
      addLab(c, on ? 'работает' : 'впереди', base + 900 + (zi + 1) * 90);
      addRing(c, false);
      root.appendChild(c.el); cons.push(c);
    });
    root.classList.toggle('live', live);
    if (geo.port) placeMain();
  }
  // телефон: подпись главной цели ищет место, где не накрывает чужие подписи и звёзды
  function labW(c) { return Math.max(c.name.length * 7.1, 110) + 22; }
  function placeMain() {
    var c = cons.filter(function (q) { return q.main; })[0];
    if (!c || !c.pts.length) return;
    var s = geo.s, w = labW(c), h = 38, busy = [];
    cons.forEach(function (q) {
      q.pts.forEach(function (p) { busy.push([p[0] * s - 9, p[1] * s - 9, p[0] * s + 9, p[1] * s + 9]); });
      if (q !== c) { var lw = labW(q) / 2; busy.push([q.lab[0] * s - lw, q.lab[1] * s - 4, q.lab[0] * s + lw, q.lab[1] * s + 40]); }
    });
    for (var i = 1; i < c.pts.length; i++) for (var t = 1; t < 4; t++) {
      var a = c.pts[i - 1], b = c.pts[i], x = (a[0] + (b[0] - a[0]) * t / 4) * s, y = (a[1] + (b[1] - a[1]) * t / 4) * s;
      busy.push([x - 3, y - 3, x + 3, y + 3]);
    }
    var best = null;
    c.pts.forEach(function (p, i) {
      [1, -1].forEach(function (side) {
        [-19, -44, 8].forEach(function (dy) {
          var cx = p[0] * s + side * (w / 2 + 14), y = p[1] * s + dy;
          if (cx - w / 2 < 4 || cx + w / 2 > geo.W * s - 4) return;
          var hit = 0;
          busy.forEach(function (r) { var ox = Math.min(cx + w / 2, r[2]) - Math.max(cx - w / 2, r[0]), oy = Math.min(y + h, r[3]) - Math.max(y, r[1]); if (ox > 0 && oy > 0) hit += ox * oy; });
          var score = hit * 10 + i;
          if (!best || score < best[0]) best = [score, cx / s, y / s];
        });
      });
    });
    if (!best) return;
    c.lab = [best[1], best[2]];
    css(c.el.querySelector('.lab'), { left: c.lab[0] + 'px', top: c.lab[1] + 'px' });
  }
  // закрытая цель — маленькое золотое созвездие в углу
  function buildDone(root, dg, slot, d) {
    var src = dg.steps.map(function (p) { return p.pos; });
    if (!src.length) return;
    var xs = src.map(function (p) { return p[0]; }), ys = src.map(function (p) { return p[1]; });
    var x0 = Math.min.apply(0, xs), x1 = Math.max.apply(0, xs), y0 = Math.min.apply(0, ys), y1 = Math.max.apply(0, ys);
    var k = 64 / Math.max(x1 - x0, y1 - y0, 1);
    var pts = src.map(function (p) { return P([slot[0] + (p[0] - (x0 + x1) / 2) * k, slot[1] + (p[1] - (y0 + y1) / 2) * k]); });
    var c = { id: 'd:' + dg.id, main: false, doneGoal: dg, name: dg.name, pts: pts, lab: [0, 0] };
    c.el = el('div', 'con donec');
    for (var i = 1; i < pts.length; i++) c.el.appendChild(line(pts[i - 1], pts[i], '#f5c451', 1, true, Math.max(0, d + i * 30)));
    pts.forEach(function (q, i) {
      var b = el('button', 'star d-star');
      b.type = 'button';
      b.setAttribute('aria-label', 'Закрытая цель: ' + dg.name);
      b.appendChild(el('span', 'dot'));
      css(b, { left: q[0] + 'px', top: q[1] + 'px', '--d': ms(Math.max(0, d + i * 30)) });
      b.addEventListener('click', function (ev) { tap(ev, c, null); });
      hover(b, c);
      c.el.appendChild(b);
    });
    addLab(c, 'закрыта' + (dg.medal ? ' · ' + dg.medal.name : ''), d + 300);
    addRing(c, false);
    root.appendChild(c.el); cons.push(c);
  }
  function stateName(s) { return { done: 'сделано', now: 'сейчас', review: 'ждёт подтверждения', wait: 'впереди' }[s] || s; }
  function line(a, b, col, bw, on, d, dashedZone) {
    var dx = b[0] - a[0], dy = b[1] - a[1];
    var w = el('span', 'ln' + (on ? ' on' : ''));
    css(w, { left: a[0] + 'px', top: a[1] + 'px', width: Math.hypot(dx, dy) + 'px', transform: 'rotate(' + (Math.atan2(dy, dx) * 180 / Math.PI).toFixed(2) + 'deg)', '--lc': col, '--bw': bw + 'px', '--d': ms(Math.max(0, d)) });
    var i = el('span'); w.appendChild(i);
    if (!dashedZone && col === '#7dd3c8') css(i, { 'border-top-style': 'solid' });
    return w;
  }
  function labPos(c) {
    var b = bbox(c);
    if (c.doneGoal) return [(b.x0 + b.x1) / 2, Math.min(geo.H - 44 / geo.s, b.y1 + 8)];
    if (!geo.port) return c.lab;
    var x, y;
    if (c.main) { var p0 = c.pts[0]; x = p0[0] + 100 / geo.s; y = p0[1] - 18 / geo.s; }
    else { x = (b.x0 + b.x1) / 2; y = b.y1 + 18; }
    var m = 80 / geo.s, hw = labW(c) / 2 / geo.s, hh = 40 / geo.s;
    x = Math.max(m, Math.min(geo.W - m, x));
    if (!c.main) {   // подпись снизу не влезает или накрывает звезду главной цели — ставим сверху
      var mc = conById(V.goal && V.goal.id);
      var hits = mc && mc.pts.some(function (p) { return Math.abs(p[0] - x) < hw + 8 && p[1] > y - 10 && p[1] < y + hh + 10; });
      if (hits || y > geo.H - hh) y = b.y0 - 18 - hh;
    }
    return [x, Math.min(geo.H - 44 / geo.s, y)];
  }
  function addLab(c, sub, d) {
    c.lab = labPos(c);
    var b = el('button', 'lab');
    b.type = 'button';
    b.appendChild(el('b', null, c.name));
    b.appendChild(el('small', null, sub));
    if (c.doneGoal) { var m = (labW(c) / 2 + 14) / geo.s; c.lab[0] = Math.max(m, Math.min(geo.W - m, c.lab[0])); }
    css(b, { left: c.lab[0] + 'px', top: c.lab[1] + 'px', '--d': ms(Math.max(0, d)) });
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
    // подсветка от фокуса — только с клавиатуры, иначе на телефоне влёт с первого касания
    node.addEventListener('focus', function () { if (!S.dive && node.matches(':focus-visible')) setHot(c.id); });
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
    var sy = geo.port ? (geo.vh * 0.25 - geo.oy) / geo.s : H * 0.3;
    var top = (Math.max(geo.oy, 0) + 64) / geo.s - geo.oy / geo.s;
    var ty = sy - cy * k;
    if (b.y0 * k + ty < top) ty = top - b.y0 * k;
    return 'translate(' + (W * 0.5 - cx * k).toFixed(1) + 'px,' + ty.toFixed(1) + 'px) scale(' + k.toFixed(3) + ')';
  }
  function applyCam() {
    var c = S.dive && conById(S.dive);
    $('cam').style.transform = c ? camFor(c) : 'none';
    cons.forEach(function (q) { q.el.classList.toggle('dim', !!S.dive && q.id !== S.dive); });
    app.classList.toggle('diving', !!S.dive);
    document.querySelectorAll('.star.sel').forEach(function (n) { n.classList.remove('sel'); });
    if (S.sel) { var n = document.querySelector('.star[data-step="' + S.sel + '"]'); if (n) n.classList.add('sel'); }
    $('leonTxt').textContent = nb(leonLine());
  }

  // ---------- уровни навигации и «назад» ----------
  // один шаг «назад» за раз: двойной Esc или «×» не уводят из приложения
  function back(n) {
    if (navLock || n < 1) return;
    navLock = 1; setTimeout(function () { navLock = 0; }, 600);
    history.go(-n);
  }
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
  function up() { if (S.lvl > 0) back(1); }
  function exitDive() { if (S.lvl > 0) back(S.lvl); }
  window.addEventListener('popstate', function (e) {
    navLock = 0;
    if (!D) return;
    var st = e.state || { lvl: 0 };
    if (st.pane) {
      if (S.lvl > 0) { S.lvl = 0; S.dive = null; S.sel = null; closeSheet(); applyCam(); }
      S.pane = st.pane; S.bot = st.bot || null; showPane();
      return;
    }
    if (S.pane) hidePane();
    var was = S.lvl, lv = st.lvl || 0;
    if (lv > 0 && !conById(st.dive)) lv = 0;   // после перезагрузки или смены цели такого созвездия может не быть
    S.lvl = lv;
    if (lv === 0) {
      S.dive = null; S.sel = null;
      closeSheet(); applyCam();
      checkMedals();
    } else {
      S.dive = st.dive; S.sel = lv === 2 ? st.sel : null;
      applyCam();
      if (!$('sheet').classList.contains('open')) openSheet(false); else renderSheet();
    }
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape' || !D) return;
    if (!$('cer').hidden) { e.preventDefault(); cerOk(); }
    else if (S.pane) { e.preventDefault(); back(1); }
    else if (S.lvl > 0) { e.preventDefault(); up(); }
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
  function stepById(id) { return V.steps.filter(function (x) { return x.id === id; })[0]; }
  function renderSheet() {
    var c = conById(S.dive);
    if (!c) return;
    var body = $('shBody'), sh = $('sheet');
    body.textContent = '';
    $('shBack').hidden = true;
    sh.classList.toggle('gold', !!(c.main || c.doneGoal));
    var tag = $('shTag');
    if (c.main) {
      var p = S.sel && stepById(S.sel);
      if (p) {
        var i = V.steps.indexOf(p), st = p.mine ? 'review' : p.state;
        setHead('Звезда ' + (i + 1) + ' из ' + V.total, p.title, p.mine ? 'отмечено' : stateName(st), st, colorOf(st));
        $('shBack').hidden = false;
        var g = el('div', 'grid3');
        [['Что сделать', p.act, '#7dd3c8'], ['Что мешает', p.block, '#ff9b7e'], ['Готово, когда', p.done, '#f5c451']].forEach(function (r) {
          if (r[0] === 'Что мешает' && !blocked(p)) return;
          var cell = el('div', 'cell');
          cell.appendChild(css(el('span', 'kick', r[0]), { color: r[2] }));
          cell.appendChild(el('span', 'txt', r[1] || '—'));
          g.appendChild(cell);
        });
        body.appendChild(g);
        var foot = el('div', 'foot');
        foot.appendChild(el('span', 'who', 'Отвечает: ' + (p.who || '—') + (p.state === 'done' && p.doneAt ? ' · горит с ' + fmtDate(p.doneAt) : '')));
        if (V.owner) foot.appendChild(doneBtn(p));
        body.appendChild(foot);
      } else if (V.owner) {
        var rest = V.steps.filter(function (x) { return x.state !== 'done'; });
        setHead('Главная цель · ' + V.lit + ' из ' + V.total, rest.length ? 'Нужно доделать' : 'Созвездие горит целиком', rest.length ? 'осталось ' + rest.length : 'готово', 'done', '#f5c451');
        var rows = el('div', 'rows');
        rest.forEach(function (x, j) { rows.appendChild(stepRow(x, j)); });
        body.appendChild(rows);
        linkBox(body, V.goal.links);
      } else {
        setHead('Главная цель', c.name, V.lit + ' из ' + V.total, 'done', '#f5c451');
        body.appendChild(el('p', 'txtp', V.goal.text || ''));
        linkBox(body, V.goal.links);
      }
    } else if (c.doneGoal) {
      var dg = c.doneGoal;
      setHead('Закрытая цель', dg.name, 'горит', 'done', '#f5c451');
      var box = el('div', 'donebox');
      if (dg.medal) box.appendChild(medalSvg(dg.medal.tier, true));
      var tx = el('div');
      tx.appendChild(el('p', 'txtp', (dg.medal ? 'Медаль «' + dg.medal.name + '». ' : '') + stars(dg.steps.length) + ' горят' + (dg.doneAt ? ', закрыта ' + fmtDate(dg.doneAt) : '') + '.'));
      if (dg.text) tx.appendChild(el('p', 'txtp mute', dg.text));
      box.appendChild(tx);
      body.appendChild(box);
    } else {
      var z = c.zone, on = z.state === 'on';
      setHead('Созвездие', z.name, on ? 'работает' : 'впереди', on ? 'on' : 'wait', '#7dd3c8');
      body.appendChild(el('p', 'txtp', z.text || ''));
      linkBox(body, z.links);
    }
    function setHead(kick, title, t, cls, kc) {
      var k = $('shKick'); k.textContent = nb(kick); k.style.color = kc;
      $('shTitle').textContent = nb(title);
      tag.textContent = t; tag.className = 'tag ' + cls;
    }
  }
  function linkBox(body, list) {
    if (!list || !list.length) return;
    var L = el('div', 'links');
    list.forEach(function (k) {
      if (!/^https:\/\//.test(k.u)) return;
      var a = el('a', 'btn ghost small', k.t); a.href = k.u; a.target = '_blank'; a.rel = 'noopener noreferrer';
      L.appendChild(a);
    });
    body.appendChild(L);
  }
  function stepRow(x, j, onClick) {
    var st = x.mine ? 'review' : x.state;
    var r = el('button', 'row' + (st === 'now' ? ' now' : '') + (x.who === ME && V.owner && st !== 'review' && !blocked(x) ? ' mine-turn' : ''));
    r.type = 'button';
    css(r, { '--d': ms((S.fresh && !reduced() ? 650 : 0) + j * 50), '--sc': colorOf(st) });
    r.appendChild(el('span', 'rd'));
    r.appendChild(el('span', 'rn', String(V.steps.indexOf(x) + 1)));
    r.appendChild(el('span', 'rt', x.title));
    r.appendChild(el('span', 'rw', x.mine ? 'ждёт Леона' : (x.who || '')));
    r.addEventListener('click', onClick || function () { selectStep(x.id); });
    return r;
  }
  function colorOf(s) { return { done: '#f5c451', now: '#ff7a59', review: '#f5c451', wait: '#5b6399' }[s] || '#5b6399'; }
  $('shClose').addEventListener('click', exitDive);
  $('shBack').addEventListener('click', up);

  // ---------- «Готово» от Руслана: отметка на устройстве + текст для Леона ----------
  function canMark(p) { return p.who === ME && p.state !== 'done' && p.state !== 'review' && !blocked(p); }
  function doneBtn(p) {
    var wrap = el('div', 'markbox');
    if (p.mine) {
      wrap.appendChild(el('span', 'note', 'Отмечено на этом устройстве. Звезда загорится, когда Леон подтвердит.'));
      var u = el('button', 'btn ghost small', 'Отменить отметку'); u.type = 'button';
      u.addEventListener('click', function (e) { e.stopPropagation(); unmark(p); });
      wrap.appendChild(u);
    } else if (canMark(p)) {
      var b = el('button', 'btn coral', 'Готово — сообщить Леону'); b.type = 'button';
      b.addEventListener('click', function (e) { e.stopPropagation(); mark(p); });
      wrap.appendChild(b);
    }
    return wrap;
  }
  function copy(t) {
    var ok = function () { return true; };
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(t).then(ok, function () { return legacy(t); });
    return Promise.resolve(legacy(t));
    function legacy(s) {
      var a = document.createElement('textarea'); a.value = s; a.setAttribute('readonly', ''); css(a, { position: 'fixed', top: '-100px', opacity: '0' });
      document.body.appendChild(a); a.select(); var r = false; try { r = document.execCommand('copy'); } catch (e) {} a.remove(); return r;
    }
  }
  function mark(p) {
    var pk = 'nebo.pend.' + D.role, pend = load(pk) || {};
    pend[p.id] = Date.now(); store(pk, pend);
    var txt = 'Шаг ' + V.goal.id + '/' + p.id + ' — готово: «' + p.title + '»';
    copy(txt).then(function (ok) { toast(ok ? 'Скопировано — отправь Леону. Подтвердит, и звезда загорится.' : 'Отправь Леону: ' + txt, 7000); });
    relayout();
  }
  function unmark(p) {
    var pk = 'nebo.pend.' + D.role, pend = load(pk) || {};
    delete pend[p.id]; store(pk, pend); delete p.mine;
    relayout();
  }
  // пересчитать и перерисовать всё, не трогая уровень навигации
  function relayout(mode) {
    prep(D);
    build(mode || 'live');
    hud();
    renderHall();
    if (S.dive && !conById(S.dive)) { S.dive = null; S.sel = null; closeSheet(); }
    applyCam();
    if (S.dive) renderSheet();
    if (S.pane) renderPane();
  }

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
    ['grip', 'shHead'].forEach(function (id) { $(id).addEventListener('pointerdown', start); });
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  })();

  // ---------- медали и зал наград ----------
  function starPts() {
    var a = [];
    for (var i = 0; i < 16; i++) { var r = i % 2 ? 21 : 44, t = (-90 + i * 22.5) * Math.PI / 180; a.push((48 + r * Math.cos(t)).toFixed(1) + ',' + (52 + r * Math.sin(t)).toFixed(1)); }
    return a.join(' ');
  }
  var PTS = starPts();
  var TI = { gold: ['#3a2e10', '#f5c451', 'Золото'], silver: ['#1d2440', '#c3ceda', 'Серебро'], bronze: ['#33221a', '#d08a5c', 'Бронза'], off: ['#0a0d1f', '#2e3466', ''] };
  function medalSvg(tier, got) {
    var T = got ? TI[tier] || TI.bronze : TI.off;
    var s = svg('svg', { viewBox: '0 0 96 104', 'aria-hidden': 'true', class: 'msvg' });
    s.appendChild(svg('polygon', { points: PTS, fill: T[0], stroke: T[1], 'stroke-width': 3, 'stroke-linejoin': 'round' }));
    s.appendChild(svg('circle', { cx: 48, cy: 52, r: 18, fill: 'none', stroke: T[1], 'stroke-width': 2, opacity: 0.7 }));
    if (!got) {   // замок
      s.appendChild(svg('rect', { x: 39, y: 50, width: 18, height: 14, rx: 3, fill: '#2e3466' }));
      s.appendChild(svg('path', { d: 'M42 50v-5a6 6 0 0 1 12 0v5', fill: 'none', stroke: '#2e3466', 'stroke-width': 3 }));
    }
    return s;
  }
  function medalHow(m) {
    if (m.how) return m.how;
    var g = (D.goals || []).filter(function (x) { return x.medal && x.medal.name === m.name; })[0];
    if (g) return 'Закрыть цель «' + g.name + '»' + (g.doneWhen ? ': ' + g.doneWhen : '') + '.';
    return 'Откроется по ходу проекта.';
  }
  function renderHall(pulse) {
    var M = D.medals || [], box = $('medals');
    box.textContent = '';
    var got = M.filter(function (m) { return m.got; }).length;
    M.forEach(function (m, i) {
      var d = el('button', 'medal' + (m.got ? '' : ' off') + (pulse && m.name === pulse ? ' pulse' : ''));
      d.type = 'button';
      css(d, { '--d': ms(150 + i * 60) });
      d.appendChild(medalSvg(m.tier, m.got));
      d.appendChild(el('span', null, m.name));
      d.setAttribute('aria-label', m.name + (m.got ? ', открыта, ' + (TI[m.tier] || TI.bronze)[2] : ', закрыта. ' + medalHow(m)));
      d.addEventListener('click', function () {
        clearTimeout(hallTimer);
        $('hallLine').textContent = nb(m.got ? '«' + m.name + '» — открыта. ' + ((TI[m.tier] || TI.bronze)[2]) + '.' : '«' + m.name + '» — как открыть: ' + medalHow(m));
      });
      box.appendChild(d);
    });
    var line = 'Открыто ' + got + ' из ' + M.length + '. Нажми на медаль — покажу, как её открыть.';
    var g = V.goal;
    if (g && g.medal && V.lit < V.total) {
      var left = V.total - V.lit;
      line = 'Открыто ' + got + ' из ' + M.length + '. Ближайшая — «' + g.medal.name + '»: ' + plural(left, 'осталась ', 'осталось ', 'осталось ') + stars(left) + '.';
    }
    $('hallLine').textContent = nb(line);
    $('hallN').textContent = String(got);
  }
  function openHall(auto) {
    var h = $('hall');
    clearTimeout(hallTimer);
    h.classList.remove('open'); void h.offsetWidth;
    h.classList.add('open'); h.setAttribute('aria-hidden', 'false'); S.hall = true;
    if (auto) hallTimer = setTimeout(closeHall, 6500);
  }
  // зал выезжает сам, только когда открылась новая медаль; открыт экран или созвездие — ждём возвращения на небо
  function checkMedals(name) {
    if (!D || S.pane || S.dive || !$('cer').hidden) return;
    var k = 'nebo.med.' + D.role, seen = load(k);
    var got = (D.medals || []).filter(function (m) { return m.got; }).map(function (m) { return m.name; });
    store(k, got);
    var fresh = name || (seen && got.filter(function (n) { return seen.indexOf(n) < 0; })[0]);
    if (!fresh) return;
    renderHall(fresh); openHall(true);
    var pm = document.querySelector('.medal.pulse');
    if (pm) $('medals').scrollLeft = pm.offsetLeft - $('medals').clientWidth / 2 + 56;
  }
  function closeHall() { clearTimeout(hallTimer); var h = $('hall'); h.classList.remove('open'); h.setAttribute('aria-hidden', 'true'); S.hall = false; }
  $('hall').addEventListener('pointerdown', function () { clearTimeout(hallTimer); });
  $('hall').addEventListener('wheel', function () { clearTimeout(hallTimer); }, { passive: true });
  $('hallClose').addEventListener('click', closeHall);
  $('hallBtn').addEventListener('click', function () { if (S.hall) closeHall(); else { renderHall(); openHall(false); } });

  // ---------- экраны: квесты, уровни, боты ----------
  function openPane(name) {
    if (S.lvl > 0) return;
    closeHall();
    history.pushState({ lvl: 0, pane: name }, '');
    S.pane = name; S.bot = null;
    showPane();
  }
  function openBot(id) {
    history.pushState({ lvl: 0, pane: 'bots', bot: id }, '');
    S.bot = id; showPane();
  }
  function showPane() {
    var p = $('pane');
    renderPane();
    if (p.hidden) { p.hidden = false; void p.offsetWidth; }
    p.classList.add('open');
    app.classList.add('paned');
    $('pnBody').scrollTop = 0;
  }
  function hidePane() {
    var p = $('pane');
    S.pane = null; S.bot = null;
    p.classList.remove('open');
    app.classList.remove('paned');
    setTimeout(function () { if (!p.classList.contains('open')) p.hidden = true; }, reduced() ? 200 : 380);
  }
  function renderPane() {
    var b = $('pnBody');
    b.textContent = '';
    $('pnBack').hidden = !S.bot;
    $('pane').dataset.kind = S.pane;
    if (S.pane === 'quests') renderQuests(b);
    else if (S.pane === 'levels') renderLevels(b);
    else if (S.pane === 'bots') { if (S.bot) renderBot(b, S.bot); else renderBots(b); }
  }
  function pnHead(kick, title, color) {
    var k = $('pnKick'); k.textContent = nb(kick); k.style.color = color || '';
    $('pnTitle').textContent = nb(title);
  }
  $('pnClose').addEventListener('click', function () { back(S.bot ? 2 : 1); });
  $('pnBack').addEventListener('click', function () { back(1); });

  function goStep(id) {
    // из экрана — сразу к звезде: экран закрываем без лишнего шага истории
    history.replaceState({ lvl: 0 }, '');
    hidePane();
    diveTo(V.goal.id, id);
  }
  function renderQuests(b) {
    var g = V.goal;
    pnHead('Квесты', g ? g.name : 'Целей пока нет', '#ff9b7e');
    if (g) {
      var top = el('div', 'qtop');
      var bar = el('div', 'bar'); css(bar, { '--p': (V.total ? V.lit / V.total * 100 : 0) + '%' }); bar.appendChild(el('i'));
      top.appendChild(bar);
      top.appendChild(el('span', 'mute', V.lit + ' из ' + stars(V.total) + ' горят' + (g.medal ? ' · награда: «' + g.medal.name + '»' : '')));
      b.appendChild(top);
    }
    var grp = function (title, cls, list, sub, withBtn) {
      if (!list.length) return;
      var s = el('section', 'qgrp ' + cls);
      s.appendChild(el('h3', null, title + ' · ' + list.length));
      if (sub) s.appendChild(el('p', 'mute', sub));
      list.forEach(function (x, j) {
        var row = el('div', 'qrow');
        var sr = stepRow(x, j, function () { goStep(x.id); });
        if (cls === 'hold') { sr.classList.add('why'); sr.appendChild(el('span', 'rs', x.block)); }
        row.appendChild(sr);
        if (withBtn && canMark(x)) {
          var btn = el('button', 'btn coral small', 'Готово'); btn.type = 'button';
          btn.setAttribute('aria-label', 'Готово: ' + x.title);
          btn.addEventListener('click', function () { mark(x); });
          row.appendChild(btn);
        }
        s.appendChild(row);
      });
      b.appendChild(s);
    };
    grp('Твой ход', 'me', V.my, 'Сделал — жми «Готово»: текст скопируется, отправь его Леону. Звезда загорится, когда он подтвердит.', true);
    grp('Ждёт подтверждения', 'rev', V.rev, 'Леон проверяет и зажигает звезду сам.');
    grp('Ход команды', 'team', V.team, null);
    grp('Ждёт', 'hold', V.hold, null);
    if (V.next.length) {
      var s = el('section', 'qgrp soon');
      s.appendChild(el('h3', null, 'Скоро · ' + V.next.length));
      V.next.forEach(function (n, i) { s.appendChild(soonCard(n, i, g)); });
      b.appendChild(s);
    }
    if (V.done.length) {
      var s2 = el('section', 'qgrp donegrp');
      s2.appendChild(el('h3', null, 'Закрыто · ' + V.done.length));
      V.done.forEach(function (d) { s2.appendChild(el('div', 'soonc', '★ ' + d.name + (d.medal ? ' — «' + d.medal.name + '»' : ''))); });
      b.appendChild(s2);
    }
    if (g && !V.my.length && !V.team.length && !V.hold.length && !V.rev.length) b.appendChild(el('p', 'txtp', 'Все шаги горят. Леон подтверждает награду.'));
  }

  // цель из очереди: тап раскрывает шаги, отмечать их пока нельзя
  function soonCard(n, i, g) {
    var st = n.steps || [], has = st.length > 0;
    var lit = st.filter(function (p) { return p.state === 'done'; }).length;
    var c = el('div', 'soonc' + (has ? ' has' : ''));
    var head = el(has ? 'button' : 'div', 'soonh');
    var t = el('span', 'soont');
    t.appendChild(el('b', null, n.name));
    t.appendChild(el('span', 'mute', (i || !g ? 'Место в очереди: ' + (i + 1) : 'Следующая после «' + g.name + '»') + (has ? ' · горят ' + lit + ' из ' + st.length : '')));
    if (n.medal) t.appendChild(el('span', 'mute', 'Медаль «' + n.medal.name + '»'));
    head.appendChild(t);
    c.appendChild(head);
    if (!has) return c;
    head.type = 'button';
    head.appendChild(el('span', 'chev'));
    var box = el('div', 'soonl');
    if (n.text) box.appendChild(el('p', 'txtp', n.text));
    st.forEach(function (p, j) {
      var r = el('div', 'sstep ' + p.state);
      css(r, { '--sc': colorOf(p.state) });
      var h = el('div', 'ssh');
      h.appendChild(el('span', 'rd'));
      h.appendChild(el('b', null, (j + 1) + '. ' + p.title));
      r.appendChild(h);
      r.appendChild(el('span', 'mute', (p.who || '—') + ' · ' + stateName(p.state) + (p.state === 'done' && p.doneAt ? ' ' + fmtDate(p.doneAt) : '')));
      if (p.state !== 'done') {
        if (p.act) r.appendChild(kvl('Что сделать', p.act));
        if (blocked(p)) r.appendChild(kvl('Что мешает', p.block, 'bad'));
      }
      box.appendChild(r);
    });
    c.appendChild(box);
    var set = function (on) { box.hidden = !on; c.classList.toggle('open', on); head.setAttribute('aria-expanded', String(on)); };
    set(!!S.soon[n.id]);
    head.addEventListener('click', function () { S.soon[n.id] = !S.soon[n.id]; set(S.soon[n.id]); });
    return c;
  }
  function kvl(k, v, cls) { var p = el('p', 'kv' + (cls ? ' ' + cls : '')); p.appendChild(el('span', 'k', k)); p.appendChild(el('span', null, v)); return p; }

  function curLevel() {
    var L = V.levels, cur = L[0] || { n: D.level || 1, name: D.levelName || 'Искра', at: 0 };
    L.forEach(function (l) { if (l.at <= V.closed) cur = l; });
    return cur;
  }
  function nextLevel() { return V.levels.filter(function (l) { return l.at > V.closed; })[0] || null; }
  function renderLevels(b) {
    var cur = curLevel(), nx = nextLevel();
    pnHead('Уровни', 'Уровень ' + cur.n + ' · ' + cur.name, '#f5c451');
    var top = el('div', 'qtop');
    if (nx) {
      var need = nx.at - V.closed;
      var prev = cur.at, bar = el('div', 'bar gold');
      css(bar, { '--p': Math.round((V.closed - prev + (V.total ? V.lit / V.total : 0)) / Math.max(1, nx.at - prev) * 100) + '%' }); bar.appendChild(el('i'));
      top.appendChild(bar);
      top.appendChild(el('span', 'mute', 'До «' + nx.name + '» — закрыть ещё ' + need + ' ' + plural(need, 'цель', 'цели', 'целей') + (V.goal ? '. Ближайшая: «' + V.goal.name + '», ' + V.lit + ' из ' + V.total + '.' : '.')));
    } else top.appendChild(el('span', 'mute', 'Самый высокий уровень открыт.'));
    b.appendChild(top);
    var ol = el('ol', 'ladder');
    V.levels.forEach(function (l, i) {
      var st = l.n === cur.n ? 'cur' : l.at <= V.closed ? 'past' : 'lock';
      var li = el('li', 'lv ' + st);
      css(li, { '--d': ms(i * 70) });
      var badge = el('span', 'lvb', String(l.n));
      li.appendChild(badge);
      var t = el('div', 'lvt');
      var h = el('div', 'lvh');
      h.appendChild(el('b', null, l.name));
      h.appendChild(el('span', 'tag ' + (st === 'lock' ? '' : 'done'), st === 'cur' ? 'ты здесь' : st === 'past' ? 'пройден' : l.at ? plural(l.at, 'нужна ', 'нужно ', 'нужно ') + l.at + ' ' + plural(l.at, 'цель', 'цели', 'целей') : 'старт'));
      t.appendChild(h);
      if (l.opens) t.appendChild(kv2('Открывает', l.opens));
      if (l.gives) t.appendChild(kv2('Даёт проекту', l.gives));
      li.appendChild(t);
      ol.appendChild(li);
    });
    b.appendChild(ol);
    function kv2(k, v) { var p = el('p', 'kv'); p.appendChild(el('span', 'k', k)); p.appendChild(el('span', null, v)); return p; }
  }

  // боты: созвездие из звёзд; готовый и работающий бот собирается в фигуру из тех же звёзд
  var FIG = [[50, 13], [50, 27], [36, 31], [64, 31], [30, 46], [70, 46], [27, 61], [73, 61], [50, 52], [42, 63], [58, 63], [40, 78], [60, 78], [38, 93], [62, 93]];
  var FIG_LINES = 'M50 27L36 31L30 46L27 61M50 27L64 31L70 46L73 61M36 31L64 31M50 27L50 52L42 63L40 78L38 93M50 52L58 63L60 78L62 93M42 63L58 63';
  var FIG_BODY = 'M36 31Q50 24 64 31L59 52L58 63L42 63L41 52Z';
  // у каждого бота в руке свой предмет: планшет с галочкой, конверт, график, подзорная труба, ящик
  var PROPS = {
    op: 'M70 60h14v18h-14zM73.500 69l3 3l4.500-6',
    inbox: 'M69 61h18v13h-18zM69 61l9 7l9-7',
    dash: 'M70 78v-17M70 78h18M74.500 75v-6M79 75v-10M83.500 75v-13',
    rivals: 'M71 63l14-9l3 5l-14 9zM88 52l4 7',
    backup: 'M69 63h17v14h-17zM69 68h17M75.500 63v5M79.500 63v5',
    'ig-bot': 'M69 61h18v12h-10l-4 4v-4h-4zM73 67h10',
    'tg-bot': 'M69 68l19-8l-4 17l-6-5l-3 4v-6z'
  };
  function seedRnd(s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 2147483647; h = h || 7; return function () { return (h = (h * 16807) % 2147483647) / 2147483647; }; }
  function botPts(id) {
    var r = seedRnd(id), pts = [];
    for (var i = 0; i < FIG.length; i++) {
      var a = i / FIG.length * Math.PI * 2 + r() * 0.5, d = 18 + r() * 24;
      pts.push([50 + Math.cos(a) * d, 52 + Math.sin(a) * d * 0.9]);
    }
    return pts;
  }
  function botReady(b) { return b.state === 'on' && (b.progress == null ? 100 : b.progress) >= 90; }
  function botSvg(b, big) {
    var ready = botReady(b), pts = botPts(b.id), col = b.state === 'on' ? '#7dd3c8' : b.state === 'build' ? '#f5c451' : '#4a5190';
    var s = svg('svg', { viewBox: '0 0 100 104', class: 'bsvg' + (ready ? ' ready' : '') + ' ' + b.state, 'aria-hidden': 'true' });
    css(s, { '--bc': col }); s.dataset.bot = b.id;
    var lit = Math.round(FIG.length * (b.progress == null ? 0 : b.progress) / 100);
    var path = pts.map(function (p, i) { return (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1); }).join('') + 'Z';
    s.appendChild(svg('path', { d: path, class: 'cl', fill: 'none' }));
    var body = svg('g', { class: 'body' });
    if (ready) {
      body.appendChild(svg('path', { d: FIG_BODY, class: 'sil' }));
      body.appendChild(svg('path', { d: FIG_LINES, class: 'sil limb', fill: 'none' }));
      body.appendChild(svg('circle', { cx: 50, cy: 13, r: 8, class: 'sil' }));
      if (PROPS[b.id]) body.appendChild(svg('path', { d: PROPS[b.id], class: 'prop', fill: 'none' }));
      body.appendChild(svg('path', { d: FIG_LINES, class: 'fl', fill: 'none', pathLength: 1 }));
      body.appendChild(svg('circle', { cx: 50, cy: 13, r: 8, class: 'fl head', fill: 'none', pathLength: 1 }));
      body.appendChild(svg('circle', { cx: 50, cy: 39, r: 3.2, class: 'core' }));
    }
    pts.forEach(function (p, i) {
      var g = svg('g', { class: 'bs' });
      var f = ready ? FIG[i] : p;
      css(g, { transform: 'translate(' + p[0].toFixed(1) + 'px,' + p[1].toFixed(1) + 'px)', '--fx': f[0] + 'px', '--fy': f[1] + 'px', '--i': String(i) });
      g.appendChild(svg('circle', { r: i < lit || b.state === 'on' ? (big ? 1.9 : 2.3) : 1.4, class: i < lit || b.state === 'on' ? 'on' : 'off' }));
      body.appendChild(g);
    });
    s.appendChild(body);
    return s;
  }
  // запуск превращения: звёзды перелетают в точки фигуры
  function morph(root) {
    var go = function (s) {
      s.querySelectorAll('.bs').forEach(function (g) { g.style.transform = 'translate(' + g.style.getPropertyValue('--fx') + ',' + g.style.getPropertyValue('--fy') + ')'; });
      s.classList.add('formed');
    };
    root.querySelectorAll('.bsvg.ready').forEach(function (s) {
      var id = s.dataset.bot;
      if (reduced() || S.formed[id]) { s.classList.add('inst'); go(s); }   // уже видели сборку — сразу фигура
      else setTimeout(function () { if (s.isConnected) { go(s); S.formed[id] = 1; } }, 120);
    });
  }
  function botTag(b) {
    if (b.state === 'on') return ['работает', 'on'];
    if (b.state === 'build') return ['собирается · ' + (b.progress || 0) + '%', 'done'];
    return ['впереди', ''];
  }
  function renderBots(b) {
    var B = D.bots || [];
    var on = B.filter(function (x) { return x.state === 'on'; }).length;
    pnHead('Наши боты', on + ' из ' + B.length + ' работают', '#7dd3c8');
    b.appendChild(el('p', 'mute lead', 'Работающий бот собирается в фигуру из своих звёзд. Нажми — зайдёшь внутрь.'));
    var grid = el('div', 'bots');
    B.forEach(function (x, i) {
      var c = el('button', 'botc ' + x.state);
      c.type = 'button';
      css(c, { '--d': ms(i * 60) });
      c.appendChild(botSvg(x));
      c.appendChild(el('b', null, x.name));
      var t = botTag(x);
      c.appendChild(el('span', 'tag ' + t[1], t[0]));
      c.appendChild(el('small', 'mute', x.when || ''));
      c.addEventListener('click', function () { openBot(x.id); });
      grid.appendChild(c);
    });
    b.appendChild(grid);
    morph(grid);
  }
  function renderBot(b, id) {
    var x = (D.bots || []).filter(function (q) { return q.id === id; })[0];
    if (!x) { renderBots(b); return; }
    var t = botTag(x);
    pnHead('Внутри бота', x.name, '#7dd3c8');
    var wrap = el('div', 'botin');
    var art = el('div', 'botart'); art.appendChild(botSvg(x, true));
    wrap.appendChild(art);
    var info = el('div', 'botinfo');
    info.appendChild(el('span', 'tag ' + t[1], t[0]));
    if (x.does) info.appendChild(el('p', 'txtp', x.does));
    var dl = el('div', 'kvs');
    [['Где живёт', x.where], ['Когда работает', x.last ? 'последний раз ' + x.last : x.when]].forEach(function (r) {
      if (!r[1]) return;
      var p = el('p', 'kv'); p.appendChild(el('span', 'k', r[0])); p.appendChild(el('span', null, r[1])); dl.appendChild(p);
    });
    info.appendChild(dl);
    if (x.state !== 'on') {
      var bar = el('div', 'bar' + (x.state === 'build' ? ' gold' : '')); css(bar, { '--p': (x.progress || 0) + '%' }); bar.appendChild(el('i'));
      info.appendChild(bar);
      info.appendChild(el('span', 'mute', x.state === 'build' ? 'Собран на ' + (x.progress || 0) + '%. Когда заработает в бою — соберётся в фигуру.' : 'Ещё не начат.'));
    }
    if (x.skills && x.skills.length) {
      info.appendChild(el('h3', null, 'Что умеет'));
      var ch = el('div', 'chips');
      x.skills.forEach(function (s) { ch.appendChild(el('span', 'chip', s)); });
      info.appendChild(ch);
    }
    wrap.appendChild(info);
    b.appendChild(wrap);
    morph(art);
  }

  // ---------- HUD ----------
  function hud() {
    var cur = curLevel();
    $('lvlNo').textContent = String(cur.n);
    $('lvlTxt').textContent = nb(cur.name + (V.goal ? ' · ' + (app.clientWidth < 480 ? V.lit + '/' + V.total : V.lit + ' из ' + V.total + ' ' + plural(V.total, 'звезды', 'звёзд', 'звёзд')) : ''));
    $('qBtn').hidden = !V.owner;
    $('qN').textContent = String(V.my.length);
    $('qBtn').classList.toggle('hot', V.my.length > 0);
    $('botBtn').hidden = !(D.bots && D.bots.length);
    var dash = D.dashUrl && /^https:\/\//.test(D.dashUrl) ? D.dashUrl : null;
    $('dashBtn').hidden = !dash; if (dash) $('dashBtn').href = dash;
    css(document.documentElement, { '--neb': String(0.35 + 0.65 * (V.total ? V.lit / V.total : 1)) });
    $('leonTxt').textContent = nb(leonLine());
  }
  $('qBtn').addEventListener('click', function () { openPane('quests'); });
  $('botBtn').addEventListener('click', function () { openPane('bots'); });
  $('lvl').addEventListener('click', function () { openPane('levels'); });

  function toast(t, dur) {
    var n = $('toast');
    n.textContent = nb(t); n.hidden = false;
    n.classList.remove('show'); void n.offsetWidth; n.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { n.classList.remove('show'); setTimeout(function () { if (!n.classList.contains('show')) n.hidden = true; }, 400); }, dur || 4000);
  }

  // ---------- церемония: цель закрыта, медаль в зал, новый уровень ----------
  var cerQ = [];
  function checkCeremony() {
    if (!D) return;
    var ak = 'nebo.ack.' + D.role, ack = load(ak), lk = 'nebo.lvl.' + D.role, lv = load(lk);
    var doneIds = V.done.map(function (g) { return g.id; });
    var cur = curLevel();
    if (!ack) { store(ak, doneIds); store(lk, cur.n); checkMedals(); return; }   // первый вход: без церемоний за прошлое
    V.done.forEach(function (g) {
      if (ack.indexOf(g.id) < 0 && !cerQ.some(function (q) { return q.goal && q.goal.id === g.id; })) cerQ.push({ goal: g });
    });
    if (lv != null && cur.n > lv && !cerQ.some(function (q) { return q.lvl; })) {
      if (cerQ.length) cerQ[cerQ.length - 1].lvl = cur; else cerQ.push({ lvl: cur });
    }
    if (cerQ.length) { if ($('cer').hidden) showCer(cerQ[0]); } else checkMedals();
  }
  function showCer(q) {
    var c = $('cer');
    $('cerKick').textContent = q.goal ? 'Цель закрыта' : 'Новый уровень';
    $('cerName').textContent = nb(q.goal ? q.goal.name : 'Уровень ' + q.lvl.n + ' · ' + q.lvl.name);
    var m = $('cerMedal'); m.textContent = '';
    if (q.goal && q.goal.medal) { m.appendChild(medalSvg(q.goal.medal.tier, true)); $('cerMedalName').textContent = nb('Медаль «' + q.goal.medal.name + '»'); }
    else $('cerMedalName').textContent = '';
    var L = $('cerLvl'); L.textContent = '';
    if (q.lvl) {
      if (q.goal) L.appendChild(el('b', null, 'Новый уровень: ' + q.lvl.n + ' · ' + q.lvl.name));
      if (q.lvl.opens) L.appendChild(el('p', null, 'Открывает: ' + q.lvl.opens));
      if (q.lvl.gives) L.appendChild(el('p', null, 'Даёт проекту: ' + q.lvl.gives));
    }
    var nx = V.goal && q.goal ? 'Следующая цель уже на небе: «' + V.goal.name + '».' : '';
    $('cerNext').textContent = nb(nx);
    $('cerOk').textContent = q.goal && q.goal.medal ? 'Положить в зал' : 'Дальше';
    c.hidden = false; void c.offsetWidth; c.classList.add('play');
    setTimeout(function () { $('cerOk').focus({ preventScroll: true }); }, reduced() ? 50 : 2300);
  }
  function cerOk() {
    var q = cerQ.shift(); if (!q) return;
    var ak = 'nebo.ack.' + D.role, ack = load(ak) || [];
    if (q.goal) { ack.push(q.goal.id); store(ak, ack); }
    if (q.lvl) store('nebo.lvl.' + D.role, q.lvl.n);
    var c = $('cer'); c.classList.remove('play'); c.hidden = true;
    if (cerQ.length) { showCer(cerQ[0]); return; }
    checkMedals(q.goal && q.goal.medal && q.goal.medal.name);
    if (V.goal && q.goal) { V.comet = {}; V.steps.forEach(function (p) { V.comet[p.id] = 1; }); build('live'); applyCam(); V.comet = {}; }
  }
  $('cerOk').addEventListener('click', cerOk);

  // ---------- живое обновление: раз в 30 секунд и при возврате на вкладку ----------
  function poll() {
    if (!K || !D || document.hidden || poll.busy) return;
    poll.busy = 1;
    fetchEnc(K, 'no-cache').then(function (t) {
      if (t === lastText) return;
      return decryptText(K, t).then(function (data) { lastText = t; applyLive(data); });
    }).catch(function () {}).then(function () { poll.busy = 0; });
  }
  function applyLive(data) {
    var oldIds = {}, oldGoal = V.goal && V.goal.id, oldMy = V.my.length;
    (D.goals || []).forEach(function (g) { g.steps.forEach(function (p) { oldIds[p.id] = 1; }); });
    prep(data);
    var comet = {}, nc = 0;
    var goalChanged = V.goal && V.goal.id !== oldGoal;
    V.steps.forEach(function (p) { if (goalChanged || !oldIds[p.id]) { comet[p.id] = 1; nc++; } });
    V.comet = comet;
    build('live');
    V.comet = {};
    hud(); renderHall();
    if (S.dive && !conById(S.dive)) { if (S.lvl > 0) back(S.lvl); }
    else { applyCam(); if (S.dive) renderSheet(); }
    if (S.pane) renderPane();
    var parts = [];
    if (V.freshN) parts.push(plural(V.freshN, 'зажглась ', 'зажглись ', 'зажглось ') + stars(V.freshN));
    if (nc && !goalChanged) parts.push(plural(nc, 'новая звезда', 'новые звёзды', 'новых звёзд') + ': ' + nc);
    if (goalChanged) parts.push('новая цель «' + V.goal.name + '»');
    if (V.my.length > oldMy) parts.push('твой ход: ' + V.my.length);
    toast(parts.length ? 'Небо обновилось — ' + parts.join(', ') + '.' : 'Небо обновилось.');
    checkCeremony();
  }
  document.addEventListener('visibilitychange', function () { if (!document.hidden) poll(); });
  window.addEventListener('online', poll);
  setInterval(poll, POLL_MS);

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
  (function () {
    var raf = 0, tx = 0, ty = 0;
    window.addEventListener('pointermove', function (e) {
      if (e.pointerType !== 'mouse' || reduced() || !D || S.pane) return;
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
    hud();
    history.replaceState({ lvl: 0 }, '');
    var gate = $('gate'), sky = $('sky');
    sky.hidden = false; $('hud').hidden = false;
    app.classList.add('go-sky', 'go-hud');
    sky.classList.add('enter');
    $('cons').classList.add('go');
    warp();
    gate.classList.add('out');
    setTimeout(function () { gate.classList.add('gone'); app.classList.remove('go-sky'); }, reduced() ? 300 : 1400);
    setTimeout(checkCeremony, reduced() ? 400 : 2600);
  }
  function setGateNumbers(lit, total) {
    if (total) { $('gNum').textContent = lit + '/' + total; $('gSub').textContent = 'звёзд горит'; }
  }
  function err(t) {
    $('gErr').textContent = t;
    var pw = $('pw'); pw.classList.remove('shake'); void pw.offsetWidth; pw.classList.add('shake');
  }
  function unlockWith(k, remember) {
    return fetchEnc(k).then(function (t) {
      return decryptText(k, t).then(function (data) {
        K = k; lastText = t;
        prep(data);
        if (remember) keyPut({ fid: k.fid, key: k.key, exp: Date.now() + KEEP_DAYS * 864e5 });
        setGateNumbers(V.lit, V.total);
        $('gLine').textContent = nb(V.gateLine);
        return data;
      });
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
    hud(); applyCam();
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
