'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../engine');

const c = (rank, suit = '♠') => ({ rank, suit });

test('Teen Patti hand order: trail > pure sequence > sequence > colour > pair > high card', () => {
  const hands = {
    trail: E.evaluateTeenPatti([c(7, '♠'), c(7, '♥'), c(7, '♦')]),
    pure: E.evaluateTeenPatti([c(14, '♠'), c(13, '♠'), c(12, '♠')]),
    sequence: E.evaluateTeenPatti([c(10, '♠'), c(9, '♥'), c(8, '♦')]),
    colour: E.evaluateTeenPatti([c(14, '♠'), c(9, '♠'), c(4, '♠')]),
    pair: E.evaluateTeenPatti([c(13, '♠'), c(13, '♥'), c(2, '♦')]),
    high: E.evaluateTeenPatti([c(14, '♠'), c(9, '♥'), c(4, '♦')])
  };

  assert.equal(hands.trail.name, 'Trail');
  assert.equal(hands.pure.name, 'Pure sequence');
  assert.equal(hands.sequence.name, 'Sequence');
  assert.equal(hands.colour.name, 'Colour');
  assert.equal(hands.pair.name, 'Pair');
  assert.equal(hands.high.name, 'High card');

  const ordered = [hands.trail, hands.pure, hands.sequence, hands.colour, hands.pair, hands.high];
  for (let i = 0; i < ordered.length - 1; i++) {
    assert.equal(E.compareScores(ordered[i].score, ordered[i + 1].score), 1, `${ordered[i].name} should beat ${ordered[i + 1].name}`);
    assert.equal(E.compareScores(ordered[i + 1].score, ordered[i].score), -1);
  }
  assert.equal(E.compareScores(hands.trail.score, hands.trail.score), 0);
});

test('Teen Patti details: A-K-Q beats A-2-3, kicker decides pairs, labels are readable', () => {
  const akq = E.evaluateTeenPatti([c(14, '♠'), c(13, '♠'), c(12, '♠')]);
  const a23 = E.evaluateTeenPatti([c(14, '♥'), c(2, '♥'), c(3, '♥')]);
  assert.equal(a23.label, 'Pure sequence, A-2-3');
  assert.equal(E.compareScores(akq.score, a23.score), 1);

  const mixedWheel = E.evaluateTeenPatti([c(14, '♠'), c(2, '♥'), c(3, '♦')]);
  assert.equal(mixedWheel.name, 'Sequence');
  assert.equal(mixedWheel.label, 'Sequence, A-2-3');
  const mixedAKQ = E.evaluateTeenPatti([c(14, '♠'), c(13, '♥'), c(12, '♦')]);
  assert.equal(E.compareScores(mixedAKQ.score, mixedWheel.score), 1);

  const pairKingsNine = E.evaluateTeenPatti([c(13, '♠'), c(13, '♥'), c(9, '♦')]);
  const pairKingsFive = E.evaluateTeenPatti([c(13, '♠'), c(13, '♦'), c(5, '♣')]);
  assert.equal(pairKingsNine.label, 'Pair of Kings');
  assert.equal(E.compareScores(pairKingsNine.score, pairKingsFive.score), 1);

  assert.equal(E.evaluateTeenPatti([c(14, '♠'), c(13, '♥'), c(12, '♠')]).name, 'Sequence');
  assert.equal(E.evaluateTeenPatti([c(13, '♠'), c(9, '♥'), c(2, '♠')]).name, 'High card');
});

test('Card helpers produce display cards', () => {
  assert.deepEqual(E.cardToClient(c(14, '♥')), { r: 'A', s: '♥', red: true });
  assert.deepEqual(E.cardToClient(c(10, '♠')), { r: '10', s: '♠', red: false });
  assert.deepEqual(E.cardToClient(null), { hidden: true });
  assert.equal(E.makeDeck().length, 52);
  assert.equal(E.makeDeck(2).length, 104);
});

test('Blackjack values handle aces, soft hands, busts and naturals', () => {
  assert.deepEqual(E.bjValue([c(14, '♠'), c(10, '♥')]), { total: 21, soft: true });
  assert.deepEqual(E.bjValue([c(14, '♠'), c(6, '♥')]), { total: 17, soft: true });
  assert.equal(E.bjValue([c(14, '♠'), c(14, '♥'), c(9, '♦')]).total, 21);
  assert.equal(E.bjValue([c(10, '♠'), c(9, '♥'), c(5, '♦')]).total, 24);
  assert.equal(E.isNaturalBlackjack([c(14, '♠'), c(13, '♥')]), true);
  assert.equal(E.isNaturalBlackjack([c(7, '♠'), c(7, '♥'), c(7, '♦')]), false);
  assert.equal(E.bjLabel([c(10, '♠'), c(10, '♥'), c(5, '♦')]), 'Bust 25');
  assert.equal(E.bjLabel([c(14, '♠'), c(13, '♥')]), 'Blackjack 21');
  assert.equal(E.bjLabel([c(14, '♠'), c(6, '♥')]), 'Soft 17');
  assert.equal(E.bjLabel([c(10, '♠'), c(7, '♥')]), '17');
});

test('Roulette colours and payouts are consistent across many spins', () => {
  assert.equal(E.rouletteColor(0), 'green');
  assert.equal(E.rouletteColor(1), 'red');
  assert.equal(E.rouletteColor(2), 'black');
  assert.equal(E.rouletteColor(36), 'red');

  for (let i = 0; i < 300; i++) {
    for (const type of ['red', 'black', 'green', 'odd', 'even', 'low', 'high']) {
      const result = E.playRoulette(type, 100);
      assert.ok(result.number >= 0 && result.number <= 36);
      assert.equal(result.color, E.rouletteColor(result.number));
      assert.ok(result.gross === 0 || result.gross === 200 || result.gross === 3600);
      assert.equal(result.net, result.gross - 100);
      if (result.color === 'green' && type === 'green') assert.equal(result.gross, 3600);
      if (type === 'red' && result.color === 'red') assert.equal(result.gross, 200);
    }
  }
  assert.throws(() => E.playRoulette('lucky', 100));
});

test('Slots multipliers, payouts and symbol distribution work', () => {
  assert.equal(E.slotsMultiplier(['seven', 'seven', 'seven']), 100);
  assert.equal(E.slotsMultiplier(['diamond', 'diamond', 'diamond']), 40);
  assert.equal(E.slotsMultiplier(['bell', 'bell', 'bell']), 20);
  assert.equal(E.slotsMultiplier(['seven', 'seven', 'lemon']), 1.2);
  assert.equal(E.slotsMultiplier(['seven', 'diamond', 'lemon']), 0);
  assert.equal(Math.floor(50 * E.slotsMultiplier(['seven', 'seven', 'lemon'])), 60);

  const seen = new Set();
  for (let i = 0; i < 2000; i++) {
    const result = E.playSlots(100);
    assert.equal(result.reels.length, 3);
    assert.equal(result.multiplier, E.slotsMultiplier(result.reels));
    assert.equal(result.gross, Math.floor(100 * result.multiplier));
    assert.equal(result.net, result.gross - 100);
    result.reels.forEach((id) => seen.add(id));
  }
  assert.equal(seen.size, E.SLOT_SYMBOLS.length);
});

test('Back-a-player pari-mutuel pool is shared by stake and fully paid out', () => {
  const noBets = E.settleSpectatorPool([], ['s1'], 0);
  assert.equal(noBets.mode, 'none');

  const singleWinner = E.settleSpectatorPool([
    { id: 'b1', loginId: 'A', seatLoginId: 's1', amount: 100 },
    { id: 'b2', loginId: 'B', seatLoginId: 's2', amount: 300 }
  ], ['s1'], 400);
  assert.equal(singleWinner.mode, 'paid');
  assert.equal(singleWinner.payouts.length, 1);
  assert.equal(singleWinner.payouts[0].amount, 400);
  assert.equal(singleWinner.payouts[0].loginId, 'A');

  const split = E.settleSpectatorPool([
    { id: 'b1', loginId: 'A', seatLoginId: 's1', amount: 100 },
    { id: 'b2', loginId: 'B', seatLoginId: 's1', amount: 300 }
  ], ['s1'], 400);
  assert.deepEqual(split.payouts.map((p) => p.amount).sort((a, b) => a - b), [100, 300]);

  const withRemainder = E.settleSpectatorPool([
    { id: 'b1', loginId: 'A', seatLoginId: 's1', amount: 200 },
    { id: 'b2', loginId: 'B', seatLoginId: 's1', amount: 100 },
    { id: 'b3', loginId: 'C', seatLoginId: 's2', amount: 100 }
  ], ['s1'], 400);
  const paid = Object.fromEntries(withRemainder.payouts.map((p) => [p.loginId, p.amount]));
  assert.equal(paid.A, 267);
  assert.equal(paid.B, 133);
  assert.equal(paid.A + paid.B, 400);

  const twoWinningSeats = E.settleSpectatorPool([
    { id: 'b1', loginId: 'A', seatLoginId: 's1', amount: 100 },
    { id: 'b2', loginId: 'B', seatLoginId: 's2', amount: 300 },
    { id: 'b3', loginId: 'C', seatLoginId: 's3', amount: 100 }
  ], ['s1', 's2'], 500);
  const multi = Object.fromEntries(twoWinningSeats.payouts.map((p) => [p.loginId, p.amount]));
  assert.equal(multi.A, 125);
  assert.equal(multi.B, 375);
  assert.equal(multi.C, undefined);

  const refund = E.settleSpectatorPool([
    { id: 'b1', loginId: 'A', seatLoginId: 's1', amount: 100 },
    { id: 'b2', loginId: 'B', seatLoginId: 's2', amount: 50 }
  ], [], 150);
  assert.equal(refund.mode, 'refund');
  assert.equal(refund.refunds.length, 2);
  assert.equal(refund.refunds.reduce((sum, r) => sum + r.amount, 0), 150);

  const loserOnly = E.settleSpectatorPool([
    { id: 'b1', loginId: 'A', seatLoginId: 's1', amount: 100 }
  ], ['s2'], 100);
  assert.equal(loserOnly.mode, 'refund');
  assert.equal(loserOnly.refunds[0].amount, 100);
});
