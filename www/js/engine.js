/* Kouprey Cards rules engine: runs in the app, in joiners' browsers and in Node tests.
   Card = (rank-2)*4 + suit, rank 2..14 (A=14), suit 0 spade, 1 club, 2 diamond, 3 heart. Points only, never money. */
(function (root) {
'use strict';
const rk = c => (c >> 2) + 2, su = c => c & 3;
const rnd = n => Math.floor(Math.random() * n);
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const deck = () => shuffle([...Array(52).keys()]);
const sortR = h => h.sort((a, b) => a - b);
const take = (h, cs) => cs.forEach(c => h.splice(h.indexOf(c), 1));
const owns = (h, cs) => Array.isArray(cs) && new Set(cs).size === cs.length && cs.every(c => h.includes(c));
const combos = (a, k) => { const out = [], cur = []; (function go(i) { if (cur.length === k) return out.push(cur.slice()); for (let j = i; j <= a.length - (k - cur.length); j++) { cur.push(a[j]); go(j + 1); cur.pop(); } })(0); return out; };
const countBy = (cs, f) => cs.reduce((m, c) => (m[f(c)] = (m[f(c)] || 0) + 1, m), {});
const zeros = n => Array(n).fill(0);
const botDelay = lvl => [1100, 800, 550][lvl] + rnd(400);
const cmpKey = (a, b) => { for (let i = 0; i < Math.max(a.length, b.length); i++) { const d = (a[i] || 0) - (b[i] || 0); if (d) return d; } return 0; };

/* ---------- poker ranking (Sabsam) ---------- */
const NAMES5 = ['High card', 'Pair', 'Two pair', 'Three of a kind', 'Straight', 'Flush', 'Full house', 'Four of a kind', 'Straight flush'];
function poker(cs) {
  const ranks = cs.map(rk), cnt = countBy(cs, rk);
  const g = Object.keys(cnt).map(r => [cnt[r], +r]).sort((a, b) => b[0] - a[0] || b[1] - a[1]);
  const tie = g.map(x => x[1]);
  let flush = false, straight = 0;
  if (cs.length === 5) {
    flush = cs.every(c => su(c) === su(cs[0]));
    if (g.length === 5) {
      const s = ranks.slice().sort((a, b) => b - a);
      if (s[0] - s[4] === 4) straight = s[0];
      else if (s[0] === 14 && s[1] === 5) straight = 5;
    }
  }
  let cat;
  if (straight && flush) cat = 8; else if (g[0][0] === 4) cat = 7; else if (g[0][0] === 3 && g[1] && g[1][0] === 2) cat = 6;
  else if (flush) cat = 5; else if (straight) cat = 4; else if (g[0][0] === 3) cat = 3;
  else if (g[0][0] === 2 && g[1] && g[1][0] === 2) cat = 2; else if (g[0][0] === 2) cat = 1; else cat = 0;
  return [cat, ...(straight ? [straight] : tie)];
}

/* ---------- baccarat-style values ---------- */
const bv = c => rk(c) === 14 ? 1 : rk(c) >= 10 ? 0 : rk(c);
const taem = cs => cs.reduce((t, c) => t + bv(c), 0) % 10;
const faces = cs => cs.every(c => rk(c) >= 11 && rk(c) <= 13);
const trips = cs => cs.every(c => rk(c) === rk(cs[0]));
const ongKey = cs => trips(cs) ? [3, rk(cs[0])] : faces(cs) ? [2, Math.max(...cs.map(rk))] : [1, taem(cs), Math.max(...cs.map(rk))];
const ongName = cs => trips(cs) ? 'Three of a kind' : faces(cs) ? 'Three faces' : taem(cs) + ' points';

/* Ongkalo stand-in: 3 cards totalling a multiple of ten, then the other 2 give the score. */
const nv = c => rk(c) === 14 ? 1 : rk(c) >= 10 ? 10 : rk(c);
const kalBase = cs => cs.reduce((t, c) => t + nv(c), 0) % 10 === 0;
function kalKey(top, bottom) {
  const hi = Math.max(...top, ...bottom);
  if (!kalBase(top)) return [0, hi];
  const p = (nv(bottom[0]) + nv(bottom[1])) % 10;
  return [1, p === 0 ? 10 : p, hi];
}
const kalName = rows => { const k = kalKey(rows[0], rows[1]); return k[0] === 0 ? 'No base' : k[1] === 10 ? 'Full ten' : k[1] + ' points'; };

/* ---------- hand arranging (Sabsam, Ong-Do, Ongkalo) ---------- */
function autoArrange(game, hand) {
  if (game === 'ongdo') {
    let best = null;
    for (const top of combos(hand, 3)) {
      const bot = hand.filter(c => !top.includes(c));
      const a = ongKey(top), b = ongKey(bot);
      if (cmpKey(a, b) > 0) continue;
      const score = (a[0] * 100 + a[1] * 10) + (b[0] * 100 + b[1] * 10) * 1.01;
      if (!best || score > best.score) best = { score, rows: [top, bot] };
    }
    return best.rows;
  }
  if (game === 'ongkalo') {
    let best = null;
    for (const top of combos(hand, 3)) {
      const bot = hand.filter(c => !top.includes(c)), k = kalKey(top, bot);
      if (!best || cmpKey(k, best.k) > 0) best = { k, rows: [top, bot] };
    }
    return best.rows;
  }
  const strength = k => k[0] * 15 + (k[1] || 0);
  let best = null;
  const backs = combos(hand, 5).map(c => ({ c, k: poker(c) })).sort((a, b) => cmpKey(b.k, a.k)).slice(0, 60);
  for (const back of backs) {
    const rest = hand.filter(c => !back.c.includes(c));
    for (const mid of combos(rest, 5)) {
      const mk = poker(mid);
      if (cmpKey(mk, back.k) > 0) continue;
      const front = rest.filter(c => !mid.includes(c)), fk = poker(front);
      if (cmpKey(fk, mk) > 0) continue;
      const score = strength(back.k) + strength(mk) * 1.15 + strength(fk) * 1.4;
      if (!best || score > best.score) best = { score, rows: [front, mid, back.c] };
    }
  }
  return best.rows;
}

/* ---------- Tien Len ---------- */
const tr = c => rk(c) === 2 ? 15 : rk(c);
const tv = c => tr(c) * 4 + su(c);
function tlType(cs, o) {
  const n = cs.length; if (!n) return null;
  const s = cs.slice().sort((a, b) => tv(a) - tv(b)), r = s.map(tr), top = tv(s[n - 1]);
  const same = r.every(x => x === r[0]);
  if (same && n <= 4) return { t: ['', 'single', 'pair', 'triple', 'quad'][n], n, top, r: r[0] };
  if (n >= 3 && r.every((x, i) => i === 0 || x === r[i - 1] + 1) && r[n - 1] < 15)
    return { t: 'straight', n, top, r: r[n - 1], flush: s.every(c => su(c) === su(s[0])) };
  const minPairs = o.aob ? 2 : 3;
  if (n % 2 === 0 && n / 2 >= minPairs && r[n - 1] < 15 && r.every((x, i) => i % 2 ? x === r[i - 1] : i === 0 || x === r[i - 1] + 1))
    return { t: n === 4 ? 'aob' : 'run', n, top, r: r[n - 1] };
  return null;
}
function tlBeats(a, b, o) {
  const bombRank = x => x.t === 'run' ? x.n / 2 : x.t === 'quad' ? 3.5 : 0;
  if (b.r === 15 && ['single', 'pair', 'triple'].includes(b.t)) {
    const need = b.t === 'single' ? 3 : b.t === 'pair' ? 3.5 : 5;
    if (bombRank(a) >= need) return true;
  }
  if (a.t !== b.t || a.n !== b.n) return false;
  if (a.t === 'straight' && o.flush && a.flush !== b.flush) return a.flush;
  return a.top > b.top;
}
function tlOptions(hand, o) {
  const h = hand.slice().sort((a, b) => tv(a) - tv(b)), byR = {}, out = [];
  h.forEach(c => (byR[tr(c)] = byR[tr(c)] || []).push(c));
  for (const r in byR) { const g = byR[r]; for (let k = 1; k <= g.length; k++) { out.push(g.slice(0, k)); if (k < g.length && k < 4) out.push(g.slice(g.length - k)); } }
  for (let a = 3; a <= 14; a++) {
    let run = [], pairs = [];
    for (let b = a; b <= 14 && byR[b]; b++) {
      run.push(byR[b]);
      if (run.length >= 3) { out.push(run.map(g => g[0])); out.push(run.map((g, i) => i === run.length - 1 ? g[g.length - 1] : g[0])); }
      for (let s = 0; s < 4; s++) { const f = run.map(g => g.find(c => su(c) === s)); if (run.length >= 3 && f.every(c => c !== undefined)) out.push(f); }
    }
    for (let b = a; b <= 14 && byR[b] && byR[b].length >= 2; b++) { pairs.push(...byR[b].slice(0, 2)); if (pairs.length >= (o.aob ? 4 : 6)) out.push(pairs.slice()); }
  }
  return out.map(cards => ({ cards, type: tlType(cards, o) })).filter(x => x.type);
}

/* ====================== games ======================
   deal(n, ctx) -> state;  act(s, seat, action) -> true if legal
   auto(s, isBot, level, speed) -> {ms, seat, action} or null
   view(s, seat) -> {hand, rows, buttons, select, hint, seats, turn}
   state.over = {points:[], winners:[], text, reveal:[{seat, rows:[{label,cards}]}]}          */
const G = {};
const finish = (s, points, text, reveal) => {
  const max = Math.max(...points);
  s.over = { points, winners: points.map((p, i) => [p, i]).filter(x => x[0] === max && max > 0).map(x => x[1]), text, reveal: reveal || [] };
  s.phase = 'over';
};
const one = (n, w, p = 1) => { const a = zeros(n); a[w] = p; return a; };

/* ---- Si-Khu ---- */
G.sikhu = {
  name: 'Si-Khu', km: 'ស៊ីគូ', min: 2, max: 6, def: 4, opts: { cards: 5, dealerPick: false, monosuit: false },
  deal(n, ctx) {
    const d = deck(), size = +ctx.opts.cards || 5;
    const dealer = (ctx.lastWinner !== null && ctx.lastWinner !== undefined) ? ctx.lastWinner % n : ctx.round % n;
    const s = {
      n, phase: 'open', dealer, d, hands: [], pairs: zeros(n),
      stacks: Array(n).fill(null), anchor: dealer, flipSeat: (dealer - 1 + n) % n,
      matcher: -1, lastPair: null, opts: { dealerPick: !!ctx.opts.dealerPick, monosuit: !!ctx.opts.monosuit }
    };
    for (let i = 0; i < n; i++) s.hands.push(sortR(d.splice(0, size + (i === dealer ? 1 : 0))));

    // Optional instant win: dealt all cards of the same suit
    if (s.opts.monosuit) {
      for (let k = 0; k < n; k++) {
        const i = (dealer + k) % n, h = s.hands[i];
        if (h.every(c => su(c) === su(h[0]))) {
          finish(s, one(n, i, 2), 'Instant win: all one suit!', [{ seat: i, rows: [{ label: 'All one suit', cards: h }] }]);
          return s;
        }
      }
    }

    // Discard all initial pairs
    s.hands.forEach((h, i) => {
      for (let k = 0; k < h.length - 1;) {
        if (rk(h[k]) === rk(h[k + 1])) { h.splice(k, 2); s.pairs[i]++; }
        else k++;
      }
    });

    // Dealer instant win if all dealt cards paired off
    if (!s.hands[dealer].length) {
      finish(s, one(n, dealer, 2), 'Dealer paired off all cards!', []);
      return s;
    }

    // Opening card on dealer's stack
    if (s.opts.dealerPick) {
      s.phase = 'open';
    } else {
      const h = s.hands[dealer], idx = rnd(h.length);
      const c = h.splice(idx, 1)[0];
      s.stacks[dealer] = c;
      s.anchor = dealer;
      this.resolveBoard(s, false);
    }
    return s;
  },

  // Find the first seat counter-clockwise from anchor that holds rank r
  findMatcher(s, r, includeAnchor) {
    const start = includeAnchor ? 0 : 1;
    for (let step = start; step < s.n; step++) {
      const seat = (s.anchor + step) % s.n;
      if (s.hands[seat].some(c => rk(c) === r)) return seat;
    }
    return -1;
  },

  // Advance after a card is placed on s.stacks[s.anchor]
  resolveBoard(s, includeAnchor) {
    const openCard = s.stacks[s.anchor];
    const m = this.findMatcher(s, rk(openCard), includeAnchor);
    if (m >= 0) {
      // If down to 1 card, mandatory match plays automatically and wins immediately
      if (s.hands[m].length === 1) {
        const last = s.hands[m].pop();
        s.pairs[m]++;
        s.lastPair = { cards: [openCard, last], by: m };
        s.stacks[s.anchor] = null;
        finish(s, one(s.n, m), 'Matched the final card!', s.hands.map((x, i) => ({ seat: i, rows: [{ label: 'Left', cards: x }] })));
        return;
      }
      s.matcher = m;
      s.phase = 'match';
      return;
    }

    // Nobody can match: flip top of stock onto the next seat's stack (dealer first, then 1, 2, ...)
    if (!s.d.length) {
      finish(s, zeros(s.n), 'Stock empty with no match — void hand.', s.hands.map((x, i) => ({ seat: i, rows: [{ label: 'Left', cards: x }] })));
      return;
    }
    s.stacks[s.anchor] = null;
    s.flipSeat = (s.flipSeat + 1) % s.n;
    s.anchor = s.flipSeat;
    s.stacks[s.anchor] = s.d.pop();
    this.resolveBoard(s, true);
  },

  act(s, p, a) {
    const h = s.hands[p];
    if (!h || !owns(h, a.cards) || a.cards.length !== 1) return false;
    const c = a.cards[0];

    // Dealer picks opening card
    if (s.phase === 'open' && p === s.dealer) {
      take(h, [c]);
      s.stacks[s.dealer] = c;
      s.anchor = s.dealer;
      this.resolveBoard(s, false);
      return true;
    }

    // Mandatory match by the first eligible player in counter-clockwise order
    if (s.phase === 'match' && p === s.matcher) {
      const openCard = s.stacks[s.anchor];
      if (rk(c) !== rk(openCard)) return false;
      take(h, [c]);
      s.pairs[p]++;
      s.lastPair = { cards: [openCard, c], by: p };
      s.stacks[s.anchor] = null;
      if (!h.length) {
        finish(s, one(s.n, p), 'Matched the final card!', s.hands.map((x, i) => ({ seat: i, rows: [{ label: 'Left', cards: x }] })));
        return true;
      }
      s.anchor = p;
      s.phase = 'throw';
      return true;
    }

    // Matcher throws a new card onto their own stack
    if (s.phase === 'throw' && p === s.anchor) {
      take(h, [c]);
      s.stacks[p] = c;
      this.resolveBoard(s, false);
      return true;
    }

    return false;
  },

  auto(s, isBot, level) {
    const active = s.phase === 'open' ? s.dealer : s.phase === 'match' ? s.matcher : s.phase === 'throw' ? s.anchor : -1;
    if (active < 0 || !isBot(active)) return null;
    const h = s.hands[active];
    if (s.phase === 'match') {
      const openCard = s.stacks[s.anchor];
      const matchCard = h.find(c => rk(c) === rk(openCard));
      return { ms: botDelay(level), seat: active, action: { a: 'tap', cards: [matchCard] } };
    }
    return { ms: botDelay(level), seat: active, action: { a: 'tap', cards: [h[rnd(h.length)]] } };
  },

  view(s, p) {
    const active = s.phase === 'open' ? s.dealer : s.phase === 'match' ? s.matcher : s.phase === 'throw' ? s.anchor : -1;
    const rows = [];
    if (s.stacks[s.anchor] !== null) {
      rows.push({ label: 'Active stack', cards: [s.stacks[s.anchor]], by: s.anchor });
    }
    if (s.lastPair) {
      rows.push({ label: 'Last pair', cards: s.lastPair.cards, by: s.lastPair.by });
    }
    const hint = s.phase === 'over' ? ''
      : active === p ? (s.phase === 'open' ? 'Your deal: tap a card to open on your stack.'
        : s.phase === 'match' ? 'Your turn to match! Tap your matching rank.'
        : 'You matched! Tap a card to throw onto your stack.')
      : 'Waiting…';
    return {
      hand: s.hands[p],
      rows,
      select: s.phase === 'over' ? null : 'tap',
      buttons: [],
      hint,
      turn: active >= 0 ? [active] : [],
      seats: s.hands.map((h, i) => ({
        count: h.length,
        tag: (i === s.dealer ? 'dealer · ' : '') + s.pairs[i] + ' pairs'
      })),
      deck: s.d.length
    };
  }
};

/* ---- Khmer Catte ---- */
G.catte = {
  name: 'Khmer Catte', km: 'បៀកាតេ', min: 2, max: 6, def: 4, opts: { instant: true },
  deal(n, ctx) {
    const d = deck(), s = { n, phase: 'play', hands: [], won: zeros(n), alive: Array(n).fill(true), trick: 1, cur: [], leader: ctx.lastWinner % n };
    for (let i = 0; i < n; i++) s.hands.push(sortR(d.splice(0, 6)));
    s.turn = s.leader;
    if (ctx.opts.instant) {
      for (let k = 0; k < n; k++) {
        const i = (s.leader + k) % n, h = s.hands[i];
        const why = Object.values(countBy(h, rk)).includes(4) ? 'Four of a kind' : h.every(c => su(c) === su(h[0])) ? 'Six of one suit' : h.every(c => rk(c) <= 6) ? 'All low cards' : '';
        if (why) { finish(s, one(n, i, 2), 'Instant win: ' + why, [{ seat: i, rows: [{ label: why, cards: h }] }]); break; }
      }
    }
    return s;
  },
  best(s) {
    const lead = su(s.cur[0].card);
    return s.cur.filter(x => x.up && su(x.card) === lead).reduce((a, b) => b.card > a.card ? b : a);
  },
  canBeat(s, c) { const b = this.best(s).card; return su(c) === su(s.cur[0].card) && c > b; },
  next(s, p) { do { p = (p + 1) % s.n; } while (!s.alive[p]); return p; },
  act(s, p, a) {
    if (a.a === '_next' && p === -1 && s.phase === 'show') {
      const w = this.best(s).p; s.won[w]++; s.cur = [];
      if (s.trick === 4) {
        if (s.won[w] === 4) { finish(s, one(s.n, w, 2), 'Won all four tricks!'); return true; }
        s.alive = s.won.map(x => x > 0);
      }
      if (s.trick === 6) { finish(s, one(s.n, w), 'Took the last trick!'); return true; }
      s.trick++; s.turn = s.leader = w; s.phase = 'play';
      if (s.alive.filter(Boolean).length === 1) finish(s, one(s.n, w), 'Last player standing!');
      return true;
    }
    if (s.phase !== 'play' || p !== s.turn || !owns(s.hands[p], a.cards) || a.cards.length !== 1) return false;
    const c = a.cards[0];
    let up = true;
    if (s.cur.length) {
      if (a.a === 'fold') up = false;
      else if (!this.canBeat(s, c)) return false;
    } else if (a.a === 'fold') return false;
    take(s.hands[p], [c]); s.cur.push({ p, card: c, up });
    if (s.cur.length === s.alive.filter(Boolean).length) s.phase = 'show'; else s.turn = this.next(s, p);
    return true;
  },
  auto(s, isBot, level) {
    if (s.phase === 'show') return { ms: 1700, seat: -1, action: { a: '_next' } };
    if (s.phase !== 'play' || !isBot(s.turn)) return null;
    const h = s.hands[s.turn].slice().sort((a, b) => rk(a) - rk(b));
    let action;
    if (!s.cur.length) {
      let c = h[h.length - 1];
      if (level === 0) c = h[rnd(h.length)]; else if (s.trick < 4 && level === 2 && h.length > 3) c = h[h.length - 3];
      action = { a: 'play', cards: [c] };
    } else {
      const beat = h.filter(c => this.canBeat(s, c));
      const save = level === 2 && s.trick < 3 && s.won[s.turn] > 0;
      action = beat.length && !save && (level > 0 || rnd(3)) ? { a: 'play', cards: [beat[0]] } : { a: 'fold', cards: [h[0]] };
    }
    return { ms: botDelay(level), seat: s.turn, action };
  },
  view(s, p) {
    const mine = s.phase === 'play' && s.turn === p;
    const hidden = x => s.trick === 5 && s.phase === 'play' && s.cur.indexOf(x) > 0 && x.p !== p;
    return { hand: s.hands[p], select: mine ? 'one' : null,
      rows: [{ label: 'Trick ' + Math.min(s.trick, 6) + ' of 6', cards: s.cur.map(x => !x.up || hidden(x) ? -1 : x.card), names: s.cur.map(x => x.p) }],
      buttons: mine ? (s.cur.length ? [{ a: 'play', label: 'Beat it', need: 1, primary: true }, { a: 'fold', label: 'Pass (face down)', need: 1 }] : [{ a: 'play', label: 'Lead card', need: 1, primary: true }]) : [],
      hint: mine ? (s.cur.length ? 'Beat with a higher card of the same suit, or pass.' : 'Lead any card.') : s.trick > 4 && !s.alive[p] ? 'You are out this round.' : 'Waiting…',
      turn: s.phase === 'play' ? [s.turn] : [], seats: s.hands.map((h, i) => ({ count: h.length, tag: s.alive[i] ? s.won[i] + ' tricks' : 'out' })) };
  }
};

/* ---- KabHay / Tien Len ---- */
G.kabhay = {
  name: 'KabHay (Tien Len)', km: 'កាប់ហៃ', min: 2, max: 4, def: 4, opts: { aob: true, flush: true },
  deal(n, ctx) {
    const d = deck(), s = { n, phase: 'play', o: { aob: !!ctx.opts.aob, flush: !!ctx.opts.flush }, hands: [], cur: null, passed: zeros(n), places: [], bonus: zeros(n), must: null };
    for (let i = 0; i < n; i++) s.hands.push(d.splice(0, 13).sort((a, b) => tv(a) - tv(b)));
    if (ctx.round === 0 || ctx.lastWinner === null) {
      const low = Math.min(...s.hands.flat().map(tv));
      s.turn = s.hands.findIndex(h => h.some(c => tv(c) === low)); s.must = s.hands[s.turn].find(c => tv(c) === low);
    } else s.turn = ctx.lastWinner % n;
    const four = s.hands.findIndex(h => h.filter(c => rk(c) === 2).length === 4);
    if (four >= 0) finish(s, one(n, four, 3), 'Instant win: all four 2s!', [{ seat: four, rows: [{ label: 'Hand', cards: s.hands[four] }] }]);
    return s;
  },
  advance(s, p) {
    for (let k = 1; k <= s.n; k++) {
      const q = (p + k) % s.n;
      if (s.cur && q === s.cur.p) break;
      if (s.hands[q].length && !s.passed[q]) { s.turn = q; return; }
    }
    let lead = s.cur.p;
    while (!s.hands[lead].length) lead = (lead + 1) % s.n;
    s.turn = lead; s.cur = null; s.passed = zeros(s.n);
  },
  act(s, p, a) {
    if (s.phase !== 'play' || p !== s.turn) return false;
    if (a.a === 'pass') { if (!s.cur) return false; s.passed[p] = 1; this.advance(s, p); return true; }
    if (!owns(s.hands[p], a.cards)) return false;
    const t = tlType(a.cards, s.o);
    if (!t || (s.cur && !tlBeats(t, s.cur.type, s.o)) || (s.must !== null && !a.cards.includes(s.must))) return false;
    if (s.cur && s.cur.type.r === 15 && (t.t === 'quad' || t.t === 'run')) {
      const pen = s.cur.cards.reduce((x, c) => x + (su(c) >= 2 ? 2 : 1), 0);
      s.bonus[p] += pen; s.bonus[s.cur.p] -= pen;
    }
    s.must = null;
    take(s.hands[p], a.cards);
    s.cur = { p, cards: a.cards.slice().sort((x, y) => tv(x) - tv(y)), type: t };
    if (!s.hands[p].length) s.places.push(p);
    const left = s.hands.map((h, i) => i).filter(i => s.hands[i].length);
    if (left.length <= 1) {
      const order = s.places.concat(left), pts = order.length === 4 ? [3, 2, 1, 0] : order.length === 3 ? [2, 1, 0] : [2, 0];
      const points = zeros(s.n);
      order.forEach((seat, i) => points[seat] = pts[i] + s.bonus[seat]);
      finish(s, points, 'All cards played!', left.map(i => ({ seat: i, rows: [{ label: 'Left', cards: s.hands[i] }] })));
      s.over.winners = [order[0]];
      return true;
    }
    this.advance(s, p);
    return true;
  },
  suggest(s, p, level) {
    let opts = tlOptions(s.hands[p], s.o).filter(x => (!s.cur || tlBeats(x.type, s.cur.type, s.o)) && (s.must === null || x.cards.includes(s.must)));
    if (!opts.length) return null;
    if (level === 0) return opts[rnd(Math.min(opts.length, 3))];
    const cnt = countBy(s.hands[p], tr), threat = s.hands.some((h, i) => i !== p && h.length && h.length <= 3);
    const cost = x => {
      let v = x.type.top;
      if (x.type.r === 15) v += 60; if (x.type.t === 'quad' || x.type.t === 'run') v += 90;
      if (level === 2 && ['single', 'pair', 'triple'].includes(x.type.t) && cnt[x.type.r] > x.type.n) v += 25;
      if (!s.cur) v -= x.cards.length * 14;
      return v;
    };
    opts.sort((a, b) => cost(a) - cost(b));
    if (s.cur && level === 2 && !threat && opts[0].type.r === 15 && s.hands[p].length > 5) return null;
    return opts[0];
  },
  auto(s, isBot, level) {
    if (s.phase !== 'play' || !isBot(s.turn)) return null;
    const x = this.suggest(s, s.turn, level);
    return { ms: botDelay(level), seat: s.turn, action: x ? { a: 'play', cards: x.cards } : { a: 'pass' } };
  },
  view(s, p) {
    const mine = s.phase === 'play' && s.turn === p;
    return { hand: s.hands[p], select: s.phase === 'play' ? 'many' : null,
      rows: [{ label: s.cur ? 'To beat' : 'New lead', cards: s.cur ? s.cur.cards : [], by: s.cur ? s.cur.p : undefined }],
      buttons: mine ? [{ a: 'play', label: 'Play', need: 'any', primary: true }, ...(s.cur ? [{ a: 'pass', label: 'Pass' }] : []), { a: '_hint', label: 'Hint', local: true }] : [],
      suggest: mine ? (x => x ? x.cards : [])(this.suggest(s, p, 1)) : [],
      hint: mine ? (s.must !== null ? 'You start. Include your lowest card.' : s.cur ? 'Play something higher, or pass.' : 'Lead any combination.') : 'Waiting…',
      turn: [s.turn], seats: s.hands.map((h, i) => ({ count: h.length, tag: !h.length ? 'finished' : s.passed[i] ? 'passed' : '' })) };
  }
};

/* ---- shared by the three arranging games ---- */
function arranging(def) {
  return Object.assign({
    deal(n, ctx) {
      const d = deck(), s = { n, phase: 'set', hands: [], set: Array(n).fill(null) };
      for (let i = 0; i < n; i++) s.hands.push(sortR(d.splice(0, this.size)));
      return s;
    },
    act(s, p, a) {
      if (s.phase !== 'set' || a.a !== 'set' || p < 0 || s.set[p] || !Array.isArray(a.rows) || a.rows.length !== this.groups.length) return false;
      if (!a.rows.every((r, i) => Array.isArray(r) && r.length === this.groups[i][1]) || !owns(s.hands[p], a.rows.flat())) return false;
      if (!this.valid(a.rows)) return false;
      s.set[p] = a.rows.map(r => r.slice());
      if (s.set.every(Boolean)) this.score(s);
      return true;
    },
    auto(s, isBot, level) {
      if (s.phase !== 'set') return null;
      const p = s.set.findIndex((x, i) => !x && isBot(i));
      if (p < 0) return null;
      let rows = autoArrange(this.id, s.hands[p]);
      if (level === 0 && !rnd(3)) { const t = shuffle(s.hands[p].slice()), r = this.groups.map(g => t.splice(0, g[1])); if (this.valid(r)) rows = r; }
      return { ms: 450, seat: p, action: { a: 'set', rows } };
    },
    reveal(s) {
      return s.set.map((rows, i) => ({ seat: i, rows: rows.map((cards, k) => ({ label: this.groups[k][0] + ': ' + this.rowName(rows, k), cards })) }));
    },
    view(s, p) {
      return { hand: s.hands[p], select: s.phase === 'set' && !s.set[p] ? 'arrange' : null, groups: this.groups, rows: [], buttons: [],
        hint: s.set[p] ? 'Waiting for the others…' : this.tip, turn: s.set.map((x, i) => x ? -1 : i).filter(i => i >= 0),
        seats: s.hands.map((h, i) => ({ count: h.length, tag: s.set[i] ? 'ready' : 'arranging' })) };
    }
  }, def);
}

G.sabsam = arranging({
  id: 'sabsam', name: 'Sabsam', km: 'សាប់សាម', min: 2, max: 4, def: 3, opts: {}, size: 13,
  groups: [['Front', 3], ['Middle', 5], ['Back', 5]], tip: 'Tap cards into rows. Back must be strongest, front weakest.',
  valid: r => cmpKey(poker(r[2]), poker(r[1])) >= 0 && cmpKey(poker(r[1]), poker(r[0])) >= 0,
  rowName: (rows, k) => NAMES5[poker(rows[k])[0]],
  score(s) {
    const pts = zeros(s.n), dragon = s.hands.findIndex(h => new Set(h.map(rk)).size === 13);
    if (dragon >= 0) return finish(s, one(s.n, dragon, 10), 'Dragon! All thirteen ranks.', this.reveal(s));
    for (let i = 0; i < s.n; i++) for (let j = i + 1; j < s.n; j++) {
      let w = 0, l = 0;
      for (let k = 0; k < 3; k++) { const d = cmpKey(poker(s.set[i][k]), poker(s.set[j][k])); if (d > 0) w++; else if (d < 0) l++; }
      if (w > l) pts[i] += w === 3 ? 2 : 1; else if (l > w) pts[j] += l === 3 ? 2 : 1;
    }
    finish(s, pts, 'Rows compared.', this.reveal(s));
  }
});

G.ongdo = arranging({
  id: 'ongdo', name: 'Ong-Do', km: 'អុងដូ', min: 2, max: 6, def: 3, opts: {}, size: 6,
  groups: [['Top', 3], ['Bottom', 3]], tip: 'Split into two hands. Bottom must be at least as strong as top.',
  valid: r => cmpKey(ongKey(r[1]), ongKey(r[0])) >= 0,
  rowName: (rows, k) => ongName(rows[k]),
  score(s) {
    const pts = zeros(s.n), took = [];
    for (let k = 0; k < 2; k++) {
      const keys = s.set.map(r => ongKey(r[k])), best = keys.reduce((a, b) => cmpKey(b, a) > 0 ? b : a);
      const w = keys.map((x, i) => i).filter(i => !cmpKey(keys[i], best));
      took.push(w.length === 1 ? w[0] : -1);
      if (w.length === 1) pts[w[0]]++;
    }
    if (took[0] >= 0 && took[0] === took[1]) pts[took[0]]++;
    finish(s, pts, 'Best top and best bottom score.', this.reveal(s));
  }
});

G.ongkalo = arranging({
  id: 'ongkalo', name: 'Ongkalo', km: 'អង្កកាឡូ', min: 2, max: 6, def: 3, opts: {}, size: 5,
  groups: [['Base', 3], ['Score', 2]], tip: 'Make a base of 3 that adds to 10, 20 or 30. The other 2 are your score.',
  valid: () => true,
  rowName: (rows, k) => k === 0 ? (kalBase(rows[0]) ? 'ready' : 'none') : kalName(rows),
  score(s) {
    const keys = s.set.map(r => kalKey(r[0], r[1])), best = keys.reduce((a, b) => cmpKey(b, a) > 0 ? b : a);
    finish(s, keys.map(k => cmpKey(k, best) ? 0 : (k[0] && k[1] === 10 ? 2 : 1)), 'Highest hand scores.', this.reveal(s));
  }
});

/* ---- Pok Deng ---- */
function pokHand(h) {
  const t = taem(h), suited = h.every(c => su(c) === su(h[0]));
  if (h.length === 2) {
    const deng = suited || rk(h[0]) === rk(h[1]) ? 2 : 1;
    return t >= 8 ? { type: 6, t, deng, name: 'Pok ' + t } : { type: 1, t, deng, name: t + ' points' };
  }
  const r = h.map(rk).sort((a, b) => a - b);
  const straight = (r[1] === r[0] + 1 && r[2] === r[1] + 1) || (r[0] === 2 && r[1] === 3 && r[2] === 14);
  if (trips(h)) return { type: 5, t: r[0], deng: 5, name: 'Tong' };
  if (straight && suited) return { type: 4, t: r[2], deng: 5, name: 'Straight flush' };
  if (straight) return { type: 3, t: r[2], deng: 3, name: 'Straight' };
  if (faces(h)) return { type: 2, t: 0, deng: 3, name: 'Three faces' };
  return { type: 1, t, deng: suited ? 3 : 1, name: t + ' points' };
}
G.pok = {
  name: 'Pok Deng', km: 'ប៉ក់ក្ដាំង', min: 2, max: 6, def: 4, opts: {},
  deal(n, ctx) {
    const d = deck(), s = { n, phase: 'draw', d, hands: [], dealer: ctx.round % n, done: zeros(n) };
    for (let i = 0; i < n; i++) s.hands.push(d.splice(0, 2));
    s.turn = s.dealer;
    if (pokHand(s.hands[s.dealer]).type === 6) this.score(s);
    else { s.hands.forEach((h, i) => { if (pokHand(h).type === 6) s.done[i] = 1; }); this.advance(s); }
    return s;
  },
  advance(s) {
    for (let k = 1; k <= s.n; k++) { const q = (s.dealer + k) % s.n; if (!s.done[q]) { s.turn = q; return; } }
    this.score(s);
  },
  score(s) {
    const d = pokHand(s.hands[s.dealer]), pts = zeros(s.n);
    s.hands.forEach((h, i) => {
      if (i === s.dealer) return;
      const x = pokHand(h), c = x.type - d.type || x.t - d.t || x.deng - d.deng;
      if (c > 0) pts[i] += x.deng; else if (c < 0) pts[s.dealer] += 1;
    });
    finish(s, pts, 'Compared with the dealer.', s.hands.map((h, i) => ({ seat: i, rows: [{ label: (i === s.dealer ? 'Dealer: ' : '') + pokHand(h).name + (pokHand(h).deng > 1 ? ' ×' + pokHand(h).deng : ''), cards: h }] })));
  },
  act(s, p, a) {
    if (s.phase !== 'draw' || p !== s.turn || (a.a !== 'draw' && a.a !== 'stand')) return false;
    if (a.a === 'draw') s.hands[p].push(s.d.pop());
    s.done[p] = 1; this.advance(s); return true;
  },
  auto(s, isBot, level) {
    if (s.phase !== 'draw' || !isBot(s.turn)) return null;
    const t = taem(s.hands[s.turn]), draw = level === 0 ? !rnd(2) : t <= (level === 2 ? 4 : 3);
    return { ms: botDelay(level), seat: s.turn, action: { a: draw ? 'draw' : 'stand' } };
  },
  view(s, p) {
    const mine = s.phase === 'draw' && s.turn === p, x = pokHand(s.hands[p]);
    return { hand: s.hands[p], select: null,
      rows: [{ label: 'Dealer', cards: p === s.dealer ? [] : [-1, -1], by: s.dealer }],
      buttons: mine ? [{ a: 'draw', label: 'Draw a card', primary: true }, { a: 'stand', label: 'Stay' }] : [],
      hint: 'You have ' + x.name + (p === s.dealer ? ' (you are dealer)' : '') + (mine ? '. Draw or stay?' : '.'),
      turn: [s.turn], seats: s.hands.map((h, i) => ({ count: h.length, tag: i === s.dealer ? 'dealer' : s.done[i] ? 'ready' : '' })) };
  }
};

const KK = { G, rk, su, tv, autoArrange, poker, tlType, tlBeats, pokHand, taem, order: ['sikhu', 'catte', 'kabhay', 'sabsam', 'pok', 'ongdo', 'ongkalo'] };
if (typeof module !== 'undefined') module.exports = KK; else root.KK = KK;
})(this);
