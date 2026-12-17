/* Персонажи ботов и команды. Только рисунок, данных здесь нет.
   window.BotArt.svg(bot, {big}) → готовый SVG-элемент. Фигура берётся из bot.art, нет её — выбирается по id. */
(function () {
  'use strict';
  var O = '#070a1f', uid = 0;

  // ---------- кирпичики ----------
  function at(o) { var s = ''; for (var k in o) if (o[k] != null) s += ' ' + k + '="' + o[k] + '"'; return s; }
  function p(d, f, o) { return '<path' + at(Object.assign({ d: d, fill: f || 'url(#M)', stroke: O, 'stroke-width': 3, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, o)) + '/>'; }
  function c(x, y, r, f, o) { return '<circle' + at(Object.assign({ cx: x, cy: y, r: r, fill: f || 'url(#M)', stroke: O, 'stroke-width': 3 }, o)) + '/>'; }
  function e(x, y, a, b, f, o) { return '<ellipse' + at(Object.assign({ cx: x, cy: y, rx: a, ry: b, fill: f || 'url(#M)', stroke: O, 'stroke-width': 3 }, o)) + '/>'; }
  function r(x, y, w, h, q, f, o) { return '<rect' + at(Object.assign({ x: x, y: y, width: w, height: h, rx: q, fill: f || 'url(#M)', stroke: O, 'stroke-width': 3 }, o)) + '/>'; }
  function g(cls, s, o) { return '<g' + at(Object.assign({ 'class': cls }, o)) + '>' + s + '</g>'; }
  function ln(d, col, w, o) { return p(d, 'none', Object.assign({ stroke: col || 'url(#A)', 'stroke-width': w || 3 }, o)); }
  function limb(d, w, col) { w = w || 10; return ln(d, O, w + 6) + ln(d, col || '#b9c4ee', w) + ln(d, '#eef1ff', w * 0.3, { opacity: .55 }); }
  function hand(x, y, k) { return c(x, y, k || 8, 'url(#A)'); }
  function shine(d) { return ln(d, '#fff', 3, { opacity: .65 }); }
  function star4(x, y, s, f) { return '<path' + at({ d: 'M' + x + ' ' + (y - s) + 'Q' + x + ' ' + y + ' ' + (x + s) + ' ' + y + 'Q' + x + ' ' + y + ' ' + x + ' ' + (y + s) + 'Q' + x + ' ' + y + ' ' + (x - s) + ' ' + y + 'Q' + x + ' ' + y + ' ' + x + ' ' + (y - s) + 'Z', fill: f || '#fff', 'class': 'ba-sp' }) + '/>'; }
  var LIT = { stroke: 'none', fill: 'url(#E)', 'class': 'ba-lit' };
  function eyes(t, y, gap, s) {
    var L = 100 - gap, R = 100 + gap; s = s || 1; var q = '';
    if (t === 'oval') q = e(L, y, 6 * s, 9 * s, null, LIT) + e(R, y, 6 * s, 9 * s, null, LIT) + c(L + 2 * s, y - 3 * s, 2 * s, '#fff', { stroke: 'none' }) + c(R + 2 * s, y - 3 * s, 2 * s, '#fff', { stroke: 'none' });
    if (t === 'happy') q = [L, R].map(function (x) { return ln('M' + (x - 8 * s) + ' ' + (y + 4 * s) + 'Q' + x + ' ' + (y - 9 * s) + ' ' + (x + 8 * s) + ' ' + (y + 4 * s), 'url(#E)', 5 * s, { 'class': 'ba-lit' }); }).join('');
    if (t === 'sharp') q = p('M' + (L - 10 * s) + ' ' + (y - 6 * s) + 'L' + (L + 9 * s) + ' ' + (y + 1 * s) + 'L' + (L + 5 * s) + ' ' + (y + 7 * s) + 'L' + (L - 7 * s) + ' ' + (y + 4 * s) + 'Z', null, LIT) + p('M' + (R + 10 * s) + ' ' + (y - 6 * s) + 'L' + (R - 9 * s) + ' ' + (y + 1 * s) + 'L' + (R - 5 * s) + ' ' + (y + 7 * s) + 'L' + (R + 7 * s) + ' ' + (y + 4 * s) + 'Z', null, LIT);
    if (t === 'bar') q = r(L - 6 * s, y - 4 * s, (R - L) + 12 * s, 8 * s, 4 * s, null, LIT);
    if (t === 'anime') q = [L, R].map(function (x) { return e(x, y, 8 * s, 11 * s, null, LIT) + e(x, y + 2 * s, 4 * s, 6 * s, O, { stroke: 'none' }) + c(x + 3 * s, y - 4 * s, 3 * s, '#fff', { stroke: 'none' }) + c(x - 3 * s, y + 5 * s, 1.6 * s, '#fff', { stroke: 'none' }); }).join('');
    return g('ba-eyes', q);
  }
  function core(x, y, k) { return c(x, y, k, null, { stroke: O, fill: 'url(#E)', 'class': 'ba-core' }); }
  function jet(x, y, w, h) { return g('ba-jet', p('M' + (x - w) + ' ' + y + 'Q' + (x - w * .7) + ' ' + (y + h * .6) + ' ' + x + ' ' + (y + h) + 'Q' + (x + w * .7) + ' ' + (y + h * .6) + ' ' + (x + w) + ' ' + y + 'Z', 'url(#J)', { stroke: 'none' })); }
  function legs(y, k) { k = k || 15; return limb('M' + (100 - k) + ' ' + y + 'V' + (y + 18), 11) + limb('M' + (100 + k) + ' ' + y + 'V' + (y + 18), 11) + p('M' + (100 - k - 13) + ' ' + (y + 30) + 'q0 -14 13 -14q12 0 12 14z', 'url(#A)') + p('M' + (100 + k + 13) + ' ' + (y + 30) + 'q0 -14 -13 -14q-12 0 -12 14z', 'url(#A)'); }

  // ---------- персонажи ----------
  var F = {
    // курьер на колесе с письмом
    courier: { c: ['#ffb27a', '#ff6a3d', '#ffe3cf'], d: function () {
      return g('ba-spin', c(100, 168, 17, '#1a2048') + c(100, 168, 8, 'url(#A)') + ln('M100 153V158M100 178V183M85 168H90M110 168H115', '#8f9be0', 3)) +
        p('M84 138h32l-6 24h-20z', 'url(#A)') + limb('M74 118Q54 124 50 142', 10) + hand(50, 144) +
        p('M70 104q30 -10 60 0l-6 38q-24 8 -48 0z') + p('M70 106l54 34', 'none', { stroke: '#7a3d1e', 'stroke-width': 8 }) +
        r(36, 134, 34, 27, 6, '#8a4a26') + p('M36 142h34', 'none', { stroke: O }) + c(53, 146, 4, 'url(#E)') +
        g('ba-wave', limb('M127 114Q146 106 150 88', 10) + g('', r(132, 58, 46, 32, 5, '#fff7ee') + ln('M134 61l21 16l21 -16', '#ff6a3d', 3) + c(155, 78, 5, '#ff5a3d')) + hand(152, 92)) +
        r(62, 44, 76, 58, 26) + r(70, 60, 60, 32, 15, 'url(#V)') + eyes('oval', 76, 14) +
        p('M58 52q4 -30 42 -30q38 0 42 30z', 'url(#A)') + p('M54 53q46 -14 98 2q-4 9 -16 7q-38 -9 -78 -2z', '#c9441f') + p('M92 26h16v14l-8 6l-8 -6z', 'url(#E)') + shine('M70 42q6 -10 18 -13'); } },
    // парящий шар в наушниках, вокруг волны
    radio: { c: ['#8ff3e4', '#1fa99a', '#d8fff8'], d: function () {
      return jet(100, 150, 15, 34) + g('ba-ring', e(100, 118, 74, 17, 'none', { stroke: 'url(#A)', 'stroke-width': 4, 'stroke-dasharray': '50 14 8 14' })) +
        c(100, 96, 52) + p('M56 122q44 24 88 0q-12 26 -44 26t-44 -26z', 'url(#A)') + e(100, 92, 38, 27, 'url(#V)') + eyes('happy', 90, 16, 1.15) + ln('M92 106q8 7 16 0', 'url(#E)', 3.5) +
        ln('M48 92Q48 34 100 34T152 92', O, 13) + ln('M48 92Q48 34 100 34T152 92', 'url(#A)', 7) + r(32, 78, 21, 38, 10, 'url(#A)') + r(147, 78, 21, 38, 10, 'url(#A)') +
        ln('M100 34V16', O, 7) + ln('M100 34V16', '#b9c4ee', 3) + core(100, 13, 6) +
        g('ba-puls', ln('M116 6q10 7 0 15M84 6q-10 7 0 15', 'url(#E)', 3) + ln('M127 0q17 14 0 27M73 0q-17 14 0 27', 'url(#E)', 3, { opacity: .5 })) + shine('M64 74q7 -14 20 -19') +
        g('ba-wave', p('M150 126h34q6 0 6 6v16q0 6 -6 6h-20l-10 9v-9h-4q-6 0 -6 -6v-16q0 -6 6 -6z', '#f4fffd') + c(158, 140, 3, '#1fa99a', { stroke: 'none' }) + c(167, 140, 3, '#1fa99a', { stroke: 'none' }) + c(176, 140, 3, '#1fa99a', { stroke: 'none' })); } },
    // экран-грудь с графиком
    oracle: { c: ['#ffe08a', '#d99a1e', '#fff6d6'], d: function () {
      return legs(150, 22) + limb('M52 112Q34 120 34 138', 10) + hand(34, 140) +
        r(48, 88, 104, 68, 16) + r(57, 97, 86, 50, 9, 'url(#V)') +
        g('ba-bars', r(66, 124, 11, 17, 3, null, LIT) + r(82, 115, 11, 26, 3, null, LIT) + r(98, 119, 11, 22, 3, null, LIT) + r(114, 106, 11, 35, 3, null, LIT)) + ln('M66 116L84 107L101 111L131 101', '#fff', 2.5, { opacity: .9 }) +
        g('ba-wave', limb('M148 112Q168 104 168 82', 10) + hand(168, 80) + g('ba-float', c(168, 52, 19, '#1a2048', { stroke: 'url(#A)' }) + p('M168 52V35A17 17 0 0 1 184 58Z', 'url(#E)', { stroke: O, 'stroke-width': 2 }))) +
        p('M66 82q-4 -46 34 -46t34 46q-34 12 -68 0z') + p('M72 70q28 -14 56 0v9q-28 9 -56 0z', 'url(#V)') + eyes('bar', 73, 12, .8) + c(122, 70, 13, 'none', { stroke: 'url(#A)', 'stroke-width': 4 }) +
        p('M78 42l-6 -19l15 9l13 -17l13 17l15 -9l-6 19q-22 -9 -44 0z', 'url(#A)') + core(100, 31, 4) + shine('M74 62q2 -10 9 -14'); } },
    // сова-разведчик на полумесяце
    owl: { c: ['#c9a2ff', '#6d3be0', '#efe2ff'], d: function () {
      return p('M34 142Q60 190 122 182Q168 174 176 130Q160 160 118 162Q70 164 34 142Z', 'url(#G)') +
        g('ba-wl', p('M58 92Q22 92 18 140Q34 130 40 140Q46 130 54 142Q62 134 70 140Z', 'url(#A)')) + g('ba-wr', p('M142 92Q178 92 182 140Q166 130 160 140Q154 130 146 142Q138 134 130 140Z', 'url(#A)')) +
        p('M58 80Q52 158 100 160Q148 158 142 80Z') + p('M74 112Q100 100 126 112Q124 148 100 150Q76 148 74 112Z', 'url(#A)') + ln('M84 120l8 7l8 -7l8 7l8 -7M90 134l10 8l10 -8', '#efe2ff', 3, { opacity: .8 }) +
        p('M48 30Q60 44 78 40H122Q140 44 152 30Q156 66 146 86Q124 104 100 98Q76 104 54 86Q44 66 48 30Z') +
        c(76, 68, 23, 'url(#A)') + c(124, 68, 23, 'url(#A)') + c(76, 68, 17, 'url(#V)') + c(124, 68, 17, 'url(#V)') + g('ba-look', c(78, 68, 9, null, LIT) + c(122, 68, 9, null, LIT) + c(81, 65, 3, '#fff', { stroke: 'none' }) + c(125, 65, 3, '#fff', { stroke: 'none' })) +
        p('M92 82h16l-8 15z', 'url(#G)') + ln('M84 160v7M92 161v7M108 161v7M116 160v7', '#f5c451', 5) + shine('M58 46q2 10 0 18'); } },
    // страж со щитом-замком
    vault: { c: ['#8fe39a', '#238a57', '#defff0'], d: function () {
      return legs(148, 25) + p('M54 92h92l8 34q-14 32 -54 32t-54 -32z') + p('M78 98h44l-5 24h-34z', 'url(#A)') +
        c(42, 100, 20, 'url(#A)') + c(158, 100, 20, 'url(#A)') + shine('M32 94q4 -8 12 -9') + limb('M160 116Q170 130 164 146', 13) + hand(163, 148, 11) +
        p('M70 88V58Q72 34 100 34T130 58V88Q100 98 70 88Z') + p('M74 60h52l-5 18h-42z', 'url(#V)') + eyes('sharp', 68, 14, .95) + p('M94 14h12l6 46h-24z', 'url(#A)') + shine('M78 54q3 -10 10 -13') +
        g('ba-float', p('M12 106Q38 106 49 94Q60 106 86 106Q88 156 49 178Q10 156 12 106Z', 'url(#A)') + p('M22 114Q40 113 49 105Q58 113 76 114Q76 148 49 165Q22 148 22 114Z', '#12352a') + ln('M39 132v-7a10 10 0 0 1 20 0v7', 'url(#E)', 5) + r(34, 131, 30, 23, 5, 'url(#E)') + c(49, 141, 3.5, O, { stroke: 'none' }) + ln('M49 142v6', O, 3)); } },
    // казначей: тело-монета
    coin: { c: ['#ffd36b', '#c9741a', '#fff3cf'], d: function () {
      return limb('M84 148V164', 10) + limb('M116 148V164', 10) + p('M70 178q0 -14 14 -14t12 14z', '#5b2f12') + p('M130 178q0 -14 -14 -14t-12 14z', '#5b2f12') +
        limb('M50 112Q32 118 30 100', 10) + hand(30, 97) + c(100, 104, 50, 'url(#A)') + c(100, 104, 41, 'url(#G)') + ln('M66 88A38 38 0 0 1 92 68', '#fff', 4, { opacity: .7 }) +
        r(70, 84, 60, 28, 14, 'url(#V)') + eyes('happy', 97, 14) + ln('M90 124q10 9 20 0', O, 4) + p('M64 62Q100 46 136 62L132 70Q100 56 68 70Z', '#3a1d52') + p('M74 60L78 20Q100 12 122 20L126 60Q100 50 74 60Z', '#57307c') + p('M76 48Q100 38 124 48L126 59Q100 49 74 59Z', 'url(#E)') + shine('M84 26l-2 16') +
        g('ba-wave', limb('M148 108Q166 100 166 82', 10) + hand(166, 80) + g('ba-flip', c(166, 48, 18, 'url(#G)') + p('M166 36l4 8l9 1l-7 6l2 9l-8 -4l-8 4l2 -9l-7 -6l9 -1z', 'url(#A)', { 'stroke-width': 2 }))) + star4(40, 58, 9, '#ffe9a8') + star4(26, 72, 5); } },
    // комета: маленькая ракета
    comet: { c: ['#8cc7ff', '#2f63e6', '#e0f0ff'], d: function () {
      return g('', jet(100, 146, 20, 50) + jet(66, 138, 8, 26) + jet(134, 138, 8, 26) + p('M60 94Q30 112 34 146L64 136Z', 'url(#A)') + p('M140 94Q170 112 166 146L136 136Z', 'url(#A)') +
        p('M100 8Q148 44 142 108Q140 136 128 148H72Q60 136 58 108Q52 44 100 8Z') + p('M100 8Q122 24 133 50Q100 36 67 50Q78 24 100 8Z', 'url(#A)') + p('M72 148q28 -12 56 0l-5 9h-46z', '#1a2048') +
        c(100, 84, 33, 'url(#A)') + c(100, 84, 26, 'url(#V)') + eyes('anime', 83, 11, .85) + ln('M95 99q5 4 10 0', 'url(#E)', 3) + core(100, 130, 6) + shine('M70 74q2 -14 8 -22') +
        limb('M58 112Q42 112 40 96', 8) + hand(40, 94, 7) + limb('M142 112Q158 112 160 96', 8) + hand(160, 94, 7), { transform: 'rotate(14 100 100)' }) + star4(24, 40, 8) + star4(176, 168, 6) + star4(34, 172, 5); } },
    // айдол с кошачьими ушами и микрофоном
    idol: { c: ['#ff9ad5', '#d6319b', '#ffe3f4'], d: function () {
      return p('M54 60Q18 78 24 138Q34 128 40 134Q40 150 50 156Q58 110 66 88Z', 'url(#H)') + p('M146 60Q182 78 176 138Q166 128 160 134Q160 150 150 156Q142 110 134 88Z', 'url(#H)') +
        limb('M90 146V168', 9) + limb('M110 146V168', 9) + p('M78 180q0 -16 12 -16q10 0 9 16z', 'url(#A)') + p('M122 180q0 -16 -12 -16q-10 0 -9 16z', 'url(#A)') +
        p('M80 104h40l18 42q-38 16 -76 0z', 'url(#A)') + p('M80 104h40l4 20h-48z') + p('M62 146q38 16 76 0l3 8q-41 17 -82 0z', '#fff') + r(88, 108, 24, 18, 6, '#2a0f3a') + c(100, 117, 6, 'url(#E)') +
        limb('M78 110Q62 116 60 130', 8) + hand(60, 132, 7) +
        p('M62 34L58 4L86 20Z', 'url(#H)') + p('M138 34L142 4L114 20Z', 'url(#H)') + p('M66 26l-2 -13l12 7z', '#ffd9ef', { 'stroke-width': 0 }) + p('M134 26l2 -13l-12 7z', '#ffd9ef', { 'stroke-width': 0 }) +
        c(100, 58, 44, 'url(#H)') + p('M64 60Q66 34 100 34T136 60Q136 96 100 98Q64 96 64 60Z', '#fff1ea') + eyes('anime', 69, 17, 1.05) + ln('M94 86q6 6 12 0', '#c22f7c', 3) + e(72, 82, 6, 3, '#ff9ab8', { stroke: 'none' }) + e(128, 82, 6, 3, '#ff9ab8', { stroke: 'none' }) +
        p('M58 62Q54 18 100 16Q146 18 142 62Q134 54 130 42Q122 56 108 44Q102 58 88 44Q78 58 72 46Q68 58 58 62Z', 'url(#H)') + shine('M76 28q10 -7 22 -6') + r(47, 54, 14, 26, 7, 'url(#E)') + r(139, 54, 14, 26, 7, 'url(#E)') + ln('M54 78Q58 94 78 92', O, 4) + c(80, 92, 4, 'url(#E)') +
        g('ba-wave', limb('M122 110Q142 112 150 98', 8) + hand(150, 96, 7) + p('M138 56h38q6 0 6 6v18q0 6 -6 6h-20l-10 9v-9h-8q-6 0 -6 -6v-18q0 -6 6 -6z', '#fff') + p('M157 80l-9 -9a5.5 5.5 0 0 1 9 -6a5.5 5.5 0 0 1 9 6z', '#ff3d8f', { 'stroke-width': 0 })); } },
    // птица с бумажными крыльями
    plane: { c: ['#8fe0ff', '#1c8fd6', '#e4f8ff'], d: function () {
      return g('ba-wl', p('M66 92L4 62L34 110L24 132Z', '#f3fbff') + p('M66 92L34 110L24 132Z', '#a9d8f2')) + g('ba-wr', p('M134 92L196 62L166 110L176 132Z', '#f3fbff') + p('M134 92L166 110L176 132Z', '#a9d8f2')) +
        p('M80 150L100 190L120 150Z', 'url(#A)') + p('M62 78Q58 160 100 164Q142 160 138 78Z', 'url(#A)') + p('M76 104Q100 92 124 104Q124 148 100 152Q76 148 76 104Z', '#f3fbff') +
        p('M58 72Q58 26 100 26T142 72Q142 100 100 102Q58 100 58 72Z', 'url(#A)') + p('M100 28L92 6L106 16L114 4L112 30Z', 'url(#A)') + p('M68 72Q72 48 100 56Q128 48 132 72Q130 94 100 96Q70 94 68 72Z', '#f3fbff') + eyes('anime', 72, 16, .95) + p('M91 82h18l-9 12z', 'url(#G)') + shine('M70 46q6 -9 16 -12') +
        p('M84 118l34 -13l-8 30l-10 -9l-6 7v-11z', 'url(#A)', { 'stroke-width': 2.5 }); } },
    // лев в плаще: руководитель
    lion: { c: ['#ffdf7d', '#e08a12', '#fff5d0'], d: function () {
      return p('M62 100Q26 140 34 182Q100 166 166 182Q174 140 138 100Z', '#a11f3c') + p('M62 100Q44 140 46 176Q60 172 70 172Z', '#d8395a') + legs(150, 16) +
        p('M68 104h64l-7 44q-25 10 -50 0z') + p('M84 106h32l-16 26z', 'url(#A)') + core(100, 116, 6) + c(62, 110, 13, 'url(#A)') + c(138, 110, 13, 'url(#A)') +
        limb('M58 118Q46 134 62 144', 9) + hand(64, 144) +
        g('ba-mane', p('M100 4L114 18L132 10L137 30L157 30L153 50L171 58L158 73L168 91L148 95L147 114L128 108L114 122L100 110L86 122L72 108L53 114L52 95L32 91L42 73L29 58L47 50L43 30L63 30L68 10L86 18Z', 'url(#A)')) +
        c(60, 38, 10, '#7a3d08') + c(140, 38, 10, '#7a3d08') + p('M62 64Q64 30 100 30T138 64Q138 100 100 104Q62 100 62 64Z') + p('M70 58Q100 46 130 58V74Q100 84 70 74Z', 'url(#V)') + eyes('sharp', 65, 15) + p('M92 82h16l-8 9z', '#7a3d08') + ln('M100 91v4q-5 5 -11 2M100 95q5 5 11 2', '#7a3d08', 3) +
        p('M78 28L74 4L89 14L100 -2L111 14L126 4L122 28Q100 20 78 28Z', 'url(#E)') + c(100, 14, 3.5, '#d8395a', { 'stroke-width': 2 }) +
        g('ba-wave', limb('M140 118Q160 116 164 96', 9) + ln('M166 148V52', O, 9) + ln('M166 148V52', '#ffe9a8', 4) + g('ba-core', star4(166, 46, 17, '#fff3c0')) + hand(165, 96)); } },
    // циклоп с лупой
    lens: { c: ['#7df0d5', '#15897f', '#d9fff6'], d: function () {
      return legs(148, 17) + limb('M68 118Q48 124 46 140', 9) + r(26, 136, 34, 26, 4, '#f3fffb') + ln('M32 154l7 -8l6 5l9 -10', '#15897f', 3) + hand(50, 140, 7) +
        p('M66 108h68l-8 42q-26 8 -52 0z', 'url(#A)') + p('M80 110h40l-6 22h-28z') + ln('M90 118h20M90 125h13', '#15897f', 3) +
        r(54, 32, 92, 72, 34) + c(100, 68, 30, 'url(#A)') + c(100, 68, 23, 'url(#V)') + g('ba-look', c(100, 68, 12, null, LIT) + c(100, 68, 5, O, { stroke: 'none' }) + c(105, 62, 4, '#fff', { stroke: 'none' })) + p('M64 34Q82 18 100 26Q118 18 136 34L128 44Q100 32 72 44Z', 'url(#A)') + r(44, 56, 14, 26, 6, 'url(#A)') + r(142, 56, 14, 26, 6, 'url(#A)') + shine('M64 56q4 -12 12 -16') +
        g('ba-wave', limb('M132 118Q152 122 158 112', 9) + ln('M156 118L166 100', O, 13) + ln('M156 118L166 100', '#8a5a2a', 7) + c(174, 80, 20, '#bff8ee66', { stroke: O, 'stroke-width': 11 }) + c(174, 80, 20, 'none', { stroke: 'url(#A)', 'stroke-width': 5 }) + ln('M163 76q3 -8 10 -9', '#fff', 3) + hand(157, 114, 8)); } },
    // лучник с мишенью
    archer: { c: ['#7fb0ff', '#2b4fd0', '#dfeaff'], d: function () {
      return p('M70 98Q44 130 50 170Q72 158 84 162Z', '#1d2f86') + legs(148, 15) + p('M70 102h60l-8 46q-22 8 -44 0z', 'url(#A)') + p('M72 104L118 146', 'none', { stroke: '#8a5a2a', 'stroke-width': 7 }) + core(100, 122, 6) +
        p('M58 78Q50 20 100 12Q122 4 138 14Q130 18 130 24Q148 44 142 78Q122 98 100 98T58 78Z', 'url(#A)') + p('M68 70Q70 40 100 38T132 70Q126 90 100 91T68 70Z', 'url(#V)') + eyes('sharp', 66, 15, 1.1) + ln('M68 70Q70 40 100 38T132 70', '#dfeaff', 3, { opacity: .8 }) + shine('M68 38q8 -13 22 -16') +
        g('ba-wave', limb('M128 112Q146 112 158 106', 9) + ln('M150 44Q196 104 150 166', O, 11) + ln('M150 44Q196 104 150 166', 'url(#E)', 5) + ln('M150 44L120 106L150 166', '#fff', 1.8, { opacity: .8 }) + ln('M112 106H186', O, 7) + ln('M112 106H186', '#f5c451', 3) + p('M184 97l14 9l-14 9z', '#ff7a59') + hand(172, 106, 7) + hand(120, 106, 7)) +
        limb('M72 112Q60 124 70 130', 9) + c(30, 62, 20, '#fff') + c(30, 62, 13, '#ff5a5a') + c(30, 62, 6, '#fff') + ln('M30 62L46 46', '#f5c451', 4); } },
    // пилот с мегафоном и ранцем
    pilot: { c: ['#ffb45e', '#e0531a', '#ffe9cf'], d: function () {
      return jet(58, 150, 9, 34) + jet(142, 150, 9, 34) + r(46, 96, 24, 56, 10, '#4a5596') + r(130, 96, 24, 56, 10, '#4a5596') + limb('M88 146L82 168', 11) + limb('M112 146L120 166', 11) + p('M68 180q2 -15 14 -14q12 1 10 15z', 'url(#A)') + p('M132 178q0 -15 -12 -14q-12 2 -9 15z', 'url(#A)') +
        p('M70 102h60l-6 46q-24 8 -48 0z') + p('M70 102h60l-3 18h-54z', 'url(#A)') + r(90, 126, 20, 12, 4, 'url(#E)') +
        c(100, 62, 42) + p('M58 62Q58 20 100 20T142 62L134 54Q100 38 66 54Z', 'url(#A)') + p('M64 62Q100 46 136 62Q136 84 118 86Q108 86 100 78Q92 86 82 86Q64 84 64 62Z', 'url(#V)') + eyes('oval', 69, 18, .85) + ln('M66 84q34 18 68 0', '#8a5a2a', 5) + shine('M70 40q7 -10 18 -13') + p('M96 20q4 -16 24 -14q-8 4 -6 10z', 'url(#E)') +
        g('ba-wave', limb('M72 112Q52 116 46 102', 9) + p('M60 84L22 62Q8 84 16 108L58 102Z', 'url(#E)') + e(18, 85, 8, 24, '#7a2a08', { transform: 'rotate(-8 18 85)' }) + g('ba-puls', ln('M4 70q-8 14 0 30', 'url(#E)', 3)) + hand(50, 102, 8)) + limb('M130 114Q148 122 142 136', 9) + hand(141, 138, 8); } },
    // художник в берете
    artist: { c: ['#f6a5ff', '#9a3ae0', '#fbe4ff'], d: function () {
      return legs(148, 15) + p('M68 102h64l6 48q-38 12 -76 0z', '#f4f0ff') + p('M78 102h44l3 40q-25 8 -50 0z', 'url(#A)') + c(88, 128, 5, '#ffd257', { 'stroke-width': 2 }) + c(101, 133, 5, '#5ee0c9', { 'stroke-width': 2 }) + c(113, 125, 4, '#ff6f91', { 'stroke-width': 2 }) +
        p('M62 64Q60 36 100 34T138 64Q140 98 100 100T62 64Z') + p('M70 62Q100 52 130 62Q130 86 100 88T70 62Z', 'url(#V)') + eyes('happy', 72, 14, 1.1) + p('M52 42Q44 14 92 12Q146 8 150 34Q150 50 120 46Q84 42 60 52Q52 52 52 42Z', 'url(#A)') + ln('M96 12q2 -10 10 -10', O, 6) + ln('M96 12q2 -10 10 -10', 'url(#A)', 3) + shine('M64 28q8 -7 20 -8') +
        limb('M68 110Q48 112 42 124', 9) + p('M8 128Q10 104 38 106Q66 110 62 132Q58 146 44 140Q36 138 38 148Q34 158 20 152Q6 144 8 128Z', '#c98a4b') + c(22, 122, 5, '#ff6f91', { 'stroke-width': 2 }) + c(36, 116, 5, '#ffd257', { 'stroke-width': 2 }) + c(50, 122, 5, '#5ee0c9', { 'stroke-width': 2 }) + c(20, 138, 5, '#7fb0ff', { 'stroke-width': 2 }) +
        g('ba-wave', limb('M132 110Q152 110 156 94', 9) + ln('M152 108L172 48', O, 9) + ln('M152 108L172 48', '#c98a4b', 4) + p('M166 50Q164 30 182 18Q186 40 178 54Z', 'url(#E)') + hand(157, 94, 8)) + g('ba-float', ln('M150 22q-12 -14 -24 -8', '#5ee0c9', 4) + star4(188, 78, 7, '#ffd257')); } },
    // оператор: голова-камера и хлопушка
    camera: { c: ['#ff9a94', '#cf2740', '#ffe2df'], d: function () {
      return legs(148, 16) + p('M70 106h60l-6 42q-24 8 -48 0z', 'url(#A)') + p('M84 108h32l-4 18h-24z') + core(100, 117, 5) +
        c(78, 26, 18, '#2a3168') + c(78, 26, 6, 'url(#A)') + c(118, 24, 22, '#2a3168') + c(118, 24, 7, 'url(#A)') + g('ba-dots', c(78, 15, 3, '#9aa6e8', { stroke: 'none' }) + c(68, 31, 3, '#9aa6e8', { stroke: 'none' }) + c(88, 31, 3, '#9aa6e8', { stroke: 'none' }) + c(118, 10, 3.5, '#9aa6e8', { stroke: 'none' }) + c(106, 31, 3.5, '#9aa6e8', { stroke: 'none' }) + c(130, 31, 3.5, '#9aa6e8', { stroke: 'none' })) +
        r(50, 42, 100, 60, 14) + p('M150 58l22 -12v52l-22 -12z', 'url(#A)') + r(60, 52, 78, 40, 12, 'url(#V)') + eyes('oval', 72, 17, .95) + c(142, 50, 4, '#ff3d4f', { 'class': 'ba-core', 'stroke-width': 1.5 }) + shine('M58 54q1 -5 7 -6') +
        limb('M130 116Q150 122 150 138', 9) + hand(150, 140, 8) +
        g('ba-wave', limb('M70 114Q52 116 42 108', 9) + r(6, 98, 50, 34, 5, '#1a2048') + ln('M14 112h34M14 121h22', '#8f9be0', 3) + g('ba-clap', p('M6 96L54 84L56 94L8 106Z', '#fff') + p('M16 94l8 -2l4 8l-8 2zM34 89l8 -2l4 8l-8 2z', O, { 'stroke-width': 0 }), {}) + hand(50, 114, 7)); } },
    // писарь с пером и свитком
    scribe: { c: ['#9fd0ff', '#4a6be8', '#e8f2ff'], d: function () {
      return p('M64 100Q44 148 52 176Q100 188 148 176Q156 148 136 100Z', 'url(#A)') + p('M86 100h28l10 78q-24 4 -48 0z', '#eef4ff') + ln('M92 122h16M91 134h19M90 146h14', '#4a6be8', 3) +
        p('M60 66Q58 28 100 28T140 66Q140 100 100 102T60 66Z') + p('M68 62Q100 50 132 62Q132 86 100 88T68 62Z', 'url(#V)') + c(84, 71, 14, 'none', { stroke: '#f5c451', 'stroke-width': 3.5 }) + c(116, 71, 14, 'none', { stroke: '#f5c451', 'stroke-width': 3.5 }) + ln('M98 71h4', '#f5c451', 3.5) + eyes('oval', 72, 16, .7) + p('M58 52Q62 14 106 18Q146 20 142 52Q122 34 100 40T58 52Z', 'url(#A)') + shine('M74 34q8 -8 20 -8') +
        limb('M66 112Q46 118 42 130', 9) + r(14, 112, 46, 50, 4, '#fff6df') + e(37, 112, 25, 6, '#e8cf96') + e(37, 162, 25, 6, '#e8cf96') + ln('M22 126h28M22 136h28M22 146h18', '#b98b3a', 3) + hand(58, 134, 7) +
        g('ba-wave', limb('M134 112Q152 114 158 104', 9) + p('M152 116Q148 66 190 22Q196 72 164 100Z', '#f4f8ff') + ln('M152 116Q164 72 188 26', '#4a6be8', 2.5) + ln('M164 88l14 -4M168 74l14 -6', '#9fb8ff', 2) + hand(156, 106, 8)); } },
    // ведущий: голова-микрофон
    mic: { c: ['#a8f07a', '#3f9e2f', '#ecffdc'], d: function () {
      return legs(148, 15) + p('M72 108h56l-5 40q-23 8 -46 0z', 'url(#A)') + p('M88 108h24l-12 12z', '#fff') + p('M100 118l-14 -7v14zM100 118l14 -7v14z', '#ff5a5a', { 'stroke-width': 2.5 }) +
        r(80, 88, 40, 18, 6, '#4a5596') + p('M58 58Q58 8 100 8T142 58Q142 92 100 92T58 58Z') + ln('M66 34h68M62 48h76M78 18l-8 24M100 12v30M122 18l8 24', '#7f8bcd', 2.5, { opacity: .75 }) + p('M62 54Q100 44 138 54Q138 82 100 84T62 54Z', 'url(#V)') + eyes('happy', 65, 16, 1.05) + ln('M92 76q8 6 16 0', 'url(#E)', 3) + r(52, 84, 96, 9, 4, 'url(#A)') + shine('M72 26q5 -7 12 -9') +
        limb('M72 116Q52 120 46 108', 9) + hand(45, 106) + g('ba-puls', ln('M36 44q-14 14 0 30M22 34q-22 24 0 50', 'url(#E)', 4) + ln('M164 44q14 14 0 30M178 34q22 24 0 50', 'url(#E)', 4)) +
        g('ba-wave', limb('M128 116Q146 122 156 112', 9) + r(142, 94, 30, 48, 6, '#1a2048') + r(146, 99, 22, 34, 3, 'url(#E)') + p('M153 109l10 7l-10 7z', O, { 'stroke-width': 0 }) + hand(146, 122, 7)); } },
    // механик в капюшоне с ключом
    smith: { c: ['#a6a8ff', '#4b3fd8', '#e8e6ff'], d: function () {
      return legs(148, 19) + p('M60 104h80l-8 46q-32 10 -64 0z', '#2b2f74') + p('M84 106h32v42q-16 4 -32 0z') + ln('M92 118l-5 6l5 6M108 118l5 6l-5 6M102 116l-4 16', '#4b3fd8', 3) + c(58, 112, 14, 'url(#A)') + c(142, 112, 14, 'url(#A)') +
        p('M50 84Q42 12 100 10T150 84Q134 106 100 106T50 84Z', '#2b2f74') + p('M50 84Q42 12 100 10', 'none', { stroke: 'url(#A)', 'stroke-width': 4 }) + p('M64 72Q62 34 100 32T136 72Q130 96 100 97T64 72Z', 'url(#V)') + eyes('bar', 66, 14, .95) + g('ba-code', ln('M78 82h12M95 82h22', 'url(#E)', 3)) +
        limb('M56 120Q40 130 44 144', 11) + g('ba-float', r(18, 136, 46, 30, 4, '#1a2048') + r(22, 140, 38, 22, 2, 'url(#V)', { 'stroke-width': 1 }) + ln('M27 147h14M27 154h22M45 147h8', 'url(#E)', 2.5)) + hand(46, 168, 7) +
        g('ba-wave', limb('M144 118Q162 112 160 92', 11) + ln('M160 112V50', O, 15) + ln('M160 112V50', '#b9c4ee', 9) + p('M146 46Q140 26 154 16V34H166V16Q180 26 174 46Q168 56 160 56T146 46Z') + hand(160, 92, 9)) + star4(182, 70, 6, '#ffd257'); } },
    // маг с книгой
    wizard: { c: ['#d0a8ff', '#5f35c8', '#f1e6ff'], d: function () {
      return p('M66 98Q40 150 46 178Q72 168 84 180Q100 168 116 180Q128 168 154 178Q160 150 134 98Z', 'url(#A)') + p('M88 98h24l6 74l-18 -4l-18 4z', '#2a1a5e') + core(100, 124, 6) + ln('M100 138v20', '#f5c451', 3) +
        p('M66 70Q66 46 100 46T134 70Q134 100 100 102T66 70Z') + p('M72 66Q100 56 128 66Q128 86 100 88T72 66Z', 'url(#V)') + eyes('oval', 74, 13, .85) + p('M82 92Q100 86 118 92Q116 122 100 134Q84 122 82 92Z', '#f3efff') + ln('M92 104l4 14M108 104l-4 14', '#b7a6e8', 2.5) +
        p('M42 56Q100 30 158 56Q154 66 140 62Q100 46 60 62Q46 66 42 56Z', '#3b2390') + p('M64 48Q76 14 128 -2Q116 14 136 48Q100 32 64 48Z', 'url(#A)') + p('M66 44Q100 30 134 44L136 51Q100 36 63 51Z', 'url(#G)') + star4(102, 25, 8, '#ffe9a8') + shine('M82 28q4 -8 12 -13') +
        limb('M66 112Q46 116 42 128', 9) + hand(42, 130, 7) + g('ba-float', p('M2 138Q18 128 34 138Q50 128 66 138V168Q50 158 34 168Q18 158 2 168Z', '#fff6df') + ln('M34 138V168', '#b98b3a', 3) + ln('M10 144q8 -4 17 0M10 152q8 -4 17 0M41 144q8 -4 17 0M41 152q8 -4 17 0', '#b98b3a', 2)) + g('ba-puls', star4(34, 118, 7, '#ffe9a8') + star4(18, 108, 4) + star4(52, 106, 5, '#d0a8ff')) +
        g('ba-wave', limb('M134 112Q152 112 160 100', 9) + ln('M164 172L158 66', O, 9) + ln('M164 172L158 66', '#b98b3a', 4) + c(157, 54, 13, 'url(#E)', { 'class': 'ba-core' }) + hand(160, 100, 8)); } }
  };
  var KEYS = Object.keys(F);
  function pick(b) {
    if (b.art && F[b.art]) return b.art;
    var h = 0, s = String(b.id || ''); for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 9973;
    return KEYS[h % KEYS.length];
  }

  // ---------- сборка ----------
  function make(b, o) {
    o = o || {};
    var f = F[pick(b)], n = 'ba' + (++uid) + '-', k = f.c, st = b.state === 'on' || b.state === 'build' ? b.state : 'off';
    var grad = function (id, a, m, z) { return '<linearGradient id="' + id + '" x1="0" y1="0" x2=".35" y2="1"><stop offset="0" stop-color="' + a + '"/><stop offset=".5" stop-color="' + m + '"/><stop offset="1" stop-color="' + z + '"/></linearGradient>'; };
    var defs = '<defs>' + grad('M', '#ffffff', '#cdd6f7', '#7c89c9') + grad('A', k[0], k[1], k[1]) + grad('H', k[2], k[0], k[1]) + grad('V', '#232a63', '#0d1238', '#080b24') + grad('G', '#fff1b8', '#f5c451', '#c98613') +
      '<radialGradient id="E" cx=".45" cy=".4" r=".7"><stop offset="0" stop-color="#fff"/><stop offset=".45" stop-color="' + k[2] + '"/><stop offset="1" stop-color="' + k[0] + '"/></radialGradient>' +
      '<linearGradient id="J" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff"/><stop offset=".35" stop-color="' + k[0] + '"/><stop offset="1" stop-color="' + k[1] + '" stop-opacity="0"/></linearGradient>' +
      '<radialGradient id="B"><stop offset="0" stop-color="' + k[0] + '" stop-opacity=".5"/><stop offset=".55" stop-color="' + k[1] + '" stop-opacity=".18"/><stop offset="1" stop-color="' + k[1] + '" stop-opacity="0"/></radialGradient>';
    var body = f.d(), pr = Math.max(0, Math.min(100, b.progress == null ? 0 : b.progress)), y = 190 - 1.9 * pr, fig;
    if (st === 'build') defs += '<clipPath id="C"><rect x="-20" y="' + y + '" width="240" height="' + (220 - y) + '"/></clipPath><clipPath id="D"><rect x="-20" y="-20" width="240" height="' + (y + 20) + '"/></clipPath>';
    defs += '</defs>';
    if (st === 'build') fig = g('ba-ghost', body, { 'clip-path': 'url(#D)' }) + g('', body, { 'clip-path': 'url(#C)' }) + g('ba-scan', '<path' + at({ d: 'M22 ' + y + 'H178', stroke: k[2], 'stroke-width': 2.5, 'stroke-linecap': 'round', fill: 'none' }) + '/>' + star4(40, y, 6) + star4(156, y, 7) + star4(98, y, 5));
    else fig = st === 'off' ? g('ba-ghost', body) : body;
    var s = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-6 -12 212 220" class="bart ba-' + st + (o.big ? ' big' : '') + '" aria-hidden="true">' + defs +
      '<circle cx="100" cy="98" r="104" fill="url(#B)" class="ba-aura"/>' + '<ellipse cx="100" cy="190" rx="54" ry="9" fill="' + k[1] + '" opacity=".35" class="ba-sh"/><ellipse cx="100" cy="190" rx="40" ry="6" fill="none" stroke="' + k[0] + '" stroke-width="1.5" opacity=".7" class="ba-sh"/>' +
      g('ba-bg', star4(14, 24, 5, k[2]) + star4(188, 12, 6, k[0]) + star4(192, 178, 4) + star4(6, 190, 4, k[0])) + g('ba-fig', fig) + '</svg>';
    // у каждой картинки свои id, иначе цвета соседей перепутаются
    s = s.replace(/id="([A-Z])"/g, 'id="' + n + '$1"').replace(/url\(#([A-Z])\)/g, 'url(#' + n + '$1)');
    var el = document.importNode(new DOMParser().parseFromString(s, 'image/svg+xml').documentElement, true);
    el.style.setProperty('--dl', '-' + (uid * 0.37 % 4).toFixed(2) + 's');
    return el;
  }
  window.BotArt = { svg: make, names: KEYS };
})();
