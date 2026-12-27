'use strict';

/**
 * Royal Arena — play-money social casino server.
 *
 * - Real people can host or join rooms and play live against each other.
 * - Empty seats are filled by clearly labeled BOT players when a round starts.
 * - Spectators can back a seated player with practice chips. The backers' pool
 *   is shared by everyone who backed a winning seat, in proportion to stakes.
 * - Every outcome comes from server-side crypto randomness. There are no admin
 *   win controls, no hidden odds, no purchases and no cash payouts.
 */

const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const express = require('express');
const { Server } = require('socket.io');
const E = require('./engine');

const MAX_SEATS = 5;
const START_COINS = 5000;
const FREE_CHIPS = 1000;
const FREE_CHIPS_CAP = 100000;
const MAX_COINS = 1000000;
const MAX_SOLO_STAKE = 2000;
const BACK_STEPS = [50, 100, 250, 500];
const RAISE_STEPS = [100, 500, 1000];
const RESET_MS = 8000;
const BOT_NAMES = ['Arjun', 'Meera', 'Kabir', 'Zara', 'Rohan', 'Isha', 'Vikram', 'Anaya', 'Dev', 'Tara'];

const GAMES = {
  teenpatti: {
    id: 'teenpatti', name: 'Teen Patti', type: 'live', ante: 100, maxRaises: 3,
    liveMs: 15000, minRevealMs: 3000, bonusTitle: 'Best 3-card hand wins'
  },
  dragontiger: {
    id: 'dragontiger', name: 'Dragon Tiger', type: 'live', ante: 100, maxRaises: 2,
    liveMs: 15000, minRevealMs: 3000, bonusTitle: 'One card each, highest wins'
  },
  blackjack: {
    id: 'blackjack', name: 'Blackjack Duel', type: 'live', ante: 100, maxRaises: 0,
    liveMs: 25000, minRevealMs: 5000, bonusTitle: 'Beat the dealer'
  },
  dice: {
    id: 'dice', name: 'Lucky Dice', type: 'live', ante: 50, maxRaises: 2,
    liveMs: 12000, minRevealMs: 3000, bonusTitle: 'Highest dice total wins'
  },
  roulette: { id: 'roulette', name: 'European Roulette', type: 'solo' },
  slots: { id: 'slots', name: 'Lucky Slots', type: 'solo' }
};

const ROOM_PREFIX = { teenpatti: 'TP', dragontiger: 'DT', blackjack: 'BJ', dice: 'LD' };

function createAppServer(options = {}) {
  const timing = options.timing || {};
  const liveMsFor = (gameId) => timing.liveMs ?? GAMES[gameId].liveMs;
  const minRevealMsFor = (gameId) => Math.min(timing.minRevealMs ?? GAMES[gameId].minRevealMs, liveMsFor(gameId));
  const resetMs = timing.resetMs ?? RESET_MS;

  const app = express();
  app.disable('x-powered-by');
  app.use('/public', express.static(path.join(__dirname, 'public'), { index: false }));
  app.use(express.static(path.join(__dirname, 'public'), { index: false }));
  app.get(['/', '/index.html'], (_req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
  });
  app.get('/healthz', (_req, res) => {
    res.json({ ok: true, rooms: rooms.size, players: users.size, playMoneyOnly: true });
  });

  const httpServer = http.createServer(app);
  const io = new Server(httpServer, { serveClient: true });

  /** @type {Map<string, {loginId:string,name:string,coins:number}>} */
  const users = new Map();
  /** @type {Map<string, string>} loginId -> socket.id */
  const userSockets = new Map();
  /** @type {Map<string, string>} loginId -> room code */
  const userRoom = new Map();
  /** @type {Map<string, any>} room code -> room */
  const rooms = new Map();
  let botCounter = 0;

  /* ------------------------------ helpers ------------------------------ */

  function sanitizeName(raw) {
    let value = String(raw ?? '').trim().replace(/\s+/g, ' ');
    if (!value) value = 'Player';
    if ([...value].length > 20) value = [...value].slice(0, 20).join('');
    if (!/^[\p{L}\p{N} _.\-]+$/u.test(value)) return null;
    return value;
  }

  function sanitizeRoomCode(raw) {
    const value = String(raw ?? '').trim().toUpperCase();
    return /^[A-Z0-9_-]{3,12}$/.test(value) ? value : null;
  }

  function displaySeatName(seat) {
    return seat.isBot ? `BOT ${seat.name}` : seat.name;
  }

  function pushLog(room, text, kind = 'info') {
    room.log.push({ t: Date.now(), text, kind });
    if (room.log.length > 16) room.log.splice(0, room.log.length - 16);
  }

  function userCoins(user) {
    return user ? user.coins : 0;
  }

  function creditUser(user, amount) {
    if (!user || amount <= 0) return;
    user.coins = Math.min(MAX_COINS, user.coins + amount);
  }

  function roomBot(room, loginId) {
    return room.seats.find((s) => s.isBot && s.loginId === loginId);
  }

  function seatCoins(room, seat) {
    if (seat.isBot) {
      const bot = roomBot(room, seat.loginId);
      return bot ? bot.botCoins : (seat.botCoins ?? 0);
    }
    return userCoins(users.get(seat.loginId));
  }

  function creditSeat(room, seat, amount) {
    if (!seat || amount <= 0) return;
    if (seat.isBot) {
      const bot = roomBot(room, seat.loginId);
      if (bot) bot.botCoins += amount;
      else seat.botCoins = (seat.botCoins ?? 0) + amount;
    } else {
      creditUser(users.get(seat.loginId), amount);
    }
  }

  function debitSeat(room, seat, amount) {
    if (seat.isBot) {
      const bot = roomBot(room, seat.loginId);
      if (!bot) return false;
      if (bot.botCoins < amount + 500) bot.botCoins += 5000; // house refills practice chips for bots
      bot.botCoins -= amount;
      return true;
    }
    const user = users.get(seat.loginId);
    if (!user || user.coins < amount) return false;
    user.coins -= amount;
    return true;
  }

  /* --------------------------- room membership -------------------------- */

  function generateRoomCode(gameId) {
    const prefix = ROOM_PREFIX[gameId] || 'RM';
    for (let i = 0; i < 50; i++) {
      const code = `${prefix}-${crypto.randomInt(1000, 10000)}`;
      if (!rooms.has(code)) return code;
    }
    return `${prefix}-${crypto.randomInt(10000, 100000)}`;
  }

  function addBotSeat(room) {
    if (room.round || room.seats.length >= MAX_SEATS) return null;
    const used = new Set(room.seats.filter((s) => s.isBot).map((s) => s.name));
    const pool = BOT_NAMES.filter((n) => !used.has(n));
    if (pool.length === 0) return null;
    const name = pool[crypto.randomInt(pool.length)];
    const seat = { loginId: `bot_${++botCounter}`, name, isBot: true, botCoins: START_COINS };
    room.seats.push(seat);
    return seat;
  }

  function removeOneBot(room) {
    for (let i = room.seats.length - 1; i >= 0; i--) {
      if (room.seats[i].isBot) {
        const [gone] = room.seats.splice(i, 1);
        return gone;
      }
    }
    return null;
  }

  /**
   * A table aims for four seats. With 1-3 humans, BOTs fill the rest; with
   * 4-5 humans there are no BOTs. Before a human sits down, drop surplus BOTs.
   */
  function targetSeatCount(humanCount) {
    return Math.max(2, Math.min(MAX_SEATS, humanCount >= 4 ? humanCount : 4));
  }

  function makeRoomForHuman(room, humanCount) {
    const target = targetSeatCount(humanCount);
    while (room.seats.length >= target && room.seats.some((s) => s.isBot)) removeOneBot(room);
    return room.seats.length < MAX_SEATS;
  }

  function addHumanToRoom(room, user) {
    if (room.seats.some((s) => !s.isBot && s.loginId === user.loginId)) return;
    if (room.spectators.has(user.loginId)) return;

    if (!room.round) {
      const humansAfter = room.seats.filter((s) => !s.isBot).length + 1;
      if (makeRoomForHuman(room, humansAfter)) {
        room.seats.push({ loginId: user.loginId, name: user.name, isBot: false, botCoins: 0 });
        return;
      }
    }
    room.spectators.set(user.loginId, { name: user.name, wantSeat: false, joinedAt: Date.now() });
  }

  /** Seat a spectator immediately (only when no round is running). */
  function trySeatNow(room, loginId) {
    if (room.round) return false;
    const sp = room.spectators.get(loginId);
    if (!sp) return false;
    const humansAfter = room.seats.filter((s) => !s.isBot).length + 1;
    if (!makeRoomForHuman(room, humansAfter)) return false;
    room.seats.push({ loginId, name: users.get(loginId)?.name || sp.name, isBot: false, botCoins: 0 });
    room.spectators.delete(loginId);
    return true;
  }

  function promoteWantSeat(room) {
    for (const [loginId, sp] of [...room.spectators.entries()]) {
      if (!sp.wantSeat) continue;
      if (room.seats.length >= MAX_SEATS) {
        if (!removeOneBot(room)) continue;
      }
      room.seats.push({ loginId, name: users.get(loginId)?.name || sp.name, isBot: false, botCoins: 0 });
      room.spectators.delete(loginId);
      pushLog(room, `${users.get(loginId)?.name || sp.name} takes a seat for this round.`, 'seat');
    }
  }

  function chooseNextHost(room) {
    const seated = room.seats.find((s) => !s.isBot);
    if (seated) return seated.loginId;
    for (const loginId of room.spectators.keys()) return loginId;
    return null;
  }

  /**
   * Remove a human from a room. During a live round their seat stays visible
   * and finishes on auto so the other players and backers are not affected.
   * Returns true when the room was deleted.
   */
  function removeUserFromRoom(room, loginId) {
    let wasHost = room.hostId === loginId;
    const wasSeated = room.seats.some((s) => !s.isBot && s.loginId === loginId);
    room.seats = room.seats.filter((s) => s.isBot || s.loginId !== loginId);
    room.spectators.delete(loginId);

    if (room.round) {
      const rs = room.round.seats.find((s) => !s.isBot && s.loginId === loginId);
      if (rs) {
        if (room.round.phase === 'live') {
          rs.autopilot = true;
          rs.done = true; // auto-stand in Blackjack; other games have no per-player action left
          rs.botRaises = [];
          pushLog(room, `${rs.name} left the table. Their hand plays on auto.`, 'info');
        } else {
          rs.away = true;
        }
      }
    } else if (wasSeated) {
      pushLog(room, `${users.get(loginId)?.name || 'A player'} left the table.`, 'info');
    }

    const hostStillHere = room.hostId && (
      room.seats.some((s) => !s.isBot && s.loginId === room.hostId) || room.spectators.has(room.hostId)
    );
    if (wasHost || !hostStillHere) {
      const nextHost = chooseNextHost(room);
      if (!nextHost) {
        rooms.delete(room.code);
        return true;
      }
      room.hostId = nextHost;
      if (!room.seats.some((s) => !s.isBot && s.loginId === nextHost)) {
        const sp = room.spectators.get(nextHost);
        if (sp) {
          if (!room.round) {
            trySeatNow(room, nextHost);
          } else {
            sp.wantSeat = true;
          }
        }
      }
      const newName = users.get(nextHost)?.name || room.spectators.get(nextHost)?.name || 'A player';
      pushLog(room, `${newName} is now the host.`, 'info');
    }
    return false;
  }

  function detachUser(loginId) {
    const code = userRoom.get(loginId);
    userRoom.delete(loginId);
    if (!code) return;
    const room = rooms.get(code);
    if (!room) return;
    const deleted = removeUserFromRoom(room, loginId);
    if (!deleted) broadcastRoom(room);
    broadcastLobby();
  }

  /* ----------------------------- serializers ---------------------------- */

  function roomSummaries() {
    const list = [];
    for (const room of rooms.values()) {
      const round = room.round;
      const phase = round ? round.phase : 'waiting';
      const source = round ? round.seats : room.seats;
      list.push({
        code: room.code,
        gameId: room.gameId,
        gameName: GAMES[room.gameId].name,
        phase,
        humans: source.filter((s) => !s.isBot && !s.away && !s.autopilot).length,
        bots: source.filter((s) => s.isBot).length,
        spectators: room.spectators.size,
        seats: source.length,
        maxSeats: MAX_SEATS,
        hostName: users.get(room.hostId)?.name || 'Host',
        createdAt: room.createdAt
      });
    }
    list.sort((a, b) => {
      const order = { waiting: 0, live: 1, showdown: 2 };
      return (order[a.phase] - order[b.phase]) || (b.humans - a.humans) || (a.createdAt - b.createdAt);
    });
    return list;
  }

  function buildRoomState(room, viewerLoginId) {
    const viewerUser = users.get(viewerLoginId);
    const viewerSpec = room.spectators.get(viewerLoginId);
    const round = room.round;
    const phase = round ? round.phase : 'waiting';
    const source = round
      ? round.seats.map((s, i) => ({ ...s, seatIndex: i }))
      : room.seats.map((s, i) => ({ ...s, seatIndex: i, cards: [], dice: null, raises: 0, done: true }));
    const viewerSeated = source.some((s) => !s.isBot && s.loginId === viewerLoginId);
    const viewerRole = viewerSeated ? 'player' : 'spectator';
    const revealAll = phase === 'showdown';
    const spectatorSeeAll = viewerRole === 'spectator' && phase === 'live';

    const seats = source.map((s) => {
      const isMe = !s.isBot && s.loginId === viewerLoginId;
      const visible = !!round && (revealAll || spectatorSeeAll || isMe);
      let cards = [];
      let dice = null;
      let handLabel = '';

      if (round) {
        if (round.gameId === 'dice') {
          dice = visible && s.dice ? [...s.dice] : null;
          handLabel = visible && s.dice ? `Total ${s.dice[0] + s.dice[1]}` : '';
        } else {
          cards = (s.cards || []).map((c) => (visible ? E.cardToClient(c) : { hidden: true }));
          if (visible) {
            if (round.gameId === 'teenpatti') handLabel = s.hand.label;
            else if (round.gameId === 'dragontiger') handLabel = `High card ${E.rankLabel(s.cards[0].rank)}`;
            else if (round.gameId === 'blackjack') handLabel = E.bjLabel(s.cards);
          }
        }
      }

      return {
        seatIndex: s.seatIndex,
        loginId: s.loginId,
        name: s.name,
        isBot: !!s.isBot,
        isHost: room.hostId === s.loginId,
        isMe,
        coins: seatCoins(room, s),
        cards,
        dice,
        handLabel,
        hasCards: !!(round && ((s.cards && s.cards.length) || s.dice)),
        done: !!s.done,
        bust: !!s.bust,
        away: !!s.away,
        autopilot: !!s.autopilot,
        raises: s.raises || 0,
        isWinner: phase === 'showdown' && (round.winnerIds || []).includes(s.loginId)
      };
    });

    const bets = round
      ? round.bets.map((b) => {
          const st = round.seats.find((x) => x.loginId === b.seatLoginId);
          return {
            id: b.id,
            bettorName: b.name,
            seatLoginId: b.seatLoginId,
            seatName: st ? displaySeatName(st) : b.seatName,
            amount: b.amount,
            payout: b.payout || 0,
            mine: b.loginId === viewerLoginId
          };
        })
      : [];
    const betsBySeat = {};
    for (const b of bets) betsBySeat[b.seatLoginId] = (betsBySeat[b.seatLoginId] || 0) + b.amount;
    const yourBets = bets.filter((b) => b.mine);

    let dealer = null;
    if (round && round.gameId === 'blackjack') {
      const d = round.dealer;
      const showAll = phase === 'showdown';
      const first = E.bjValue([d.cards[0]]);
      const full = E.bjValue(d.cards);
      dealer = {
        cards: d.cards.map((c, i) => (showAll || i === 0 ? E.cardToClient(c) : { hidden: true })),
        total: showAll ? full.total : first.total,
        label: showAll
          ? (full.total > 21 ? `Dealer bust ${full.total}` : `Dealer ${full.total}`)
          : `Dealer shows ${first.total}`,
        revealed: showAll
      };
    }

    let canTakeSeat = false;
    let takeSeatHint = '';
    if (viewerRole === 'spectator' && viewerSpec) {
      const humanSeats = room.seats.filter((s) => !s.isBot).length;
      if (humanSeats < MAX_SEATS) canTakeSeat = true;
      else takeSeatHint = 'Room is full of players.';
    }

    const humanSeated = room.seats.some((s) => !s.isBot);
    const canStart = phase === 'waiting' && room.hostId === viewerLoginId && humanSeated;

    return {
      code: room.code,
      gameId: room.gameId,
      phase,
      serverNow: Date.now(),
      you: {
        loginId: viewerLoginId,
        name: viewerUser?.name || viewerSpec?.name || 'Player',
        coins: userCoins(viewerUser),
        role: viewerRole,
        isHost: room.hostId === viewerLoginId,
        seatIndex: source.findIndex((s) => !s.isBot && s.loginId === viewerLoginId),
        wantSeat: !!(viewerSpec && viewerSpec.wantSeat)
      },
      hostId: room.hostId,
      hostName: users.get(room.hostId)?.name || room.spectators.get(room.hostId)?.name || 'Host',
      seats,
      seatsFilled: source.length,
      maxSeats: MAX_SEATS,
      spectatorCount: room.spectators.size,
      canStart,
      canTakeSeat,
      takeSeatHint,
      dealer,
      round: round ? {
        gameId: round.gameId,
        pot: round.pot,
        carriedIn: round.carriedIn,
        spectatorPool: round.spectatorPool,
        startedAt: round.startedAt,
        endsAt: round.endsAt,
        minRevealAt: round.minRevealAt,
        resetAt: round.resetAt || null,
        canReveal: phase === 'live' && room.hostId === viewerLoginId,
        canBet: phase === 'live' && viewerRole === 'spectator',
        canRaise: phase === 'live' && viewerRole === 'player' && (GAMES[round.gameId].maxRaises || 0) > 0,
        maxRaises: GAMES[round.gameId].maxRaises || 0,
        bets,
        betsBySeat,
        yourBets,
        winningSeatIds: phase === 'showdown' ? round.winnerIds : [],
        message: round.message || '',
        refundNote: round.refundNote || ''
      } : null,
      log: room.log.slice(-10).map((l) => ({ t: l.t, text: l.text, kind: l.kind }))
    };
  }

  function broadcastRoom(room) {
    const memberIds = new Set();
    for (const s of room.seats) if (!s.isBot) memberIds.add(s.loginId);
    for (const id of room.spectators.keys()) memberIds.add(id);
    if (room.round) for (const s of room.round.seats) if (!s.isBot) memberIds.add(s.loginId);
    for (const loginId of memberIds) {
      if (userRoom.get(loginId) !== room.code) continue;
      const sid = userSockets.get(loginId);
      if (!sid) continue;
      const sock = io.sockets.sockets.get(sid);
      if (!sock) continue;
      sock.emit('roomState', buildRoomState(room, loginId));
    }
  }

  function broadcastLobby() {
    const payload = { rooms: roomSummaries(), serverNow: Date.now() };
    for (const sock of io.sockets.sockets.values()) sock.emit('lobby', payload);
  }

  function publicGames() {
    return Object.values(GAMES).map((g) => ({
      id: g.id,
      name: g.name,
      type: g.type,
      ante: g.ante ?? null,
      maxRaises: g.maxRaises ?? 0,
      liveMs: g.type === 'live' ? liveMsFor(g.id) : null,
      minRevealMs: g.type === 'live' ? minRevealMsFor(g.id) : null
    }));
  }

  /* ----------------------------- round engine --------------------------- */

  function startRound(room, loginId) {
    if (room.hostId !== loginId) return { error: 'Only the host can start a round.' };
    if (room.round) return { error: 'A round is already in progress.' };
    const game = GAMES[room.gameId];
    if (!game || game.type !== 'live') return { error: 'Pick a live table game to start a round.' };

    promoteWantSeat(room);
    if (room.hostId && room.spectators.has(room.hostId) && !room.seats.some((s) => !s.isBot && s.loginId === room.hostId)) {
      const sp = room.spectators.get(room.hostId);
      if (sp) sp.wantSeat = true;
      promoteWantSeat(room);
    }

    const humans = room.seats.filter((s) => !s.isBot);
    if (humans.length === 0) return { error: 'Take a seat before starting the round.' };

    const broke = humans.filter((s) => userCoins(users.get(s.loginId)) < game.ante);
    if (broke.length > 0) {
      return { error: `Not enough practice chips for the ${game.ante}-chip ante: ${broke.map((s) => s.name).join(', ')}. Add free chips first.` };
    }

    const target = targetSeatCount(humans.length);
    const desiredBots = Math.max(0, target - humans.length);
    while (room.seats.filter((s) => s.isBot).length > desiredBots) removeOneBot(room);
    while (room.seats.length < target && room.seats.length < MAX_SEATS) {
      if (!addBotSeat(room)) break;
    }

    const startedAt = Date.now();
    const deck = E.shuffle(E.makeDeck(room.gameId === 'blackjack' ? 2 : 1));
    const antes = [];

    const roundSeats = room.seats.map((roomSeat, idx) => {
      if (!debitSeat(room, roomSeat, game.ante)) {
        throw new Error(`Could not collect ante from ${roomSeat.name}`);
      }
      antes.push(game.ante);
      const player = {
        loginId: roomSeat.loginId,
        name: roomSeat.name,
        isBot: !!roomSeat.isBot,
        isHost: room.hostId === roomSeat.loginId,
        cards: [],
        dice: null,
        hand: null,
        raises: 0,
        done: false,
        bust: false,
        away: false,
        autopilot: false,
        contribution: game.ante,
        botRaises: [],
        botActAt: 0
      };

      if (room.gameId === 'teenpatti') {
        player.cards = [deck.pop(), deck.pop(), deck.pop()];
        player.hand = E.evaluateTeenPatti(player.cards);
      } else if (room.gameId === 'dragontiger') {
        player.cards = [deck.pop()];
      } else if (room.gameId === 'blackjack') {
        player.cards = [deck.pop(), deck.pop()];
        if (E.bjValue(player.cards).total >= 21) {
          player.done = true;
          if (E.bjValue(player.cards).total > 21) player.bust = true;
        }
        if (player.isBot) player.botActAt = startedAt + 1200 + idx * 250 + crypto.randomInt(0, 600);
      } else if (room.gameId === 'dice') {
        player.dice = E.rollDice(2, 6);
      }
      return player;
    });

    // Plan one or two automatic raises for each bot (non-Blackjack games).
    if ((game.maxRaises || 0) > 0) {
      for (const seat of roundSeats) {
        if (!seat.isBot) continue;
        const maxBotRaises = Math.min(2, game.maxRaises);
        const count = crypto.randomInt(1, maxBotRaises + 1);
        let at = 0;
        for (let i = 0; i < count; i++) {
          at += crypto.randomInt(1800, 3800);
          seat.botRaises.push({
            at: startedAt + at,
            amount: RAISE_STEPS[crypto.randomInt(0, RAISE_STEPS.length)]
          });
        }
      }
    }

    const dealer = room.gameId === 'blackjack'
      ? { cards: [deck.pop(), deck.pop()], revealed: false }
      : null;

    const carriedIn = room.carriedPot;
    room.carriedPot = 0;
    const anteTotal = antes.reduce((sum, n) => sum + n, 0);
    const pot = anteTotal + carriedIn;

    const round = {
      gameId: room.gameId,
      phase: 'live',
      seats: roundSeats,
      pot,
      carriedIn,
      spectatorPool: 0,
      bets: [],
      betSeq: 0,
      deck,
      dealer,
      startedAt,
      endsAt: startedAt + liveMsFor(room.gameId),
      minRevealAt: startedAt + minRevealMsFor(room.gameId),
      resetAt: 0,
      winnerIds: [],
      message: '',
      refundNote: ''
    };
    room.round = round;

    pushLog(room, `${game.name} round started. Ante ${game.ante} each. Pot ${pot}.`, 'start');
    if (carriedIn > 0) pushLog(room, `${carriedIn} chips carried into this pot from the last round.`, 'info');
    const bots = roundSeats.filter((s) => s.isBot).length;
    if (bots > 0) pushLog(room, `${bots} BOT ${bots === 1 ? 'player fills' : 'players fill'} open seats.`, 'info');
    if (roundSeats.some((s) => !s.isBot)) {
      pushLog(room, 'Spectators can now back a player. Betting closes at the reveal.', 'info');
    }
    return { ok: true };
  }

  function resolveRound(room) {
    const round = room.round;
    if (!round || round.phase !== 'live') return;
    const now = Date.now();
    let winnerIds = [];
    let resultLine = '';

    if (round.gameId === 'teenpatti') {
      let best = null;
      const winners = [];
      for (const seat of round.seats) {
        if (best === null || E.compareScores(seat.hand.score, best) > 0) {
          best = seat.hand.score;
          winners.length = 0;
          winners.push(seat);
        } else if (E.compareScores(seat.hand.score, best) === 0) {
          winners.push(seat);
        }
      }
      winnerIds = winners.map((s) => s.loginId);
      const bestLabel = winners[0].hand.label;
      resultLine = winners.length === 1
        ? `${displaySeatName(winners[0])} wins with ${bestLabel}.`
        : `${winners.map(displaySeatName).join(' and ')} tie with ${bestLabel}.`;
    } else if (round.gameId === 'dragontiger') {
      const top = Math.max(...round.seats.map((s) => s.cards[0].rank));
      const winners = round.seats.filter((s) => s.cards[0].rank === top);
      winnerIds = winners.map((s) => s.loginId);
      resultLine = winners.length === 1
        ? `${displaySeatName(winners[0])} wins with ${E.rankLabel(top)} high.`
        : `${winners.map(displaySeatName).join(' and ')} tie with ${E.rankLabel(top)} high.`;
    } else if (round.gameId === 'dice') {
      const top = Math.max(...round.seats.map((s) => s.dice[0] + s.dice[1]));
      const winners = round.seats.filter((s) => s.dice[0] + s.dice[1] === top);
      winnerIds = winners.map((s) => s.loginId);
      resultLine = winners.length === 1
        ? `${displaySeatName(winners[0])} wins with a total of ${top}.`
        : `${winners.map(displaySeatName).join(' and ')} tie with ${top}.`;
    } else if (round.gameId === 'blackjack') {
      while (E.bjValue(round.dealer.cards).total < 17) {
        round.dealer.cards.push(round.deck.pop());
      }
      round.dealer.revealed = true;
      const dealerValue = E.bjValue(round.dealer.cards);
      const dealerBust = dealerValue.total > 21;
      const winners = round.seats.filter((seat) => {
        const value = E.bjValue(seat.cards);
        return value.total <= 21 && (dealerBust || value.total > dealerValue.total);
      });
      winnerIds = winners.map((s) => s.loginId);
      if (dealerBust) {
        resultLine = winners.length
          ? `Dealer busts with ${dealerValue.total}. ${winners.map(displaySeatName).join(' and ')} ${winners.length === 1 ? 'beats' : 'beat'} the dealer.`
          : `Dealer busts with ${dealerValue.total}, but every player also busted.`;
      } else if (winners.length === 0) {
        resultLine = `Dealer stands on ${dealerValue.total} and takes the pot.`;
      } else {
        resultLine = `${winners.map(displaySeatName).join(' and ')} ${winners.length === 1 ? 'beats' : 'beat'} the dealer's ${dealerValue.total}.`;
      }
    }

    round.winnerIds = winnerIds;

    // Main pot.
    if (winnerIds.length > 0) {
      const share = Math.floor(round.pot / winnerIds.length);
      let remainder = round.pot - share * winnerIds.length;
      winnerIds.forEach((id, i) => {
        const seat = round.seats.find((s) => s.loginId === id);
        creditSeat(room, seat, share + (i < remainder ? 1 : 0));
      });
      const potLine = winnerIds.length === 1
        ? `${displaySeatName(round.seats.find((s) => s.loginId === winnerIds[0]))} takes the ${round.pot}-chip pot.`
        : `The ${round.pot}-chip pot is split ${winnerIds.length} ways.`;
      round.message = `${resultLine} ${potLine}`;
      pushLog(room, `${resultLine} ${potLine}`, 'win');
    } else {
      room.carriedPot = round.pot;
      round.message = `${resultLine} The ${round.pot}-chip pot carries over to the next round.`;
      pushLog(room, round.message, 'win');
    }

    // Back-a-player pool.
    const settlement = E.settleSpectatorPool(round.bets, winnerIds, round.spectatorPool);
    if (settlement.mode === 'paid') {
      for (const payout of settlement.payouts) {
        const bet = round.bets.find((b) => b.id === payout.betId);
        if (bet) bet.payout = payout.amount;
        creditUser(users.get(payout.loginId), payout.amount);
      }
      const paidTotal = settlement.payouts.reduce((sum, p) => sum + p.amount, 0);
      round.refundNote = `${paidTotal}-chip backers' pool paid to ${settlement.payouts.length} winning ${settlement.payouts.length === 1 ? 'ticket' : 'tickets'}.`;
      pushLog(room, round.refundNote, 'payout');
    } else if (settlement.mode === 'refund') {
      for (const refund of settlement.refunds) {
        const bet = round.bets.find((b) => b.id === refund.betId);
        if (bet) bet.payout = bet.amount;
        creditUser(users.get(refund.loginId), refund.amount);
      }
      round.refundNote = 'No winning backers. Every back-a-player stake was refunded.';
      pushLog(room, round.refundNote, 'payout');
    } else {
      round.refundNote = '';
    }

    round.phase = 'showdown';
    round.resetAt = now + resetMs;

    broadcastRoom(room);
    broadcastLobby();
  }

  function resetRound(room) {
    if (!room.round) return;
    room.round = null;
    pushLog(room, 'Round complete. The host can start the next round.', 'info');
    broadcastRoom(room);
    broadcastLobby();
  }

  function tickRoom(room) {
    const round = room.round;
    if (!round) return;
    const now = Date.now();

    if (round.phase === 'live') {
      let changed = false;
      const game = GAMES[round.gameId];

      if (round.gameId === 'blackjack') {
        for (const seat of round.seats) {
          if (!seat.isBot || seat.done) continue;
          if (now < (seat.botActAt || 0)) continue;
          const value = E.bjValue(seat.cards);
          if (value.total < 17) {
            seat.cards.push(round.deck.pop());
            const after = E.bjValue(seat.cards);
            pushLog(room, `BOT ${seat.name} hits and has ${after.total}.`, 'bot');
            if (after.total >= 21) {
              seat.done = true;
              if (after.total > 21) {
                seat.bust = true;
                pushLog(room, `BOT ${seat.name} busts with ${after.total}.`, 'bot');
              }
            }
          } else {
            seat.done = true;
            pushLog(room, `BOT ${seat.name} stands on ${value.total}.`, 'bot');
          }
          seat.botActAt = now + 900;
          changed = true;
        }

        if (round.seats.every((s) => s.done)) {
          resolveRound(room);
          return;
        }
        if (now >= round.endsAt) {
          for (const seat of round.seats) seat.done = true;
          pushLog(room, 'Time is up. Remaining hands stand.', 'info');
          resolveRound(room);
          return;
        }
      } else {
        if ((game.maxRaises || 0) > 0) {
          for (const seat of round.seats) {
            if (!seat.isBot) continue;
            while (seat.botRaises.length > 0 && seat.botRaises[0].at <= now) {
              const plan = seat.botRaises.shift();
              if (seat.raises >= game.maxRaises) continue;
              const roomSeat = roomBot(room, seat.loginId) || { isBot: true, loginId: seat.loginId, botCoins: START_COINS };
              if (!debitSeat(room, roomSeat, plan.amount)) continue;
              seat.raises += 1;
              seat.contribution += plan.amount;
              round.pot += plan.amount;
              pushLog(room, `BOT ${seat.name} raises ${plan.amount}.`, 'bot');
              changed = true;
            }
          }
        }
        if (now >= round.endsAt) {
          resolveRound(room);
          return;
        }
      }

      if (changed) broadcastRoom(room);
    } else if (round.phase === 'showdown' && now >= round.resetAt) {
      resetRound(room);
    }
  }

  const tickTimer = setInterval(() => {
    for (const room of [...rooms.values()]) {
      try {
        tickRoom(room);
      } catch (err) {
        console.error('[tick] room error:', err);
      }
    }
  }, 300);
  if (typeof tickTimer.unref === 'function') tickTimer.unref();

  /* --------------------------- socket helpers --------------------------- */

  function reply(ack, data) {
    if (typeof ack === 'function') ack(data);
  }
  function ok(ack, data = {}) {
    reply(ack, { ok: true, ...data });
  }
  function fail(ack, error) {
    reply(ack, { ok: false, error });
  }

  function registerSocket(socket, rawLoginId, rawName) {
    const name = sanitizeName(rawName);
    if (name === null) return { error: 'Display name can use letters, numbers, spaces, . _ - (max 20 characters).' };

    let loginId = String(rawLoginId ?? '').trim();
    if (!loginId && socket.data.loginId) loginId = socket.data.loginId;
    if (!loginId) {
      do {
        loginId = `guest_${crypto.randomInt(1000, 10000)}`;
      } while (users.has(loginId));
    }
    if (!/^[A-Za-z0-9_-]{3,20}$/.test(loginId)) {
      return { error: 'User ID must be 3-20 letters, numbers, _ or -.' };
    }

    // Leave a previous identity on this socket.
    if (socket.data.loginId && socket.data.loginId !== loginId) {
      const prev = socket.data.loginId;
      if (userSockets.get(prev) === socket.id) {
        detachUser(prev);
        userSockets.delete(prev);
      }
      socket.data.loginId = null;
    }

    // Replace an older socket that uses the same login ID (e.g. page refresh).
    const oldSocketId = userSockets.get(loginId);
    if (oldSocketId && oldSocketId !== socket.id) {
      const old = io.sockets.sockets.get(oldSocketId);
      if (old) {
        old.data.loginId = null;
        old.emit('sessionReplaced');
        old.disconnect(true);
      }
      detachUser(loginId);
      userSockets.delete(loginId);
    }

    let user = users.get(loginId);
    if (!user) user = { loginId, name, coins: START_COINS };
    else user.name = name;
    users.set(loginId, user);

    socket.data.loginId = loginId;
    userSockets.set(loginId, socket.id);
    return { user };
  }

  function context(socket) {
    const loginId = socket.data.loginId;
    if (!loginId) return { error: 'Join with a player name first.' };
    const user = users.get(loginId);
    if (!user) return { error: 'Player profile not found. Reload the page.' };
    const code = userRoom.get(loginId);
    const room = code ? rooms.get(code) : null;
    return { loginId, user, code, room };
  }

  function enterRoom(room, user, socket) {
    addHumanToRoom(room, user);
    userRoom.set(user.loginId, room.code);
    socket.data.roomCode = room.code;
    broadcastRoom(room);
    broadcastLobby();
    const state = buildRoomState(room, user.loginId);
    return { code: room.code, state };
  }

  function hostRoomFor(socket, payload, ack, legacy) {
    const ctx = context(socket);
    if (ctx.error) return fail(ack, ctx.error);
    const gameId = String(payload.gameId || (legacy ? 'teenpatti' : ''));
    const game = GAMES[gameId];
    if (!game || game.type !== 'live') return fail(ack, 'Pick a live table game to host a room.');
    const rawCode = payload.roomCode ?? payload.room;
    let code = sanitizeRoomCode(rawCode);
    if (rawCode && !code) return fail(ack, 'Room code must be 3-12 letters, numbers, _ or -.');
    if (!code) code = generateRoomCode(gameId);
    if (rooms.has(code)) return fail(ack, 'That room code is already in use. Pick another code or join it.');

    // Leave the current room before creating the new one.
    if (ctx.room) detachUser(ctx.loginId);

    const room = {
      code,
      gameId,
      hostId: ctx.user.loginId,
      seats: [],
      spectators: new Map(),
      round: null,
      carriedPot: 0,
      log: [],
      createdAt: Date.now()
    };
    rooms.set(code, room);
    pushLog(room, `${ctx.user.name} opened room ${code} for ${game.name}.`, 'start');
    const result = enterRoom(room, ctx.user, socket);
    ok(ack, result);
  }

  function joinRoomFor(socket, payload, ack) {
    const ctx = context(socket);
    if (ctx.error) return fail(ack, ctx.error);
    const rawCode = payload.roomCode ?? payload.room ?? payload.code;
    const code = sanitizeRoomCode(rawCode);
    if (!code) return fail(ack, 'Enter a room code with 3-12 letters, numbers, _ or -.');
    const room = rooms.get(code);
    if (!room) return fail(ack, `Room ${code} was not found. Check the code or host a new room.`);

    if (ctx.room === room) {
      broadcastRoom(room);
      return ok(ack, { code, state: buildRoomState(room, ctx.loginId) });
    }
    if (ctx.room) detachUser(ctx.loginId);
    const result = enterRoom(room, ctx.user, socket);
    ok(ack, result);
  }

  function quickPlayFor(socket, payload, ack) {
    const ctx = context(socket);
    if (ctx.error) return fail(ack, ctx.error);
    const gameId = String(payload.gameId || '');
    const game = GAMES[gameId];
    if (!game || game.type !== 'live') return fail(ack, 'Pick a live table game for Quick Play.');

    if (ctx.room && ctx.room.gameId === gameId) {
      // Fresh quick play should not keep the player stuck in an old room.
      detachUser(ctx.loginId);
    } else if (ctx.room) {
      detachUser(ctx.loginId);
    }

    const candidates = [...rooms.values()]
      .filter((r) => r.gameId === gameId && !r.round && r.seats.filter((s) => !s.isBot).length < MAX_SEATS && r.hostId !== ctx.loginId)
      .sort((a, b) => {
        const ah = a.seats.filter((s) => !s.isBot).length;
        const bh = b.seats.filter((s) => !s.isBot).length;
        return (bh - ah) || (a.createdAt - b.createdAt);
      });

    let room = candidates[0] || null;
    if (!room) {
      const code = generateRoomCode(gameId);
      room = {
        code,
        gameId,
        hostId: ctx.user.loginId,
        seats: [],
        spectators: new Map(),
        round: null,
        carriedPot: 0,
        log: [],
        createdAt: Date.now()
      };
      rooms.set(code, room);
      pushLog(room, `${ctx.user.name} opened room ${code} for ${game.name}.`, 'start');
    }
    const result = enterRoom(room, ctx.user, socket);
    ok(ack, result);
  }

  /* ------------------------------ socket API ----------------------------- */

  io.on('connection', (socket) => {
    socket.on('register', (payload, ack) => {
      try {
        const p = payload || {};
        const result = registerSocket(socket, p.loginId, p.name);
        if (result.error) return fail(ack, result.error);
        ok(ack, { user: { loginId: result.user.loginId, name: result.user.name, coins: result.user.coins } });
      } catch (err) {
        console.error('[register]', err);
        fail(ack, 'Could not create your player profile.');
      }
    });

    socket.on('getLobby', (_payload, ack) => {
      try {
        const loginId = socket.data.loginId;
        const user = loginId ? users.get(loginId) : null;
        ok(ack, {
          games: publicGames(),
          rooms: roomSummaries(),
          user: user ? { loginId: user.loginId, name: user.name, coins: user.coins } : null,
          serverNow: Date.now()
        });
      } catch (err) {
        console.error('[getLobby]', err);
        fail(ack, 'Could not load the lobby.');
      }
    });

    socket.on('addChips', (payload, ack) => {
      try {
        const ctx = context(socket);
        if (ctx.error) return fail(ack, ctx.error);
        if (ctx.user.coins >= FREE_CHIPS_CAP) return fail(ack, 'You already have plenty of practice chips.');
        ctx.user.coins = Math.min(FREE_CHIPS_CAP, ctx.user.coins + FREE_CHIPS);
        if (ctx.room) broadcastRoom(ctx.room);
        ok(ack, { coins: ctx.user.coins });
      } catch (err) {
        console.error('[addChips]', err);
        fail(ack, 'Could not add practice chips.');
      }
    });

    socket.on('quickPlay', (payload, ack) => {
      try { quickPlayFor(socket, payload || {}, ack); }
      catch (err) { console.error('[quickPlay]', err); fail(ack, 'Could not start Quick Play.'); }
    });

    socket.on('hostRoom', (payload, ack) => {
      try { hostRoomFor(socket, payload || {}, ack, false); }
      catch (err) { console.error('[hostRoom]', err); fail(ack, 'Could not create the room.'); }
    });

    socket.on('hostGame', (payload, ack) => {
      try { hostRoomFor(socket, payload || {}, ack, true); }
      catch (err) { console.error('[hostGame]', err); fail(ack, 'Could not create the room.'); }
    });

    socket.on('joinRoom', (payload, ack) => {
      try { joinRoomFor(socket, payload || {}, ack); }
      catch (err) { console.error('[joinRoom]', err); fail(ack, 'Could not join the room.'); }
    });

    socket.on('joinGame', (payload, ack) => {
      try { joinRoomFor(socket, payload || {}, ack); }
      catch (err) { console.error('[joinGame]', err); fail(ack, 'Could not join the room.'); }
    });

    socket.on('leaveRoom', (_payload, ack) => {
      try {
        const ctx = context(socket);
        if (ctx.error) return fail(ack, ctx.error);
        detachUser(ctx.loginId);
        socket.data.roomCode = null;
        ok(ack, {});
      } catch (err) {
        console.error('[leaveRoom]', err);
        fail(ack, 'Could not leave the room.');
      }
    });

    socket.on('startRound', (_payload, ack) => {
      try {
        const ctx = context(socket);
        if (ctx.error) return fail(ack, ctx.error);
        if (!ctx.room) return fail(ack, 'You are not in a room.');
        const result = startRound(ctx.room, ctx.loginId);
        if (result.error) return fail(ack, result.error);
        broadcastRoom(ctx.room);
        broadcastLobby();
        ok(ack, {});
      } catch (err) {
        console.error('[startRound]', err);
        fail(ack, 'Could not start the round. Check everyone has enough practice chips.');
      }
    });

    socket.on('addBot', (_payload, ack) => {
      try {
        const ctx = context(socket);
        if (ctx.error) return fail(ack, ctx.error);
        if (!ctx.room) return fail(ack, 'You are not in a room.');
        if (ctx.room.hostId !== ctx.loginId) return fail(ack, 'Only the host can add a BOT player.');
        if (ctx.room.round) return fail(ack, 'Wait for this round to end.');
        if (ctx.room.seats.length >= MAX_SEATS) return fail(ack, 'All seats are full.');
        const seat = addBotSeat(ctx.room);
        if (!seat) return fail(ack, 'No BOT players are available right now.');
        pushLog(ctx.room, `BOT ${seat.name} joined the table.`, 'info');
        broadcastRoom(ctx.room);
        broadcastLobby();
        ok(ack, {});
      } catch (err) {
        console.error('[addBot]', err);
        fail(ack, 'Could not add a BOT player.');
      }
    });

    socket.on('removeBot', (_payload, ack) => {
      try {
        const ctx = context(socket);
        if (ctx.error) return fail(ack, ctx.error);
        if (!ctx.room) return fail(ack, 'You are not in a room.');
        if (ctx.room.hostId !== ctx.loginId) return fail(ack, 'Only the host can remove a BOT player.');
        if (ctx.room.round) return fail(ack, 'Wait for this round to end.');
        const gone = removeOneBot(ctx.room);
        if (!gone) return fail(ack, 'There is no BOT player to remove.');
        pushLog(ctx.room, `BOT ${gone.name} left the table.`, 'info');
        broadcastRoom(ctx.room);
        broadcastLobby();
        ok(ack, {});
      } catch (err) {
        console.error('[removeBot]', err);
        fail(ack, 'Could not remove the BOT player.');
      }
    });

    socket.on('bet', (payload, ack) => {
      try {
        const ctx = context(socket);
        if (ctx.error) return fail(ack, ctx.error);
        const room = ctx.room;
        if (!room || !room.round) return fail(ack, 'There is no live round to raise.');
        const round = room.round;
        if (round.phase !== 'live') return fail(ack, 'Betting is closed for this round.');
        const amount = Number(typeof payload === 'object' && payload !== null ? payload.amount : payload);
        if (!Number.isInteger(amount) || !RAISE_STEPS.includes(amount)) return fail(ack, 'Choose a raise of 100, 500 or 1,000 chips.');
        const game = GAMES[round.gameId];
        if ((game.maxRaises || 0) <= 0) return fail(ack, 'This game does not use raises. Hit or stand instead.');
        if (Date.now() >= round.endsAt) return fail(ack, 'Betting is closed for this round.');
        const seat = round.seats.find((s) => !s.isBot && s.loginId === ctx.loginId);
        if (!seat) return fail(ack, 'Only seated players can raise. Back a player from the spectator panel.');
        if (seat.raises >= game.maxRaises) return fail(ack, `Raise limit reached (${game.maxRaises} per round).`);
        if (ctx.user.coins < amount) return fail(ack, 'Not enough practice chips. Add free chips first.');
        ctx.user.coins -= amount;
        seat.raises += 1;
        seat.contribution += amount;
        round.pot += amount;
        pushLog(room, `${seat.name} raises ${amount}.`, 'raise');
        broadcastRoom(room);
        ok(ack, {});
      } catch (err) {
        console.error('[bet]', err);
        fail(ack, 'Could not place the raise.');
      }
    });

    function doBlackjackAction(socket, action, ack) {
      const ctx = context(socket);
      if (ctx.error) return fail(ack, ctx.error);
      const room = ctx.room;
      if (!room || !room.round || room.round.gameId !== 'blackjack') return fail(ack, 'There is no live Blackjack hand.');
      const round = room.round;
      if (round.phase !== 'live') return fail(ack, 'This hand is already finished.');
      if (action !== 'hit' && action !== 'stand') return fail(ack, 'Choose Hit or Stand.');
      const seat = round.seats.find((s) => !s.isBot && s.loginId === ctx.loginId);
      if (!seat) return fail(ack, 'Only seated players can play their hand.');
      if (seat.done) return fail(ack, 'Your hand is already finished.');

      if (action === 'hit') {
        seat.cards.push(round.deck.pop());
        const value = E.bjValue(seat.cards);
        if (value.total >= 21) {
          seat.done = true;
          if (value.total > 21) seat.bust = true;
          pushLog(room, `${seat.name} hits and ${value.total > 21 ? `busts with ${value.total}` : 'hits 21'}.`, 'info');
        } else {
          pushLog(room, `${seat.name} hits and has ${value.total}.`, 'info');
        }
      } else {
        seat.done = true;
        pushLog(room, `${seat.name} stands on ${E.bjValue(seat.cards).total}.`, 'info');
      }

      if (round.seats.every((s) => s.done)) {
        resolveRound(room);
      } else {
        broadcastRoom(room);
      }
      ok(ack, {});
    }

    socket.on('hit', (_payload, ack) => {
      try { doBlackjackAction(socket, 'hit', ack); }
      catch (err) { console.error('[hit]', err); fail(ack, 'Could not hit.'); }
    });

    socket.on('stand', (_payload, ack) => {
      try { doBlackjackAction(socket, 'stand', ack); }
      catch (err) { console.error('[stand]', err); fail(ack, 'Could not stand.'); }
    });

    socket.on('blackjackAction', (payload, ack) => {
      try { doBlackjackAction(socket, payload && payload.action, ack); }
      catch (err) { console.error('[blackjackAction]', err); fail(ack, 'Could not play the hand.'); }
    });

    socket.on('showAll', (_payload, ack) => {
      try {
        const ctx = context(socket);
        if (ctx.error) return fail(ack, ctx.error);
        const room = ctx.room;
        if (!room || !room.round) return fail(ack, 'There is no live round to reveal.');
        if (room.hostId !== ctx.loginId) return fail(ack, 'Only the host can reveal the round.');
        const round = room.round;
        if (round.phase !== 'live') return fail(ack, 'This round is already revealed.');
        if (Date.now() < round.minRevealAt) return fail(ack, 'Hold on a moment. Give backers time to place their bets.');
        if (round.gameId === 'blackjack') {
          for (const seat of round.seats) seat.done = true;
        }
        resolveRound(room);
        ok(ack, {});
      } catch (err) {
        console.error('[showAll]', err);
        fail(ack, 'Could not reveal the round.');
      }
    });

    socket.on('placeSpectatorBet', (payload, ack) => {
      try {
        const ctx = context(socket);
        if (ctx.error) return fail(ack, ctx.error);
        const room = ctx.room;
        if (!room || !room.round) return fail(ack, 'Backing opens when a round starts.');
        const round = room.round;
        if (round.phase !== 'live') return fail(ack, 'Backing is closed for this round.');
        if (Date.now() >= round.endsAt) return fail(ack, 'Backing is closed for this round.');
        if (round.seats.some((s) => !s.isBot && s.loginId === ctx.loginId)) {
          return fail(ack, 'You are playing this round. Only spectators can back players.');
        }
        if (!room.spectators.has(ctx.loginId)) return fail(ack, 'Join the room as a spectator to back players.');
        const seatLoginId = String(payload?.seatLoginId ?? '');
        const target = round.seats.find((s) => s.loginId === seatLoginId);
        if (!target) return fail(ack, 'Pick a seated player to back.');
        const amount = Number(payload?.amount);
        if (!Number.isInteger(amount) || !BACK_STEPS.includes(amount)) return fail(ack, 'Choose 50, 100, 250 or 500 chips.');
        if (ctx.user.coins < amount) return fail(ack, 'Not enough practice chips. Add free chips first.');
        ctx.user.coins -= amount;
        round.spectatorPool += amount;
        round.betSeq += 1;
        round.bets.push({
          id: `b${round.betSeq}`,
          loginId: ctx.loginId,
          name: ctx.user.name,
          seatLoginId: target.loginId,
          seatName: displaySeatName(target),
          amount,
          payout: 0
        });
        pushLog(room, `${ctx.user.name} backs ${displaySeatName(target)} with ${amount}.`, 'bet');
        broadcastRoom(room);
        ok(ack, { coins: ctx.user.coins, seatName: displaySeatName(target) });
      } catch (err) {
        console.error('[placeSpectatorBet]', err);
        fail(ack, 'Could not place your back-a-player bet.');
      }
    });

    socket.on('takeSeat', (_payload, ack) => {
      try {
        const ctx = context(socket);
        if (ctx.error) return fail(ack, ctx.error);
        const room = ctx.room;
        if (!room) return fail(ack, 'You are not in a room.');
        if (room.seats.some((s) => !s.isBot && s.loginId === ctx.loginId)) return ok(ack, { seated: true });
        const sp = room.spectators.get(ctx.loginId);
        if (!sp) return fail(ack, 'You are not watching this room.');
        const humanSeats = room.seats.filter((s) => !s.isBot).length;
        if (humanSeats >= MAX_SEATS) return fail(ack, 'Room is full of players.');

        if (!room.round) {
          trySeatNow(room, ctx.loginId);
          pushLog(room, `${ctx.user.name} takes a seat.`, 'seat');
          broadcastRoom(room);
          broadcastLobby();
          return ok(ack, { seated: true });
        }
        sp.wantSeat = true;
        pushLog(room, `${ctx.user.name} will take a seat next round.`, 'seat');
        broadcastRoom(room);
        ok(ack, { seated: false, wantSeat: true });
      } catch (err) {
        console.error('[takeSeat]', err);
        fail(ack, 'Could not take a seat.');
      }
    });

    socket.on('soloPlay', (payload, ack) => {
      try {
        const ctx = context(socket);
        if (ctx.error) return fail(ack, ctx.error);
        if (ctx.room) return fail(ack, 'Leave your live room before playing an instant solo game.');
        const gameId = String(payload?.gameId ?? '');
        if (!['roulette', 'slots'].includes(gameId)) return fail(ack, 'Choose Roulette or Lucky Slots.');
        const amount = Number(payload?.amount);
        if (!Number.isInteger(amount) || amount < 10 || amount > MAX_SOLO_STAKE) {
          return fail(ack, `Stake must be a whole number between 10 and ${MAX_SOLO_STAKE} practice chips.`);
        }
        if (ctx.user.coins < amount) return fail(ack, 'Not enough practice chips. Add free chips first.');

        let result;
        if (gameId === 'roulette') {
          const betType = String(payload?.betType ?? '');
          if (!E.ROULETTE_BETS.has(betType)) return fail(ack, 'Pick a valid Roulette bet.');
          ctx.user.coins -= amount;
          result = E.playRoulette(betType, amount);
        } else {
          ctx.user.coins -= amount;
          result = E.playSlots(amount);
        }
        creditUser(ctx.user, result.gross);
        ok(ack, { gameId, result, coins: ctx.user.coins });
      } catch (err) {
        console.error('[soloPlay]', err);
        fail(ack, 'Could not finish the game. Please try again.');
      }
    });

    socket.on('disconnect', () => {
      try {
        const loginId = socket.data.loginId;
        if (!loginId) return;
        if (userSockets.get(loginId) !== socket.id) return;
        userSockets.delete(loginId);
        detachUser(loginId);
      } catch (err) {
        console.error('[disconnect]', err);
      }
    });
  });

  /* ------------------------------- lifecycle ----------------------------- */

  function start(port = process.env.PORT || 3000, host = process.env.HOST || '0.0.0.0') {
    return new Promise((resolve, reject) => {
      httpServer.once('error', reject);
      httpServer.listen(port, host, () => {
        httpServer.removeListener('error', reject);
        resolve(httpServer.address());
      });
    });
  }

  function close() {
    clearInterval(tickTimer);
    return new Promise((resolve) => {
      io.close(() => resolve());
      if (typeof httpServer.closeAllConnections === 'function') httpServer.closeAllConnections();
    });
  }

  return { app, httpServer, io, start, close, _debug: { users, rooms, userRoom, userSockets } };
}

if (require.main === module) {
  const appServer = createAppServer();
  appServer.start().then((addr) => {
    console.log(`Royal Arena running at http://localhost:${addr.port}`);
    console.log('Play-money only. No purchases, no cash prizes, no rigged odds.');
  }).catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}

module.exports = { createAppServer, GAMES };
