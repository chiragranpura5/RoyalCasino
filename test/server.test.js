'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const ioc = require('socket.io-client');
const { createAppServer } = require('../server');
const E = require('../engine');

const RANK_FROM_LABEL = { J: 11, Q: 12, K: 13, A: 14 };

function connectClient(url) {
  return new Promise((resolve, reject) => {
    const socket = ioc(url, { transports: ['websocket'], forceNew: true, reconnection: false });
    const timer = setTimeout(() => reject(new Error('connect timeout')), 4000);
    socket.once('connect', () => { clearTimeout(timer); resolve(socket); });
    socket.once('connect_error', (err) => { clearTimeout(timer); reject(err); });
  });
}

function ack(socket, event, payload = {}) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`ack timeout: ${event}`)), 5000);
    socket.emit(event, payload, (res) => {
      clearTimeout(timer);
      resolve(res || { ok: false, error: 'no reply' });
    });
  });
}

function nextState(socket, predicate = () => true, timeoutMs = 6000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off('roomState', handler);
      reject(new Error('roomState timeout'));
    }, timeoutMs);
    function handler(state) {
      if (!predicate(state)) return;
      clearTimeout(timer);
      socket.off('roomState', handler);
      resolve(state);
    }
    socket.on('roomState', handler);
  });
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function withServer(timing, fn) {
  const app = createAppServer({ timing });
  const addr = await app.start(0, '127.0.0.1');
  const url = `http://127.0.0.1:${addr.port}`;
  const sockets = [];
  const connect = async (loginId, name) => {
    const socket = await connectClient(url);
    sockets.push(socket);
    const res = await ack(socket, 'register', { loginId, name });
    assert.equal(res.ok, true, res.error);
    assert.equal(res.user.coins, 5000);
    return socket;
  };
  try {
    await fn({ url, connect, app });
  } finally {
    for (const socket of sockets) socket.disconnect();
    await app.close();
  }
}

test('GitHub Pages asset paths are also served by the Node app', async () => {
  await withServer({}, async ({ url }) => {
    const [stylesheet, image] = await Promise.all([
      fetch(`${url}/public/styles.css`),
      fetch(`${url}/public/images/hero.webp`)
    ]);

    assert.equal(stylesheet.status, 200);
    assert.match(stylesheet.headers.get('content-type'), /text\/css/);
    assert.equal(image.status, 200);
    assert.match(image.headers.get('content-type'), /image\/webp/);
  });
});

test('Teen Patti live round: BOT seats fill, a spectator can back players, and the pool settles', async () => {
  await withServer({ liveMs: 12000, minRevealMs: 700, resetMs: 250 }, async ({ connect }) => {
    const host = await connect('host_1', 'Host One');

    const qp = await ack(host, 'quickPlay', { gameId: 'teenpatti' });
    assert.equal(qp.ok, true, qp.error);
    assert.equal(qp.state.phase, 'waiting');
    assert.equal(qp.state.you.role, 'player');
    assert.equal(qp.state.you.isHost, true);
    const roomCode = qp.code;

    const livePromise = nextState(host, (s) => s.phase === 'live');
    const start = await ack(host, 'startRound', {});
    assert.equal(start.ok, true, start.error);
    const liveHost = await livePromise;

    assert.equal(liveHost.round.pot, 400);
    assert.equal(liveHost.seats.length, 4);
    const bots = liveHost.seats.filter((s) => s.isBot);
    assert.equal(bots.length, 3, 'three labeled BOT seats should fill a one-player table');
    assert.equal(liveHost.seats.some((s) => s.isMe), true);
    const hostSeat = liveHost.seats.find((s) => s.isMe);
    assert.equal(hostSeat.cards.length, 3);
    assert.equal(hostSeat.cards.every((c) => !c.hidden), true, 'host sees own cards');
    const otherBots = bots.filter((s) => s.loginId !== hostSeat.loginId);
    assert.equal(otherBots.every((s) => s.cards.every((c) => c.hidden)), true, 'seated player cannot see BOT hands');
    assert.equal(otherBots.every((s) => s.handLabel === ''), true);
    assert.equal(liveHost.round.canBet, false, 'a seated player cannot back players');

    // Seated players cannot use the spectator bet.
    const seatedBet = await ack(host, 'placeSpectatorBet', { seatLoginId: bots[0].loginId, amount: 100 });
    assert.equal(seatedBet.ok, false);

    const backerB = await connect('backer_b', 'Backer B');
    const backerC = await connect('backer_c', 'Backer C');

    const joinB = await ack(backerB, 'joinRoom', { roomCode });
    assert.equal(joinB.ok, true, joinB.error);
    assert.equal(joinB.state.you.role, 'spectator');
    const specB = joinB.state;
    assert.equal(specB.round.canBet, true);

    const joinC = await ack(backerC, 'joinRoom', { roomCode });
    assert.equal(joinC.ok, true, joinC.error);
    assert.equal(joinC.state.you.role, 'spectator');

    // Spectators can see every card and hand label while the round is live.
    assert.equal(specB.seats.every((s) => s.cards.length === 3 && s.cards.every((c) => !c.hidden)), true);
    assert.equal(specB.seats.every((s) => s.handLabel.length > 0), true);
    assert.equal(specB.log.some((entry) => entry.text.includes('BOT')), true, 'feed should label BOT players');

    // Work out the winning seat from the cards the spectator can see.
    const scored = specB.seats.map((seat) => {
      const cards = seat.cards.map((card) => ({
        rank: RANK_FROM_LABEL[card.r] || Number(card.r),
        suit: card.s
      }));
      if (cards.length !== 3) throw new Error('unexpected card count');
      return { seat, score: E.evaluateTeenPatti(cards).score };
    });
    let best = null;
    for (const item of scored) {
      if (best === null || E.compareScores(item.score, best.score) > 0) best = item;
    }
    const winnerSeat = best.seat;
    const loserSeat = scored.find((item) => E.compareScores(item.score, best.score) < 0)?.seat;
    assert.ok(winnerSeat);
    assert.ok(loserSeat, 'one of four seats must have a lower hand');

    const roomBefore = await ack(backerB, 'getLobby', {});
    assert.equal(roomBefore.ok, true);
    const bBefore = roomBefore.user.coins;

    assert.equal((await ack(backerB, 'placeSpectatorBet', { seatLoginId: winnerSeat.loginId, amount: 100 })).ok, true);
    assert.equal((await ack(backerC, 'placeSpectatorBet', { seatLoginId: loserSeat.loginId, amount: 50 })).ok, true);

    // Only the host can reveal, and not before the short backing window ends.
    const notHostReveal = await ack(backerB, 'showAll', {});
    assert.equal(notHostReveal.ok, false);
    const earlyReveal = await ack(host, 'showAll', {});
    assert.equal(earlyReveal.ok, false);
    assert.match(earlyReveal.error, /Hold on|Give backers/i);

    const showdownHostPromise = nextState(host, (s) => s.phase === 'showdown');
    const showdownBPromise = nextState(backerB, (s) => s.phase === 'showdown');
    const showdownCPromise = nextState(backerC, (s) => s.phase === 'showdown');

    await sleep(820);
    const reveal = await ack(host, 'showAll', {});
    assert.equal(reveal.ok, true, reveal.error);

    const [showHost, showB, showC] = await Promise.all([showdownHostPromise, showdownBPromise, showdownCPromise]);

    assert.equal(showB.round.winningSeatIds.includes(winnerSeat.loginId), true);
    assert.equal(showB.round.winningSeatIds.includes(loserSeat.loginId), false);

    // All hands are revealed at showdown.
    assert.equal(showHost.seats.every((s) => s.cards.every((c) => !c.hidden)), true);
    assert.equal(showHost.seats.find((s) => s.loginId === winnerSeat.loginId).isWinner, true);
    assert.equal(showB.seats.find((s) => s.loginId === winnerSeat.loginId).isWinner, true);
    assert.equal(showC.seats.find((s) => s.loginId === loserSeat.loginId).isWinner, false);

    // Spectator pool: 100 on the winner + 50 on a loser = 150. Backer B backed the winner and gets all 150.
    assert.equal(showB.round.spectatorPool, 150);
    assert.equal(showB.round.yourBets.length, 1);
    assert.equal(showB.round.yourBets[0].amount, 100);
    assert.equal(showB.round.yourBets[0].payout, 150);
    assert.equal(showC.round.yourBets[0].payout, 0);
    assert.match(showB.round.refundNote, /150-chip backers' pool paid to 1 winning ticket/);
    assert.match(showHost.round.message, /wins/i);

    const lobbyB = await ack(backerB, 'getLobby', {});
    const lobbyC = await ack(backerC, 'getLobby', {});
    const lobbyHost = await ack(host, 'getLobby', {});
    assert.equal(lobbyB.user.coins, bBefore - 100 + 150, 'winner backer: -100 stake, +150 pool');
    assert.equal(lobbyC.user.coins, 5000 - 50, 'loser backer loses the 50 stake');
    assert.equal(lobbyHost.user.coins, 5000 - 100 + (hostSeat.isWinner ? Math.floor(showHost.round.pot / showHost.round.winningSeatIds.length) + (hostSeat.isWinner && showHost.seats.filter((s) => s.isWinner).findIndex((s) => s.isMe) === 0 && showHost.round.pot % showHost.round.winningSeatIds.length > 0 ? 1 : 0) : 0));

    // After the reset timer, the room returns to waiting for the next round.
    const waitingPromise = nextState(host, (s) => s.phase === 'waiting', 3000);
    const waiting = await waitingPromise;
    assert.equal(waiting.round, null);
  });
});

test('Blackjack live round: hit/stand works, BOTs act on their own, and the dealer resolves the round', async () => {
  await withServer({ liveMs: 12000, minRevealMs: 150, resetMs: 250 }, async ({ connect }) => {
    const host = await connect('bj_host', 'Blackjack Host');
    const qp = await ack(host, 'quickPlay', { gameId: 'blackjack' });
    assert.equal(qp.ok, true, qp.error);

    const livePromise = nextState(host, (s) => s.phase === 'live');
    const start = await ack(host, 'startRound', {});
    assert.equal(start.ok, true, start.error);
    const live = await livePromise;

    assert.equal(live.seats.length, 4);
    assert.equal(live.seats.filter((s) => s.isBot).length, 3);
    assert.ok(live.dealer, 'dealer should be present');
    assert.equal(live.dealer.cards.length, 2);
    assert.equal(live.dealer.cards[0].hidden, undefined);
    assert.equal(live.dealer.cards[1].hidden, true, 'dealer hole card is hidden during play');
    const me = live.seats.find((s) => s.isMe);
    assert.equal(me.cards.length, 2);
    assert.equal(me.cards.every((c) => !c.hidden), true);
    const bots = live.seats.filter((s) => s.isBot);
    assert.equal(bots.every((s) => s.cards.every((c) => c.hidden)), true);

    const showdownPromise = nextState(host, (s) => s.phase === 'showdown', 9000);
    const stand = await ack(host, 'stand', {});
    assert.equal(stand.ok, true, stand.error);

    const show = await showdownPromise;
    assert.equal(show.round.pot, 400);
    assert.equal(show.dealer.cards.some((c) => c.hidden), false, 'dealer hole card is revealed');
    assert.equal(show.seats.every((s) => s.cards.every((c) => !c.hidden)), true, 'all hands show at showdown');
    assert.ok(Number.isInteger(show.dealer.total));

    const winners = show.seats.filter((s) => s.isWinner);
    assert.equal(show.round.winningSeatIds.length, winners.length);
    const meAfter = show.seats.find((s) => s.isMe);
    assert.equal(meAfter.isWinner, winners.some((s) => s.isMe));

    const lobby = await ack(host, 'getLobby', {});
    let expected = 5000 - 100;
    if (meAfter.isWinner) {
      const share = Math.floor(show.round.pot / winners.length);
      const myIndex = winners.findIndex((s) => s.isMe);
      const remainder = show.round.pot - share * winners.length;
      expected += share + (myIndex < remainder ? 1 : 0);
    }
    assert.equal(lobby.user.coins, expected);
  });
});

test('Solo Roulette and Lucky Slots settle practice chips correctly over the socket', async () => {
  await withServer({}, async ({ connect }) => {
    const player = await connect('solo_player', 'Solo Player');
    const lobby = await ack(player, 'getLobby', {});
    assert.equal(lobby.ok, true);
    const live = lobby.games.filter((g) => g.type === 'live').map((g) => g.id).sort();
    const solo = lobby.games.filter((g) => g.type === 'solo').map((g) => g.id).sort();
    assert.deepEqual(live, ['blackjack', 'dice', 'dragontiger', 'teenpatti']);
    assert.deepEqual(solo, ['roulette', 'slots']);

    const roulette = await ack(player, 'soloPlay', { gameId: 'roulette', betType: 'red', amount: 100 });
    assert.equal(roulette.ok, true, roulette.error);
    assert.ok(roulette.result.number >= 0 && roulette.result.number <= 36);
    assert.equal(roulette.result.color, E.rouletteColor(roulette.result.number));
    assert.equal(roulette.coins, 5000 - 100 + roulette.result.gross);

    const slots = await ack(player, 'soloPlay', { gameId: 'slots', amount: 50 });
    assert.equal(slots.ok, true, slots.error);
    assert.equal(slots.result.reels.length, 3);
    assert.equal(slots.coins, roulette.coins - 50 + slots.result.gross);

    const badBet = await ack(player, 'soloPlay', { gameId: 'roulette', betType: 'not-a-bet', amount: 100 });
    assert.equal(badBet.ok, false);
    const tooMuch = await ack(player, 'soloPlay', { gameId: 'slots', amount: 999999 });
    assert.equal(tooMuch.ok, false);

    const after = await ack(player, 'getLobby', {});
    assert.equal(after.user.coins, slots.coins);
  });
});

test('A player who joins during a live round can take the next open seat', async () => {
  await withServer({ liveMs: 10000, minRevealMs: 300, resetMs: 300 }, async ({ connect }) => {
    const host = await connect('seat_host', 'Seat Host');
    const qp = await ack(host, 'quickPlay', { gameId: 'dragontiger' });
    assert.equal(qp.ok, true, qp.error);

    const livePromise = nextState(host, (s) => s.phase === 'live');
    assert.equal((await ack(host, 'startRound', {})).ok, true);
    const live = await livePromise;
    assert.equal(live.seats.length, 4);
    assert.equal(live.seats.filter((s) => s.isBot).length, 3);

    const late = await connect('late_player', 'Late Player');
    const join = await ack(late, 'joinRoom', { roomCode: qp.code });
    assert.equal(join.ok, true, join.error);
    assert.equal(join.state.you.role, 'spectator');
    assert.equal(join.state.canTakeSeat, true);

    const take = await ack(late, 'takeSeat', {});
    assert.equal(take.ok, true, take.error);
    assert.equal(take.seated, false);
    assert.equal(take.wantSeat, true);

    const revealP = nextState(late, (s) => s.phase === 'showdown');
    const hostRevealP = nextState(host, (s) => s.phase === 'showdown');
    await sleep(340);
    assert.equal((await ack(host, 'showAll', {})).ok, true);
    await Promise.all([revealP, hostRevealP]);

    const resetP = nextState(late, (s) => s.phase === 'waiting', 3000);
    const waiting = await resetP;
    assert.equal(waiting.you.role, 'spectator');
    assert.equal(waiting.you.wantSeat, true);

    const nextLiveP = nextState(late, (s) => s.phase === 'live');
    assert.equal((await ack(host, 'startRound', {})).ok, true);
    const nextLive = await nextLiveP;
    assert.equal(nextLive.you.role, 'player', 'the waiting spectator should be seated for the next round');
    assert.equal(nextLive.you.wantSeat, false);
    assert.equal(nextLive.seats.length, 4);
    assert.equal(nextLive.seats.filter((s) => s.isBot).length, 2, 'one BOT seat makes room for the new human');
  });
});
