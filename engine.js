'use strict';

/**
 * Fair-play game engine.
 * All randomness uses Node's crypto module. No rigging or hidden odds.
 * All chips are virtual practice chips.
 */

const crypto = require('node:crypto');

const SUITS = ['♠', '♥', '♦', '♣'];
const RANK_WORDS = {
  2: 'Two', 3: 'Three', 4: 'Four', 5: 'Five', 6: 'Six', 7: 'Seven', 8: 'Eight',
  9: 'Nine', 10: 'Ten', 11: 'Jack', 12: 'Queen', 13: 'King', 14: 'Ace'
};

function rankLabel(rank) {
  if (rank <= 10) return String(rank);
  return { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' }[rank] || String(rank);
}

function cardToClient(card) {
  if (!card) return { hidden: true };
  return {
    r: rankLabel(card.rank),
    s: card.suit,
    red: card.suit === '♥' || card.suit === '♦'
  };
}

function makeDeck(copies = 1) {
  const deck = [];
  for (let c = 0; c < copies; c++) {
    for (const suit of SUITS) {
      for (let rank = 2; rank <= 14; rank++) deck.push({ rank, suit });
    }
  }
  return deck;
}

function shuffle(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function rollDice(count = 2, sides = 6) {
  return Array.from({ length: count }, () => crypto.randomInt(1, sides + 1));
}

/* ----------------------------- Teen Patti ----------------------------- */

function evaluateTeenPatti(cards) {
  const ranks = cards.map((c) => c.rank).sort((a, b) => b - a);
  const flush = cards.every((c) => c.suit === cards[0].suit);
  const asc = [...ranks].sort((a, b) => a - b);

  let seqHigh = null;
  if (asc[1] === asc[0] + 1 && asc[2] === asc[1] + 1) {
    seqHigh = asc[2];
  } else if (asc[0] === 2 && asc[1] === 3 && asc[2] === 14) {
    // A-2-3 is a valid sequence and sits just below A-K-Q.
    seqHigh = 13.5;
  }

  const isTrail = ranks[0] === ranks[1] && ranks[1] === ranks[2];
  if (isTrail) {
    const word = RANK_WORDS[ranks[0]];
    return {
      category: 5,
      name: 'Trail',
      label: `Trail of ${word}s`,
      score: [5, ranks[0]]
    };
  }

  const isWheel = asc[0] === 2 && asc[1] === 3 && asc[2] === 14;
  const seqText = isWheel ? 'A-2-3' : `${rankLabel(asc[2])}-${rankLabel(asc[1])}-${rankLabel(asc[0])}`;
  if (seqHigh !== null && flush) {
    return {
      category: 4,
      name: 'Pure sequence',
      label: `Pure sequence, ${seqText}`,
      score: [4, seqHigh]
    };
  }
  if (seqHigh !== null) {
    return {
      category: 3,
      name: 'Sequence',
      label: `Sequence, ${seqText}`,
      score: [3, seqHigh]
    };
  }
  if (flush) {
    return {
      category: 2,
      name: 'Colour',
      label: `Colour, ${rankLabel(ranks[0])} high`,
      score: [2, ...ranks]
    };
  }

  let pairRank = null;
  if (ranks[0] === ranks[1]) pairRank = ranks[0];
  else if (ranks[1] === ranks[2]) pairRank = ranks[1];

  if (pairRank !== null) {
    const kicker = ranks.find((r) => r !== pairRank);
    return {
      category: 1,
      name: 'Pair',
      label: `Pair of ${RANK_WORDS[pairRank]}s`,
      score: [1, pairRank, kicker]
    };
  }

  return {
    category: 0,
    name: 'High card',
    label: `High card ${RANK_WORDS[ranks[0]]}`,
    score: [0, ...ranks]
  };
}

function compareScores(a, b) {
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    if (x !== y) return x > y ? 1 : -1;
  }
  return 0;
}

/* ------------------------------ Blackjack ------------------------------ */

function bjValue(cards) {
  let total = 0;
  let aces = 0;
  for (const c of cards) {
    if (c.rank === 14) {
      aces++;
      total += 11;
    } else if (c.rank >= 10) {
      total += 10;
    } else {
      total += c.rank;
    }
  }
  while (total > 21 && aces > 0) {
    total -= 10;
    aces--;
  }
  return { total, soft: aces > 0 };
}

function isNaturalBlackjack(cards) {
  return cards.length === 2 && bjValue(cards).total === 21;
}

function bjLabel(cards) {
  const { total, soft } = bjValue(cards);
  if (total > 21) return `Bust ${total}`;
  if (isNaturalBlackjack(cards)) return 'Blackjack 21';
  if (soft && total <= 21) return `Soft ${total}`;
  return String(total);
}

/* ------------------------------- Roulette ------------------------------- */

const RED_NUMBERS = new Set([
  1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36
]);

const ROULETTE_BETS = new Set(['red', 'black', 'green', 'odd', 'even', 'low', 'high']);

function rouletteColor(number) {
  if (number === 0) return 'green';
  return RED_NUMBERS.has(number) ? 'red' : 'black';
}

/**
 * Returns gross chips returned to the player (stake included) and net profit.
 */
function playRoulette(betType, amount) {
  if (!ROULETTE_BETS.has(betType)) throw new Error('Unknown roulette bet.');
  const number = crypto.randomInt(37);
  const color = rouletteColor(number);
  let win = false;
  switch (betType) {
    case 'red': win = color === 'red'; break;
    case 'black': win = color === 'black'; break;
    case 'green': win = color === 'green'; break;
    case 'odd': win = number !== 0 && number % 2 === 1; break;
    case 'even': win = number !== 0 && number % 2 === 0; break;
    case 'low': win = number >= 1 && number <= 18; break;
    case 'high': win = number >= 19 && number <= 36; break;
  }
  const multiplier = betType === 'green' ? 36 : 2;
  const gross = win ? amount * multiplier : 0;
  return { number, color, betType, win, multiplier: win ? multiplier : 0, gross, net: gross - amount };
}

/* -------------------------------- Slots -------------------------------- */

const SLOT_SYMBOLS = [
  { id: 'seven', glyph: '7', label: 'Seven', weight: 1, triple: 100, tone: 'gold' },
  { id: 'diamond', glyph: '💎', label: 'Diamond', weight: 2, triple: 40, tone: 'ice' },
  { id: 'bell', glyph: '🔔', label: 'Bell', weight: 3, triple: 20, tone: 'gold' },
  { id: 'star', glyph: '⭐', label: 'Star', weight: 4, triple: 12, tone: 'gold' },
  { id: 'cherry', glyph: '🍒', label: 'Cherry', weight: 5, triple: 8, tone: 'red' },
  { id: 'lemon', glyph: '🍋', label: 'Lemon', weight: 6, triple: 6, tone: 'lime' }
];

const SLOT_TOTAL_WEIGHT = SLOT_SYMBOLS.reduce((sum, s) => sum + s.weight, 0);
const SLOT_BY_ID = Object.fromEntries(SLOT_SYMBOLS.map((s) => [s.id, s]));

function pickSlotSymbol() {
  let ticket = crypto.randomInt(SLOT_TOTAL_WEIGHT);
  for (const symbol of SLOT_SYMBOLS) {
    ticket -= symbol.weight;
    if (ticket < 0) return symbol.id;
  }
  return SLOT_SYMBOLS[SLOT_SYMBOLS.length - 1].id;
}

function slotsMultiplier(reels) {
  if (reels[0] === reels[1] && reels[1] === reels[2]) return SLOT_BY_ID[reels[0]].triple;
  if (new Set(reels).size === 2) return 1.2;
  return 0;
}

function playSlots(amount) {
  const reels = [pickSlotSymbol(), pickSlotSymbol(), pickSlotSymbol()];
  const multiplier = slotsMultiplier(reels);
  const gross = Math.floor(amount * multiplier);
  return { reels, multiplier, win: multiplier > 0, gross, net: gross - amount };
}

/* ----------------------- Spectator (back a player) ---------------------- */

/**
 * Pari-mutuel settlement. The whole backers' pool goes to people who backed a
 * winning seat, split in proportion to their stakes. If nobody backed a winner
 * (or there is no winner), every stake is refunded.
 *
 * @param {Array<{id:string, loginId:string, seatLoginId:string, amount:number}>} bets
 * @param {string[]} winnerSeatIds
 * @param {number} pool
 */
function settleSpectatorPool(bets, winnerSeatIds, pool) {
  const empty = { mode: 'none', winningStake: 0, payouts: [], refunds: [] };
  if (!Array.isArray(bets) || bets.length === 0) return empty;

  const winners = new Set(winnerSeatIds || []);
  const winBets = bets.filter((b) => winners.has(b.seatLoginId));
  if (winBets.length === 0) {
    return {
      mode: 'refund',
      winningStake: 0,
      payouts: [],
      refunds: bets.map((b) => ({ betId: b.id, loginId: b.loginId, amount: b.amount }))
    };
  }

  const totalWinStake = winBets.reduce((sum, b) => sum + b.amount, 0);
  const shares = winBets.map((b) => {
    const raw = (pool * b.amount) / totalWinStake;
    const base = Math.floor(raw);
    return { betId: b.id, loginId: b.loginId, amount: base, frac: raw - base };
  });

  let leftover = pool - shares.reduce((sum, s) => sum + s.amount, 0);
  const order = [...shares].sort((a, b) => (b.frac - a.frac) || a.betId.localeCompare(b.betId));
  for (let i = 0; i < order.length && leftover > 0; i++) {
    order[i].amount += 1;
    leftover--;
  }

  return {
    mode: 'paid',
    winningStake: totalWinStake,
    payouts: shares.map(({ betId, loginId, amount }) => ({ betId, loginId, amount })),
    refunds: []
  };
}

module.exports = {
  SUITS,
  cardToClient,
  rankLabel,
  makeDeck,
  shuffle,
  rollDice,
  evaluateTeenPatti,
  compareScores,
  bjValue,
  isNaturalBlackjack,
  bjLabel,
  ROULETTE_BETS,
  rouletteColor,
  playRoulette,
  SLOT_SYMBOLS,
  slotsMultiplier,
  playSlots,
  settleSpectatorPool
};
