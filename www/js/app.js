/* Kouprey Cards UI and table controller. Solo/host: this device runs the rules. Joiner: it only draws the views it is sent. */
(() => {
'use strict';
const $ = s => document.querySelector(s);
const app = $('#app');
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

const DEF = { theme: 'black', accent: '#e8a531', hi: '#37d6a3', sound: true, vibrate: true, motion: true, four: false, large: false, khmer: true,
  name: 'Player', target: 10, level: 1, speed: 'normal', players: {}, rules: {} };
let cfg = Object.assign({}, DEF, read('kk-cfg', {}));
let stats = read('kk-stats', {});

const params = new URLSearchParams(location.search);
const JOIN = params.get('join');
const Host = window.Capacitor?.isNativePlatform?.() ? window.Capacitor.Plugins.KoupreyHost : null;

let screen = 'home', table = null, view = null, timer = null, sel = [], rows = null, rowsKey = '', active = 0, seen = new Set(), recorded = '';
let lan = null, ws = null, lobby = null;
const BOTS = ['Sophea', 'Dara', 'Bopha', 'Vibol', 'Chantou'];

/* ---------- look, sound ---------- */
function applyCfg() {
  const d = document.documentElement;
  d.dataset.theme = cfg.theme;
  d.style.setProperty('--accent', cfg.accent);
  d.style.setProperty('--hi', cfg.hi);
  d.classList.toggle('calm', !cfg.motion);
  d.classList.toggle('four', cfg.four);
  d.classList.toggle('large', cfg.large);
  document.querySelector('meta[name=theme-color]').content = cfg.theme === 'light' ? '#f7f2e8' : cfg.theme === 'dark' ? '#14181f' : '#000000';
  write('kk-cfg', cfg);
}
let ac;
function beep(kind) {
  if (cfg.vibrate && navigator.vibrate && kind !== 'card') navigator.vibrate(kind === 'win' ? [40, 60, 90] : 25);
  if (!cfg.sound) return;
  try {
    ac = ac || new AudioContext();
    const notes = { card: [320], turn: [660], win: [523, 659, 784, 1047], lose: [330, 262], tap: [440] }[kind];
    notes.forEach((f, i) => {
      const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + i * .11;
      o.type = kind === 'card' ? 'triangle' : 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(.12, t); g.gain.exponentialRampToValueAtTime(.001, t + .16);
      o.connect(g).connect(ac.destination); o.start(t); o.stop(t + .17);
    });
  } catch {}
}
function confetti() {
  if (!cfg.motion) return;
  const cv = $('#fx'), x = cv.getContext('2d');
  cv.width = innerWidth; cv.height = innerHeight;
  const cols = [cfg.accent, cfg.hi, '#ff6b81', '#7aa7ff', '#fff2a8'];
  const bits = Array.from({ length: 140 }, () => ({ x: innerWidth / 2, y: innerHeight * .4, vx: (Math.random() - .5) * 13, vy: -Math.random() * 13 - 2, c: cols[Math.random() * cols.length | 0], r: Math.random() * 6 }));
  let n = 0;
  (function step() {
    x.clearRect(0, 0, cv.width, cv.height);
    bits.forEach(b => { b.x += b.vx; b.y += b.vy; b.vy += .32; b.r += .15; x.fillStyle = b.c; x.save(); x.translate(b.x, b.y); x.rotate(b.r); x.fillRect(-4, -6, 8, 12 * Math.abs(Math.cos(b.r))); x.restore(); });
    if (++n < 130) requestAnimationFrame(step); else x.clearRect(0, 0, cv.width, cv.height);
  })();
}
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => t.hidden = true, 2600); }

/* ---------- pictures: use the PNGs if present, otherwise the built-in emblem ---------- */
function pictures(root = document) {
  root.querySelectorAll('[data-emblem],[data-small]').forEach(el => {
    if (el.firstChild) return;
    const img = new Image();
    img.alt = ''; img.src = el.hasAttribute('data-small') ? 'icon.png' : 'icon.png';
    img.onerror = () => { el.innerHTML = '<svg viewBox="0 0 100 100"><use href="#emblem"/></svg>'; };
    el.appendChild(img);
  });
}

/* ---------- cards ---------- */
const RANK = r => ({ 11: 'J', 12: 'Q', 13: 'K', 14: 'A' }[r] || r);
const SUIT = ['spades', 'clubs', 'diamonds', 'hearts'];
function card(c, extra = '', attrs = '') {
  if (c < 0) return `<span class="card back ${extra}" ${attrs}><svg viewBox="0 0 100 100"><use href="#emblem"/></svg></span>`;
  const r = RANK(KK.rk(c)), s = KK.su(c), pip = `<svg class="pip"><use href="#s${s}"/></svg>`;
  return `<button class="card su${s} ${extra}" ${attrs} aria-label="${r} of ${SUIT[s]}"><b>${r}</b>${pip}<svg class="center"><use href="#s${s}"/></svg></button>`;
}

/* ---------- text ---------- */
const HELP = {
  sikhu: ['Everyone first puts down their pairs. The dealer has one extra card.', 'The leader plays any card. Anyone holding the same rank taps it; the first one wins the lead.', 'If nobody matches, a card is flipped from the deck for everyone else to match.', 'Match with your last card to win the round.'],
  catte: ['Six cards each. In tricks 1 to 4, beat with a higher card of the same suit, or pass a card face down.', 'After trick 4, anyone who won no trick is out.', 'Winning trick 6 wins the round. Winning all of the first four wins at once.', 'Instant wins (can be turned off): four of a kind, six of one suit, or all cards 6 and under.'],
  kabhay: ['Get rid of your 13 cards. Order: 3 up to A, then 2. Suits: spade, club, diamond, heart.', 'Play singles, pairs, triples, fours, straights, or runs of pairs. Beat with the same shape, only higher.', 'Four of a kind or three pairs in a row chop a single 2. Chopping 2s moves points (black 1, red 2).', 'Aob (two pairs in a row) and same-suit straights beating mixed straights are options in Settings.'],
  sabsam: ['Arrange 13 cards into Front (3), Middle (5) and Back (5).', 'Back must be at least as strong as Middle, Middle at least as strong as Front.', 'Compare rows with each opponent. Win more rows for 1 point, all three for 2.', 'All 13 ranks (Dragon) wins big.'],
  pok: ['Beat the dealer. A is 1, tens and faces are 0, only the last digit counts.', 'Two cards making 8 or 9 is Pok and shows at once. Otherwise you may draw one card.', 'Matching suit or rank, and special three-card hands, multiply your points.', 'The dealer moves each round. No betting, only points.'],
  ongdo: ['Kouprey house rules. Six cards split into a Top 3 and a Bottom 3.', 'A is 1, tens and faces are 0, only the last digit counts.', 'Three of a kind beats three faces, which beats points. Bottom must not be weaker than Top.', 'One point for the best Top, one for the best Bottom, plus one for both.'],
  ongkalo: ['Stand-in practice rules, not yet checked with Cambodian players.', 'Five cards: choose 3 that add to 10, 20 or 30 (faces count 10) as your base.', 'The other 2 give your score. A last digit of 0 is the best.', 'Highest hand takes the point; a Full ten takes two.']
};
const NOTE = { ongdo: 'house rules', ongkalo: 'practice rules' };

/* ---------- table controller (solo and host) ---------- */
const isBot = i => { const p = table.seats[i]; return p.type === 'bot' || (p.type === 'remote' && p.conn === null); };
function newTable(gameId, seats) {
  table = { id: Date.now(), gameId, seats, scores: seats.map(() => 0), target: cfg.target, round: -1, lastWinner: null, s: null, matchWinner: null };
  nextRound();
}
function nextRound() {
  const g = KK.G[table.gameId];
  if (table.matchWinner !== null) { table.scores = table.scores.map(() => 0); table.matchWinner = null; table.id = Date.now(); }
  table.round++;
  table.s = g.deal(table.seats.length, { round: table.round, lastWinner: table.lastWinner, opts: { ...g.opts, ...(cfg.rules[table.gameId] || {}) } });
  table.scored = false;
  update();
}
function act(seat, action) {
  if (!table || !table.s || !KK.G[table.gameId].act(table.s, seat, action)) return false;
  update(); return true;
}
function viewFor(seat) {
  const g = KK.G[table.gameId], s = table.s;
  return Object.assign(g.view(s, seat), { game: table.gameId, seat, id: table.id, round: table.round, scores: table.scores, target: table.target,
    names: table.seats.map((p, i) => p.name + (isBot(i) && p.type === 'remote' ? ' (away)' : '')), matchWinner: table.matchWinner,
    over: s.over && { points: s.over.points, winners: s.over.winners, text: s.over.text, reveal: s.over.reveal } });
}
function update() {
  clearTimeout(timer);
  const s = table.s;
  if (s.over && !table.scored) {
    table.scored = true;
    s.over.points.forEach((p, i) => table.scores[i] += p);
    if (s.over.winners.length) table.lastWinner = s.over.winners[0];
    const top = Math.max(...table.scores), lead = table.scores.filter(x => x === top).length;
    if (top >= table.target && lead === 1) table.matchWinner = table.scores.indexOf(top);
  }
  table.seats.forEach((p, i) => { if (p.type === 'remote' && p.conn !== null) send(p.conn, { t: 'view', v: viewFor(i) }); });
  if (!lan) write('kk-save', s.over && table.matchWinner !== null ? null : table);
  show(viewFor(0));
  schedule();
}
function schedule() {
  clearTimeout(timer);
  if (!table || table.s.over || (!lan && (screen !== 'table' || !$('#modal').hidden))) return;
  const ev = KK.G[table.gameId].auto(table.s, isBot, +cfg.level, cfg.speed);
  if (ev) timer = setTimeout(() => act(ev.seat, ev.action), ev.ms);
}
function send1(action) {
  if (ws) ws.send(JSON.stringify({ t: 'act', a: action }));
  else if (!act(0, action)) { beep('lose'); toast('That move is not allowed.'); }
}

/* ---------- record results for this device ---------- */
function record(v) {
  const key = v.id + ':' + v.round;
  if (!v.over || recorded === key || read('kk-last', '') === key) return;
  recorded = key; write('kk-last', key);
  const st = stats[v.game] = Object.assign({ rounds: 0, wins: 0, streak: 0, best: 0, points: 0, matches: 0, matchWins: 0 }, stats[v.game]);
  const won = v.over.winners.includes(v.seat);
  st.rounds++; st.points += v.over.points[v.seat];
  if (won) { st.wins++; st.streak++; st.best = Math.max(st.best, st.streak); } else st.streak = 0;
  if (v.matchWinner !== null) { st.matches++; if (v.matchWinner === v.seat) st.matchWins++; }
  write('kk-stats', stats);
  beep(won ? 'win' : 'lose');
  if (won) confetti();
}

/* ---------- drawing ---------- */
function show(v) {
  const fresh = !view || view.round !== v.round || view.id !== v.id;
  const wasTurn = view && view.turn.includes(view.seat);
  view = v;
  if (fresh) { seen = new Set(); sel = []; }
  if (screen !== 'table') return;
  if (!fresh && !wasTurn && v.turn.includes(v.seat)) beep('turn');
  record(v);
  renderTable();
}
function renderTable() {
  const v = view, g = KK.G[v.game];
  sel = sel.filter(c => v.hand.includes(c));
  $('#title').textContent = g.name;
  let delay = 0;
  const anim = c => { if (c < 0 || seen.has(c)) return ['', '']; seen.add(c); return ['deal', `style="animation-delay:${(delay++) * 45}ms"`]; };
  const draw = (c, cls = '', attrs = '') => { const [a, st] = anim(c); return card(c, a + ' ' + cls, st + ' ' + attrs); };

  const pairsHtml = a => { let o = ''; for (let k = 0; k + 1 < a.length; k += 2) o += `<span class="pr">${card(a[k], 'tn')}${card(a[k + 1], 'tn')}</span>`; return o; };
  const seats = v.names.map((n, i) => i === v.seat ? '' : `<div class="seat ${v.turn.includes(i) ? 'turn' : ''}">
    <b>${esc(n)}</b><span class="score"><svg><use href="#i-star"/></svg>${v.scores[i]}</span>
    <small>${v.seats[i].count} cards ${esc(v.seats[i].tag || '')}</small>${v.seats[i].shown?.length ? `<div class="mini">${pairsHtml(v.seats[i].shown)}</div>` : ''}</div>`).join('');
  const rowsHtml = v.rows.map(r => `<div class="pile"><small>${esc(r.label)}${r.by !== undefined ? ' · ' + esc(v.names[r.by]) : ''}</small>
    <div class="fan">${r.cards.map((c, k) => `<div class="played">${draw(c, 'sm')}${r.names ? `<small>${esc(v.names[r.names[k]])}</small>` : ''}</div>`).join('') || '<span class="empty"></span>'}</div></div>`).join('');

  const deadHtml = v.dead?.length ? `<div class="pile"><small>Played, nobody matched</small><div class="fan">${v.dead.map(c => card(c, 'tn')).join('')}</div></div>` : '';
  const mineShown = v.seats[v.seat].shown?.length ? `<div class="mini mypairs"><small>Your pairs</small>${pairsHtml(v.seats[v.seat].shown)}</div>` : '';
  let handCards = v.hand, mid = '', buttons = [];
  if (v.select === 'arrange') {
    const key = v.id + ':' + v.round;
    if (rowsKey !== key) { rowsKey = key; rows = v.groups.map(() => []); active = v.groups.length - 1; }
    handCards = v.hand.filter(c => !rows.flat().includes(c));
    mid = v.groups.map(([name, size], i) => `<div class="slot ${i === active ? 'on' : ''}" data-row="${i}"><small>${name} ${rows[i].length}/${size}</small>
      <div class="fan">${rows[i].map(c => card(c, 'sm', `data-out="${c}"`)).join('')}</div></div>`).join('');
    const full = v.groups.every((x, i) => rows[i].length === x[1]);
    buttons = [{ a: '_auto', label: 'Arrange for me' }, { a: '_clear', label: 'Clear' }, { a: '_set', label: 'Ready', primary: true, off: !full }];
  } else buttons = v.buttons.map(b => ({ ...b, off: b.need === 1 ? sel.length !== 1 : b.need === 'any' ? !sel.length : false }));

  app.innerHTML = `<section class="table">
    <div class="seats">${seats}</div>
    <div class="felt">${v.deck !== undefined ? `<small class="deckn">Deck ${v.deck}</small>` : ''}${rowsHtml}${deadHtml}${mid}</div>
    <div class="me ${v.turn.includes(v.seat) ? 'turn' : ''}">
      <p class="hint">${esc(v.hint || '')}</p>
      <div class="actions">${buttons.map(b => `<button class="btn ${b.primary ? 'primary' : ''}" data-a="${b.a}" ${b.off ? 'disabled' : ''}>${b.label}</button>`).join('')}</div>
      ${mineShown}<div class="hand">${handCards.map(c => draw(c, sel.includes(c) ? 'sel' : '', `data-c="${c}"`)).join('')}</div>
      <p class="mine"><b>${esc(v.names[v.seat])}</b> <svg><use href="#i-star"/></svg>${v.scores[v.seat]} / ${v.target}</p>
    </div>
    ${v.over ? overlay(v) : ''}
  </section>`;
}
function overlay(v) {
  const mine = v.over.winners.includes(v.seat);
  const head = v.matchWinner !== null ? (v.matchWinner === v.seat ? 'You win the match!' : esc(v.names[v.matchWinner]) + ' wins the match!')
    : mine ? 'You win the round!' : v.over.winners.length ? v.over.winners.map(i => esc(v.names[i])).join(' & ') + ' wins!' : 'A friendly draw';
  return `<div class="result ${v.peek ? 'peek' : ''}"><div class="panel pop"><h2>${head}</h2><p>${esc(v.over.text)}</p>
    <ul class="scores">${v.names.map((n, i) => `<li><span>${esc(n)}</span><span>+${v.over.points[i]}</span><b>${v.scores[i]}</b></li>`).join('')}</ul>
    ${v.over.reveal.map(r => `<div class="reveal"><b>${esc(v.names[r.seat])}</b>${r.rows.map(x => `<div><small>${esc(x.label)}</small><div class="fan">${x.cards.map(c => card(c, 'xs')).join('')}</div></div>`).join('')}</div>`).join('')}
    ${ws ? '<p class="hint">Waiting for the host…</p>' : `<button class="btn primary wide" data-a="_next">${v.matchWinner !== null ? 'New match' : 'Next round'}</button>`}
  </div></div>`;
}

/* ---------- screens ---------- */
function go(name) {
  screen = name; clearTimeout(timer);
  $('#modal').hidden = true;
  $('#back').style.visibility = name === 'home' || (JOIN && name === 'lobby') ? 'hidden' : 'visible';
  $('#help').style.visibility = name === 'table' ? 'visible' : 'hidden';
  $('#title').textContent = 'Kouprey Cards';
  ({ home, setup, table: () => { seen = new Set(); if (view) { record(view); renderTable(); } schedule(); }, settings, lobby: drawLobby })[name]();
  pictures();
  scrollTo(0, 0);
}
function home() {
  const save = !JOIN && read('kk-save', null);
  app.innerHTML = `<section class="home">
    ${save ? `<button class="btn primary wide" data-resume><svg><use href="#i-play"/></svg> Continue ${esc(KK.G[save.gameId].name)}</button>` : ''}
    <div class="games">${KK.order.map((id, i) => { const g = KK.G[id], st = stats[id];
      return `<button class="tile" data-game="${id}" style="animation-delay:${i * 60}ms">
        <span class="tile-art"><svg><use href="#s${[3, 0, 2, 1, 3, 2, 0][i]}"/></svg></span>
        <span class="tile-text"><b>${g.name}</b>${cfg.khmer ? `<span class="km">${g.km}</span>` : ''}
        <small>${g.min}–${g.max} players${NOTE[id] ? ' · ' + NOTE[id] : ''}${st ? ` · streak ${st.streak}, best ${st.best}` : ''}</small></span></button>`; }).join('')}</div>
    <p class="foot">Points and fun only. No money, no betting.</p></section>`;
}
let pick = 'sikhu';
function opts(list, cur) { return list.map(([v, l]) => `<option value="${v}" ${String(v) === String(cur) ? 'selected' : ''}>${l}</option>`).join(''); }
const field = (label, html) => `<label class="field"><span>${label}</span>${html}</label>`;
const toggle = (label, key, on) => field(label, `<input type="checkbox" data-k="${key}" ${on ? 'checked' : ''}>`);
function ruleFields(id) {
  const r = { ...KK.G[id].opts, ...(cfg.rules[id] || {}) };
  if (id === 'sikhu') return field('Cards each (dealer +1)', `<select data-rule="cards">${opts([[5, '5'], [6, '6'], [7, '7']], r.cards)}</select>`);
  const t = { catte: [['instant', 'Instant wins']], kabhay: [['aob', 'Aob (two pairs in a row)'], ['flush', 'Same-suit straight beats mixed']] }[id] || [];
  return t.map(([k, l]) => field(l, `<input type="checkbox" data-rule="${k}" ${r[k] ? 'checked' : ''}>`)).join('');
}
function setup() {
  const g = KK.G[pick], n = cfg.players[pick] || g.def;
  $('#title').textContent = g.name;
  app.innerHTML = `<section class="panel setup pop">
    ${cfg.khmer ? `<h2 class="km">${g.km}</h2>` : ''}
    <ol class="rules">${HELP[pick].map(x => `<li>${x}</li>`).join('')}</ol>
    ${field('Players', `<select data-k="players">${opts(Array.from({ length: g.max - g.min + 1 }, (_, i) => [i + g.min, i + g.min]), n)}</select>`)}
    ${field('Computer players', `<select data-k="level">${opts([[0, 'Easy'], [1, 'Medium'], [2, 'Hard']], cfg.level)}</select>`)}
    ${field('First to', `<select data-k="target">${opts([[5, '5 points'], [10, '10 points'], [20, '20 points']], cfg.target)}</select>`)}
    ${pick === 'sikhu' ? field('Matching speed', `<select data-k="speed">${opts([['relaxed', 'Relaxed'], ['normal', 'Normal'], ['fast', 'Fast']], cfg.speed)}</select>`) : ''}
    ${ruleFields(pick)}
    <button class="btn primary wide" data-start>Play solo</button>
    ${Host ? '<button class="btn wide" data-host><svg><use href="#i-wifi"/></svg> Host a Wi-Fi game</button>' : '<p class="hint">To host a Wi-Fi game, use the Android app. Others can join it from any browser.</p>'}
  </section>`;
}
function settings() {
  $('#title').textContent = 'Settings';
  app.innerHTML = `<section class="panel pop"><div class="emblem big" data-emblem></div>
    ${field('Your name', `<input data-k="name" maxlength="14" value="${esc(cfg.name)}">`)}
    ${field('Theme', `<select data-k="theme">${opts([['black', 'Black'], ['dark', 'Dark'], ['light', 'Light']], cfg.theme)}</select>`)}
    ${field('Accent colour', `<input type="color" data-k="accent" value="${cfg.accent}">`)}
    ${field('Highlight colour', `<input type="color" data-k="hi" value="${cfg.hi}">`)}
    ${toggle('Sound', 'sound', cfg.sound)}${toggle('Vibration', 'vibrate', cfg.vibrate)}${toggle('Animations', 'motion', cfg.motion)}
    ${toggle('Four-colour suits', 'four', cfg.four)}${toggle('Large cards', 'large', cfg.large)}${toggle('Show Khmer names', 'khmer', cfg.khmer)}
    <h3>Scores and streaks</h3>
    <ul class="scores">${KK.order.filter(id => stats[id]).map(id => `<li><span>${KK.G[id].name}</span><span>${stats[id].wins}/${stats[id].rounds} won</span><b>best ${stats[id].best}</b></li>`).join('') || '<li><span>No games yet</span></li>'}</ul>
    <h3>Backup</h3>
    <div class="actions"><button class="btn" data-export>Export</button><button class="btn" data-import>Import</button></div>
    <textarea id="backup" rows="4" placeholder="Backup text appears here. You can also paste a backup here and press Import."></textarea>
    <input type="file" id="file" accept=".json,application/json">
    <button class="btn wide" data-reset>Reset scores</button>
  </section>`;
}
async function exportData() {
  const data = JSON.stringify({ app: 'kouprey-cards', version: 1, stats, settings: cfg }, null, 1);
  const name = 'kouprey-backup-' + new Date().toISOString().slice(0, 10) + '.json';
  $('#backup').value = data;
  if (Host) {
    try { await Host.saveFile({ name, data }); toast('Saved to Downloads: ' + name); } catch { toast('Could not save a file. Copy the text instead.'); }
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function importData(text) {
  try {
    const d = JSON.parse(text);
    if (d.app !== 'kouprey-cards' || typeof d.stats !== 'object') throw 0;
    const clean = {};
    for (const id of KK.order) if (d.stats[id]) {
      clean[id] = {};
      for (const k of ['rounds', 'wins', 'streak', 'best', 'points', 'matches', 'matchWins']) clean[id][k] = Number(d.stats[id][k]) || 0;
    }
    const next = { ...DEF };
    for (const k in DEF) if (d.settings && typeof d.settings[k] === typeof DEF[k]) next[k] = d.settings[k];
    if (!/^#[0-9a-f]{6}$/i.test(next.accent)) next.accent = DEF.accent;
    if (!/^#[0-9a-f]{6}$/i.test(next.hi)) next.hi = DEF.hi;
    stats = clean; cfg = next; write('kk-stats', stats); applyCfg(); settings(); pictures(); toast('Backup restored.');
  } catch { toast('That is not a Kouprey Cards backup.'); }
}

/* ---------- LAN: host side ---------- */
const send = (id, msg) => Host?.send({ id, data: JSON.stringify(msg) }).catch(() => {});
async function hostGame() {
  try {
    const code = String(1000 + Math.random() * 9000 | 0);
    const handles = [
      await Host.addListener('msg', e => onPeer(e.id, e.data)),
      await Host.addListener('close', e => onGone(e.id))
    ];
    const res = await Host.start({ code });
    lan = { urls: res.urls.map(u => u + '/?join=' + code), handles, peers: [] };
    table = null; view = null;
    go('lobby');
  } catch (e) { toast('Could not start hosting: ' + (e.message || e)); stopLan(); }
}
function stopLan() {
  Host?.stop().catch(() => {});
  Host?.removeAllListeners().catch(() => {});
  lan = null; table = null; view = null;
}
function onPeer(id, data) {
  let m; try { m = JSON.parse(data); } catch { return; }
  if (!lan || !m) return;
  if (m.t === 'hello') {
    const token = String(m.token || '').slice(0, 40), name = String(m.name || 'Guest').slice(0, 14);
    let p = lan.peers.find(x => x.token === token);
    if (p) { p.conn = id; p.name = name; } else if (!table && lan.peers.length < KK.G[pick].max - 1) lan.peers.push(p = { token, name, conn: id });
    else return send(id, { t: 'full' });
    if (table) {
      const i = table.seats.findIndex(x => x.token === token);
      if (i >= 0) { table.seats[i].conn = id; update(); }
    } else shareLobby();
  } else if (m.t === 'act' && table && m.a && typeof m.a === 'object') {
    const i = table.seats.findIndex(x => x.conn === id);
    if (i > 0) act(i, m.a);
  }
}
function onGone(id) {
  if (!lan) return;
  const p = lan.peers.find(x => x.conn === id);
  if (!p) return;
  if (table) { const seat = table.seats.find(x => x.token === p.token); p.conn = null; if (seat) { seat.conn = null; update(); } }
  else { lan.peers.splice(lan.peers.indexOf(p), 1); shareLobby(); }
}
function shareLobby() {
  const names = [cfg.name, ...lan.peers.map(p => p.name)];
  lan.peers.forEach(p => send(p.conn, { t: 'lobby', game: pick, names }));
  if (screen === 'lobby') drawLobby();
}
function startLan() {
  const g = KK.G[pick], count = Math.min(g.max, Math.max(cfg.players[pick] || g.def, lan.peers.length + 1, g.min));
  const seats = [{ type: 'me', name: cfg.name }, ...lan.peers.map(p => ({ type: 'remote', name: p.name, token: p.token, conn: p.conn }))];
  for (let i = 0; seats.length < count; i++) seats.push({ type: 'bot', name: BOTS[i] });
  screen = 'table'; $('#back').style.visibility = $('#help').style.visibility = 'visible';
  view = null; newTable(pick, seats);
}
function drawLobby() {
  if (JOIN) {
    app.innerHTML = `<section class="panel pop"><div class="emblem big" data-emblem></div>
      <h2>${lobby ? KK.G[lobby.game].name : 'Joining…'}</h2>
      <ul class="scores">${(lobby?.names || []).map(n => `<li><span>${esc(n)}</span></li>`).join('')}</ul>
      <p class="hint">${lobby ? 'You are in. Waiting for the host to start.' : 'Connecting to the host…'}</p>
      ${field('Your name', `<input id="joinname" maxlength="14" value="${esc(cfg.name)}">`)}</section>`;
  } else {
    let qr = '';
    if (lan.urls[0] && window.qrcode) { const q = qrcode(0, 'M'); q.addData(lan.urls[0]); q.make(); qr = q.createSvgTag({ cellSize: 5, margin: 3, scalable: true }); }
    app.innerHTML = `<section class="panel pop"><h2>${KK.G[pick].name} · Wi-Fi game</h2>
      <div class="qr">${qr}</div>
      ${lan.urls.length ? lan.urls.map(u => `<p class="url">${esc(u)}</p>`).join('') : '<p class="hint">No network address found. Join Wi-Fi or turn on your hotspot, then try again.</p>'}
      <p class="hint">Friends on the same Wi-Fi scan the code or type the address. Keep this app open.</p>
      <ul class="scores"><li><span>${esc(cfg.name)} (host)</span></li>${lan.peers.map(p => `<li><span>${esc(p.name)}</span></li>`).join('')}</ul>
      <p class="hint">Empty seats are filled by computer players.</p>
      <button class="btn primary wide" data-lanstart>Start game</button></section>`;
  }
  pictures();
}

/* ---------- LAN: joiner side ---------- */
function join() {
  let token = read('kk-token', '');
  if (!token) { token = Math.random().toString(36).slice(2) + Date.now().toString(36); write('kk-token', token); }
  ws = new WebSocket(`ws://${location.host}/ws?code=${encodeURIComponent(JOIN)}`);
  const hello = () => ws.send(JSON.stringify({ t: 'hello', token, name: cfg.name }));
  ws.onopen = hello;
  ws.hello = hello;
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.t === 'lobby') { lobby = m; view = null; if (screen !== 'settings') go('lobby'); }
    if (m.t === 'full') toast('This game is full or already started.');
    if (m.t === 'view') {
      if (screen !== 'table') { screen = 'table'; view = null; $('#modal').hidden = true; $('#back').style.visibility = 'hidden'; $('#help').style.visibility = 'visible'; }
      show(m.v);
    }
  };
  ws.onclose = () => { toast('Connection lost. Trying again…'); setTimeout(join, 2500); };
}

/* ---------- input ---------- */
document.addEventListener('click', e => {
  const el = e.target.closest('button,[data-row]');
  if (!el) return;
  const d = el.dataset;
  if (el.id === 'back') {
    if (screen === 'table' || screen === 'lobby') { if (lan) { if (!confirm('Stop the Wi-Fi game?')) return; stopLan(); } return go('home'); }
    if (screen === 'settings') return go(JOIN ? (view ? 'table' : 'lobby') : table ? 'table' : 'home');
    return go('home');
  }
  if (el.id === 'gear') return go('settings');
  if (el.id === 'help') { clearTimeout(timer); const m = $('#modal'); m.hidden = false; m.innerHTML = `<div class="panel pop"><h2>How to play</h2><ol class="rules">${HELP[view.game].map(x => `<li>${x}</li>`).join('')}</ol><button class="btn primary wide" data-close>Got it</button></div>`; return; }
  if ('close' in d) { $('#modal').hidden = true; return schedule(); }
  if (d.game) { pick = d.game; table = null; view = null; return go('setup'); }
  if ('start' in d) {
    const g = KK.G[pick], n = cfg.players[pick] || g.def;
    screen = 'table'; view = null; $('#back').style.visibility = $('#help').style.visibility = 'visible';
    beep('tap');
    return newTable(pick, [{ type: 'me', name: cfg.name }, ...BOTS.slice(0, n - 1).map(name => ({ type: 'bot', name }))]);
  }
  if ('resume' in d) {
    table = read('kk-save', null); if (!table) return go('home');
    view = null; screen = 'table'; $('#back').style.visibility = $('#help').style.visibility = 'visible';
    return update();
  }
  if ('host' in d) return hostGame();
  if ('lanstart' in d) return startLan();
  if ('export' in d) return exportData();
  if ('import' in d) return importData($('#backup').value);
  if ('reset' in d) { if (confirm('Clear all scores and streaks on this device?')) { stats = {}; write('kk-stats', stats); settings(); pictures(); } return; }
  if (screen !== 'table' || !view) return;

  if (d.c !== undefined) {
    const c = +d.c;
    if (view.select === 'tap') { beep('card'); return send1({ a: 'tap', cards: [c] }); }
    if (view.select === 'one') sel = sel[0] === c ? [] : [c];
    else if (view.select === 'many') sel = sel.includes(c) ? sel.filter(x => x !== c) : [...sel, c];
    else if (view.select === 'arrange') {
      let i = rows[active].length < view.groups[active][1] ? active : view.groups.map((g, k) => k).reverse().find(k => rows[k].length < view.groups[k][1]);
      if (i === undefined) return;
      rows[i].push(c); active = i;
    } else return;
    beep('card'); return renderTable();
  }
  if (d.out !== undefined) { rows.forEach(r => { const k = r.indexOf(+d.out); if (k >= 0) r.splice(k, 1); }); return renderTable(); }
  if (d.row !== undefined) { active = +d.row; return renderTable(); }
  if (!d.a) return;
  if (d.a === '_next') return nextRound();
  if (d.a === '_hint') { sel = view.suggest.slice(); if (!sel.length) toast('Nothing beats it. Pass.'); return renderTable(); }
  if (d.a === '_auto') { rows = KK.autoArrange(view.game, view.hand.slice()).map(r => r.slice()); return renderTable(); }
  if (d.a === '_clear') { rows = view.groups.map(() => []); return renderTable(); }
  beep('card');
  if (d.a === '_set') {
    if ((view.game === 'sabsam' || view.game === 'ongdo') && !KK.G[view.game].valid(rows)) return toast('A lower row is weaker than the one above it.');
    return send1({ a: 'set', rows });
  }
  const cards = sel.slice(); sel = [];
  send1({ a: d.a, cards });
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.id === 'file' && t.files[0]) { if (t.files[0].size > 100000) return toast('File is too big.'); return void t.files[0].text().then(importData); }
  if (t.id === 'joinname') { cfg.name = t.value.trim() || 'Guest'; write('kk-cfg', cfg); return ws?.readyState === 1 && ws.hello(); }
  if (t.dataset.rule) { const r = cfg.rules[pick] = cfg.rules[pick] || {}; r[t.dataset.rule] = t.type === 'checkbox' ? t.checked : +t.value; return write('kk-cfg', cfg); }
  const k = t.dataset.k;
  if (!k) return;
  if (k === 'players') cfg.players = { ...cfg.players, [pick]: +t.value };
  else if (t.type === 'checkbox') cfg[k] = t.checked;
  else if (k === 'target' || k === 'level') cfg[k] = +t.value;
  else if (k === 'name') cfg.name = t.value.trim() || 'Player';
  else cfg[k] = t.value;
  applyCfg();
});

// Android back button behaves like the back arrow, and leaves the app from the home screen.
const AppPlugin = window.Capacitor?.isNativePlatform?.() ? window.Capacitor.Plugins.App : null;
AppPlugin?.addListener('backButton', () => {
  if (!$('#modal').hidden) { $('#modal').hidden = true; return schedule(); }
  if (screen === 'home') return AppPlugin.exitApp();
  $('#back').click();
});

applyCfg();
go(JOIN ? 'lobby' : 'home');
if (JOIN) join();
setTimeout(() => $('#splash').classList.add('gone'), 1200);
if ('serviceWorker' in navigator && location.protocol === 'https:' && !window.Capacitor?.isNativePlatform?.()) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
