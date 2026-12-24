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
    // локальные отметки «Готово» (только на этом устройстве) — пока Леон не подтвердил
    var pk = 'nebo.pend.' + D.role, pend = WR() ? {} : load(pk) || {};
    Object.keys(pend).forEach(function (id) {
      var p = all[id];
      if (!p || p.state === 'done' || p.state === 'review') delete pend[id];
      else p.mine = 1;
    });
    store(pk, pend);
    // локальные отметки подзадач: живут, пока Леон не поставил done в данных
    var sk = 'nebo.subs.' + D.role, sm = WR() ? {} : load(sk) || {};
    Object.keys(sm).forEach(function (id) {
      var p = all[id], m = sm[id] || {};
      Object.keys(m).forEach(function (q) {
        var x = p && p.state !== 'done' && (p.subs || []).filter(function (y) { return y.id === q; })[0];
        if (!x || x.done) delete m[q]; else x.mine = 1;
      });
      if (!Object.keys(m).length) delete sm[id];
    });
    store(sk, sm);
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
    ['lvl', 'dashBtn', 'outBtn', 'leon', 'qBtn', 'botBtn', 'hallBtn'].forEach(function (id) {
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
  function canTick(p, x) { return (V.owner || !!p.tick) && isLive(p) && p.state !== 'done' && (WR() || !x.done); }
  function subsBox(p) {
    var L = p.subs || [];
    if (!L.length) return null;
    if (WR()) return subsBoxW(p, L);
    var n = L.filter(function (x) { return x.done; }).length, m = L.filter(function (x) { return !x.done && x.mine; }).length;
    var box = el('div', 'subs'); box.setAttribute('data-step', p.id);
    var h = el('div', 'subh');
    h.appendChild(el('b', null, 'Подзадачи · ' + n + ' из ' + L.length));
    if (n === L.length && p.state !== 'done') h.appendChild(el('span', 'subw', 'ждёт подтверждения'));
    else if (m) h.appendChild(el('span', 'subw', 'отмечено: ' + m));
    box.appendChild(h);
    var ul = el('ul');
    L.forEach(function (x) {
      var li = el('li'), tick = canTick(p, x), r = el(tick ? 'button' : 'div', 'subr' + (x.done ? ' done' : x.mine ? ' mine' : ''));
      if (tick) { r.type = 'button'; r.setAttribute('aria-pressed', x.mine ? 'true' : 'false'); }
      r.appendChild(el('span', 'subc'));
      var t = el('span', 'subt'); t.appendChild(el('span', null, x.t));
      if (!x.done && x.mine) t.appendChild(el('span', 'subn', 'отмечено, не подтверждено'));
      r.appendChild(t);
      if (x.who) r.appendChild(el('span', 'rw', x.who));
      if (tick) r.addEventListener('click', function (e) { e.stopPropagation(); tickSub(p, x); });
      li.appendChild(r); ul.appendChild(li);
    });
    box.appendChild(ul);
    if (m && V.cards) {
      var sb = el('button', 'btn coral small subsend', 'Отправить отметки Леону'); sb.type = 'button';
      sb.addEventListener('click', function (e) { e.stopPropagation(); sendTicks(p); });
      box.appendChild(sb);
    }
    return box;
  }
  function tickText(p) {
    var sb = p.subs || [], tk = sb.filter(function (x) { return !x.done && x.mine; });
    if (!tk.length) return '';
    return sb.some(function (x) { return !x.done && !x.mine; }) ? vy('. Отметил подзадачи: ', '. Отмечены подзадачи: ') + tk.map(function (x) { return (sb.indexOf(x) + 1) + ') ' + x.t; }).join('; ') : '. Подзадачи: все ' + sb.length;
  }
  function sendTicks(p) {
    var t = tickText(p); if (!t) return;
    sendLeon('Шаг ' + V.gOf[p.id].id + '/' + p.id + ' — подзадачи: «' + p.title + '»' + t, vy('Открыл Telegram, нажми «Отправить». Леон получит отметки и подтвердит.', 'Открылся Telegram, нажмите «Отправить». Леон получит отметки и подтвердит.'), vy('Скопировано — отправь Леону, он подтвердит отметки.', 'Скопировано — отправьте Леону, он подтвердит отметки.'));
  }
  function sendLeon(txt, okTg, okCopy) {
    var tg = inbox();
    if (tg) {   // открываем сразу, внутри нажатия, иначе браузер сочтёт окно всплывающим; копия — запасной путь
      copy(txt);
      var a = el('a'); a.href = tg + '?text=' + encodeURIComponent(txt); a.target = '_blank'; a.rel = 'noopener noreferrer';
      document.body.appendChild(a); a.click(); a.remove();
      toast(okTg, 7000);
    } else copy(txt).then(function (ok) { toast(ok ? okCopy : vy('Отправь Леону: ', 'Отправьте Леону: ') + txt, 7000); });
  }
  function tickSub(p, x) {
    var sk = 'nebo.subs.' + D.role, sm = load(sk) || {}, m = sm[p.id] || {};
    if (x.mine) { delete x.mine; delete m[x.id]; } else { x.mine = 1; m[x.id] = Date.now(); }
    if (Object.keys(m).length) sm[p.id] = m; else delete sm[p.id];
    store(sk, sm);
    redrawSubs(p);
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
  function outShow(o) { overlay(); var p = ALLS[o.s]; if (!p) return; if (o.q) redrawSubs(p); else relayout(); }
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
      post({ api: 'pult_mark', token: tok, op: { cid: o.cid, g: o.g, s: o.s, q: o.q, on: o.on, t: o.t } }, function (r) {
        if (!r) return fin('err');
        if (r.ok) return fin(r.st === 'ok' ? 'ok' : r.st === 'no' ? 'no' : 'sent');
        if (r.error === 'login' && !o.re) { o.re = 1; PASS = null; store('nebo.pass.' + D.role, null); flushBusy = 0; return flush(); }
        fin('no', { role: 'это не ваш шаг', full: 'очередь переполнена, повторите позже', login: 'нет доступа на запись' }[r.error] || 'отметка не принята');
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
            if (was !== outLabelKey()) { overlay(); var steps = {}; sent.forEach(function (o) { steps[o.s] = o.q ? (steps[o.s] || 1) : 2; }); if (Object.keys(steps).some(function (k) { return steps[k] === 2; })) relayout(); else Object.keys(steps).forEach(function (k) { if (ALLS[k]) redrawSubs(ALLS[k]); }); }
            if (okN) poll();
          } else if (r && r.error === 'login') { PASS = null; store('nebo.pass.' + D.role, null); }
          if (OUT.some(function (o) { return o.st === 'new'; })) flush(); else watch();
        });
      });
    }, 15000);
  }
  function outLabelKey() { return OUT.map(function (o) { return o.cid + outLabel(o); }).join('|'); }
  window.addEventListener('online', function () { if (D) flush(); });
  document.addEventListener('visibilitychange', function () { if (!document.hidden && D) flush(); });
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

  // ---------- «Готово» от Руслана: отметка на устройстве + текст для Леона ----------
  function canMark(p) { return isLive(p) && isMe(p) && p.state !== 'done' && p.state !== 'review' && !blocked(p); }
  function doneBtn(p) {
    var wrap = el('div', 'markbox');
    if (WR()) return doneBtnW(p, wrap);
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
  function inbox() { return /^https:\/\/t\.me\/[\w]+\/?$/.test(D.inboxUrl || '') ? D.inboxUrl.replace(/\/$/, '') : null; }
  function mark(p) {
    var pk = 'nebo.pend.' + D.role, pend = load(pk) || {};
    pend[p.id] = Date.now(); store(pk, pend);
    sendLeon('Шаг ' + V.gOf[p.id].id + '/' + p.id + ' — готово: «' + p.title + '»' + tickText(p), vy('Открыл Telegram, нажми «Отправить». Подтвержу — звезда загорится.', 'Открылся Telegram, нажмите «Отправить». Леон подтвердит — звезда загорится.'), vy('Скопировано — отправь Леону. Подтвердит, и звезда загорится.', 'Скопировано — отправьте Леону. Подтвердит, и звезда загорится.'));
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
    var p = $('pane');
    renderPane();
    if (p.hidden) { p.hidden = false; void p.offsetWidth; }
    p.classList.add('open');
    app.classList.add('paned');
    $('pnBody').scrollTop = 0;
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
    if (S.pane === 'quests') renderQuests(b);
    else if (S.pane === 'levels') { var lv = S.lev && V.levels.filter(function (l) { return l.n === S.lev; })[0]; if (lv) renderLevel(b, lv); else renderLevels(b); }
    else if (S.pane === 'bots') { if (S.bot) renderBot(b, S.bot); else renderBots(b); }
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
      btn.addEventListener('click', function () { mark(p); });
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
    s.appendChild(el('p', 'mute', 'Всё, что ждёт твоего ответа или действия. Ответ — Леону, пункт закроется здесь.'));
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
    if (botOn(b)) return [b.group === 'team' ? 'в деле' : 'работает', 'on'];
    if (b.state === 'build') return ['собирается · ' + (b.progress || 0) + '%', 'done'];
    return ['впереди', ''];
  }
  function renderBots(b) {
    var B = (D.bots || []).filter(function (x) { return x.group !== 'team'; }), T = (D.bots || []).filter(function (x) { return x.group === 'team'; });
    var on = B.filter(botOn), bad = on.filter(function (x) { return x.fail; }).length;
    var BN = { mertech: 'Mertech', sbg: 'SBG', all: 'Общее' };
    pnHead('Работает само', 'Работает ' + on.length + ' из ' + B.length + (bad ? ' · с ошибкой ' + bad : ''), bad ? '#ff7a59' : '#7dd3c8');
    b.appendChild(el('p', 'mute lead', 'Боты и автоматизации, которые работают без тебя. На каждой карточке видно, тратит ли она лимит. Нажми — увидишь, что делает и где живёт.'));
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
    grid('Боты и автоматизации', B.filter(botOn));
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
  function renderBot(b, id) {
    var x = (D.bots || []).filter(function (q) { return q.id === id; })[0];
    if (!x) { renderBots(b); return; }
    var t = botTag(x);
    pnHead(x.group === 'team' ? 'Отдел' : 'Работает само', x.name, '#7dd3c8');
    var wrap = el('div', 'botin');
    var art = el('div', 'botart'); art.appendChild(artOf(x, true));
    wrap.appendChild(art);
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
    b.appendChild(wrap);
    morph(art);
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
    $('botBtn').classList.toggle('bad', (D.bots || []).some(function (x) { return x.group !== 'team' && botOn(x) && x.fail; }));
    var dash = D.dashUrl && /^https:\/\//.test(D.dashUrl) ? D.dashUrl : null;
    $('dashBtn').hidden = !dash; if (dash) $('dashBtn').href = dash;
    css(document.documentElement, { '--neb': String(0.35 + 0.65 * (V.total ? V.lit / V.total : 1)) });
    leonSay(); netNote();
  }
  $('leon').addEventListener('click', function () { if (!S.dive && V.my && V.my.length) goStep(V.my[0].id); });
  $('qBtn').addEventListener('click', function () { openPane('quests'); });
  $('botBtn').addEventListener('click', function () { openPane('bots'); });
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
  var VER = 'deb83b03e6', verTold = '';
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
