// Bots play thousands of rounds of every game and check nothing stalls or loses cards.
import { createRequire } from 'module';
import assert from 'assert';
const KK = createRequire(import.meta.url)('../www/js/engine.js');

for (const id of KK.order) {
  const g = KK.G[id];
  let rounds = 0;
  for (let n = g.min; n <= g.max; n++) {
    for (let level = 0; level < 3; level++) {
      const count = id === 'sabsam' ? 12 : 250;
      let lastWinner = null;
      for (let r = 0; r < count; r++) {
        const s = g.deal(n, { round: r, lastWinner, opts: { ...g.opts } });
        let steps = 0;
        while (!s.over) {
          const e = g.auto(s, () => true, level, 'normal');
          assert(e, `${id}: stalled in ${s.phase}`);
          assert(g.act(s, e.seat, e.action), `${id}: bot made an illegal move ${JSON.stringify(e.action)}`);
          assert(++steps < 3000, `${id}: round never ended`);
          const all = s.hands.flat();
          assert.strictEqual(new Set(all).size, all.length, `${id}: duplicate card`);
          for (let p = 0; p < n; p++) g.view(s, p);
          if (id === 'sikhu') {
            const every = [...all, ...s.shown.flat(), ...s.dead, ...s.d, ...(s.table ? [s.table.card] : [])];
            assert.strictEqual(new Set(every).size, every.length, 'sikhu: a card is in two places');
          }
        }
        assert.strictEqual(s.over.points.length, n);
        lastWinner = s.over.winners[0] ?? lastWinner;
        rounds++;
      }
    }
  }
  console.log('ok', id, rounds, 'rounds');
}

// spot checks
const c = (r, s = 0) => (r - 2) * 4 + s;
const o = { aob: true, flush: true };
assert(KK.tlBeats(KK.tlType([c(5), c(5, 1), c(5, 2), c(5, 3)], o), KK.tlType([c(2, 3)], o), o), 'four of a kind chops a 2');
assert.strictEqual(KK.tlType([c(13), c(14), c(2)], o), null, '2 cannot be in a straight');
assert.strictEqual(KK.tlType([c(5), c(5, 1), c(6), c(6, 1)], o).t, 'aob');
assert.strictEqual(KK.poker([c(14), c(2, 1), c(3), c(4), c(5)])[0], 4, 'A-5 straight');
assert.strictEqual(KK.pokHand([c(4), c(4, 1)]).name, 'Pok 8');
assert.strictEqual(KK.G.sikhu.act(KK.G.sikhu.deal(4, { round: 0, opts: { cards: 5 } }), 1, { a: 'lead', cards: [99] }), false);
console.log('ok spot checks');
