/* Небо проекта · Пульт SBG. Этап 2: живое обновление, очередь целей, квесты, уровни, боты, церемония. Без библиотек. */
'use strict';
(function () {
  var APP_SALT = 'sbg-nebo/v1';
  var ITER = 310000;
  var KEEP_DAYS = 30;
  var POLL_MS = 30000;
  var ME = 'Руслан';
  // «Алиса и Руслан», «Контент Mertech и Алиса»: шаг общий — ход у каждого из названных
  function meIn(w) { return w === ME || (w || '').split(/\s+и\s+|,\s*/).indexOf(ME) >= 0; }
  // у Алисы свои шаги помечает сборка (tick); обращение к ней — на «Вы»
  function isMe(p) { return D.role === 'owner' ? meIn(p.who) : !!p.tick; }
  function vy(a, b) { return D && D.role === 'alisa' ? b : a; }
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
      setNet(!r.headers.get('x-nebo-cache'));   // sw.js помечает ответ из памяти: связи нет
      return r.text();
    }, function () { setNet(false); var e = new Error('net'); e.code = 'net'; throw e; });
  }
  // «нет связи» — тихая пометка на небе и в «Квестах», пропадает сама
  var NET = true;
  function setNet(on) { if (NET === on) return; NET = on; netNote(); }
  function netNote() {
    if (!D) return;
    $('net').hidden = NET;
    $('net').textContent = NET ? '' : nb(freshness());
    document.querySelectorAll('.upd').forEach(function (n) { n.textContent = nb(freshness()); n.classList.toggle('off', !NET); });
  }
  function freshness() { var t = fmtTime(D.updated, true); return !t ? (NET ? '' : 'Нет связи') : NET ? 'Обновлено ' + t : 'Нет связи, показано на ' + t; }

  // ---------- состояние ----------
  var D = null;          // данные роли
  var V = {};            // производные
  var K = null;          // ключ сессии (для опроса)
  var lastText = null;   // последний зашифрованный файл
  var S = { lvl: 0, dive: null, sel: null, hall: false, hot: null, pane: null, bot: null, lev: null, soon: {}, formed: {} };
  var hallTimer = 0, navLock = 0, toastTimer = 0, after = null;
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
      .replace(/ ([—·])/g, '\u00a0$1')
      .replace(/Set Retail/g, 'Set\u00a0Retail')
      .replace(/(^|[\s(«\u00a0])([A-Za-zА-Яа-яЁё]{1,3})-(?=[A-Za-zА-Яа-яЁё])/g, '$1$2\u2011');   // R-Keeper, UZ-формы: короткая часть не остаётся одна в конце строки
  }
  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = nb(txt); return e; }
  function css(e, o) { for (var k in o) e.style.setProperty(k, o[k]); return e; }
  function ms(v) { return Math.round(v) + 'ms'; }
  function daysSince(d) { if (!d) return 0; var t = Date.parse(d); return isNaN(t) ? 0 : Math.floor((Date.now() - t) / 864e5); }
  function svg(tag, attrs) { var e = document.createElementNS(NS, tag); for (var k in attrs) e.setAttribute(k, attrs[k]); return e; }
  function fmtDate(d) { var t = Date.parse(d); if (isNaN(t)) return ''; var x = new Date(t); return x.getDate() + '\u00a0' + ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'][x.getMonth()]; }
  function two(n) { return ('0' + n).slice(-2); }
  function fmtTime(iso, short) {   // «23:41» сегодня, иначе «17.12, 23:41»
    var t = Date.parse(iso || ''); if (isNaN(t)) return '';
    var x = new Date(t), hm = two(x.getHours()) + ':' + two(x.getMinutes());
    return short && x.toDateString() === new Date().toDateString() ? hm : two(x.getDate()) + '.' + two(x.getMonth() + 1) + ', ' + hm;
  }
  // срок: сколько дней осталось по календарю
  function due(d) {
    var m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(d || ''); if (!m) return null;
    var n = new Date(), a = Date.UTC(+m[1], m[2] - 1, +m[3]), b = Date.UTC(n.getFullYear(), n.getMonth(), n.getDate()), k = Math.round((a - b) / 864e5);
    var dd = function (q) { return q + ' ' + plural(q, 'день', 'дня', 'дней'); }, on = fmtDate(d);
    return k < 0 ? { late: true, text: 'срок был ' + on + ', просрочено на ' + dd(-k), short: 'просрочено' }
      : { late: false, text: 'до ' + on + ', ' + (k ? plural(k, 'остался ', 'осталось ', 'осталось ') + dd(k) : 'последний день'), short: 'до ' + on };
  }
  function dueEl(d, cls) { var x = due(d); return x && el('span', 'due' + (x.late ? ' late' : '') + (cls ? ' ' + cls : ''), x.text); }
  // имена людей и названия со строчной не пишем
  // список имён приходит в зашифрованных данных: в открытом коде страницы их нет
  function isName(t) { return (D && D.names || []).some(function (n) { return t.indexOf(n) === 0; }); }
  function lowFirst(t) { return /^[А-ЯЁ][а-яё\s]/.test(t) && !isName(t) ? t.charAt(0).toLowerCase() + t.slice(1) : t; }
  function litOf(g) { return g.steps.filter(function (p) { return p.state === 'done'; }).length; }
  // «Ничего» в поле «что мешает» (в том числе с пояснением через запятую) — значит шаг свободен
  function hardBlock(p) { var t = (p.block || '').trim(); return !!t && !/^ничего\s*([.,!;—-].*)?$/i.test(t); }
  // шаг ждёт: либо что-то мешает (block), либо коротко указано, чего ждём (hold)
  function blocked(p) { return !!p.hold || hardBlock(p); }
  function holdText(p) { var a = (p.hold || '').trim(), b = hardBlock(p) ? p.block.trim() : ''; return a && b ? a.replace(/[.\s]+$/, '') + '. ' + b : a || b; }
  function isLive(p) { return V.live.indexOf(V.gOf[p.id]) >= 0; }
  function stars(n) { return n + ' ' + plural(n, 'звезда', 'звезды', 'звёзд'); }

  // ---------- данные → вид ----------
  function prep(data) {
    D = data;
    var goals = (D.goals || []).slice().sort(function (a, b) { return (a.order || 0) - (b.order || 0); });
    var g = goals.filter(function (x) { return x.status === 'active'; })[0] || null;
    var steps = g ? g.steps : [];
    // живые цели: главная и все, что идут параллельно (open)
    var live = (g ? [g] : []).concat(goals.filter(function (x) { return x !== g && x.status === 'next' && x.open && x.steps.length; }));
    var work = [], gOf = {}, all = {};
    live.forEach(function (x) { work = work.concat(x.steps); });
    goals.forEach(function (x) { x.steps.forEach(function (p) { all[p.id] = p; gOf[p.id] = x; }); });
    ALLS = all; overlay();
    var lit = steps.filter(function (p) { return p.state === 'done'; }).length;
    var now = steps.filter(function (p) { return p.state === 'now'; })[0] || null;
    var seenKey = 'nebo.seen.' + D.role;
    var seen = load(seenKey);
    var fresh = {}, freshN = 0;
    // старая запись помнит только главную цель — параллельные по ней не сверяем
    if (seen && seen.done) (seen.v === 2 ? work : steps).forEach(function (p) { if (p.state === 'done' && seen.done.indexOf(p.id) < 0) { fresh[p.id] = 1; freshN++; } });
    store(seenKey, { v: 2, done: Object.keys(all).filter(function (id) { return all[id].state === 'done'; }) });
    var owner = D.role === 'owner';
    var open = function (p) { return p.state !== 'done' && p.state !== 'review' && !p.mine; };
    V = {
      goal: g, steps: steps, lit: lit, total: steps.length, now: now, fresh: fresh, freshN: freshN, owner: owner,
      done: goals.filter(function (x) { return x.status === 'done'; }),
      next: goals.filter(function (x) { return x.status === 'next' && live.indexOf(x) < 0; }),
      goals: goals, live: live, work: work, all: all, gOf: gOf, cards: owner || !!D.cards,
      my: owner ? work.filter(function (p) { return meIn(p.who) && open(p) && !blocked(p); }) : [],
      team: owner ? work.filter(function (p) { return open(p) && !meIn(p.who) && !blocked(p); }) : [],
      hold: owner ? work.filter(function (p) { return open(p) && blocked(p); }) : [],
      rev: work.filter(function (p) { return p.state === 'review' || p.mine; }),
      levels: (D.levels || []).slice().sort(function (a, b) { return a.at - b.at; }),
      comet: V.comet || {}
    };
    V.closed = D.closed != null ? D.closed : V.done.length;
    var line;
    if (D.role !== 'owner') line = D.hello || 'Здесь видно, что уже работает и что запускаем.';
    else {
      line = freshN ? 'С прошлого входа ' + plural(freshN, 'зажглась ', 'зажглись ', 'зажглись ') + stars(freshN) + '.' : 'С прошлого входа новых звёзд нет.';
      if (V.my.length) line += ' Твой ход: ' + V.my.length + '.';
      else if (now && now.who) line += ' Сейчас ход: ' + now.who + '.';
    }
    V.gateLine = line;
    store('nebo.gate', { lit: lit, total: steps.length, line: owner && V.my.length ? 'Твой ход: ' + V.my.length + '.' : '' });
  }

  function leonLine() {
    if (S.dive) return vy('Нажми на пустое небо — вернёмся к карте.', 'Нажмите на пустое небо — вернёмся к карте.');
    if (D.role === 'alisa') return 'Нажмите на созвездие — внутри Ваши шаги и подзадачи.';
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
    V.goals.filter(function (g) { return g.status !== 'done' && g.steps.length; }).forEach(function (g, gi) { buildGoal(root, g, gi, base + Math.min(gi, 3) * 300, live); });
    // закрытые цели и то, что уже работает, на небе не показываем: они на странице «Работает само»
    (D.zones || []).forEach(function (z, zi) {
      if (z.state === 'on') return;
      if (cons.some(function (q) { return q.goal && q.name === z.name; })) return;
      var on = z.state === 'on';
      var c = { id: 'z:' + z.id, main: false, zone: z, name: z.name, pts: z.pts.map(P), lab: P(z.lab) };
      c.el = el('div', 'con' + (on ? ' on' : '') + conCls(z));
      var pts = z.loop ? c.pts.concat([c.pts[0]]) : c.pts;
      for (var i = 1; i < pts.length; i++) c.el.appendChild(line(pts[i - 1], pts[i], on ? '#7dd3c8' : BR[brandKey(z)][1], 1, false, base + 700 + zi * 120 + i * 60, !on));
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
    placeLabs();
    renderHome();
    app.classList.toggle('athome', !S.dive);
  }
  // рамка параллельной цели — место её зоны; плоскую рамку растягиваем, чтобы звёзды не слиплись
  function boxFor(g, i) {
    var f = g.frame, x0, x1, y0, y1;
    if (f && f.pts && f.pts.length) {
      var xs = f.pts.map(function (p) { return p[0]; }), ys = f.pts.map(function (p) { return p[1]; });
      x0 = Math.min.apply(0, xs); x1 = Math.max.apply(0, xs); y0 = Math.min.apply(0, ys); y1 = Math.max.apply(0, ys);
    } else { var q = SLOTS[SLOTS.length - 1 - (i - 1) % SLOTS.length]; x0 = q[0] - 60; x1 = q[0] + 60; y0 = q[1] - 45; y1 = q[1] + 45; }
    var gx = Math.max(0, 150 - (x1 - x0)) / 2, gy = Math.max(0, 96 - (y1 - y0));
    x0 -= gx; x1 += gx; y0 -= gy * 0.8; y1 += gy * 0.2;
    var sx = Math.max(0, 40 - x0) - Math.max(0, x1 - 1160), sy = Math.max(0, 70 - y0) - Math.max(0, y1 - 650);
    return [x0 + sx, y0 + sy, x1 + sx, y1 + sy];
  }
  function buildGoal(root, g, gi, base, live) {
    var main = g === V.goal, steps = g.steps, n = litOf(g), raw = steps.map(function (p) { return p.pos; });
    // каждое созвездие рисуется в полный кадр: на экране оно всегда одно, главный экран — плитки
    var pts = raw.map(P);
    var c = { id: g.id, main: main, par: !main, goal: g, steps: steps, name: g.name, pts: pts, lab: P(g.lab || [0, 0]) };
    c.el = el('div', 'con ' + (main ? 'main' : 'main par') + conCls(g));
    var lastFresh = 0, nFresh = 0, nComet = 0;
    steps.forEach(function (p, i) {
      if (!i) return;
      var on = steps[i - 1].state === 'done' && p.state === 'done';
      c.el.appendChild(line(pts[i - 1], pts[i], on ? '#f5c451' : BR[brandKey(g)][1], on ? (main ? 2 : 1.3) : (main ? 1.5 : 1), on, base + 300 + i * 70));
    });
    steps.forEach(function (p, i) {
      var st = p.mine ? 'review' : p.state;
      var cls = 'star st-' + st + (p.mine ? ' mine' : '') + (i === steps.length - 1 ? ' st-last' : '') + (meIn(p.who) && V.owner && st !== 'done' && st !== 'review' && !blocked(p) ? ' my' : '');
      var d = base + 200 + i * 70;
      if (V.fresh[p.id]) { cls += ' fresh'; d = base + 1900 + (nFresh++) * 250; lastFresh = d; }
      if (V.comet[p.id]) { cls += ' comet'; d = (live ? 200 : base + 1600) + (nComet++) * 160; }
      var b = el('button', cls);
      b.type = 'button';
      b.setAttribute('aria-label', g.name + ', звезда ' + (i + 1) + ': ' + p.title + ', ' + stateName(st));
      b.dataset.step = p.id;
      b.appendChild(el('span', 'dot'));
      css(b, { left: pts[i][0] + 'px', top: pts[i][1] + 'px', '--d': ms(Math.max(d, 0)), '--d2': ms(Math.max(d, lastFresh, 0) + 900) });
      b.addEventListener('click', function (ev) { tap(ev, c, p.id); });
      hover(b, c);
      c.el.appendChild(b);
    });
    var dl = n < steps.length ? due(g.due) : null;
    addLab(c, n + ' из ' + steps.length + (dl ? ' · ' + dl.short : main ? ' · главная цель' : ''), base + 900, dl && dl.late);
    addRing(c, main);
    root.appendChild(c.el); cons.push(c);
  }
  // подписи: каждая ищет место, где не накрывает чужие подписи, звёзды, линии и кнопки по краям
  function placeLabs() {
    var s = geo.s, busy = [], px = function (p) { return [geo.ox + p[0] * s, geo.oy + p[1] * s]; };
    var add = function (x0, y0, x1, y1, k) { busy.push([x0, y0, x1, y1, k]); };
    var a0 = app.getBoundingClientRect();
    ['lvl', 'dashBtn', 'outBtn', 'leon', 'qBtn', 'botBtn', 'pathBtn', 'hallBtn'].forEach(function (id) {
      var q = $(id).getBoundingClientRect(); if (q.width) add(q.left - a0.left - 6, q.top - a0.top - 6, q.right - a0.left + 6, q.bottom - a0.top + 6, 14);
    });
    cons.forEach(function (c) {
      var b = c.el.querySelector('.lab'), R = c.doneGoal ? 4 : 15;
      c.w = b.offsetWidth; c.h = b.offsetHeight; c.q = c.pts.map(px);
      c.q.forEach(function (p) { add(p[0] - R, p[1] - R, p[0] + R, p[1] + R, 40); });
      for (var i = 1; i < c.q.length; i++) for (var t = 1; t < 4; t++) {
        var u = c.q[i - 1], v = c.q[i], x = u[0] + (v[0] - u[0]) * t / 4, y = u[1] + (v[1] - u[1]) * t / 4;
        add(x - 3, y - 3, x + 3, y + 3, 6);
      }
    });
    var rank = function (c) { return c.main ? 3 : c.par ? 2 : c.doneGoal ? 1 : 0; };
    cons.slice().sort(function (a, b) { return rank(a) - rank(b); }).forEach(function (c) {
      var w = c.w, h = c.h, home = px(c.lab), cand = [[home[0], home[1], 0]];
      var xs = c.q.map(function (p) { return p[0]; }), ys = c.q.map(function (p) { return p[1]; });
      var x0 = Math.min.apply(0, xs), x1 = Math.max.apply(0, xs), y0 = Math.min.apply(0, ys), y1 = Math.max.apply(0, ys), mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
      [0, -0.3, 0.3, -0.6, 0.6].forEach(function (k) { cand.push([mx + k * w, y1 + 14, 4], [mx + k * w, y0 - 14 - h, 8]); });
      cand.push([x0 - 14 - w / 2, my - h / 2, 8], [x1 + 14 + w / 2, my - h / 2, 8]);
      if (c.main || c.par) c.q.forEach(function (p) {
        [1, -1].forEach(function (d) { [14, 26, 40].forEach(function (gap) { [-h / 2, -h - 6, 8].forEach(function (dy) { cand.push([p[0] + d * (w / 2 + gap), p[1] + dy, 4 + gap / 7]); }); }); });
      });
      var best = null;
      cand.forEach(function (q) {
        var cx = Math.max(w / 2 + 6, Math.min(geo.vw - w / 2 - 6, q[0])), y = Math.max(6, Math.min(geo.vh - h - 6, q[1]));
        var cost = q[2] + Math.hypot(cx - home[0], y - home[1]) * 0.05;
        busy.forEach(function (r) { var ox = Math.min(cx + w / 2, r[2]) - Math.max(cx - w / 2, r[0]), oy = Math.min(y + h, r[3]) - Math.max(y, r[1]); if (ox > 0 && oy > 0) cost += (ox * oy + 20) * r[4] / 10; });
        if (!best || cost < best[0]) best = [cost, cx, y];
      });
      add(best[1] - w / 2 - 4, best[2] - 4, best[1] + w / 2 + 4, best[2] + h + 4, 14);
      c.lab = [(best[1] - geo.ox) / s, (best[2] - geo.oy) / s];
      css(c.el.querySelector('.lab'), { left: c.lab[0] + 'px', top: c.lab[1] + 'px' });
    });
  }
  // ---------- цвет = бренд, форма звезды = вид работы (правка Руслана 19.12) ----------
  var BR = { mertech: ['#a6e36b', '#5f8244'], sbg: ['#6fb0ff', '#40659c'], all: ['#b9a2ff', '#63549c'] };
  var KINDS = [['reklama', 'реклама'], ['kontent', 'контент'], ['kreativy', 'креативы'], ['bot', 'боты'], ['analitika', 'аналитика и знания'], ['infra', 'инфраструктура']];
  function brandKey(o) { return BR[o && o.brand] ? o.brand : 'all'; }
  function kindOf(o) {
    if (o && o.kind && KINDS.some(function (k) { return k[0] === o.kind; })) return o.kind;
    var t = ((o && o.id) + ' ' + (o && o.name)).toLowerCase();
    if (/kreativ|креатив|ролик/.test(t)) return 'kreativy';
    if (/content|контент/.test(t)) return 'kontent';
    if (/\bads|реклам|set.retail/.test(t)) return 'reklama';
    if (/bot|бот|заявки в битрикс/.test(t)) return 'bot';
    if (/table|dash|znan|аналит|знани|rivals|конкурент|дашборд/.test(t)) return 'analitika';
    return 'infra';
  }
  function conCls(o) { return ' b-' + brandKey(o) + ' k-' + kindOf(o); }
  // значок вида работы для плитки и легенды
  function shape(kind, x, y, r, fill) {
    var P = function (a) { return svg('polygon', { points: a.map(function (q) { return (x + q[0] * r).toFixed(1) + ',' + (y + q[1] * r).toFixed(1); }).join(' '), fill: fill }); };
    if (kind === 'reklama') return P([[0, -1.5], [.36, -.36], [1.5, 0], [.36, .36], [0, 1.5], [-.36, .36], [-1.5, 0], [-.36, -.36]]);
    if (kind === 'kreativy') return P([[0, -1.3], [1.3, 0], [0, 1.3], [-1.3, 0]]);
    if (kind === 'bot') return P([[-.62, -1.08], [.62, -1.08], [1.25, 0], [.62, 1.08], [-.62, 1.08], [-1.25, 0]]);
    if (kind === 'analitika') return P([[0, -1.3], [1.3, 1], [-1.3, 1]]);
    if (kind === 'infra') return svg('rect', { x: (x - r).toFixed(1), y: (y - r).toFixed(1), width: (2 * r).toFixed(1), height: (2 * r).toFixed(1), rx: '0.8', fill: fill });
    var g = svg('g', {});
    g.appendChild(svg('circle', { cx: x.toFixed(1), cy: y.toFixed(1), r: (r * .62).toFixed(1), fill: fill }));
    g.appendChild(svg('circle', { cx: x.toFixed(1), cy: y.toFixed(1), r: (r * 1.3).toFixed(1), fill: 'none', stroke: fill, 'stroke-width': '0.9' }));
    return g;
  }
  // ---------- главный экран: секции по брендам, созвездия плитками ----------
  function miniSvg(pts, dots, segs, loop, kind) {
    var W = 150, H = 60, pad = 7, xs = pts.map(function (p) { return p[0]; }), ys = pts.map(function (p) { return p[1]; });
    var x0 = Math.min.apply(0, xs), x1 = Math.max.apply(0, xs), y0 = Math.min.apply(0, ys), y1 = Math.max.apply(0, ys);
    var q = pts.map(function (p) { return [pad + (p[0] - x0) / Math.max(1, x1 - x0) * (W - 2 * pad), pad + (p[1] - y0) / Math.max(1, y1 - y0) * (H - 2 * pad)]; });
    var s = svg('svg', { viewBox: '0 0 ' + W + ' ' + H, width: W, height: H, 'class': 'mini', 'aria-hidden': 'true' });
    var L = loop ? q.concat([q[0]]) : q;
    for (var i = 1; i < L.length; i++) s.appendChild(svg('line', { x1: L[i - 1][0].toFixed(1), y1: L[i - 1][1].toFixed(1), x2: L[i][0].toFixed(1), y2: L[i][1].toFixed(1), stroke: segs(i), 'stroke-width': '1.3', 'stroke-linecap': 'round' }));
    q.forEach(function (p, j) { s.appendChild(shape(kind, p[0], p[1], 2.9, dots(j))); });
    return s;
  }
  function tile(c) {
    var G = c.goal, z = c.zone, O = G || c.doneGoal || z, bk = BR[brandKey(O)], kd = kindOf(O), live = G && V.live.indexOf(G) >= 0, on = z && z.state === 'on';
    var myN = G ? V.my.filter(function (p) { return V.gOf[p.id] === G; }).length : 0;
    var b = el('button', 'tile' + (c.main ? ' main' : '') + (on ? ' on' : '') + (c.doneGoal ? ' gold' : '') + (myN ? ' my' : '') + (G && !live ? ' soon' : '') + ' k-' + kd);
    b.type = 'button';
    b.appendChild(el('b', 'tn', c.name));
    var sub, hold = null;
    if (G) {
      var n = litOf(G), dl = n < G.steps.length ? due(G.due) : null;
      sub = n + ' из ' + G.steps.length + (dl ? ' · ' + dl.short : c.main ? ' · главная цель' : live ? '' : ' · впереди');
      var hp = live && G.steps.filter(function (p) { return p.state !== 'done' && p.hold; })[0];
      if (hp) hold = hp.hold;
    } else if (c.doneGoal) sub = 'закрыта' + (c.doneGoal.medal ? ' · ' + c.doneGoal.medal.name : '');
    else sub = on ? 'работает' : 'впереди';
    b.appendChild(el('span', 'ts', sub));
    if (hold) b.appendChild(el('span', 'th', hold));
    if (myN) b.appendChild(el('span', 'tme', 'твой ход'));
    var st = G ? G.steps : c.doneGoal ? c.doneGoal.steps : null;
    if (st) b.appendChild(miniSvg(st.map(function (p) { return p.pos; }),
      function (j) { var t = c.doneGoal ? 'done' : st[j].mine ? 'review' : st[j].state; return t === 'done' || t === 'review' ? '#f5c451' : t === 'now' ? '#ff7a59' : meIn(st[j].who) && V.owner && live && !blocked(st[j]) ? '#ff7a59' : '#4a5296'; },
      function (i) { return c.doneGoal || (st[i - 1].state === 'done' && st[i].state === 'done') ? '#f5c451' : bk[1]; }, false, kd));
    else b.appendChild(miniSvg(z.pts, function () { return on ? '#7dd3c8' : '#4a5296'; }, function () { return on ? '#3f8f88' : bk[1]; }, !!z.loop, kd));
    b.setAttribute('aria-label', c.name + ', ' + sub + (myN ? ', твой ход' : ''));
    b.addEventListener('click', function () { if (!S.dive && !S.pane) diveTo(c.id, null); });
    return b;
  }
  function renderHome() {
    var h = $('home'), keep = h.scrollTop;
    h.textContent = '';
    var by = { mertech: [], sbg: [], all: [] };
    var rank = function (c) { return c.main ? 0 : c.goal ? (V.live.indexOf(c.goal) >= 0 ? 1 : 2) : c.zone ? (c.zone.state === 'on' ? 3 : 4) : 5; };
    cons.forEach(function (c, i) { var o = c.goal || c.doneGoal || c.zone; c.ord = i; (by[o.brand] || by.all).push(c); });
    [['mertech', 'Mertech'], ['sbg', 'SBG'], ['all', 'Общее']].forEach(function (s) {
      var L = by[s[0]].sort(function (a, b) { return rank(a) - rank(b) || a.ord - b.ord; });
      if (!L.length) return;
      var sec = el('section', 'hsec b-' + s[0]), hd = el('h2', 'hhead');
      hd.appendChild(el('span', null, s[1]));
      var my = V.my.filter(function (p) { return L.some(function (c) { return c.goal === V.gOf[p.id]; }); }).length;
      if (my) hd.appendChild(el('span', 'hmy', 'твой ход: ' + my));
      sec.appendChild(hd);
      var g = el('div', 'hgrid');
      L.forEach(function (c) { g.appendChild(tile(c)); });
      sec.appendChild(g);
      h.appendChild(sec);
    });
    var lg = el('div', 'hleg');
    lg.appendChild(el('span', 'hlt', 'Цвет — бренд, значок — вид работы:'));
    KINDS.forEach(function (k) {
      var i = el('span', 'hli'), v = svg('svg', { viewBox: '0 0 14 14', width: 14, height: 14, 'aria-hidden': 'true' });
      v.appendChild(shape(k[0], 7, 7, 3.6, '#c3c9ef')); i.appendChild(v); i.appendChild(document.createTextNode(k[1])); lg.appendChild(i);
    });
    h.appendChild(lg);
    h.scrollTop = keep;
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
    c.el = el('div', 'con donec' + conCls(dg));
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
    if (c.doneGoal) return [(b.x0 + b.x1) / 2, b.y1 + 8];
    return geo.port ? [(b.x0 + b.x1) / 2, b.y1 + 18] : c.lab;
  }
  function addLab(c, sub, d, late) {
    c.lab = labPos(c);
    var b = el('button', 'lab');
    b.type = 'button';
    b.appendChild(el('b', null, c.name));
    b.appendChild(el('small', late ? 'late' : null, sub));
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
    node.addEventListener('focus', function () { if (!S.dive && node.matches(':focus-visible')) setHot(c.id); });
  }
  function setHot(id) { S.hot = id; cons.forEach(function (c) { c.el.classList.toggle('hot', c.id === id); }); }

  // касание и клик: сразу влёт; внутри созвездия — выбор звезды
  function tap(ev, c, stepId) {
    if (S.dive) {
      if (S.dive === c.id && stepId && V.cards) selectStep(stepId);
      return;
    }
    diveTo(c.id, V.owner && c.main ? stepId : null);   // у параллельной звёзды на небе мелкие — сначала список
  }
  // клик по пустому небу внутри созвездия — на шаг назад
  $('sky').addEventListener('click', function (e) { if (D && S.dive && !S.pane && !e.target.closest('.star,.lab,#home')) up(); });

  // ---------- камера ----------
  // вписываем созвездие в свободное место: под верхними кнопками и над плашкой, какой бы высоты она ни была
  function camFor(c) {
    var b = bbox(c), s = geo.s, sh = $('sheet'), phone = window.innerWidth <= 700;
    var top = $('lvl').offsetTop + $('lvl').offsetHeight + 30, side = phone ? 34 : 70;
    var bot = (phone ? geo.vh * 0.5 : sh.hidden ? geo.vh * 0.6 : sh.offsetTop) - 30;
    var h = Math.max(bot - top, 80), w = geo.vw - side * 2;
    var k = Math.max(0.3, Math.min(w / (Math.max(b.x1 - b.x0, 1) * s), h / (Math.max(b.y1 - b.y0, 1) * s), c.goal ? 5 : 2.6));
    var tx = (geo.vw / 2 - geo.ox) / s - (b.x0 + b.x1) / 2 * k, ty = ((top + bot) / 2 - geo.oy) / s - (b.y0 + b.y1) / 2 * k;
    return { k: k, t: 'translate(' + tx.toFixed(1) + 'px,' + ty.toFixed(1) + 'px) scale(' + k.toFixed(3) + ')' };
  }
  function applyCam() {
    var c = S.dive && conById(S.dive), m = c && camFor(c);
    $('cam').style.transform = m ? m.t : 'none';
    cons.forEach(function (q) {
      var me = q === c;
      q.el.classList.toggle('dim', !!c && !me);
      q.el.classList.toggle('in', me);
      // звёзды внутри держат обычный размер, как бы близко ни подлетела камера
      if (me) q.el.style.setProperty('--inv', String((q.goal ? 1.15 : 1.5) / (geo.s * m.k))); else q.el.style.removeProperty('--inv');
    });
    app.classList.toggle('diving', !!S.dive);
    app.classList.toggle('athome', !S.dive);
    document.querySelectorAll('.star.sel').forEach(function (n) { n.classList.remove('sel'); });
    if (S.sel) { var n = document.querySelector('.star[data-step="' + S.sel + '"]'); if (n) n.classList.add('sel'); }
    leonSay();
  }
  function leonSay() {
    $('leonTxt').textContent = nb(leonLine());
    $('leon').classList.toggle('go', !S.dive && !!V.my.length);
  }

  // ---------- уровни навигации и «назад» ----------
  // один шаг «назад» за раз: двойной Esc или «×» не уводят из приложения
  function back(n) {
    if (navLock || n < 1) return;
    navLock = 1; setTimeout(function () { navLock = 0; }, 600);
    history.go(-n);
  }
  // i — глубина от неба, pi — глубина, на которой открыли экран: по ним «×» и переходы знают, сколько шагов назад
  function depth() { return (history.state && history.state.i) || 0; }
  function push(st) { st.i = depth() + 1; if (st.pane && !st.pi) st.pi = st.i; history.pushState(st, ''); }
  // из любого места: вернуться к небу и оттуда сделать fn
  function fromSky(fn) {
    var n = depth();
    if (!n) { fn(); return; }
    if (navLock) return;
    after = fn; back(n);
  }
  function diveTo(id, stepId) {
    setHot(null);
    closeHall();
    S.dive = id; S.sel = stepId || null;
    push({ lvl: 1, dive: id });
    if (S.sel) push({ lvl: 2, dive: id, sel: S.sel });
    S.lvl = S.sel ? 2 : 1;
    openSheet(true);
    applyCam();
  }
  function selectStep(id) {
    if (S.sel === id) return;
    var st = { lvl: 2, dive: S.dive, sel: id };
    if (S.lvl === 2) { st.i = depth(); history.replaceState(st, ''); }
    else push(st);
    S.sel = id; S.lvl = 2;
    renderSheet(); applyCam();
  }
  function up() { if (S.lvl > 0) back(1); }
  function exitDive() { if (S.lvl > 0) back(S.lvl); }
  window.addEventListener('popstate', function (e) {
    navLock = 0;
    if (!D) return;
    var st = e.state || { lvl: 0 }, lv = st.lvl || 0;
    if (lv > 0 && !conById(st.dive)) lv = 0;   // после перезагрузки или смены цели такого созвездия может не быть
    S.lvl = lv; S.dive = lv ? st.dive : null; S.sel = lv === 2 ? st.sel : null;
    if (!lv) closeSheet();
    else if (!$('sheet').classList.contains('open')) openSheet(false); else renderSheet();
    applyCam();
    if (st.pane) { S.pane = st.pane; S.bot = st.bot || null; S.lev = st.lev || null; showPane(); }
    else if (S.pane) hidePane();
    var f = after; after = null;
    if (f) f();
    else if (!lv && !st.pane) checkMedals();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape' || !D) return;
    if (!$('ask').hidden) { e.preventDefault(); askOut(false); }
    else if (!$('cer').hidden) { e.preventDefault(); cerOk(); }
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
  function renderSheet() {
    var c = conById(S.dive);
    if (!c) return;
    var body = $('shBody'), sh = $('sheet');
    body.textContent = '';
    $('shBack').hidden = true;
    sh.classList.toggle('gold', !!(c.goal || c.doneGoal));
    var tag = $('shTag');
    if (c.goal) {
      var G = c.goal, gl = litOf(G), gd = gl < c.steps.length ? dueEl(G.due) : null;
      var p = S.sel && c.steps.filter(function (x) { return x.id === S.sel; })[0];
      if (p) {
        var i = c.steps.indexOf(p), st = p.mine ? 'review' : p.state;
        setHead('Звезда ' + (i + 1) + ' из ' + c.steps.length + (c.par ? ' · ' + G.name : ''), p.title, p.mine ? 'отмечено' : stateName(st), st, colorOf(st));
        $('shBack').hidden = false;
        var g = el('div', 'grid3');
        [['Что сделать', p.act, '#7dd3c8'], ['Что мешает', holdText(p), '#ff9b7e'], ['Готово, когда', p.done, '#f5c451']].forEach(function (r) {
          if (r[0] === 'Что мешает' && !blocked(p)) return;
          if (!V.owner && !r[1]) return;
          var cell = el('div', 'cell');
          cell.appendChild(css(el('span', 'kick', r[0]), { color: r[2] }));
          cell.appendChild(el('span', 'txt', r[1] || '—'));
          g.appendChild(cell);
        });
        if (g.children.length) body.appendChild(g);
        var sbx = subsBox(p); if (sbx) body.appendChild(sbx);
        var foot = el('div', 'foot');
        foot.appendChild(el('span', 'who', 'Отвечает: ' + (p.who || '—') + (p.state === 'done' && p.doneAt ? ' · горит с ' + fmtDate(p.doneAt) : '')));
        var pd = p.state !== 'done' && dueEl(p.due); if (pd) foot.appendChild(pd);
        if (V.cards) foot.appendChild(doneBtn(p));
        body.appendChild(foot);
        if (V.cards && canFix(p)) body.appendChild(sayBox('fix', 'step:' + G.id + '/' + p.id, p.title));
      } else if (V.cards) {
        var rest = c.steps.filter(function (x) { return x.state !== 'done'; });
        setHead(gl + ' из ' + c.steps.length + ' · ' + (c.par ? G.name : 'Главная цель'), rest.length ? (V.live.indexOf(G) >= 0 ? 'Нужно доделать' : 'Шаги впереди') : 'Созвездие горит целиком', rest.length ? 'осталось ' + rest.length : 'готово', 'done', '#f5c451');
        if (gd) body.appendChild(gd);
        var rows = el('div', 'rows');
        rest.forEach(function (x, j) { rows.appendChild(stepRow(x, j)); });
        body.appendChild(rows);
        linkBox(body, G.links);
      } else {
        setHead(!c.par ? 'Главная цель' : V.live.indexOf(G) >= 0 ? 'Идёт параллельно' : 'Впереди', c.name, gl + ' из ' + c.steps.length, 'done', '#f5c451');
        if (gd) body.appendChild(gd);
        body.appendChild(el('p', 'txtp', G.text || ''));
        linkBox(body, G.links);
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
      var zg = V.next.filter(function (x) { return x.name === z.name; })[0], zd = zg && dueEl(zg.due);
      if (zd) body.appendChild(zd);
      linkBox(body, (z.links && z.links.length ? z.links : zg && zg.links));
      if (zg && V.owner && zg.steps.length) { var zs = el('div', 'zsteps'); infoSteps(zs, zg.steps); body.appendChild(zs); }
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
  // o.sub — строка под названием, o.noWho — без имени (группа и так его)
  function stepRow(x, j, onClick, o) {
    o = o || {};
    var st = x.mine ? 'review' : x.state;
    var r = el('button', 'row' + (st === 'now' ? ' now' : '') + (meIn(x.who) && V.owner && st !== 'review' && !blocked(x) ? ' mine-turn' : ''));
    r.type = 'button';
    css(r, { '--d': ms((S.fresh && !reduced() ? 650 : 0) + j * 50), '--sc': colorOf(st) });
    r.appendChild(el('span', 'rd'));
    r.appendChild(el('span', 'rn', String(V.gOf[x.id].steps.indexOf(x) + 1)));
    var t = el('span', 'rt'), dl = st !== 'done' && dueEl(x.due);
    t.appendChild(el('span', 'rtt', x.title));
    (o.sub || []).forEach(function (q) { if (q) t.appendChild(el('span', 'rsub' + (q[1] ? ' ' + q[1] : ''), q[0])); });
    if (dl) t.appendChild(dl);
    r.appendChild(t);
    var w = x.mine ? 'ждёт Леона' : o.noWho ? '' : (x.who || '');
    if (w) r.appendChild(el('span', 'rw', w));
    r.addEventListener('click', onClick || function () { selectStep(x.id); });
    return r;
  }
  // ---------- подзадачи шага: чек-лист; на своих шагах Руслан отмечает касанием (только на устройстве) ----------
  function canTick(p, x) { return WR() && (V.owner || !!p.tick) && isLive(p) && p.state !== 'done'; }
  function subsBox(p) {
    var L = p.subs || [];
    return L.length ? subsBoxW(p, L) : null;
  }
  // перерисовать этот чек-лист везде, где он сейчас на экране, без прыжка прокрутки
  function redrawSubs(p) {
    document.querySelectorAll('.subs[data-step="' + p.id + '"]').forEach(function (old) {
      var keep = old.contains(document.activeElement) ? [].indexOf.call(old.querySelectorAll('.subr'), document.activeElement) : -1;
      var nw = subsBox(p); old.parentNode.replaceChild(nw, old);
      if (keep >= 0) nw.querySelectorAll('.subr')[keep].focus({ preventScroll: true });
    });
  }
  function colorOf(s) { return { done: '#f5c451', now: '#ff7a59', review: '#f5c451', wait: '#5b6399' }[s] || '#5b6399'; }
  $('shClose').addEventListener('click', exitDive);
  $('shBack').addEventListener('click', up);

  // ---------- отметки уходят сразу (пульт v2): устройство → сервер → компьютер → пульт ----------
  // Каждая отметка — запись в «исходящих» этого устройства со своим номером (cid): повтор с тем же номером сервер не задваивает.
  // Состояния: new — отправляется; err — сеть не пустила, повторим сами; sent — на сервере, ждёт компьютер; ok — записано; no — отклонено.
  var OUT = [], OUT_ROLE = '', ALLS = {}, PASS = null, SEEN = '', flushBusy = 0, watchT = 0, lastTap = ['', 0];
  function WR() {   // сервер отметок — только Google; на своей машине (проверка) — только свой же адрес
    if (!D || !D.api || !D.w) return false;
    return /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(D.api) || (/^(127\.0\.0\.1|localhost)$/.test(location.hostname) && D.api === location.origin + '/exec');
  }
  function outSave() { store('nebo.out.' + D.role, OUT); }
  function outLoad() {
    OUT_ROLE = D.role; PASS = null;
    OUT = (load('nebo.out.' + D.role) || []).filter(function (o) { return o && o.cid && Date.now() - o.ts < 3 * 864e5; });
    try { localStorage.removeItem('nebo.pend.' + D.role); localStorage.removeItem('nebo.subs.' + D.role); } catch (e) {}
    setTimeout(flush, 0);
  }
  function newCid() { var a = new Uint8Array(12); crypto.getRandomValues(a); return [].map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); }
  function subOn(x) { return x.out && x.out.st !== 'no' ? x.out.on : !!x.done; }
  // исходящие → на шаги и подзадачи: что показывать, пока данные пульта не обновились
  function overlay() {
    Object.keys(ALLS).forEach(function (id) { var p = ALLS[id]; delete p.out; (p.subs || []).forEach(function (x) { delete x.out; if (WR()) delete x.mine; }); });
    if (!WR()) return;
    if (OUT_ROLE !== D.role) outLoad();
    var n = OUT.length;
    OUT = OUT.filter(function (o) {
      if (o.m) return Date.now() - o.ts < 3 * 864e5;      // сообщение Леону: к шагам не привязано, живёт три дня
      var p = ALLS[o.s], x = o.q ? p && (p.subs || []).filter(function (y) { return y.id === o.q; })[0] : null;
      if (!p || (o.q && !x)) return o.st === 'new' || o.st === 'err' || o.st === 'sent';
      var seen = o.q ? !!x.done === o.on : o.on ? (p.state === 'review' || p.state === 'done') : p.state !== 'review';
      if (o.st === 'ok' && (seen || Date.now() - (o.okAt || 0) > 15 * 60e3)) return false;
      (x || p).out = o;      // поздняя отметка перекрывает раннюю
      return true;
    });
    Object.keys(ALLS).forEach(function (id) {
      var p = ALLS[id], o = p.out;
      if (o && o.st !== 'no' && o.on && p.state !== 'review' && p.state !== 'done') p.mine = 1;
      (p.subs || []).forEach(function (x) { if (!x.done && subOn(x)) x.mine = 1; });
    });
    if (OUT.length !== n) outSave();
  }
  function outLabel(o) {
    if (o.st === 'new') return 'отправляется…';
    if (o.st === 'err') return 'не отправлено · повторить';
    if (o.st === 'no') return 'не записано: ' + (o.why || 'отметка не принята');
    if (o.st === 'ok') return 'дошло';
    var u = new Date(), m = ((u.getUTCHours() + 5) % 24) * 60 + u.getUTCMinutes();   // компьютер забирает отметки с 08:00 до 23:30 по Ташкенту
    if (m < 8 * 60 || m >= 23 * 60 + 30) return 'дойдёт утром, после\u00a008:00';
    var t = Date.parse(SEEN);
    return !isNaN(t) && Date.now() - t < 6 * 60e3 ? 'отправлено, записывается' : 'ждёт компьютер';
  }
  function outShow(o) { if (o.m) return sayRefresh(); overlay(); var p = ALLS[o.s]; if (!p) return; if (o.q) redrawSubs(p); else relayout(); }
  function outAdd(p, x, on) {
    var g = V.gOf[p.id].id, k = g + '/' + p.id + '/' + (x ? x.id : '');
    OUT = OUT.filter(function (o) { return !(o.k === k && (o.st === 'no' || o.st === 'ok')); });
    var o = { cid: newCid(), k: k, g: g, s: p.id, q: x ? x.id : '', on: on, t: String(x ? x.t : p.title).slice(0, 80), ts: Date.now(), st: 'new' };
    OUT.push(o); outSave(); outShow(o); flush();
  }
  function outDrop(o) { OUT = OUT.filter(function (y) { return y !== o; }); outSave(); outShow(o); }
  function outRetry(o) { o.st = 'new'; outSave(); outShow(o); flush(); }
  function tickW(p, x) {
    var o = x.out, k = p.id + '/' + x.id, t = Date.now();
    if (lastTap[0] === k && t - lastTap[1] < 600) return;      // двойное касание — одна отметка
    lastTap = [k, t];
    if (o && o.st === 'err') return outRetry(o);
    if (o && o.st === 'no') return outDrop(o);
    outAdd(p, x, !subOn(x));
  }
  function post(body, done) {
    var ctl = window.AbortController ? new AbortController() : null, tm = setTimeout(function () { if (ctl) ctl.abort(); }, 30000);
    fetch(D.api, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                   credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', redirect: 'follow', signal: ctl ? ctl.signal : undefined })
      .then(function (x) { return x.ok ? x.json() : null; })
      .then(function (r) { clearTimeout(tm); done(r && typeof r === 'object' ? r : null); })
      .catch(function () { clearTimeout(tm); done(null); });
  }
  // пропуск на запись: на 7 дней, по второму значению из пароля (оно лежит только в расшифрованных данных роли)
  function pass(cb) {
    var pk = 'nebo.pass.' + D.role;
    PASS = PASS || load(pk);
    if (PASS && PASS.token && PASS.exp - Date.now() > 60e3) return cb(PASS.token);
    post({ api: 'pult_login', w: D.w }, function (r) {
      if (r && r.ok && r.token) { PASS = { token: r.token, exp: r.exp }; store(pk, PASS); cb(PASS.token); }
      else cb(null, r ? (r.error === 'pause' ? 'сервер на паузе, повторите через 15 минут' : 'нет доступа на запись') : '');
    });
  }
  // отправка строго по очереди: пока первая не ушла, следующие ждут — порядок отметок не путается
  function flush() {
    if (flushBusy || !WR()) return;
    var o = OUT.filter(function (y) { return y.st === 'new' || y.st === 'err'; })[0];
    if (!o) return watch();
    flushBusy = 1;
    var fin = function (st, why) {
      o.st = st; o.why = why || ''; if (st === 'ok') o.okAt = Date.now();
      flushBusy = 0; outSave(); outShow(o);
      if (st === 'err') watch(); else flush();
    };
    pass(function (tok, why) {
      if (!tok) return fin(why ? 'no' : 'err', why);
      post(o.m ? { api: 'pult_say', token: tok, op: { cid: o.cid, k: o.m, ref: o.ref, h: o.h, t: o.t } }
               : { api: 'pult_mark', token: tok, op: { cid: o.cid, g: o.g, s: o.s, q: o.q, on: o.on, t: o.t } }, function (r) {
        if (!r) return fin('err');
        if (r.ok) return fin(r.st === 'ok' ? 'ok' : r.st === 'no' ? 'no' : 'sent');
        if (r.error === 'login' && !o.re) { o.re = 1; PASS = null; store('nebo.pass.' + D.role, null); flushBusy = 0; return flush(); }
        fin('no', { role: 'это не ваш шаг', full: 'очередь переполнена, повторите позже', login: 'нет доступа на запись' }[r.error] || (o.m ? 'сообщение не принято' : 'отметка не принята'));
      });
    });
  }
  // пока есть отметки в пути — спрашиваем сервер, что с ними; упавшие по сети повторяем сами
  function watch() {
    clearTimeout(watchT);
    if (!WR() || !OUT.some(function (o) { return o.st === 'sent' || o.st === 'err'; })) return;
    watchT = setTimeout(function () {
      if (OUT.some(function (o) { return o.st === 'err'; })) return flush();
      var sent = OUT.filter(function (o) { return o.st === 'sent'; });
      if (document.hidden || !sent.length) return watch();
      pass(function (tok) {
        if (!tok) return watch();
        post({ api: 'pult_state', token: tok, cids: sent.map(function (o) { return o.cid; }) }, function (r) {
          if (r && r.ok) {
            var okN = 0, was = outLabelKey();
            SEEN = r.seen || '';
            sent.forEach(function (o) {
              var it = r.items && r.items[o.cid];
              if (!it) { if (Date.now() - o.ts > 5 * 60e3) { o.st = 'new'; } return; }   // сервер отметку не знает — отправим ещё раз тем же номером
              if (it.st === 'ok') { o.st = 'ok'; o.okAt = Date.now(); okN++; }
              else if (it.st === 'no') { o.st = 'no'; o.why = it.why || ''; }
            });
            outSave();
            if (was !== outLabelKey()) { overlay(); var steps = {}; sent.forEach(function (o) { if (!o.m) steps[o.s] = o.q ? (steps[o.s] || 1) : 2; }); if (sent.some(function (o) { return o.m; })) sayRefresh(); if (Object.keys(steps).some(function (k) { return steps[k] === 2; })) relayout(); else Object.keys(steps).forEach(function (k) { if (ALLS[k]) redrawSubs(ALLS[k]); }); }
            if (sent.some(function (o) { return !o.m && o.st === 'ok'; })) poll();
          } else if (r && r.error === 'login') { PASS = null; store('nebo.pass.' + D.role, null); }
          if (OUT.some(function (o) { return o.st === 'new'; })) flush(); else watch();
        });
      });
    }, 15000);
  }
  function outLabelKey() { return OUT.map(function (o) { return o.cid + outLabel(o); }).join('|'); }
  window.addEventListener('online', function () { if (D) flush(); });
  document.addEventListener('visibilitychange', function () { if (!document.hidden && D) flush(); });
  document.addEventListener('visibilitychange', function () { document.documentElement.classList.toggle('zz', document.hidden); });   // скрытая вкладка — искры стоят
  // ---------- «Ответить» и «Исправить»: слова для Леона вместе с тем, на что нажали ----------
  // Это сообщение, а не действие: сервер кладёт его в очередь, компьютер дописывает в записку Леону. Само ничего не запускается.
  var SAYS = [], DRAFT = {};
  function sayLabel(o) {
    if (o.st === 'ok') return 'дошло до Леона';
    if (o.st === 'no') return 'не принято: ' + (o.why || 'сервер отказал');
    return outLabel(o);
  }
  function sayRefresh() {
    if (SAYS.length > 40) SAYS = SAYS.filter(function (x) { return x.node.isConnected; });
    SAYS.forEach(function (x) { x.draw(); });
  }
  function sayAdd(k, ref, h, t) {
    OUT.push({ cid: newCid(), m: k, ref: ref, h: String(h || '').slice(0, 120), t: t, ts: Date.now(), st: 'new' });
    outSave(); sayRefresh(); flush();
  }
  function sayBox(k, ref, h) {
    var box = el('div', 'say'), list = el('div', 'sayl'), form = el('div', 'sayf'), d = DRAFT[ref] || (DRAFT[ref] = { on: false, t: '' });
    var stop = function (e) { e.stopPropagation(); };
    var btn = function (to, cls, txt, fn) { var b = el('button', cls, txt); b.type = 'button'; b.addEventListener('click', function (e) { e.stopPropagation(); fn(); }); to.appendChild(b); return b; };
    var mine = function () { return OUT.filter(function (o) { return o.m && o.ref === ref; }); };
    var draw = function () {
      list.textContent = '';
      mine().forEach(function (o) {
        var r = el('div', 'sayi');
        r.appendChild(el('span', 'sayt', o.t));
        r.appendChild(el('span', 'subn' + (o.st === 'err' || o.st === 'no' ? ' bad' : o.st === 'ok' ? ' by' : ''), (o.st === 'err' ? 'не отправлено' : sayLabel(o)) + ' · ' + fmtTime(new Date(o.ts).toISOString(), 1)));
        if (o.st === 'err') btn(r, 'btn coral small', 'Повторить', function () { outRetry(o); });
        if (o.st === 'no') btn(r, 'btn ghost small', 'Понятно', function () { outDrop(o); });
        list.appendChild(r);
      });
      list.hidden = !list.children.length;
    };
    var drawForm = function () {
      form.textContent = '';
      if (!d.on) {
        btn(form, 'btn ghost small', k === 'ask' ? (mine().length ? 'Ответить ещё' : 'Ответить') : 'Исправить', function () { d.on = true; drawForm(); });
        return;
      }
      var id = 'say-' + ref.replace(/[^\w-]/g, '-');
      var lb = el('label', 'sayh', k === 'ask' ? 'Ответ Леону' : 'Что не так и как должно быть'); lb.setAttribute('for', id);
      var ta = el('textarea', 'sayta'); ta.id = id; ta.rows = 3; ta.maxLength = 600; ta.value = d.t;
      ta.placeholder = k === 'ask' ? 'Напишите ответ' : 'Например: текст на кнопке другой';
      var bar = el('div', 'sayb'), cnt = el('span', 'sayc', '');
      var send = btn(bar, 'btn coral small', 'Отправить Леону', function () {
        var t = ta.value.replace(/\s+/g, ' ').trim(); if (!t) return;
        d.on = false; d.t = ''; sayAdd(k, ref, h, t); drawForm();
      });
      btn(bar, 'btn ghost small', 'Отмена', function () { d.on = false; drawForm(); });
      bar.appendChild(cnt);
      var sync = function () { d.t = ta.value; send.disabled = !ta.value.trim(); cnt.textContent = ta.value.length > 500 ? ta.value.length + ' из 600' : ''; };
      ta.addEventListener('input', sync); ta.addEventListener('click', stop); ta.addEventListener('keydown', stop);
      form.appendChild(lb); form.appendChild(ta);
      form.appendChild(el('p', 'sayn', 'Леон получит сообщение вместе с этим пунктом. Само ничего не запускается.'));
      form.appendChild(bar); sync();
      setTimeout(function () { if (ta.isConnected) ta.focus({ preventScroll: true }); }, 0);
    };
    box.appendChild(list); box.appendChild(form);
    SAYS.push({ node: box, draw: draw }); draw(); drawForm();
    return box;
  }
  function canFix(p) { return WR() && (V.owner || !!p.tick); }

  function subsBoxW(p, L) {
    var n = L.filter(subOn).length;
    var box = el('div', 'subs'); box.setAttribute('data-step', p.id);
    var h = el('div', 'subh');
    h.appendChild(el('b', null, 'Подзадачи · ' + n + ' из ' + L.length));
    box.appendChild(h);
    var ul = el('ul');
    L.forEach(function (x) {
      var o = x.out, on = subOn(x), tick = canTick(p, x), li = el('li');
      var r = el(tick ? 'button' : 'div', 'subr' + (on ? (o && o.st !== 'ok' ? ' mine' : ' done') : ''));
      if (tick) { r.type = 'button'; r.setAttribute('aria-pressed', on ? 'true' : 'false'); }
      r.appendChild(el('span', 'subc'));
      var t = el('span', 'subt'); t.appendChild(el('span', null, x.t));
      var lab = o ? outLabel(o) : x.done && x.by ? x.by + ' · ' + fmtTime(x.at, 1) : '';
      if (lab) t.appendChild(el('span', 'subn' + (o ? (o.st === 'err' || o.st === 'no' ? ' bad' : '') : ' by'), lab));
      r.appendChild(t);
      if (x.who) r.appendChild(el('span', 'rw', x.who));
      if (tick) r.addEventListener('click', function (e) { e.stopPropagation(); tickW(p, x); });
      li.appendChild(r); ul.appendChild(li);
    });
    box.appendChild(ul);
    return box;
  }
  function doneBtnW(p, wrap) {
    var o = p.out, btn = function (cls, txt, fn) { var b = el('button', cls, txt); b.type = 'button'; b.addEventListener('click', function (e) { e.stopPropagation(); fn(); }); wrap.appendChild(b); };
    if (o && o.st === 'no') {
      wrap.appendChild(el('span', 'note', 'Отметка не записана: ' + (o.why || 'сервер её не принял') + '.'));
      btn('btn ghost small', 'Понятно', function () { outDrop(o); });
    } else if (o) {
      wrap.appendChild(el('span', 'note', (o.on ? 'Отмечено готовым' : 'Отметка снимается') + ' · ' + (o.st === 'err' ? 'не отправлено' : outLabel(o)) + (o.on && o.st !== 'err' ? '. Шаг закроет Леон после проверки.' : '')));
      if (o.st === 'err') btn('btn coral small', 'Повторить', function () { outRetry(o); });
      else if (o.on) btn('btn ghost small', 'Отменить отметку', function () { outAdd(p, null, false); });
    } else if (p.state === 'review') {
      wrap.appendChild(el('span', 'note', (p.mark ? p.mark.by + ' · ' + fmtTime(p.mark.at, 1) + ' · ' : '') + 'Леон проверяет'));
      if (p.mark && (V.owner || !!p.tick) && isLive(p)) btn('btn ghost small', 'Отменить отметку', function () { outAdd(p, null, false); });
    } else if (canMark(p)) {
      btn('btn coral', 'Готово — на проверку Леону', function () { outAdd(p, null, true); });
    }
    return wrap;
  }

  // ---------- «Готово»: отметка уходит на сервер (режим записи); без него пульт только показывает ----------
  function canMark(p) { return WR() && isLive(p) && isMe(p) && p.state !== 'done' && p.state !== 'review' && !blocked(p); }
  function doneBtn(p) {
    var wrap = el('div', 'markbox');
    return WR() ? doneBtnW(p, wrap) : wrap;
  }
  // пересчитать и перерисовать всё, не трогая уровень навигации
  function relayout(mode) {
    prep(D);
    build(mode || 'live');
    hud();
    renderHall();
    if (S.dive && !conById(S.dive)) { S.dive = null; S.sel = null; closeSheet(); }
    if (S.dive) renderSheet();
    applyCam();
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
    if (g) return 'Закрыть цель «' + g.name + '»' + (g.doneWhen ? ': ' + lowFirst(g.doneWhen) : '') + '.';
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
    if (pm) $('medals').scrollTop = pm.offsetTop - $('medals').clientHeight / 2 + 60;
  }
  function closeHall() { clearTimeout(hallTimer); var h = $('hall'); h.classList.remove('open'); h.setAttribute('aria-hidden', 'true'); S.hall = false; }
  $('hall').addEventListener('pointerdown', function () { clearTimeout(hallTimer); });
  $('hall').addEventListener('wheel', function () { clearTimeout(hallTimer); }, { passive: true });
  $('hallClose').addEventListener('click', closeHall);
  $('hallBtn').addEventListener('click', function () { if (S.hall) closeHall(); else { renderHall(); openHall(false); } });

  // ---------- экраны: квесты, уровни, боты ----------
  // созвездие под экраном остаётся открытым: закрыл экран — вернулся в него
  function paneSt(o) { o.lvl = S.lvl; o.dive = S.dive; o.sel = S.sel; return o; }
  function openPane(name) {
    if (S.pane || navLock) return;
    closeHall();
    push(paneSt({ pane: name }));
    S.pane = name; S.bot = null; S.lev = null;
    showPane();
  }
  function openSub(o) {   // экран внутри экрана: бот или уровень
    push(paneSt(Object.assign({ pane: S.pane, pi: history.state && history.state.pi }, o)));
    S.bot = o.bot || null; S.lev = o.lev || null; showPane();
  }
  function openBot(id) { openSub({ bot: id }); }
  function showPane() {
    var p = $('pane'), was = !p.hidden && p.hasAttribute('data-auto') ? $('pnBody').scrollTop : -1;
    renderPane();
    if (p.hidden) { p.hidden = false; void p.offsetWidth; }
    p.classList.add('open');
    app.classList.add('paned');
    $('pnBody').scrollTop = was >= 0 && p.hasAttribute('data-auto') ? was : 0;
  }
  function hidePane() {
    var p = $('pane');
    S.pane = null; S.bot = null; S.lev = null;
    p.classList.remove('open');
    app.classList.remove('paned');
    setTimeout(function () { if (!p.classList.contains('open')) p.hidden = true; }, reduced() ? 200 : 380);
  }
  function renderPane() {
    var b = $('pnBody');
    b.textContent = '';
    $('pnBack').hidden = !(S.bot || S.lev);
    $('pane').dataset.kind = S.pane;
    $('pane').removeAttribute('data-auto');
    if (S.pane === 'quests') renderQuests(b);
    else if (S.pane === 'levels') { var lv = S.lev && V.levels.filter(function (l) { return l.n === S.lev; })[0]; if (lv) renderLevel(b, lv); else renderLevels(b); }
    else if (S.pane === 'path') renderPath(b);
    else if (S.pane === 'bots') { if (autoL() && (!S.bot || S.bot.indexOf('a:') === 0)) renderAuto(b); else if (S.bot) renderBot(b, S.bot); else renderBots(b); }
  }
  function pnHead(kick, title, color) {
    var k = $('pnKick'); k.textContent = nb(kick); k.style.color = color || '';
    $('pnTitle').textContent = nb(title);
  }
  $('pnClose').addEventListener('click', function () { var st = history.state || {}; back(st.pi ? st.i - st.pi + 1 : 1); });
  $('pnBack').addEventListener('click', function () { back(1); });

  // к шагу: живая цель — её созвездие с этим шагом, закрытая — её созвездие, остальные — очередь в «Квестах»
  function goStep(id) {
    var g = V.gOf[id]; if (!g) return;
    if (conById(g.id)) fromSky(function () { diveTo(g.id, V.owner ? id : null); });
    else goGoal(g);
  }
  function goalCon(g) { return conById(g.id) || conById('d:' + g.id) || cons.filter(function (c) { return c.name === g.name; })[0] || null; }
  function goGoal(g) {
    if (goalCon(g)) fromSky(function () { var c = goalCon(g); if (c) diveTo(c.id, null); });
    else if (V.next.indexOf(g) >= 0 && g.steps.length && V.owner) {
      S.soon[g.id] = true;
      fromSky(function () { openPane('quests'); var n = document.querySelector('.soonc[data-goal="' + g.id + '"]'); if (n) n.scrollIntoView({ block: 'start' }); });
    }
  }
  function goalBar(g, name) {
    var n = litOf(g), t = g.steps.length, top = el('div', 'qtop');
    if (name) top.appendChild(el('b', 'qname', g.name));
    var bar = el('div', 'bar' + (g.status === 'done' ? ' gold' : '')); css(bar, { '--p': (t ? n / t * 100 : g.status === 'done' ? 100 : 0) + '%' }); bar.appendChild(el('i'));
    top.appendChild(bar);
    top.appendChild(el('span', 'mute', (t ? n + ' из ' + stars(t).replace(/звезды$/, 'звёзд').replace(/звезда$/, 'звезды') + ' горят' : g.status === 'done' ? 'Закрыта' : 'Шаги ещё не расписаны') + (g.medal ? ' · награда: «' + g.medal.name + '»' : '')));
    var d = g.status !== 'done' && dueEl(g.due); if (d) top.appendChild(d);
    return top;
  }
  // квест — ход Руслана: что сделать, срок, что открывает, к какой награде ведёт
  function questCard(p) {
    var G = V.gOf[p.id], c = el('div', 'quest');
    c.appendChild(el('span', 'qof', G.name));
    c.appendChild(el('b', 'qt', p.title));
    if (p.act) c.appendChild(el('p', 'qact', p.act));
    var dl = el('dl', 'qmeta'), kv = function (k, v) { dl.appendChild(el('dt', null, k)); var dd = el('dd'); if (typeof v === 'string') dd.textContent = nb(v); else dd.appendChild(v); dl.appendChild(dd); };
    var d = dueEl(p.due || G.due); if (d) kv('Срок', d);
    var nx = G.steps.slice(G.steps.indexOf(p) + 1).filter(function (x) { return x.state !== 'done'; }).slice(0, 2).map(function (x) { return '«' + x.title + '»'; });
    kv('Открывает', p.opens || (nx.length ? 'шаги ' + nx.join(' и ') : 'закрывает цель «' + G.name + '»'));
    if (G.medal) kv('Награда', 'шаг к медали «' + G.medal.name + '»');
    c.appendChild(dl);
    var bx = el('div', 'qbtns'), sb = p.subs || [];
    var o = el('button', 'btn ghost small', sb.length ? 'Открыть задачи · ' + sb.filter(function (x) { return x.done || x.mine; }).length + ' из ' + sb.length : 'Открыть шаг'); o.type = 'button';
    o.addEventListener('click', function () { goStep(p.id); });
    bx.appendChild(o);
    if (canMark(p)) {
      var btn = el('button', 'btn coral small', 'Готово'); btn.type = 'button';
      btn.setAttribute('aria-label', 'Готово: ' + p.title);
      btn.addEventListener('click', function () { outAdd(p, null, true); });
      bx.appendChild(btn);
    }
    c.appendChild(bx);
    return c;
  }
  // «пока ждём»: шаг стоит — что в той же цели можно делать параллельно
  function waitBox(b) {
    if (!V.hold.length) return;
    // подсказка, а не список: до 5 свободных шагов с ближайшим сроком; чего ждём — по нажатию
    var gs = [];
    V.hold.forEach(function (p) { var G = V.gOf[p.id]; if (gs.indexOf(G) < 0) gs.push(G); });
    var free = [];
    gs.forEach(function (G) { G.steps.forEach(function (x) { if (x.state !== 'done' && x.state !== 'review' && !x.mine && !blocked(x)) free.push(x); }); });
    var key = function (x) { return x.due || V.gOf[x.id].due || '9999'; };
    free.sort(function (x, y) { return key(x) < key(y) ? -1 : key(x) > key(y) ? 1 : 0; });
    var s = el('section', 'qgrp wait');
    s.appendChild(el('h3', null, 'Пока ждём'));
    s.appendChild(el('p', 'mute', free.length ? 'Часть шагов стоит не из-за тебя. Вот что можно делать уже сейчас:' : 'Часть шагов стоит не из-за тебя. Свободных шагов сейчас нет — ждём.'));
    var rows = el('div', 'waitfree');
    free.forEach(function (x, j) { var r = stepRow(x, j, function () { goStep(x.id); }); if (j >= 5) r.hidden = true; rows.appendChild(r); });
    if (free.length) s.appendChild(rows);
    var more = function (txt, open) {
      var m = el('button', 'wmore', txt);
      m.type = 'button';
      m.addEventListener('click', function () { open(); m.remove(); });
      s.appendChild(m);
    };
    if (free.length > 5) more('Ещё ' + (free.length - 5), function () { [].forEach.call(rows.children, function (r) { r.hidden = false; }); });
    var box = el('div', 'waitlist');
    box.hidden = true;
    gs.forEach(function (G) {
      var hs = V.hold.filter(function (p) { return V.gOf[p.id] === G; });
      hs.sort(function (x, y) { return (y.hold ? 1 : 0) - (x.hold ? 1 : 0); });
      var c = el('div', 'waitc');
      c.appendChild(el('b', null, G.name));
      hs.forEach(function (p) {
        var r = el('button', 'wrow');
        r.type = 'button';
        r.appendChild(el('span', 'wt', p.title));
        r.appendChild(el('span', 'wh', holdText(p)));
        r.addEventListener('click', function () { goStep(p.id); });
        c.appendChild(r);
      });
      box.appendChild(c);
    });
    more('Чего ждём · ' + V.hold.length, function () { box.hidden = false; });
    s.appendChild(box);
    b.appendChild(s);
  }
  // «Вопросы и дела» (21.12): открытые вопросы и дела Руслана одним списком; пункт ведёт на готовый шаг, если он есть
  function asksBox(b) {
    var L = V.owner ? (D.asks || []).filter(function (a) { return !a.done; }) : [];
    if (!L.length) return;
    var s = el('section', 'qgrp asks');
    s.appendChild(el('h3', null, 'Вопросы и дела · ' + L.length));
    s.appendChild(el('p', 'mute', 'Всё, что ждёт твоего ответа или действия. Ответ уходит Леону прямо отсюда, пункт закроет он.'));
    [['q', 'Вопросы'], ['todo', 'Дела']].forEach(function (k) {
      var part = L.filter(function (a) { return a.kind === k[0]; });
      if (!part.length) return;
      var c = el('div', 'askc');
      c.appendChild(el('b', null, k[1] + ' · ' + part.length));
      var ol = el('ol', 'askl');
      part.forEach(function (a) {
        var li = el('li', 'ask');
        li.appendChild(el('span', 'askt', a.t));
        if (a.note) li.appendChild(el('span', 'askn', a.note));
        var to = (a.steps || []).filter(function (id) { return V.gOf[id]; });
        if (to.length) {
          var go = el('span', 'askgo');
          to.forEach(function (id) {
            var g = el('button', 'askb', V.gOf[id].name + ' →'); g.type = 'button';
            g.setAttribute('aria-label', 'Открыть шаг в созвездии «' + V.gOf[id].name + '»');
            g.addEventListener('click', function () { goStep(id); });
            go.appendChild(g);
          });
          li.appendChild(go);
        }
        if (WR()) li.appendChild(sayBox('ask', 'ask:' + a.id, a.t));
        ol.appendChild(li);
      });
      c.appendChild(ol);
      s.appendChild(c);
    });
    b.appendChild(s);
  }
  function renderQuests(b) {
    var g = V.goal, many = V.live.length > 1;
    pnHead('Квесты', V.my.length ? 'Твои ходы: ' + V.my.length : 'Твоих ходов сейчас нет', '#ff9b7e');
    b.appendChild(el('span', 'upd' + (NET ? '' : ' off'), freshness()));
    b.appendChild(el('p', 'mute qlead', V.my.length ? 'Квест — это твой ход: команда ждёт его, чтобы идти дальше. Сделал — жми «Готово». Леон подтвердит, звезда загорится, медаль и уровень станут ближе.' : 'Сейчас ход команды. Появится твой — он будет здесь.'));
    V.my.forEach(function (p) { b.appendChild(questCard(p)); });
    asksBox(b);
    waitBox(b);
    var grp = function (title, cls, list, sub) {
      if (!list.length) return;
      var s = el('section', 'qgrp ' + cls);
      s.appendChild(el('h3', null, title + ' · ' + list.length));
      if (sub) s.appendChild(el('p', 'mute', sub));
      list.forEach(function (x, j) {
        var row = el('div', 'qrow');
        row.appendChild(stepRow(x, j, function () { goStep(x.id); }, { sub: [many ? [V.gOf[x.id].name, 'of'] : null] }));
        s.appendChild(row);
      });
      b.appendChild(s);
    };
    grp('Ждёт подтверждения', 'rev', V.rev, 'Леон проверяет и зажигает звезду сам.');
    grp('Ход команды', 'team', V.team, null);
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
  }

  // цель из очереди: тап раскрывает шаги, отмечать их пока нельзя
  function soonCard(n, i, g) {
    var st = n.steps || [], has = st.length > 0;
    var lit = st.filter(function (p) { return p.state === 'done'; }).length;
    var c = el('div', 'soonc' + (has ? ' has' : '')); c.dataset.goal = n.id;
    var head = el(has ? 'button' : 'div', 'soonh');
    var t = el('span', 'soont');
    t.appendChild(el('b', null, n.name));
    t.appendChild(el('span', 'mute', (i || !g ? 'Место в очереди: ' + (i + 1) : 'Следующая после цели «' + g.name + '»') + (has ? ' · горят ' + lit + ' из ' + st.length : '')));
    if (n.medal) t.appendChild(el('span', 'mute', 'Медаль «' + n.medal.name + '»'));
    var nd = dueEl(n.due); if (nd) t.appendChild(nd);
    head.appendChild(t);
    c.appendChild(head);
    if (!has) return c;
    head.type = 'button';
    head.appendChild(el('span', 'chev'));
    var box = el('div', 'soonl');
    if (n.text) box.appendChild(el('p', 'txtp', n.text));
    infoSteps(box, st);
    c.appendChild(box);
    var set = function (on) { box.hidden = !on; c.classList.toggle('open', on); head.setAttribute('aria-expanded', String(on)); };
    set(!!S.soon[n.id]);
    head.addEventListener('click', function () { S.soon[n.id] = !S.soon[n.id]; set(S.soon[n.id]); });
    return c;
  }
  // шаги цели из очереди: смотреть можно, отмечать нельзя
  function infoSteps(box, st) {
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
  }
  function kvl(k, v, cls) { var p = el('span', 'kv' + (cls ? ' ' + cls : '')); p.appendChild(el('span', 'k', k)); p.appendChild(el('span', null, v)); return p; }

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
      top.appendChild(el('span', 'mute', 'До уровня «' + nx.name + '» — закрыть ещё ' + need + ' ' + plural(need, 'цель', 'цели', 'целей') + (V.goal ? '. Ближайшая: «' + V.goal.name + '», ' + V.lit + ' из ' + V.total + '.' : '.')));
    } else top.appendChild(el('span', 'mute', 'Самый высокий уровень открыт.'));
    b.appendChild(top);
    var ol = el('ol', 'ladder');
    V.levels.forEach(function (l, i) {
      var st = lvState(l), li = el('li'), q = el('button', 'lv ' + st);
      q.type = 'button';
      css(q, { '--d': ms(i * 70) });
      if (st === 'cur') q.setAttribute('aria-current', 'step');
      q.appendChild(el('span', 'lvb', String(l.n)));
      var t = el('span', 'lvt'), h = el('span', 'lvh'), pr = lvProg(l);
      h.appendChild(el('b', null, l.name));
      h.appendChild(el('span', 'tag ' + (st === 'lock' || st === 'next' ? '' : 'done'), st === 'cur' ? 'ты здесь' : st === 'past' ? 'взят' : plural(l.at, 'нужна ', 'нужно ', 'нужно ') + l.at + ' ' + plural(l.at, 'цель', 'цели', 'целей')));
      t.appendChild(h);
      if (st === 'next' && pr) t.appendChild(el('span', 'mute', 'Следующий. ' + pr.text));
      if (l.opens) t.appendChild(kvl('Открывает', l.opens));
      q.appendChild(t);
      q.appendChild(el('span', 'chev side'));
      q.addEventListener('click', function () { openSub({ lev: l.n }); });
      li.appendChild(q); ol.appendChild(li);
    });
    b.appendChild(ol);
  }
  function lvState(l) { var cur = curLevel(), nx = nextLevel(); return l.n === cur.n ? 'cur' : l.at <= V.closed ? 'past' : nx && nx.n === l.n ? 'next' : 'lock'; }
  function lvGoals(l) { return (l.goals || []).map(function (id) { return V.goals.filter(function (g) { return g.id === id; })[0]; }).filter(Boolean); }
  function lvKeys(l) { return (l.keys || []).map(function (id) { return V.all[id]; }).filter(Boolean); }
  // прогресс уровня: ключевые задачи, нет их — шаги его целей, нет и целей — закрытые цели проекта
  function lvProg(l) {
    var a = lvKeys(l);
    if (!a.length) lvGoals(l).forEach(function (g) { a = a.concat(g.steps); });
    var n = a.filter(function (p) { return p.state === 'done'; }).length, t = a.length;
    if (!t) { if (!l.at) return null; n = Math.min(V.closed, l.at); t = l.at; return { n: n, t: t, text: 'Закрыто целей: ' + n + ' из ' + t }; }
    return { n: n, t: t, text: 'Закрыто ' + n + ' из ' + t };
  }
  // какую цель закрыть, прежде чем браться за дальний уровень
  function lvBefore(l) {
    var g = null;
    V.levels.forEach(function (q) { if (q.at < l.at && !g) g = lvGoals(q).filter(function (x) { return x.status !== 'done'; })[0] || null; });
    return g || (V.goal && lvGoals(l).indexOf(V.goal) < 0 ? V.goal : null);
  }
  function renderLevel(b, l) {
    var st = lvState(l), got = l.at <= V.closed, pr = lvProg(l), keys = lvKeys(l), gs = lvGoals(l);
    pnHead('Уровень ' + l.n, l.name, '#f5c451');
    var top = el('div', 'lvtop ' + st), side = el('div', 'lvt');
    top.appendChild(el('span', 'lvb big', String(l.n)));
    var before = st === 'lock' ? lvBefore(l) : null;
    side.appendChild(el('span', 'tag ' + (got ? 'done' : st === 'next' ? 'now' : ''), got ? (st === 'cur' ? 'Взят · ты здесь' : 'Взят') : st === 'next' ? 'Следующий' : 'Под замком'));
    if (st === 'lock') side.appendChild(el('p', 'txtp', before ? 'Сначала закрой цель «' + before.name + '».' : 'Сначала возьми уровень «' + (nextLevel() || l).name + '».'));
    if (pr && !got) {
      var bar = el('div', 'bar gold'); css(bar, { '--p': (pr.n / pr.t * 100) + '%' }); bar.appendChild(el('i'));
      side.appendChild(bar);
    }
    if (pr && (l.at || pr.t)) side.appendChild(el('span', 'mute', pr.text + '.'));
    top.appendChild(side);
    b.appendChild(top);
    var todo = keys.filter(function (p) { return p.state !== 'done' && p.state !== 'review' && !p.mine; });
    var first = todo[0] || keys.filter(function (p) { return p.state !== 'done'; })[0];
    if (first) {
      var go = el('button', 'btn gold', 'К следующей задаче'); go.type = 'button';
      go.addEventListener('click', function () { goStep(first.id); });
      b.appendChild(go);
    }
    var sec = function (title) { var s = el('section', 'qgrp'); s.appendChild(el('h3', null, title)); b.appendChild(s); return s; };
    if (keys.length) {
      var ks = sec('Ключевые задачи · ' + keys.filter(function (p) { return p.state === 'done'; }).length + ' из ' + keys.length), own = {};
      keys.forEach(function (p) { own[V.gOf[p.id].id] = 1; });
      keys.forEach(function (p, j) {
        var r = stepRow(p, j, function () { goStep(p.id); }, { sub: [p.state !== 'done' && blocked(p) ? ['Мешает: ' + lowFirst(p.block), 'bad'] : null, Object.keys(own).length > 1 ? [V.gOf[p.id].name, 'of'] : null] });
        r.classList.add(p.state === 'done' ? 'lit' : 'todo');
        var q = el('div', 'qrow'); q.appendChild(r); ks.appendChild(q);
      });
    }
    if (gs.length) {
      var s2 = sec(gs.length > 1 ? 'Цели уровня' : 'Цель уровня');
      gs.forEach(function (g) {
        var can = !!goalCon(g) || (V.owner && g.steps.length && V.next.indexOf(g) >= 0), q = el(can ? 'button' : 'div', 'qgoal');
        if (can) { q.type = 'button'; q.addEventListener('click', function () { goGoal(g); }); }
        q.appendChild(goalBar(g, true)); s2.appendChild(q);
      });
    }
    var un = l.unlocks && l.unlocks.length ? l.unlocks : l.opens ? [l.opens] : [];
    if (un.length) {
      var s3 = sec(got ? 'Что открылось' : 'Что откроется'), ul = el('ul', 'unl');
      un.forEach(function (t) { ul.appendChild(el('li', null, t)); }); s3.appendChild(ul);
    }
    if (l.gives) sec(got ? 'Что дал' : 'Что даст').appendChild(el('p', 'txtp', l.gives));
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
  // рисунок из bots_art.js; нет его — прежняя фигура из звёзд
  function artOf(b, big) {
    try { if (window.BotArt && window.BotArt.svg) { var a = window.BotArt.svg(b, { big: !!big }); if (a) return a; } } catch (e) {}
    return botSvg(b, big);
  }
  function botOn(b) { return b.state === 'on' || (b.state === 'build' && b.progress >= 100); }
  // когда отработал: облачным время не выдумываем; частым — только день
  function botRan(b) {
    if (b.group === 'team' || !botOn(b)) return '';
    if (b.cloud) return 'в облаке, по расписанию';
    var t = Date.parse(b.checked || ''); if (isNaN(t)) return '';
    if (!b.often) return 'отработал ' + fmtTime(b.checked, true);
    var x = new Date(t);
    return 'работал ' + (x.toDateString() === new Date().toDateString() ? 'сегодня' : two(x.getDate()) + '.' + two(x.getMonth() + 1));
  }
  // плашка «модель и лимит»: [короткий текст, класс, пояснение]
  // где крутится: в облаке (без компьютера Руслана), на его компьютере (launchd) или во вкладке Claude (пока открыта сессия)
  function botHost(b) {
    if (b.state === 'off') return null;
    if (b.group === 'team') return ['вкладка Claude: пока сессия открыта', 'tab', 'Работает во вкладке Claude на твоём компьютере: пока вкладка открыта.'];
    if (b.cloud) return ['в облаке: без твоего компьютера', 'cloud', 'Работает в облаке, твой компьютер и сессия не нужны.'];
    return ['на компьютере: пока он включён', 'local', 'Запускается на твоём компьютере по расписанию. Сессия Claude не нужна, но компьютер должен быть включён.'];
  }
  function botModel(b) {
    if (b.group === 'team' || typeof b.limit !== 'boolean') return null;
    if (b.limit) return [b.model + ' — тратит лимит', 'lim', b.modelWhen ? 'Модель включается ' + b.modelWhen + '.' : ''];
    if (b.paid) return [b.model + ' — платный ключ API, лимит подписки не тратит', 'paid', b.modelWhen || ''];
    return [(b.model || 'без модели') + ' — лимит не тратит', 'free', b.modelWhen || ''];
  }
  function botTag(b) {
    if (b.group !== 'team' && botOn(b) && b.fail) return ['ошибка: ' + b.fail, 'now'];
    if (b.group !== 'team' && botOn(b) && b.net) return ['не было интернета, повторит сам', 'net'];
    if (botOn(b)) return [b.group === 'team' ? 'в деле' : 'работает', 'on'];
    if (b.state === 'build') return ['собирается · ' + (b.progress || 0) + '%', 'done'];
    return ['впереди', ''];
  }
  function renderBots(b, rest) {
    var cov = {}; (rest || []).forEach(function (a) { cov[a.id] = 1; });
    var B = (D.bots || []).filter(function (x) { return x.group !== 'team' && !cov[x.id]; }), T = (D.bots || []).filter(function (x) { return x.group === 'team'; });
    var on = B.filter(botOn), bad = on.filter(function (x) { return x.fail; }).length;
    var BN = { mertech: 'Mertech', sbg: 'SBG', all: 'Общее' };
    if (!rest) {
      pnHead('Работает само', 'Работает ' + on.length + ' из ' + B.length + (bad ? ' · с ошибкой ' + bad : ''), bad ? '#ff7a59' : '#7dd3c8');
      b.appendChild(el('p', 'mute lead', 'Боты и автоматизации, которые работают без тебя. На каждой карточке видно, тратит ли она лимит. Нажми — увидишь, что делает и где живёт.'));
    }
    var i = 0, grid = function (title, list) {
      if (!list.length) return;
      var s = el('section', 'qgrp'), box = el('div', 'bots');
      s.appendChild(el('h3', null, title + ' · ' + list.length));
      list.forEach(function (x) {
        var c = el('button', 'botc ' + x.state + (x.fail && botOn(x) && x.group !== 'team' ? ' bad' : '') + ' b-' + brandKey(x));
        c.type = 'button';
        css(c, { '--d': ms(i++ * 60) });
        c.appendChild(artOf(x));
        c.appendChild(el('b', null, x.name));
        var t = botTag(x), ch = botRan(x), md = botModel(x);
        if (x.group !== 'team') c.appendChild(el('span', 'bbr', BN[brandKey(x)]));
        c.appendChild(el('span', 'tag ' + t[1], t[0]));
        var hs = botHost(x); if (hs) c.appendChild(el('span', 'hst ' + hs[1], hs[0]));
        if (md) c.appendChild(el('span', 'mdl ' + md[1], md[0]));
        if (md && md[1] === 'lim' && x.modelWhen) c.appendChild(el('small', 'mdw', x.modelWhen));
        if (ch) c.appendChild(el('small', 'chk', ch));
        if (!x.cloud) c.appendChild(el('small', 'mute', x.when || ''));
        c.addEventListener('click', function () { openBot(x.id); });
        box.appendChild(c);
      });
      s.appendChild(box); b.appendChild(s);
    };
    grid(rest ? 'Ещё работает само' : 'Боты и автоматизации', B.filter(botOn));
    grid('Собирается и впереди', B.filter(function (x) { return !botOn(x); }));
    if (V.done.length) {
      var s2 = el('section', 'qgrp donegrp');
      s2.appendChild(el('h3', null, 'Доведено до конца · ' + V.done.length));
      V.done.forEach(function (d) { s2.appendChild(el('div', 'soonc', '★ ' + d.name + (d.medal ? ' — «' + d.medal.name + '»' : ''))); });
      b.appendChild(s2);
    }
    grid('Отделы', T);
    morph(b);
  }
  // ---------- «Путь клиента»: шесть шагов от показа до оплаты. Только владелец; числа считает path.py из выгрузок ----------
  var PT = { per: null, sel: null }, PMON = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
  function pathD() { return V && V.owner && D && D.path && D.path.per && D.path.per['7'] ? D.path : null; }
  function pathPer(P) { return PT.per && P.per[PT.per] ? PT.per : P.per['7'].idle && P.per['30'] && !P.per['30'].idle ? '30' : '7'; }   // 7 дней пусты — сразу 30
  function pathDay(d) { var m = /^(\d{4})-(\d\d)-(\d\d)/.exec(d || ''); return m ? +m[3] + '\u00a0' + PMON[+m[2] - 1] : ''; }
  function pathNum(v) { return typeof v === 'number' ? String(v).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0') : String(v); }
  function renderPath(b) {
    var P = pathD(); if (!P) { pnHead('Путь клиента', 'Данных пока нет'); return; }
    var pk = pathPer(P), per = P.per[pk], N = per.nodes, by = function (id) { return N.filter(function (n) { return n.id === id; })[0]; };
    var brk = N.filter(function (n) { return n.st === 'break'; });
    if (!by(PT.sel)) PT.sel = (brk[0] || N[1] || N[0]).id;
    pnHead('Путь клиента ' + P.dir, brk.length > 1 ? 'Обрывы: ' + brk.map(function (n) { return '«' + n.nm + '»'; }).join(', ') : brk.length ? 'Обрыв на шаге «' + brk[0].nm + '»' : per.idle ? 'За эти дни заявок не было' : 'Обрывов нет', brk.length ? '#ff7a59' : '#f5c451');
    var top = el('div', 'kp-top'), sw = el('div', 'kp-sw'), lg = el('div', 'kp-lg');
    [['7', '7 дней'], ['30', '30 дней']].forEach(function (x) {
      var t = el('button', null, x[1]); t.type = 'button'; t.setAttribute('aria-pressed', pk === x[0] ? 'true' : 'false');
      t.addEventListener('click', function () { PT.per = x[0]; renderPane(); }); sw.appendChild(t);
    });
    top.appendChild(sw);
    top.appendChild(el('span', 'kp-win', pathDay(per.win[0]) + ' — ' + pathDay(per.win[1]) + ', обновлено ' + fmtTime(P.upd)));
    [['ok', 'данные есть'], ['break', 'обрыв'], ['none', 'нет данных']].forEach(function (x) { var s = el('span', 's-' + x[0]); s.appendChild(el('i')); s.appendChild(document.createTextNode(x[1])); lg.appendChild(s); });
    top.appendChild(lg); b.appendChild(top);
    if (P.adsIdle) b.appendChild(el('p', 'kp-idle', 'Реклама сейчас не идёт' + (P.last ? '. Последний расход: ' + pathDay(P.last) : '') + '.' + (per.idle && pk === '7' && !P.per['30'].idle ? ' За 30 дней данные есть: переключи период.' : '')));
    // шаги — звёзды на одной траектории; искры по отрезку показывают только «идёт / стоит / обрыв», не число людей
    var flow = el('div', 'kp-flow'), cam = el('div', 'kp-cam'), det = el('div', 'kp-det'), segs = [], nodes = [];
    var was = load('nebo.kpbrk') || {}, old = was[pk] || [], lit = reduced() ? [] : N.filter(function (n) { return n.st === 'ok' && old.indexOf(n.id) >= 0; }).map(function (n) { return n.id; });
    was[pk] = brk.map(function (n) { return n.id; }); store('nebo.kpbrk', was);   // обрыв закрыт с прошлого раза — отрезок один раз зажигается
    N.forEach(function (n, i) {
      var q = N[i + 1]; if (!q) return;
      var kind = q.st === 'none' || n.st === 'none' ? 'none' : n.st === 'break' ? 'break' : (i === 0 && P.adsIdle) || !(n.num > 0 && q.num > 0) ? 'still' : 'live';
      var s = el('span', 'kp-seg g-' + kind + (lit.indexOf(n.id) >= 0 ? ' lit' : '')); s.setAttribute('aria-hidden', 'true'); s.appendChild(el('i', 'kl'));
      if (kind === 'break') s.appendChild(el('i', 'kl2'));
      if (kind === 'live' || kind === 'break') for (var j = 0; j < 3; j++) css(s.appendChild(el('i', 'ksp')), { '--dl': ms(-j * 900) });
      if (n.drop) s.appendChild(el('span', 'kdrop')).appendChild(el('b', null, '−' + pathNum(n.drop)));
      segs.push(s); cam.appendChild(s);
    });
    N.forEach(function (n, i) {
      var a = el('button', 'kp-node s-' + n.st + (i === 0 && P.adsIdle ? ' s-dim' : '') + (lit.indexOf(n.id) >= 0 ? ' lit' : '')); a.type = 'button'; a.setAttribute('aria-pressed', n.id === PT.sel ? 'true' : 'false');
      a.appendChild(el('i', 'kstar'));
      var box = el('span', 'kbox'); box.appendChild(el('span', 'knm', n.nm));
      box.appendChild(el('b', 'knum', n.num == null ? 'нет данных' : pathNum(n.num))); box.appendChild(el('small', null, n.un)); a.appendChild(box);
      a.addEventListener('click', function () {
        PT.sel = n.id; nodes.forEach(function (q) { q.setAttribute('aria-pressed', q === a ? 'true' : 'false'); });
        pathDetail(det, n); geo();
        if (window.matchMedia('(max-width:760px)').matches) det.scrollIntoView({ block: 'start', behavior: reduced() ? 'auto' : 'smooth' });
      });
      nodes.push(a); cam.appendChild(a);
    });
    // отрезки тянутся от звезды к звезде по месту на экране; камера подъезжает к выбранной звезде
    function geo() {
      if (!cam.offsetWidth) return;
      var pt = nodes.map(function (a) { var s = a.firstChild; return [a.offsetLeft + s.offsetLeft + s.offsetWidth / 2, a.offsetTop + s.offsetTop + s.offsetHeight / 2]; });
      segs.forEach(function (s, i) {
        var p = pt[i], q = pt[i + 1], dx = q[0] - p[0], dy = q[1] - p[1], L = Math.sqrt(dx * dx + dy * dy), r = 15;
        css(s, { left: (p[0] + dx / L * r).toFixed(1) + 'px', top: (p[1] + dy / L * r).toFixed(1) + 'px', width: Math.max(0, L - 2 * r).toFixed(1) + 'px', '--a': (Math.atan2(dy, dx) * 180 / Math.PI).toFixed(2) + 'deg' });
      });
      var k = nodes.map(function (a) { return a.getAttribute('aria-pressed') === 'true'; }).indexOf(true), wide = !window.matchMedia('(max-width:760px)').matches, z = wide && !reduced() ? 1.06 : 1;
      if (k >= 0 && z > 1) { var cx = pt[k][0], xl = nodes[0].offsetLeft, xr = nodes[5].offsetLeft + nodes[5].offsetWidth, W = cam.offsetWidth; z = Math.max(1, Math.min(z, cx > xl ? cx / (cx - xl) : z, xr > cx ? (W - cx) / (xr - cx) : z)); }   // приближение не выводит крайние шаги за край сцены
      css(cam, { transform: k < 0 || z === 1 ? 'none' : 'translate(' + (-(z - 1) * pt[k][0]).toFixed(1) + 'px,' + (-(z - 1) * pt[k][1]).toFixed(1) + 'px) scale(' + z + ')' });
      if (k >= 0) { var nx = flow.offsetLeft - det.offsetLeft + cam.offsetLeft + pt[k][0], c1 = det.firstChild; css(det, { '--nx': nx.toFixed(0) + 'px', '--nc': c1 && nx < c1.offsetWidth && /s-break/.test(c1.className) ? '#7a3a26' : 'var(--edge)' }); }
    }
    flow.appendChild(cam); b.appendChild(flow); pathDetail(det, by(PT.sel)); b.appendChild(det);
    if (window.ResizeObserver) new ResizeObserver(function () { geo(); }).observe(cam); else requestAnimationFrame(geo);
  }
  function pathDetail(det, n) {
    det.textContent = '';
    var c = el('article', 'kp-card s-' + n.st), r = el('article', 'kp-card');
    c.appendChild(el('h3', null, n.nm)); c.appendChild(el('p', 'kp-lead', n.lead));
    if (n.weak) c.appendChild(el('p', 'kp-weak', n.weak));
    if (n.bars && n.bars.length) {
      var max = Math.max.apply(null, n.bars.map(function (x) { return x[1]; })) || 1, bs = el('div', 'kp-bars');
      c.appendChild(el('h4', null, n.bt));
      n.bars.forEach(function (x) { var row = el('div', 'kp-bar'); row.appendChild(el('span', null, x[0])); row.appendChild(el('b', null, pathNum(x[1]))); var i = el('i'); css(i, { '--w': Math.round(x[1] / max * 100) + '%' }); row.appendChild(i); bs.appendChild(row); });
      c.appendChild(bs);
    }
    if (WR()) c.appendChild(sayBox('fix', 'auto:path-' + n.id, 'Путь клиента ' + D.path.dir + ': ' + n.nm));
    r.appendChild(el('h3', null, 'Что на этом шаге'));
    // сразу три главные строки (тревожные — всегда среди них), остальные под «Ещё цифры»
    var dl = el('dl', 'adl'), dl2 = el('dl', 'adl'), top = n.rows.filter(function (x) { return x[2]; }).slice(0, 3);
    n.rows.forEach(function (x) { if (top.length < 3 && top.indexOf(x) < 0) top.push(x); });
    n.rows.forEach(function (x) { var v = x[1]; autoRow(n.rows.length <= 4 || top.indexOf(x) >= 0 ? dl : dl2, x[0], /^\d{4}-\d\d-\d\dT/.test(v) ? fmtTime(v) : pathNum(v), x[2] ? 'hot' : null); });
    r.appendChild(dl);
    if (dl2.children.length) {
      var mo = el('details', 'kp-more'); mo.open = !!PT.more; mo.appendChild(el('summary', null, 'Ещё цифры')); mo.appendChild(dl2);
      mo.addEventListener('toggle', function () { PT.more = mo.open; }); r.appendChild(mo);
    }
    if (n.fix && n.fix.length) {
      r.appendChild(el('h4', null, 'Просьбы исправить'));
      var fl = el('ul', 'afix');
      n.fix.forEach(function (f) { var li = el('li'); li.appendChild(el('b', f.st === 'готово' ? 'ok' : null, f.st)); li.appendChild(el('small', null, fmtTime(f.at, true))); li.appendChild(el('span', null, f.t)); fl.appendChild(li); });
      r.appendChild(fl);
    }
    det.appendChild(c); det.appendChild(r);
  }

  // ---------- «Автоматизации»: герои и панель. Только владелец; состояние и запуски — из журналов (auto.py) ----------
  var AST = { on: 'работает', bad: 'ошибка', gap: 'никто не получает', off: 'выключен', wait: 'ждёт своего часа' };
  var AU = { sel: null, more: false, run: false };
  function autoL() { return V && V.owner && D && D.auto && D.auto.length ? D.auto : null; }
  function autoBy(id) { return (autoL() || []).filter(function (a) { return a.id === id; })[0] || null; }
  function autoDay(d) { var m = /^(\d{4})-(\d\d)-(\d\d)/.exec(d || ''); return m ? m[3] + '.' + m[2] : ''; }
  function autoRow(dl, k, v, cls) { var r = el('div'); r.appendChild(el('dt', null, k)); r.appendChild(el('dd', cls || null, v == null || v === '' ? 'нет данных' : v)); dl.appendChild(r); }
  // следующий запуск: точное время считает сборка (next), у частых — ближайший шаг в рабочие часы по Ташкенту
  function autoNext(a) {
    if (a.st === 'off') return '';
    if (a.next) return fmtTime(a.next, true);
    var k = a.tick; if (!k || !(k.every > 0)) return '';
    var mm = function (s) { var q = String(s || '').split(':'); return (+q[0]) * 60 + (+q[1]); }, f = mm(k.from), t = mm(k.to);
    var now = new Date(), tk = new Date(now.getTime() + (now.getTimezoneOffset() + 300) * 6e4), cur = tk.getHours() * 60 + tk.getMinutes();
    var n = cur < f ? f : f + (Math.floor((cur - f) / k.every) + 1) * k.every, tom = n > t;
    if (tom) n = f;
    return (tom ? 'завтра, ' : '') + two(Math.floor(n / 60)) + ':' + two(n % 60);
  }
  function autoBtn(to, cls, txt, fn) { var x = el('button', cls, txt); x.type = 'button'; x.addEventListener('click', fn); to.appendChild(x); return x; }
  // пунктир между соседними героями в ряду
  function autoLink(c) {
    if (!c || !c.isConnected) return;
    var old = c.querySelector('.path'); if (old) old.remove();
    var o = c.getBoundingClientRect(), H = [].slice.call(c.querySelectorAll('.hero'));
    if (!H.length || !o.width) return;
    var NS = 'http://www.w3.org/2000/svg', g = document.createElementNS(NS, 'svg'); g.setAttribute('class', 'path'); g.setAttribute('aria-hidden', 'true');
    var P = H.map(function (e) { var r = e.getBoundingClientRect(); return [r.left - o.left + r.width / 2, r.top - o.top + 76]; });
    P.forEach(function (p, i) {
      var q = P[i + 1]; if (!q || Math.abs(q[1] - p[1]) > 4 || q[0] - p[0] < 130) return;
      var l = document.createElementNS(NS, 'path'); l.setAttribute('d', 'M' + (p[0] + 58) + ' ' + p[1] + 'L' + (q[0] - 58) + ' ' + q[1]);
      l.setAttribute('stroke', '#56609f'); l.setAttribute('stroke-dasharray', '4 6'); g.appendChild(l);
    });
    c.insertBefore(g, c.firstChild);
  }
  window.addEventListener('resize', function () { autoLink(document.querySelector('#pane .crew')); });
  function renderAuto(b) {
    var L = autoL(), sh = S.bot && S.bot.indexOf('a:') === 0 ? autoBy(S.bot.slice(2)) : null;
    if (sh) AU.sel = sh.id;
    if (!autoBy(AU.sel)) AU.sel = (L.filter(function (a) { return a.st === 'bad'; })[0] || L[0]).id;
    var run = L.filter(function (a) { return a.st === 'on' || a.st === 'gap'; }).length, bad = L.filter(function (a) { return a.st === 'bad'; }).length;
    pnHead('Автоматизации', 'Работают ' + run + ' из ' + L.length + (bad ? ' · с ошибкой ' + bad : ''), bad ? '#ff7a59' : '#7dd3c8');
    $('pane').setAttribute('data-auto', '1');
    b.appendChild(el('p', 'mute lead', 'Всё, что работает без тебя. Нажми на героя — увидишь, чем он занят, кто получает результат и сколько это стоит.'));
    var wrap = el('div', 'auto' + (sh ? ' open' : '')), crew = el('div', 'crew'), p = el('aside', 'apanel');
    L.forEach(function (a) {
      var h = el('button', 'hero s-' + a.st); h.type = 'button'; h.setAttribute('aria-pressed', a.id === AU.sel ? 'true' : 'false');
      h.appendChild(artOf({ id: a.id, art: a.art, name: a.nm, state: a.st === 'off' ? 'off' : 'on', progress: 100 }));
      h.appendChild(el('b', null, a.nm)); h.appendChild(el('span', 'ast', autoSt(a)));
      h.addEventListener('click', function () {
        AU.more = false; AU.run = false; AU.sel = a.id;
        if (window.matchMedia('(max-width:760px)').matches) { openSub({ bot: 'a:' + a.id }); return; }
        [].forEach.call(crew.querySelectorAll('.hero'), function (q) { q.setAttribute('aria-pressed', q === h ? 'true' : 'false'); });
        autoPanel(p, a); p.scrollTop = 0;
      });
      crew.appendChild(h);
    });
    autoPanel(p, autoBy(AU.sel));
    wrap.appendChild(crew); wrap.appendChild(p); b.appendChild(wrap);
    renderBots(b, L);
    requestAnimationFrame(function () { autoLink(crew); });
  }
  // короткий обрыв сети — не ошибка и не «работает»: говорим как есть, спокойным цветом состояния
  function autoSt(a) { return a.net && a.st !== 'bad' && a.st !== 'off' ? 'не было интернета' : AST[a.st] || a.st; }
  function autoPanel(p, a) {
    var redraw = function () { autoPanel(p, a); };
    p.textContent = ''; p.className = 'apanel s-' + a.st;
    var x = autoBtn(p, 'ax', '×', function () { back(1); }); x.setAttribute('aria-label', 'Закрыть');
    p.appendChild(el('span', 'ast', autoSt(a)));
    p.appendChild(el('h3', 'apn', a.nm));
    if (a.does) p.appendChild(el('p', 'adoes', a.does));
    if (a.err) p.appendChild(el('p', 'aerr', a.err + (a.net ? ' Сбои идут с ' + fmtTime(a.net, true) + '.' : '')));
    else if (a.net) p.appendChild(el('p', 'anet', 'Не было интернета с ' + fmtTime(a.net, true) + '. Это не поломка: повторит сам, когда сеть вернётся.'));
    var dl = el('dl', 'adl'), day = a.lastDay ? autoDay(a.lastDay) : a.lastAt ? fmtTime(a.lastAt) : '';
    autoRow(dl, 'Когда', a.every || a.when);
    if (day && a.st !== 'off') autoRow(dl, 'Последний раз', day + ' — ' + (a.lastTxt || 'нет данных'));
    autoRow(dl, 'Что даёт', a.gives, a.who && a.who.length ? '' : 'warn');
    autoRow(dl, 'Сколько стоит', a.pay);
    p.appendChild(dl);
    if (a.sc) autoScout(p, a, redraw);
    if (a.fix && a.fix.length) {
      p.appendChild(el('h4', null, 'Просьбы исправить'));
      var fl = el('ul', 'afix');
      a.fix.forEach(function (f) {
        var li = el('li'); li.appendChild(el('b', f.st === 'готово' ? 'ok' : null, f.st)); li.appendChild(el('small', null, fmtTime(f.at, true)));
        li.appendChild(el('span', null, f.t)); fl.appendChild(li);
      });
      p.appendChild(fl);
    }
    if (WR()) p.appendChild(sayBox('fix', 'auto:' + a.id, a.nm));
    if (a.noStart) p.appendChild(el('p', 'anote', 'Включает только Руслан, отсюда нельзя.'));
    if (D.botp && D.botp[a.id]) autoBtn(p, 'btn gold-ghost bp-open', 'Открыть панель бота', function () { openBot(a.id); });
    var m = autoBtn(p, 'amore', AU.more ? 'Скрыть подробности' : 'Подробнее: связи и запуски', function () { AU.more = !AU.more; redraw(); });
    m.setAttribute('aria-expanded', AU.more ? 'true' : 'false');
    if (!AU.more) return;
    var who = a.who && a.who.length, ch = el('ol', 'achain');
    [['Откуда берёт', a.from], ['Что делает', a.work], ['Куда сохраняет', a.to], ['Кто получает', who ? a.who.join(', ') : 'Пока никто', who ? '' : 'none']].forEach(function (q) {
      var li = el('li', q[2] || null); li.appendChild(el('small', null, q[0])); li.appendChild(el('b', null, q[1] || 'нет данных')); ch.appendChild(li);
    });
    p.appendChild(ch);
    p.appendChild(el('h4', null, 'Последние запуски'));
    if (a.hist && a.hist.length) {
      var W = { o: 'отработал', n: 'запускался, работы не было', b: 'сбой' }, g = el('div', 'aruns'); g.setAttribute('role', 'list');
      a.hist.forEach(function (r) { var i = el('i', r[1] === 'o' ? null : r[1]); i.setAttribute('role', 'listitem'); i.title = fmtTime(r[0]) + ': ' + (W[r[1]] || ''); i.setAttribute('aria-label', i.title); g.appendChild(i); });
      p.appendChild(g);
      p.appendChild(el('p', 'anote', 'Слева старые, справа новые. Серая точка: запускался, работы не было. Коралловая: сбой.'));
    } else if (a.sc && a.sc.runs && a.sc.runs.length) {
      var rl = el('ul', 'afix');
      a.sc.runs.slice().reverse().forEach(function (r) {
        var li = el('li'), bad = r.st === 'ошибка';
        li.appendChild(el('b', bad ? 'bad' : 'ok', r.st)); li.appendChild(el('small', null, autoDay(r.d) + (r.vid ? ' · ' + r.vid : '')));
        li.appendChild(el('span', null, [r.min != null ? r.min + ' мин' : '', r.usd || 'расход: нет данных', r.found != null ? 'найдено ' + r.found : ''].filter(Boolean).join(' · ') + (r.err ? '. ' + r.err : '')));
        rl.appendChild(li);
      });
      p.appendChild(rl);
    } else p.appendChild(el('p', 'anote', 'Нет данных.'));
    if (a.histNote) p.appendChild(el('p', 'anote', a.histNote));
    var d2 = el('dl', 'adl');
    var nx = autoNext(a); if (nx) autoRow(d2, 'Следующий запуск', nx);
    autoRow(d2, 'Где работает', a.where); autoRow(d2, 'Модель', a.model);
    p.appendChild(d2);
  }
  // «Разведчик»: числа последнего запуска, список и просьба запустить. Сам пульт ничего не запускает
  function autoScout(p, a, redraw) {
    var sc = a.sc, ref = 'auto:' + a.id, g = el('div', 'ascn');
    [['Найдено', sc.found], ['Сначала', sc.first], ['Проверить', sc.check], ['Слабо', sc.weak]].forEach(function (q) {
      if (q[1] == null) return;
      var c = el('div'); c.appendChild(el('b', null, String(q[1]))); c.appendChild(el('small', null, q[0])); g.appendChild(c);
    });
    if (g.children.length) p.appendChild(g);
    var bp = Object.keys(sc.byProduct || {}).map(function (k) { return k + ' ' + sc.byProduct[k]; });
    if (bp.length) p.appendChild(el('p', 'anote', '«Сначала» по продуктам: ' + bp.join(', ') + '.'));
    if (sc.failed && sc.failed.length) {
      p.appendChild(el('h4', null, 'Что не получилось'));
      var ul = el('ul', 'afail'); sc.failed.forEach(function (t) { ul.appendChild(el('li', null, t)); }); p.appendChild(ul);
    }
    var bar = el('div', 'sayb');
    if (sc.url) { var ln = el('a', 'btn teal-ghost small', 'Открыть список'); ln.href = sc.url; ln.target = '_blank'; ln.rel = 'noopener'; bar.appendChild(ln); }
    if (WR() && !AU.run) autoBtn(bar, 'btn ghost small', 'Запустить', function () { AU.run = true; redraw(); });
    if (bar.children.length) p.appendChild(bar);
    if (WR() && AU.run) {
      var c = el('div', 'aconf');
      c.appendChild(el('p', null, 'Запуск платный. ' + (!sc.prev ? 'Сколько стоил прошлый: нет данных.' : (sc.runs || []).length && !sc.runs[sc.runs.length - 1].usd ? 'Расход последнего запуска: нет данных, предыдущий стоил ' + sc.prev + '.' : 'Прошлый стоил ' + sc.prev + '.') + ' Пульт сам ничего не запускает: просьба уйдёт Леону.'));
      var cb = el('div', 'sayb');
      autoBtn(cb, 'btn coral small', 'Отправить просьбу', function () { AU.run = false; sayAdd('fix', ref, a.nm, 'Просьба: запустить «' + a.nm + '».'); redraw(); });
      autoBtn(cb, 'btn ghost small', 'Отмена', function () { AU.run = false; redraw(); });
      c.appendChild(cb); p.appendChild(c);
    }
    if (OUT.some(function (o) { return o.m && o.ref === ref && /^Просьба: запустить/.test(o.t); })) p.appendChild(el('p', 'anote', 'Просьба отправлена. Запускает Леон, пульт сам ничего не запускает.'));
  }
  function renderBot(b, id) {
    var x = (D.bots || []).filter(function (q) { return q.id === id; })[0];
    if (!x) { renderBots(b); return; }
    var t = botTag(x);
    pnHead(x.group === 'team' ? 'Отдел' : 'Работает само', x.name, '#7dd3c8');
    var wrap = el('div', 'botin');
    var pan = V.owner && D.botp && D.botp[x.id];
    var art = el('div', 'botart'); art.appendChild(artOf(pan ? Object.assign({}, x, { state: 'on', progress: 100 }) : x, true));
    if (!pan) wrap.appendChild(art);
    var info = el('div', 'botinfo');
    var ch = botRan(x), md = botModel(x), bg = x.goal && V.goals.filter(function (g) { return g.id === x.goal; })[0];
    info.appendChild(el('span', 'tag ' + t[1], t[0] + (ch ? ' · ' + ch : '')));
    if (md) {
      var mb = el('div', 'mdbox ' + md[1]); mb.appendChild(el('b', null, md[0])); if (md[2]) mb.appendChild(el('span', null, md[2]));
      info.appendChild(mb);
    }
    if (x.does) info.appendChild(el('p', 'txtp', x.does));
    var dl = el('div', 'kvs');
    [['Бренд', x.group === 'team' ? '' : ({ mertech: 'Mertech', sbg: 'SBG', all: 'Общее: SBG и Mertech' })[brandKey(x)]], ['Где работает', (botHost(x) || [])[2]], ['Куда выходит', x.where], ['Когда работает', x.group === 'team' && /^по задачам/i.test(x.when || '') ? '' : x.when], ['Последнее', x.last]].forEach(function (r) {
      if (!r[1]) return;
      var p = el('p', 'kv'); p.appendChild(el('span', 'k', r[0])); p.appendChild(el('span', null, r[1])); dl.appendChild(p);
    });
    info.appendChild(dl);
    if (!botOn(x)) {
      var bar = el('div', 'bar' + (x.state === 'build' ? ' gold' : '')); css(bar, { '--p': (x.progress || 0) + '%' }); bar.appendChild(el('i'));
      info.appendChild(bar);
      info.appendChild(el('span', 'mute', x.state === 'build' ? 'Собран на ' + (x.progress || 0) + '%. Когда заработает в бою — загорится целиком.' : 'Ещё не начат.'));
    }
    if (x.skills && x.skills.length) {
      info.appendChild(el('h3', null, 'Что умеет'));
      var ch = el('div', 'chips');
      x.skills.forEach(function (s) { ch.appendChild(el('span', 'chip', s)); });
      info.appendChild(ch);
    }
    if (bg && (goalCon(bg) || (V.owner && bg.steps.length))) {
      var go = el('button', 'btn teal-ghost', 'К шагам'); go.type = 'button';
      go.addEventListener('click', function () { goGoal(bg); });
      info.appendChild(go);
    }
    wrap.appendChild(info);
    if (pan) { botPanel(b, pan, art); wrap.className += ' under'; }
    b.appendChild(wrap);
    morph(art);
  }
  // ---------- Панель бота: счётчики, правила, каталог, расход. Переписок в пульте нет ----------
  var BP = { per: null, sec: 'obzor', more: false, why: false };
  var BPY = [[58, 16], [26, 34], [66, 12], [34, 30]];
  function bpInt(v) { return v == null ? null : parseInt(String(v).split('(')[0].replace(/\D/g, ''), 10) || 0; }
  function botPanel(b, P, art) {
    var per = BP.per || (P.per['7'].idle && !P.per['30'].idle ? '30' : '7'), R = P.per[per];
    var box = el('section', 'bp');
    var top = el('div', 'kp-top'), sw = el('div', 'kp-sw');
    [['7', '7 дней'], ['30', '30 дней']].forEach(function (o) {
      var bt = el('button', null, o[1]); bt.type = 'button'; bt.setAttribute('aria-pressed', String(o[0] === per));
      bt.addEventListener('click', function () { BP.per = o[0]; renderPane(); });
      sw.appendChild(bt);
    });
    top.appendChild(sw);
    top.appendChild(el('span', 'kp-win', nb(pathDay(R.win[0]) + ' — ' + pathDay(R.win[1]) + (P.upd ? ', бот писал в журнал ' + fmtTime(P.upd, true) : ''))));
    box.appendChild(top);
    var cur = R.secs.filter(function (q) { return q.id === BP.sec; })[0] || R.secs[0];
    var stOld = P.stKind === 'on' && Date.now() - Date.parse(P.stAt) > 90 * 60e3;   // проверка старше полутора часов (пока бот работает, пульт обновляется раз в час): «работает» утверждать нельзя
    // персонаж: спит — выключен, дышит и светится — работает, тревожный свет — сейчас не работает или режим плохой
    var W7 = P.per['7'].secs, why = [];
    W7.forEach(function (q) { if (q.id === 'obzor' || q.id === 'rashod') q.rows.forEach(function (z) { if (z[2] && bpInt(z[1]) > 0) why.push(z[0].charAt(0).toLowerCase() + z[0].slice(1) + ' — ' + z[1]); }); });
    var hk = P.stBad || P.stKind === 'bad' || P.modeBad ? 'bad' : P.stKind === 'off' ? 'off' : stOld ? 'old' : 'on';   // свет — только про «сейчас»; сбои и потолок за 7 дней идут строкой
    var hero = el('div', 'bp-hero s-' + hk + (cur.id === 'obzor' ? '' : ' sm')), htx = el('div', 'bp-htx');
    if (art) {
      var sv = art.querySelector('.bart');
      if (sv && hk !== 'on') { sv.classList.remove('ba-on'); sv.classList.add(hk === 'off' ? 'ba-zz' : 'ba-al'); }
      if (hk === 'off') for (var zi = 0; zi < 3; zi++) css(art.appendChild(el('i', 'bz')), { '--dl': ms(zi * 1300) });
      hero.appendChild(art);
    }
    var stl = el('p', 'bp-st' + (P.stBad ? ' bad' : P.stKind === 'on' && !stOld ? ' on' : '')); stl.appendChild(el('b', null, nb((stOld ? 'Работал в ' + fmtTime(P.stAt, true) : P.st) + '.'))); stl.appendChild(el('small', null, nb('Проверено ' + fmtTime(P.stAt, true))));
    htx.appendChild(stl);
    if (why.length) htx.appendChild(el('p', 'bp-why', nb('За 7 дней: ' + why.join('; ') + '.')));
    htx.appendChild(el('p', 'bp-mode' + (P.modeBad ? ' bad' : ''), nb(P.mode.charAt(0).toUpperCase() + P.mode.slice(1) + '.')));
    hero.appendChild(htx); box.appendChild(hero);
    var tl = el('div', 'bp-tiles');
    R.tiles.forEach(function (t) {
      var c = el('div', 'bp-tile'); c.appendChild(el('span', null, t[0]));
      c.appendChild(el('b', t[1] == null ? 'nd' : null, t[1] == null ? 'нет данных' : t[1])); c.appendChild(el('small', null, nb(t[2])));
      tl.appendChild(c);
    });
    box.appendChild(tl);
    var tabs = el('div', 'bp-tabs'); tabs.setAttribute('role', 'tablist');
    R.secs.forEach(function (q) {
      var bt = el('button', null, q.nm); bt.type = 'button'; bt.setAttribute('role', 'tab'); bt.setAttribute('aria-selected', String(q === cur));
      if (q.fix && q.fix.some(function (f) { return f.st !== 'готово'; })) bt.appendChild(el('i'));
      bt.addEventListener('click', function () { BP.sec = q.id; renderPane(); });
      tabs.appendChild(bt);
    });
    box.appendChild(tabs);
    var rows = cur.rows, say = WR() ? sayBox('fix', 'bot:' + P.id + '.' + cur.id, P.name + ': ' + cur.nm) : null;
    var det = el('div', 'kp-det'), c = el('article', 'kp-card'), r = el('article', 'kp-card');
    c.appendChild(el('h3', null, cur.nm)); c.appendChild(el('p', 'kp-lead', nb(cur.lead)));
    if (cur.id === 'dialogi') {
      // путь разговора — траектория; искры показывают только «идёт / стоит / нет данных», не число людей
      var bad = rows.filter(function (z) { return /^Плохой ответ: /.test(z[0]); }), st4 = rows.slice(0, 4);
      rows = rows.slice(4).filter(function (z) { return bad.indexOf(z) < 0; });
      var flow = el('div', 'kp-flow bp-flow'), cam = el('div', 'kp-cam'), segs = [], nodes = [];
      st4.forEach(function (z, i) {
        var q = st4[i + 1]; if (!q) return;
        var kind = z[1] == null || q[1] == null ? 'none' : bpInt(z[1]) > 0 && bpInt(q[1]) > 0 ? 'live' : 'still';
        var s = el('span', 'kp-seg g-' + kind); s.setAttribute('aria-hidden', 'true'); s.appendChild(el('i', 'kl'));
        if (kind === 'live') for (var j = 0; j < 3; j++) css(s.appendChild(el('i', 'ksp')), { '--dl': ms(-j * 900) });
        segs.push(s); cam.appendChild(s);
      });
      st4.forEach(function (z, i) {
        var v = z[1] == null ? null : String(z[1]), m = v && /^(.*?)\s*\((.*)\)$/.exec(v);
        var a = el('div', 'kp-node s-' + (v == null ? 'none' : 'ok')); css(a, { '--y': BPY[i][0] + 'px', '--x': BPY[i][1] + 'px' });
        a.appendChild(el('i', 'kstar'));
        var kb = el('span', 'kbox'); kb.appendChild(el('span', 'knm', z[0]));
        kb.appendChild(el('b', 'knum', v == null ? 'нет данных' : m ? m[1] : v)); kb.appendChild(el('small', null, nb(v == null ? '' : m ? m[2] + ' от написавших' : i ? '' : 'разговоров'))); a.appendChild(kb);
        nodes.push(a); cam.appendChild(a);
      });
      var geo = function () {
        if (!cam.offsetWidth) return;
        var pt = nodes.map(function (a) { var s = a.firstChild; return [a.offsetLeft + s.offsetLeft + s.offsetWidth / 2, a.offsetTop + s.offsetTop + s.offsetHeight / 2]; });
        segs.forEach(function (s, i) {
          var p = pt[i], q = pt[i + 1], dx = q[0] - p[0], dy = q[1] - p[1], L = Math.sqrt(dx * dx + dy * dy), rr = 15;
          css(s, { left: (p[0] + dx / L * rr).toFixed(1) + 'px', top: (p[1] + dy / L * rr).toFixed(1) + 'px', width: Math.max(0, L - 2 * rr).toFixed(1) + 'px', '--a': (Math.atan2(dy, dx) * 180 / Math.PI).toFixed(2) + 'deg' });
        });
      };
      flow.appendChild(cam); box.appendChild(flow);
      if (window.ResizeObserver) new ResizeObserver(function () { geo(); }).observe(cam); else requestAnimationFrame(geo);
      // плохие ответы — одной плашкой: число, «Исправить», причины под раскрытием
      var have = bad.filter(function (z) { return z[1] != null; }), sum = have.reduce(function (t, z) { return t + bpInt(z[1]); }, 0);
      var pl = el('div', 'bp-badp' + (sum ? ' hot' : '')), ph = el('p', 'bp-badh');
      ph.appendChild(el('span', null, 'Плохие ответы')); ph.appendChild(el('b', have.length ? null : 'nd', have.length ? String(sum) : 'нет данных'));
      pl.appendChild(ph);
      if (say) { pl.appendChild(say); say = null; }
      var wd = el('details', 'kp-more'), wl = el('dl', 'adl'); wd.open = !!BP.why; wd.appendChild(el('summary', null, 'По причинам'));
      bad.forEach(function (z) { var k = z[0].replace(/^Плохой ответ: /, ''); autoRow(wl, k.charAt(0).toUpperCase() + k.slice(1), z[1], z[2] ? 'hot' : null); });
      wd.appendChild(wl); wd.addEventListener('toggle', function () { BP.why = wd.open; }); pl.appendChild(wd);
      c.appendChild(pl);
    }
    if (cur.bars && cur.bars.length) {
      var max = Math.max.apply(null, cur.bars.map(function (z) { return z[1]; })) || 1, bs = el('div', 'kp-bars');
      c.appendChild(el('h4', null, cur.bt));
      cur.bars.forEach(function (z) { var row = el('div', 'kp-bar'); row.appendChild(el('span', null, z[0])); row.appendChild(el('b', null, String(z[1].toFixed(2)).replace('.', ','))); var i = el('i'); css(i, { '--w': Math.round(z[1] / max * 100) + '%' }); row.appendChild(i); bs.appendChild(row); });
      c.appendChild(bs);
    }
    if (say) c.appendChild(say);
    r.appendChild(el('h3', null, 'Цифры и настройки'));
    // сразу не больше пяти строк (тревожные — всегда среди них), остальные под «Ещё цифры»
    var dl = el('dl', 'adl'), dl2 = el('dl', 'adl'), first = rows.filter(function (z) { return z[2]; }).slice(0, 4);
    rows.forEach(function (z) { if (first.length < 4 && first.indexOf(z) < 0) first.push(z); });
    rows.forEach(function (z) { var v = z[1]; autoRow(rows.length <= 5 || first.indexOf(z) >= 0 ? dl : dl2, z[0], /^\d{4}-\d\d-\d\dT/.test(v) ? fmtTime(v, true) : v, z[2] ? 'hot' : null); });
    r.appendChild(dl);
    if (dl2.children.length) {
      var mo = el('details', 'kp-more'); mo.open = !!BP.more; mo.appendChild(el('summary', null, 'Ещё цифры')); mo.appendChild(dl2);
      mo.addEventListener('toggle', function () { BP.more = mo.open; }); r.appendChild(mo);
    }
    if (cur.fix && cur.fix.length) {
      r.appendChild(el('h4', null, 'Просьбы исправить'));
      var fl = el('ul', 'afix');
      cur.fix.forEach(function (f) { var li = el('li'); li.appendChild(el('b', f.st === 'готово' ? 'ok' : null, f.st)); li.appendChild(el('small', null, fmtTime(f.at, true))); li.appendChild(el('span', null, f.t)); fl.appendChild(li); });
      r.appendChild(fl);
    }
    det.appendChild(c); det.appendChild(r); box.appendChild(det);
    b.appendChild(box);
  }

  // ---------- HUD ----------
  function hud() {
    var cur = curLevel();
    $('lvlNo').textContent = String(cur.n);
    $('lvlTxt').textContent = nb(cur.name + (V.goal ? ' · ' + (app.clientWidth < 480 ? V.lit + '/' + V.total : V.lit + ' из ' + V.total + ' ' + plural(V.total, 'звезды', 'звёзд', 'звёзд')) : ''));
    $('qBtn').hidden = !V.owner;
    $('lvl').hidden = $('hallBtn').hidden = D.role === 'alisa';   // у Алисы только её шаги: без уровней и наград
    $('qN').textContent = String(V.my.length);
    $('qBtn').classList.toggle('hot', V.my.length > 0);
    $('botBtn').hidden = !(D.bots && D.bots.length);
    $('pathBtn').hidden = !pathD();
    $('pathBtn').classList.toggle('bad', !!pathD() && D.path.per[pathPer(D.path)].nodes.some(function (n) { return n.st === 'break'; }));
    $('botBtn').classList.toggle('bad', (D.bots || []).some(function (x) { return x.group !== 'team' && botOn(x) && x.fail; }));
    var dash = D.dashUrl && /^https:\/\//.test(D.dashUrl) ? D.dashUrl : null;
    $('dashBtn').hidden = !dash; if (dash) $('dashBtn').href = dash;
    css(document.documentElement, { '--neb': String(0.35 + 0.65 * (V.total ? V.lit / V.total : 1)) });
    leonSay(); netNote();
  }
  $('leon').addEventListener('click', function () { if (!S.dive && V.my && V.my.length) goStep(V.my[0].id); });
  $('qBtn').addEventListener('click', function () { openPane('quests'); });
  $('botBtn').addEventListener('click', function () { openPane('bots'); });
  $('pathBtn').addEventListener('click', function () { openPane('path'); });
  $('lvl').addEventListener('click', function () { openPane('levels'); });

  function toast(t, dur) {
    var n = $('toast');
    n.textContent = nb(t); n.hidden = false;
    n.classList.toggle('low', $('pane').classList.contains('open'));   // при открытом окне — внизу, чтобы не закрывать его заголовок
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
    var mk = 'nebo.main.' + D.role, wasMain = load(mk); store(mk, V.goal ? V.goal.id : null);
    if (!ack) { store(ak, doneIds); store(lk, cur.n); checkMedals(); return; }   // первый вход: без церемоний за прошлое
    V.done.forEach(function (g) {
      if (ack.indexOf(g.id) < 0 && !cerQ.some(function (q) { return q.goal && q.goal.id === g.id; })) cerQ.push({ goal: g, main: !wasMain || wasMain === g.id });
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
    var nx = V.goal && q.goal && q.main ? 'Следующая цель уже на небе: «' + V.goal.name + '».' : '';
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
    if (V.goal && q.goal && q.main) { V.comet = {}; V.steps.forEach(function (p) { V.comet[p.id] = 1; }); build('live'); applyCam(); V.comet = {}; }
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
    var oldIds = {}, oldGoal = V.goal && V.goal.id, oldMy = V.my.length, oldLive = V.live.map(function (g) { return g.id; });
    (D.goals || []).forEach(function (g) { g.steps.forEach(function (p) { oldIds[p.id] = 1; }); });
    prep(data);
    var comet = {}, nc = 0;
    var goalChanged = V.goal && V.goal.id !== oldGoal;
    var opened = V.live.filter(function (g) { return oldLive.indexOf(g.id) < 0; });
    V.live.forEach(function (g) {
      var born = opened.indexOf(g) >= 0 || (goalChanged && g === V.goal);
      g.steps.forEach(function (p) { if (born) comet[p.id] = 1; else if (!oldIds[p.id]) { comet[p.id] = 1; nc++; } });
    });
    V.comet = comet;
    build('live');
    V.comet = {};
    hud(); renderHall();
    if (S.dive && !conById(S.dive)) { if (S.lvl > 0) back(S.lvl); }
    else { if (S.dive) renderSheet(); applyCam(); }
    if (S.pane) renderPane();
    var parts = [];
    if (V.freshN) parts.push(plural(V.freshN, 'зажглась ', 'зажглись ', 'зажглось ') + stars(V.freshN));
    if (nc) parts.push(plural(nc, 'новая звезда', 'новые звёзды', 'новых звёзд') + ': ' + nc);
    if (goalChanged) parts.push('новая цель «' + V.goal.name + '»');
    opened.forEach(function (g) { if (g !== V.goal) parts.push('открылась цель «' + g.name + '»'); });
    if (V.my.length > oldMy) parts.push('твой ход: ' + V.my.length);
    toast(parts.length ? 'Небо обновилось — ' + parts.join(', ') + '.' : 'Небо обновилось.');
    checkCeremony();
  }
  document.addEventListener('visibilitychange', function () { if (!document.hidden) poll(); });
  window.addEventListener('online', poll);
  setInterval(poll, POLL_MS);

  // Новая версия кода: открытая вкладка узнаёт о ней сама. Вход запомнен — перезагружаемся молча, нет — просим обновить.
  var VER = '6d0a18521d', verTold = '';
  function vcheck() {
    if (VER.charAt(0) === '_' || document.hidden) return;
    var ae = document.activeElement; if (ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName)) return;
    fetch('version.json?t=' + Date.now(), { cache: 'no-store' }).then(function (x) { return x.ok ? x.json() : null; }).then(function (j) {
      var v = j && /^[0-9a-f]{6,20}$/.test(j.v || '') ? j.v : null;
      if (!v || v === VER) return;
      var tried = null; try { tried = sessionStorage.getItem('nebo.tried'); } catch (e) {}
      if (tried === v) return;                                   // одна попытка на версию: без круга перезагрузок
      return keyGet().then(function (k) {
        if (K && !(k && k.key && k.exp > Date.now())) { if (verTold !== v) { verTold = v; toast('Вышла новая версия пульта. Обнови страницу, когда будет удобно.'); } return; }
        try { sessionStorage.setItem('nebo.tried', v); } catch (e) { return; }
        location.reload();
      });
    }).catch(function () {});
  }
  document.addEventListener('visibilitychange', function () { if (!document.hidden) vcheck(); });
  setInterval(vcheck, 300000);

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
    var gate = $('gate'), sky = $('sky');
    sky.hidden = false; $('hud').hidden = false;   // до сборки неба: подписи обходят кнопки
    measure();
    renderHall();
    hud();
    build();
    history.replaceState({ lvl: 0, i: 0 }, '');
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
  // «Выйти» спрашивает прямо на странице
  function askOut(on) { $('ask').hidden = !on; (on ? $('askNo') : $('outBtn')).focus({ preventScroll: true }); }
  $('outBtn').addEventListener('click', function () { askOut(true); });
  $('askNo').addEventListener('click', function () { askOut(false); });
  $('ask').addEventListener('click', function (e) { if (e.target === $('ask')) askOut(false); });
  $('askYes').addEventListener('click', function () {
    keyDel().then(function () {
      try { Object.keys(localStorage).forEach(function (k) { if (k.indexOf('nebo.') === 0) localStorage.removeItem(k); }); } catch (e) {}
      location.replace(location.pathname);
    });
  });
  var rzTimer = 0;
  window.addEventListener('resize', function () {
    clearTimeout(rzTimer);
    rzTimer = setTimeout(function () {
      if (!D || (app.clientWidth === geo.vw && app.clientHeight === geo.vh)) return;
      measure(); hud();
      $('cons').classList.remove('go');
      build('live'); applyCam();
    }, 140);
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
