(() => {
  'use strict';

  if (typeof window.io !== 'function') {
    initBrowserGames();
    return;
  }

  function initBrowserGames() {
    const games = {
      teenpatti: { name: 'Teen Patti', image: './public/images/baccarat.webp', blurb: 'Make the best three-card hand against three BOT opponents.' },
      dragontiger: { name: 'Dragon Tiger', image: './public/images/dragontiger.webp', blurb: 'Pick a side and draw one card. Highest card wins; ties refund your stake.' },
      blackjack: { name: 'Blackjack Duel', image: './public/images/baccarat.webp', blurb: 'Hit or stand, then try to beat the dealer without going over 21.' },
      dice: { name: 'Lucky Dice', image: './public/images/jackpot.webp', blurb: 'Roll two dice against three BOT opponents. Highest total wins.' },
      roulette: { name: 'European Roulette', image: './public/images/roulette.webp', blurb: 'Pick a bet on the single-zero wheel and spin.' },
      slots: { name: 'Lucky Slots', image: './public/images/slots.webp', blurb: 'Spin three reels. Match symbols for a practice-chip payout.' }
    };
    const amountChoices = [50, 100, 250, 500];
    const rouletteChoices = [
      ['red', 'Red', '1:1'], ['black', 'Black', '1:1'], ['green', 'Green', '35:1'],
      ['odd', 'Odd', '1:1'], ['even', 'Even', '1:1'], ['low', '1–18', '1:1'], ['high', '19–36', '1:1']
    ];
    const symbols = [
      { id: 'seven', glyph: '7', multiplier: 100 },
      { id: 'diamond', glyph: '💎', multiplier: 40 },
      { id: 'bell', glyph: '🔔', multiplier: 20 },
      { id: 'star', glyph: '⭐', multiplier: 12 },
      { id: 'cherry', glyph: '🍒', multiplier: 8 },
      { id: 'lemon', glyph: '🍋', multiplier: 6 }
    ];
    const suits = ['♠', '♥', '♦', '♣'];
    const ranks = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
    const rankValue = (rank) => ranks.indexOf(rank) + 2;
    const randomInt = (max) => Math.floor(Math.random() * max);
    const $ = (selector, root = document) => root.querySelector(selector);
    const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (char) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]
    ));
    const fmt = (value) => Number(value).toLocaleString('en-US');
    const savedCoins = localStorage.getItem('ra_browser_coins');
    let coins = savedCoins === null ? 5000 : Number(savedCoins);
    if (!Number.isSafeInteger(coins) || coins < 0) coins = 5000;
    let activeGame = null;
    let stake = 100;
    let rouletteBet = 'red';
    let round = null;

    function saveCoins() {
      localStorage.setItem('ra_browser_coins', String(coins));
      const balance = $('#coinBalance');
      if (balance) balance.textContent = fmt(coins);
    }

    function renderLobby() {
      const grid = $('#gameGrid');
      if (grid) {
        grid.innerHTML = Object.entries(games).map(([id, game]) => `
          <article class="game-card solo">
            <div class="game-art">
              <img src="${game.image}" alt="" width="720" height="720" loading="lazy" />
              <span class="game-tag instant">Browser game</span>
            </div>
            <div class="game-body">
              <div class="game-title-row"><h3>${game.name}</h3><span class="ante-pill">Practice chips</span></div>
              <p>${game.blurb}</p>
              <div class="game-foot"><span class="game-meta">Playable here · no account needed</span>
                <button class="btn btn-gold-outline btn-sm" type="button" data-local-game="${id}">Play now</button>
              </div>
            </div>
          </article>`).join('');
      }

      const balance = $('#coinBalance');
      if (balance) balance.textContent = fmt(coins);
      const profile = $('#profileName');
      if (profile) profile.textContent = localStorage.getItem('ra_name') || 'Player';
      const nameInput = $('#displayNameInput');
      if (nameInput) nameInput.value = localStorage.getItem('ra_name') || '';
      const rooms = $('.lobby-rooms');
      if (rooms) {
        rooms.innerHTML = `<div class="panel private-panel"><div><span class="eyebrow">Offline play</span>
          <h3>All six games work right here</h3><p>This GitHub Pages version runs in your browser and includes BOT opponents. Online rooms require the separate Node.js server.</p></div></div>`;
      }
      const heroPill = $('.hero-pill');
      if (heroPill) heroPill.innerHTML = '<span class="live-dot" aria-hidden="true"></span> Six games · Play vs BOTs · No sign-in';
      const heroLead = $('.hero-lead');
      if (heroLead) heroLead.textContent = 'Play Teen Patti, Dragon Tiger, Blackjack, Lucky Dice, European Roulette and Lucky Slots right in your browser with free practice chips.';
      const heroPoints = document.querySelectorAll('.hero-points li');
      if (heroPoints[1]) heroPoints[1].innerHTML = '<span aria-hidden="true">✓</span> No account or server needed';
      if (heroPoints[2]) heroPoints[2].innerHTML = '<span aria-hidden="true">✓</span> Labeled BOT opponents';
      const heroButton = $('[data-action="quick-play"]');
      if (heroButton) {
        heroButton.dataset.localGame = 'teenpatti';
        heroButton.removeAttribute('data-action');
        heroButton.textContent = 'Play Teen Patti';
      }
      const notice = $('.notice-strip p');
      if (notice) notice.innerHTML = '<strong>Browser play:</strong> chips are saved on this device. Every round is against BOTs; no account or server connection is needed.';
      const rules = document.querySelectorAll('.rules-card');
      const ruleCopy = [
        ['Pick any game', 'Choose one of the six games. Every game is playable in this browser.'],
        ['Play a round', 'Play card and dice games against clearly labeled BOT opponents.'],
        ['Use practice chips', 'Your practice-chip balance is saved on this device. Add free chips any time.'],
        ['Free to play', 'No purchases or cash prizes. Results use browser randomness and are not server-verified.']
      ];
      rules.forEach((card, index) => {
        const title = card.querySelector('h3');
        const text = card.querySelector('p');
        if (title && text && ruleCopy[index]) {
          title.textContent = ruleCopy[index][0];
          text.textContent = ruleCopy[index][1];
        }
      });
      document.querySelectorAll('.footer-chip').forEach((chip, index) => {
        if (index === 1) chip.textContent = 'Browser RNG';
        if (index === 2) chip.textContent = 'BOTs labeled';
      });
    }

    function newDeck() {
      const deck = [];
      for (const suit of suits) for (const rank of ranks) deck.push({ suit, rank, value: rankValue(rank) });
      for (let i = deck.length - 1; i > 0; i--) {
        const j = randomInt(i + 1);
        [deck[i], deck[j]] = [deck[j], deck[i]];
      }
      return deck;
    }

    function cardHtml(card, hidden = false) {
      if (hidden) return '<span class="playing-card back"><span class="card-back-mark" aria-hidden="true">♠</span></span>';
      const red = card.suit === '♥' || card.suit === '♦';
      return `<span class="playing-card${red ? ' red' : ''}"><span class="card-rank">${card.rank}</span><span class="card-suit">${card.suit}</span></span>`;
    }

    function evaluateTeenPatti(cards) {
      const values = cards.map((card) => card.value).sort((a, b) => b - a);
      const asc = [...values].sort((a, b) => a - b);
      const flush = cards.every((card) => card.suit === cards[0].suit);
      const wheel = asc[0] === 2 && asc[1] === 3 && asc[2] === 14;
      const sequence = (asc[1] === asc[0] + 1 && asc[2] === asc[1] + 1) || wheel;
      const sequenceValue = wheel ? 13.5 : asc[2];
      if (values[0] === values[2]) return { score: [5, values[0]], label: `Trail of ${ranks[values[0] - 2]}s` };
      if (sequence && flush) return { score: [4, sequenceValue], label: 'Pure sequence' };
      if (sequence) return { score: [3, sequenceValue], label: 'Sequence' };
      if (flush) return { score: [2, ...values], label: 'Colour' };
      const pair = values[0] === values[1] ? values[0] : (values[1] === values[2] ? values[1] : 0);
      if (pair) return { score: [1, pair, values.find((value) => value !== pair)], label: `Pair of ${ranks[pair - 2]}s` };
      return { score: [0, ...values], label: `High card ${ranks[values[0] - 2]}` };
    }

    function compareScore(a, b) {
      for (let i = 0; i < Math.max(a.length, b.length); i++) {
        if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) - (b[i] || 0);
      }
      return 0;
    }

    function blackjackTotal(cards) {
      let total = 0;
      let aces = 0;
      cards.forEach((card) => {
        if (card.value === 14) { total += 11; aces++; }
        else total += Math.min(card.value, 10);
      });
      while (total > 21 && aces) { total -= 10; aces--; }
      return total;
    }

    function currentBalanceMarkup() {
      return `<p class="modal-note">Practice chips: <strong>${fmt(coins)}</strong></p>`;
    }

    function renderGame() {
      const dialog = $('#soloDialog');
      if (!dialog || !activeGame) return;
      const game = games[activeGame];
      const canPlay = coins >= stake || (activeGame === 'blackjack' && round && !round.finished);
      let body = '';

      if (activeGame === 'roulette') {
        const result = round?.result;
        body = `<div class="roulette-stage"><div class="roulette-result ${result ? result.color : 'idle'}">${result ? result.number : '?'}</div>
          <div class="result-copy">${result ? result.message : 'Choose a bet and spin.'}</div></div>
          <div class="solo-section"><span class="solo-label">Bet</span><div class="choice-grid">
          ${rouletteChoices.map(([id, label, payout]) => `<button class="choice-chip${rouletteBet === id ? ' active' : ''}" data-roulette="${id}" type="button">${label} · ${payout}</button>`).join('')}
          </div></div>`;
      } else if (activeGame === 'slots') {
        const result = round?.result;
        body = `<div class="slot-stage"><div class="reels">${(result?.reels || ['?', '?', '?']).map((symbol) => `<div class="reel"><span class="reel-glyph ${symbol.id}">${symbol.glyph}</span></div>`).join('')}</div>
          <div class="slot-copy">${result ? result.message : 'Match symbols to win practice chips.'}</div>
          <div class="paytable">${symbols.map((symbol) => `<div class="pay-row"><span>${symbol.glyph} ${symbol.glyph} ${symbol.glyph}</span><span>${symbol.multiplier}×</span></div>`).join('')}
          <div class="pay-row"><span>Any pair</span><span>1.2×</span></div></div></div>`;
      } else if (activeGame === 'blackjack') {
        const hand = round?.player || [];
        const dealer = round?.dealer || [];
        body = `<div class="solo-section"><span class="solo-label">You · ${hand.length ? blackjackTotal(hand) : '—'}</span><div class="cards-row">${hand.map(cardHtml).join('')}</div></div>
          <div class="solo-section"><span class="solo-label">Dealer${round?.finished ? ` · ${blackjackTotal(dealer)}` : ''}</span><div class="cards-row">${dealer.map((card, index) => cardHtml(card, index === 1 && !round?.finished)).join('')}</div></div>
          ${round?.message ? `<div class="result-banner"><span class="result-icon">🏆</span><div><strong>Round result</strong><p>${round.message}</p></div></div>` : ''}`;
      } else if (activeGame === 'teenpatti' || activeGame === 'dragontiger') {
        const hands = round?.hands || [];
        body = hands.length ? hands.map((hand) => `<div class="solo-section"><span class="solo-label">${escapeHtml(hand.name)}${hand.isYou ? ' · YOU' : ' · BOT'}${round.finished ? ` · ${escapeHtml(hand.label)}` : ''}</span><div class="cards-row">${hand.cards.map(cardHtml).join('')}</div></div>`).join('') :
          `<p class="modal-sub">${game.blurb}</p>`;
        if (round?.message) body += `<div class="result-banner"><span class="result-icon">🏆</span><div><strong>Round result</strong><p>${round.message}</p></div></div>`;
      } else if (activeGame === 'dice') {
        const rolls = round?.rolls || [];
        body = rolls.length ? rolls.map((roll) => `<div class="back-row"><strong>${escapeHtml(roll.name)}${roll.isYou ? ' · YOU' : ' · BOT'}</strong><span>${roll.dice.join(' + ')} = ${roll.total}</span></div>`).join('') :
          `<p class="modal-sub">${game.blurb}</p>`;
        if (round?.message) body += `<div class="result-banner"><span class="result-icon">🎲</span><div><strong>Round result</strong><p>${round.message}</p></div></div>`;
      }

      const blackjackLive = activeGame === 'blackjack' && round && !round.finished;
      const buttonLabel = round?.finished ? 'Play again' : (blackjackLive ? 'Deal cards' : 'Play round');
      const controls = activeGame === 'blackjack' && round && !round.finished
        ? `<button class="btn btn-primary" type="button" data-game-action="hit" ${round.playerDone || !canPlay ? 'disabled' : ''}>Hit</button>
           <button class="btn btn-outline" type="button" data-game-action="stand" ${round.playerDone ? 'disabled' : ''}>Stand</button>`
        : `<button class="btn btn-primary btn-lg btn-block" type="button" data-game-action="play-round" ${!canPlay ? 'disabled' : ''}>${buttonLabel} · ${fmt(stake)}</button>`;

      dialog.innerHTML = `<div class="modal-card">
        <button class="modal-close" type="button" data-game-action="close" aria-label="Close game">✕</button>
        <span class="eyebrow">Browser game · Practice chips</span><h2 id="soloTitle">${game.name}</h2>
        ${body}
        ${activeGame !== 'blackjack' || !round || round.finished ? `<div class="solo-section"><span class="solo-label">Stake</span>
          <div class="amount-row">${amountChoices.map((amount) => `<button class="amount-chip${stake === amount ? ' active' : ''}" type="button" data-stake="${amount}">${amount}</button>`).join('')}</div></div>` : ''}
        ${controls}
        ${!canPlay && !round?.finished ? '<p class="modal-error">Not enough practice chips. Add free chips from the page header.</p>' : ''}
        ${currentBalanceMarkup()}<p class="modal-note">Browser randomness · Results are not server verified.</p>
      </div>`;
      if (!dialog.open) dialog.showModal();
    }

    function dealCards(count, deck) {
      return deck.splice(0, count);
    }

    function resultMessage(win, payout, amount) {
      if (payout > amount) return `You won ${fmt(payout - amount)} chips. ${fmt(payout)} returned to your balance.`;
      if (payout === amount) return `Push. Your ${fmt(amount)}-chip stake was returned.`;
      return `No win this round. You lost ${fmt(amount)} chips.`;
    }

    function settle(payout, message) {
      coins += payout;
      round.finished = true;
      round.message = message || resultMessage(payout > stake ? true : payout === stake, payout, stake);
      saveCoins();
      renderGame();
    }

    function startBlackjack() {
      if (coins < stake) return;
      coins -= stake;
      const deck = newDeck();
      const player = dealCards(2, deck);
      const dealer = dealCards(2, deck);
      round = { deck, player, dealer, playerDone: false, finished: false, message: '' };
      if (blackjackTotal(player) === 21) finishBlackjack();
      else renderGame();
    }

    function finishBlackjack() {
      if (!round || round.finished) return;
      const playerTotal = blackjackTotal(round.player);
      while (blackjackTotal(round.dealer) < 17) round.dealer.push(...dealCards(1, round.deck));
      const dealerTotal = blackjackTotal(round.dealer);
      let payout = 0;
      if (playerTotal <= 21 && (dealerTotal > 21 || playerTotal > dealerTotal)) {
        payout = round.player.length === 2 && playerTotal === 21 ? Math.floor(stake * 2.5) : stake * 2;
      } else if (playerTotal === dealerTotal) payout = stake;
      settle(payout, `${playerTotal > 21 ? `You bust at ${playerTotal}.` : `You have ${playerTotal}.`} Dealer has ${dealerTotal}. ${resultMessage(payout > stake, payout, stake)}`);
    }

    function playRound() {
      if (!activeGame || coins < stake) return;
      if (activeGame === 'blackjack') { startBlackjack(); return; }
      coins -= stake;

      if (activeGame === 'roulette') {
        const number = randomInt(37);
        const redNumbers = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
        const color = number === 0 ? 'green' : (redNumbers.has(number) ? 'red' : 'black');
        const win = rouletteBet === color || (rouletteBet === 'odd' && number > 0 && number % 2 === 1) ||
          (rouletteBet === 'even' && number > 0 && number % 2 === 0) ||
          (rouletteBet === 'low' && number >= 1 && number <= 18) || (rouletteBet === 'high' && number >= 19);
        const payout = win ? stake * (rouletteBet === 'green' ? 36 : 2) : 0;
        round = { finished: true, result: { number, color, payout, message: win ? `${number} ${color}. ${resultMessage(true, payout, stake)}` : `${number} ${color}. ${resultMessage(false, 0, stake)}` } };
        coins += payout;
      } else if (activeGame === 'slots') {
        const reels = Array.from({ length: 3 }, () => symbols[randomInt(symbols.length)]);
        let multiplier = 0;
        if (reels.every((symbol) => symbol.id === reels[0].id)) multiplier = reels[0].multiplier;
        else if (new Set(reels.map((symbol) => symbol.id)).size < 3) multiplier = 1.2;
        const payout = Math.floor(stake * multiplier);
        round = { finished: true, result: { reels, payout, message: payout ? `${resultMessage(true, payout, stake)}` : `No match this spin. You lost ${fmt(stake)} chips.` } };
        coins += payout;
      } else if (activeGame === 'dice') {
        const rolls = Array.from({ length: 4 }, (_, index) => {
          const dice = [1 + randomInt(6), 1 + randomInt(6)];
          return { name: index === 0 ? 'You' : `BOT ${index}`, isYou: index === 0, dice, total: dice[0] + dice[1] };
        });
        const best = Math.max(...rolls.map((roll) => roll.total));
        const winners = rolls.filter((roll) => roll.total === best);
        const won = winners.some((roll) => roll.isYou);
        const payout = won ? Math.floor(stake * rolls.length / winners.length) : 0;
        round = { finished: true, rolls, payout, message: won ? `You rolled ${best}, the highest total. ${resultMessage(true, payout, stake)}` : `A BOT rolled ${best}. You lost ${fmt(stake)} chips.` };
        coins += payout;
      } else if (activeGame === 'dragontiger') {
        const deck = newDeck();
        const you = deck[0];
        const bot = deck[1];
        const comparison = you.value - bot.value;
        const payout = comparison === 0 ? stake : (comparison > 0 ? stake * 2 : 0);
        round = { finished: true, hands: [
          { name: 'You', isYou: true, cards: [you], label: `You: ${you.rank}${you.suit}` },
          { name: 'BOT Dealer', isYou: false, cards: [bot], label: `BOT: ${bot.rank}${bot.suit}` }
        ], payout, message: comparison === 0 ? `Tie. Your ${fmt(stake)}-chip stake is returned.` : (comparison > 0 ? `Your ${you.rank} beats the BOT's ${bot.rank}. ${resultMessage(true, payout, stake)}` : `The BOT's ${bot.rank} beats your ${you.rank}. You lost ${fmt(stake)} chips.`) };
        coins += payout;
      } else if (activeGame === 'teenpatti') {
        const deck = newDeck();
        const hands = Array.from({ length: 4 }, (_, index) => {
          const cards = dealCards(3, deck);
          const rank = evaluateTeenPatti(cards);
          return { name: index === 0 ? 'You' : `BOT ${index}`, isYou: index === 0, cards, ...rank };
        });
        const bestScore = hands.reduce((best, hand) => compareScore(hand.score, best) > 0 ? hand.score : best, hands[0].score);
        const winners = hands.filter((hand) => compareScore(hand.score, bestScore) === 0);
        const won = winners.some((hand) => hand.isYou);
        const payout = won ? Math.floor(stake * hands.length / winners.length) : 0;
        round = { finished: true, hands, payout, message: won ? `Your ${hands[0].label} is ${winners.length === 1 ? 'the winner' : 'tied for the win'}. ${resultMessage(true, payout, stake)}` : `A BOT wins with ${winners[0].label}. You lost ${fmt(stake)} chips.` };
        coins += payout;
      }

      saveCoins();
      renderGame();
    }

    function closeGame() {
      const dialog = $('#soloDialog');
      if (dialog?.open) dialog.close();
      activeGame = null;
      round = null;
    }

    document.addEventListener('click', (event) => {
      const button = event.target.closest('button');
      if (!button) return;
      if (button.hasAttribute('data-local-game')) {
        activeGame = button.dataset.localGame;
        stake = 100;
        rouletteBet = 'red';
        round = null;
        renderGame();
        return;
      }
      const action = button.dataset.gameAction;
      if (action) {
        if (action === 'close') closeGame();
        else if (action === 'play-round' || action === 'play-again') playRound();
        else if (action === 'hit' && round && !round.finished && !round.playerDone) {
          round.player.push(...dealCards(1, round.deck));
          if (blackjackTotal(round.player) >= 21) {
            round.playerDone = true;
            finishBlackjack();
          } else renderGame();
        } else if (action === 'stand' && round && !round.finished) {
          round.playerDone = true;
          finishBlackjack();
        }
        return;
      }
      if (button.dataset.stake) {
        stake = Number(button.dataset.stake);
        if (amountChoices.includes(stake)) renderGame();
        return;
      }
      if (button.dataset.roulette) {
        rouletteBet = button.dataset.roulette;
        renderGame();
        return;
      }
      if (button.dataset.action === 'add-chips') {
        coins = Math.min(1000000, coins + 1000);
        saveCoins();
        if (activeGame) renderGame();
      } else if (button.dataset.action === 'go-lobby') {
        closeGame();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else if (button.dataset.action === 'sound-toggle') {
        button.textContent = button.textContent === '🔊' ? '🔇' : '🔊';
      }
    });

    const soundButton = $('#soundToggle');
    if (soundButton) soundButton.addEventListener('click', () => {
      soundButton.textContent = soundButton.textContent === '🔊' ? '🔇' : '🔊';
    });
    const nameInput = $('#displayNameInput');
    if (nameInput) nameInput.addEventListener('change', () => {
      const name = nameInput.value.trim().slice(0, 20);
      if (name) localStorage.setItem('ra_name', name);
      const profile = $('#profileName');
      if (profile) profile.textContent = name || 'Player';
    });
    const dialog = $('#soloDialog');
    if (dialog) dialog.addEventListener('click', (event) => {
      if (event.target === dialog) closeGame();
    });
    renderLobby();
    saveCoins();
  }

  /* ------------------------------- metadata ------------------------------- */

  const GAME_ORDER = ['teenpatti', 'dragontiger', 'blackjack', 'dice', 'roulette', 'slots'];
  const GAME_META = {
    teenpatti: {
      name: 'Teen Patti', type: 'live', ante: 100, image: './public/images/baccarat.webp',
      tag: 'Live · Multiplayer', tagClass: 'live', badge: '',
      blurb: 'Three cards each. Best hand takes the pot. Up to five seats.'
    },
    dragontiger: {
      name: 'Dragon Tiger', type: 'live', ante: 100, image: './public/images/dragontiger.webp',
      tag: 'Live · Multiplayer', tagClass: 'live', badge: '',
      blurb: 'One card each. The higher card wins. Fast, simple and tense.'
    },
    blackjack: {
      name: 'Blackjack Duel', type: 'live', ante: 100, image: './public/images/baccarat.webp',
      tag: 'Live · Multiplayer', tagClass: 'live', badge: '21',
      blurb: 'Beat the dealer without going over 21. Hit or stand on your turn.'
    },
    dice: {
      name: 'Lucky Dice', type: 'live', ante: 50, image: './public/images/jackpot.webp',
      tag: 'Live · Multiplayer', tagClass: 'live', badge: '🎲',
      blurb: 'Two dice each. The highest total takes the pot. Ties split it.'
    },
    roulette: {
      name: 'European Roulette', type: 'solo', image: './public/images/roulette.webp',
      tag: 'Instant · Solo', tagClass: 'instant', badge: '',
      blurb: 'One zero, 37 pockets. Back red, black, green, odd or even.'
    },
    slots: {
      name: 'Lucky Slots', type: 'solo', image: './public/images/slots.webp',
      tag: 'Instant · Solo', tagClass: 'instant', badge: '',
      blurb: 'Three reels, six symbols. Three 7s pay 100× your stake.'
    }
  };

  const GAME_SHORT = {
    teenpatti: 'TEEN PATTI',
    dragontiger: 'DRAGON TIGER',
    blackjack: 'BLACKJACK',
    dice: 'LUCKY DICE',
    roulette: 'ROULETTE',
    slots: 'LUCKY SLOTS'
  };

  const BACK_STEPS = [50, 100, 250, 500];
  const RAISE_STEPS = [100, 500, 1000];
  const BET_AMOUNT_LABELS = {
    red: 'Red', black: 'Black', green: 'Green', odd: 'Odd', even: 'Even', low: '1–18', high: '19–36'
  };
  const ROULETTE_BETS = [
    { id: 'red', label: 'Red', pay: '1:1', dot: 'red' },
    { id: 'black', label: 'Black', pay: '1:1', dot: 'black' },
    { id: 'green', label: 'Green', pay: '35:1', dot: 'green' },
    { id: 'odd', label: 'Odd', pay: '1:1' },
    { id: 'even', label: 'Even', pay: '1:1' },
    { id: 'low', label: '1–18', pay: '1:1' },
    { id: 'high', label: '19–36', pay: '1:1' }
  ];

  const SLOT_GLYPHS = { seven: '7', diamond: '💎', bell: '🔔', star: '⭐', cherry: '🍒', lemon: '🍋' };
  const SLOT_LABELS = { seven: 'Seven', diamond: 'Diamond', bell: 'Bell', star: 'Star', cherry: 'Cherry', lemon: 'Lemon' };
  const SLOT_PAYTABLE = [
    ['7 · 7 · 7', '100×'], ['💎 · 💎 · 💎', '40×'], ['🔔 · 🔔 · 🔔', '20×'],
    ['⭐ · ⭐ · ⭐', '12×'], ['🍒 · 🍒 · 🍒', '8×'], ['🍋 · 🍋 · 🍋', '6×'],
    ['Any pair', '1.2×']
  ];
  const PIP_POSITIONS = {
    1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8]
  };

  /* --------------------------------- state -------------------------------- */

  const state = {
    user: null,
    games: [],
    rooms: [],
    room: null,
    clockOffset: 0,
    betAmount: 100,
    soundOn: true,
    solo: { gameId: null, betType: 'red', amount: 100, result: null, busy: false, error: '', spinning: false },
    busy: false
  };

  const socket = io();
  let toastTimer = null;
  let audioCtx = null;

  /* -------------------------------- helpers ------------------------------- */

  const $ = (selector, root = document) => root.querySelector(selector);
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (ch) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]
  ));
  const fmt = (n) => Number(n || 0).toLocaleString('en-US');
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const initialOf = (name) => {
    const chars = [...String(name || '?').trim()];
    return (chars[0] || '?').toUpperCase();
  };
  const phaseLabel = (phase) => ({ waiting: 'Open', live: 'Live', showdown: 'Result' }[phase] || phase);
  const nameOfGame = (id) => (GAME_META[id]?.name || id);

  function getLoginId() {
    let id = localStorage.getItem('ra_loginId');
    if (!id || !/^[A-Za-z0-9_-]{3,20}$/.test(id)) {
      id = `guest_${Math.floor(100000 + Math.random() * 900000)}`;
      localStorage.setItem('ra_loginId', id);
    }
    return id;
  }

  function defaultName(loginId) {
    return `Player ${String(loginId).slice(-3)}`;
  }

  function emitAck(event, payload = {}) {
    return new Promise((resolve) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        resolve({ ok: false, error: 'The server took too long to answer. Please try again.' });
      }, 7000);
      try {
        socket.emit(event, payload, (res) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve(res && typeof res === 'object' ? res : { ok: false, error: 'No reply from the server.' });
        });
      } catch (err) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve({ ok: false, error: 'Connection lost. Please wait a moment and try again.' });
      }
    });
  }

  function toast(message, kind = 'info') {
    const el = $('#toast');
    if (!el) return;
    el.textContent = message;
    el.className = `toast show${kind === 'error' ? ' error' : ''}`;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.className = 'toast'; }, 3800);
  }

  function setBalance(coins) {
    if (state.user) state.user.coins = coins;
    const balanceEl = $('#coinBalance');
    if (balanceEl) balanceEl.textContent = fmt(coins);
    const soloBalance = $('#soloBalance');
    if (soloBalance) soloBalance.textContent = fmt(coins);
  }

  function updateProfileName() {
    const el = $('#profileName');
    if (el) el.textContent = state.user?.name || 'Player';
  }

  function syncNameInputs() {
    const input = $('#displayNameInput');
    if (input && state.user) input.value = state.user.name;
  }

  function readName() {
    const input = $('#displayNameInput');
    return input ? input.value.trim() : '';
  }

  /* --------------------------------- audio -------------------------------- */

  function audioContext() {
    if (!state.soundOn) return null;
    try {
      if (!audioCtx) {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return null;
        audioCtx = new Ctx();
      }
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
      return audioCtx;
    } catch (err) {
      return null;
    }
  }

  function tone(ctx, freq, startAt, duration, type = 'sine', volume = 0.035) {
    try {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, startAt);
      gain.gain.setValueAtTime(0.0001, startAt);
      gain.gain.exponentialRampToValueAtTime(volume, startAt + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, startAt + duration);
      osc.connect(gain).connect(ctx.destination);
      osc.start(startAt);
      osc.stop(startAt + duration + 0.03);
    } catch (err) { /* sound is optional */ }
  }

  function playTone(kind) {
    const ctx = audioContext();
    if (!ctx) return;
    const t = ctx.currentTime + 0.01;
    try {
      if (kind === 'win') {
        [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => tone(ctx, freq, t + i * 0.085, 0.18, 'triangle', 0.05));
      } else if (kind === 'bet') {
        tone(ctx, 660, t, 0.07, 'sine', 0.035);
      } else if (kind === 'start') {
        tone(ctx, 392, t, 0.09, 'sine', 0.035);
        tone(ctx, 523.25, t + 0.08, 0.12, 'sine', 0.035);
      } else if (kind === 'lose' || kind === 'end') {
        tone(ctx, 300, t, 0.12, 'sine', 0.028);
        tone(ctx, 220, t + 0.1, 0.16, 'sine', 0.028);
      } else {
        tone(ctx, 540, t, 0.045, 'sine', 0.02);
      }
    } catch (err) { /* ignore */ }
  }

  function updateSoundButton() {
    const btn = $('#soundToggle');
    if (!btn) return;
    btn.textContent = state.soundOn ? '🔊' : '🔇';
    btn.setAttribute('aria-label', state.soundOn ? 'Turn sound off' : 'Turn sound on');
    btn.title = state.soundOn ? 'Sound on' : 'Sound off';
    btn.classList.toggle('is-off', !state.soundOn);
  }

  /* ------------------------------ socket events ---------------------------- */

  async function onConnect() {
    const loginId = getLoginId();
    const savedName = (localStorage.getItem('ra_name') || '').trim();
    const name = savedName || defaultName(loginId);
    const res = await emitAck('register', { loginId, name });
    if (!res.ok) {
      toast(res.error || 'Could not connect. Please reload the page.', 'error');
      return;
    }
    state.user = res.user;
    localStorage.setItem('ra_loginId', res.user.loginId);
    localStorage.setItem('ra_name', res.user.name);
    setBalance(res.user.coins);
    syncNameInputs();
    updateProfileName();

    const lobby = await emitAck('getLobby', {});
    if (lobby.ok) {
      state.games = lobby.games || [];
      state.rooms = lobby.rooms || [];
      if (lobby.user) {
        state.user = lobby.user;
        setBalance(lobby.user.coins);
      }
    }
    renderHostGameSelect();
    renderGameGrid();
    renderRooms();
    updateProfileName();

    // Rejoin the room after a page refresh, if it still exists.
    const savedRoom = sessionStorage.getItem('ra_room');
    if (savedRoom && !state.room) {
      const joined = await emitAck('joinRoom', { roomCode: savedRoom });
      if (joined.ok && joined.state) onRoomState(joined.state);
      else sessionStorage.removeItem('ra_room');
    }
  }

  function onRoomState(room) {
    if (!room) return;
    const previous = state.room;
    state.room = room;
    state.clockOffset = room.serverNow - Date.now();
    if (state.user) state.user.coins = room.you.coins;
    setBalance(room.you.coins);
    sessionStorage.setItem('ra_room', room.code);

    const lobbyView = $('#lobbyView');
    const roomView = $('#roomView');
    const lobbyBtn = $('#btnLobby');
    if (lobbyView) lobbyView.hidden = true;
    if (roomView) roomView.hidden = false;
    if (lobbyBtn) lobbyBtn.hidden = false;
    document.title = `${nameOfGame(room.gameId)} · Room ${room.code} | Royal Arena`;

    if (previous && previous.code === room.code && previous.phase !== room.phase) {
      if (room.phase === 'live') {
        playTone('start');
      } else if (room.phase === 'showdown' && room.round) {
        const wonPot = room.seats.some((s) => s.isMe && s.isWinner);
        const staked = (room.round.yourBets || []).reduce((sum, b) => sum + b.amount, 0);
        const paid = (room.round.yourBets || []).reduce((sum, b) => sum + b.payout, 0);
        if (wonPot || paid > staked) playTone('win');
        else playTone('end');
      }
    }
    renderRoom();
  }

  function showLobbyView() {
    const lobbyView = $('#lobbyView');
    const roomView = $('#roomView');
    const lobbyBtn = $('#btnLobby');
    if (lobbyView) lobbyView.hidden = false;
    if (roomView) roomView.hidden = true;
    if (lobbyBtn) lobbyBtn.hidden = true;
    document.title = 'Royal Arena — Live Teen Patti & Table Games';
    renderGameGrid();
    renderRooms();
    updateProfileName();
  }

  async function fetchLobby() {
    const res = await emitAck('getLobby', {});
    if (!res.ok) return false;
    state.games = res.games || state.games;
    state.rooms = res.rooms || [];
    if (res.user && state.user) {
      state.user.coins = res.user.coins;
      setBalance(res.user.coins);
    }
    renderHostGameSelect();
    renderGameGrid();
    renderRooms();
    updateProfileName();
    return true;
  }

  async function ensureUser(nameOverride) {
    if (!state.user || !socket.connected) {
      return { ok: false, error: 'Still connecting to the table. Try again in a moment.' };
    }
    let name = typeof nameOverride === 'string' && nameOverride.trim() ? nameOverride.trim() : state.user.name;
    if ([...name].length > 20) name = [...name].slice(0, 20).join('');
    if (name === state.user.name) return { ok: true };
    const res = await emitAck('register', { loginId: state.user.loginId, name });
    if (!res.ok) return res;
    state.user = res.user;
    localStorage.setItem('ra_name', res.user.name);
    syncNameInputs();
    updateProfileName();
    return { ok: true };
  }

  function enterRoomAck(res) {
    if (!res || !res.ok) {
      toast(res?.error || 'Could not enter the room.', 'error');
      return false;
    }
    if (res.code) sessionStorage.setItem('ra_room', res.code);
    if (res.state) onRoomState(res.state);
    return true;
  }

  async function leaveRoom() {
    const room = state.room;
    if (!room) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (room.phase === 'live' && room.you.role === 'player') {
      const okToLeave = window.confirm('Leave the table? Your ante and any raises are already in the pot.');
      if (!okToLeave) return;
    }
    const res = await emitAck('leaveRoom', {});
    if (!res.ok) {
      toast(res.error || 'Could not leave the room.', 'error');
      return;
    }
    state.room = null;
    sessionStorage.removeItem('ra_room');
    showLobbyView();
    await fetchLobby();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /* ------------------------------ lobby render ----------------------------- */

  function renderHostGameSelect() {
    const select = $('#hostGameSelect');
    if (!select) return;
    const previous = select.value;
    const liveIds = GAME_ORDER.filter((id) => GAME_META[id].type === 'live');
    select.innerHTML = liveIds.map((id) => `<option value="${id}">${esc(GAME_META[id].name)}</option>`).join('');
    if (liveIds.includes(previous)) select.value = previous;
  }

  function renderGameGrid() {
    const grid = $('#gameGrid');
    if (!grid) return;
    grid.innerHTML = GAME_ORDER.map((id) => {
      const meta = GAME_META[id];
      const serverGame = state.games.find((g) => g.id === id);
      const liveRooms = state.rooms.filter((r) => r.gameId === id);
      const openCount = liveRooms.filter((r) => r.phase === 'waiting').length;
      const ante = serverGame?.ante ?? meta.ante;
      const metaText = meta.type === 'live'
        ? (liveRooms.length
          ? `${liveRooms.length} room${liveRooms.length > 1 ? 's' : ''} open${openCount ? ` · ${openCount} waiting` : ''}`
          : 'BOTs fill empty seats')
        : 'Solo · crypto RNG';
      const action = meta.type === 'live' ? 'quick-play' : 'solo-open';
      const cta = meta.type === 'live' ? 'Quick Play' : 'Play now';
      return `
        <article class="game-card ${meta.type}">
          <div class="game-art">
            <img src="${esc(meta.image)}" alt="" width="720" height="720" loading="lazy" />
            <span class="game-tag ${meta.tagClass}">${esc(meta.tag)}</span>
            ${meta.badge ? `<span class="game-badge" aria-hidden="true">${esc(meta.badge)}</span>` : ''}
          </div>
          <div class="game-body">
            <div class="game-title-row">
              <h3>${esc(meta.name)}</h3>
              <span class="ante-pill">${meta.type === 'live' ? `${esc(ante)} ante` : 'Instant'}</span>
            </div>
            <p>${esc(meta.blurb)}</p>
            <div class="game-foot">
              <span class="game-meta">${esc(metaText)}</span>
              <button class="btn ${meta.type === 'live' ? 'btn-primary' : 'btn-gold-outline'} btn-sm" type="button"
                data-action="${action}" data-game="${id}">${cta}</button>
            </div>
          </div>
        </article>`;
    }).join('');
  }

  function renderRooms() {
    const list = $('#roomList');
    if (!list) return;
    if (!state.rooms.length) {
      list.innerHTML = '<div class="empty-state">No live rooms yet. Use Quick Play or host a room to open the first table.</div>';
      return;
    }
    list.innerHTML = state.rooms.map((room) => {
      const meta = GAME_META[room.gameId];
      const image = meta?.image || './public/images/hero.webp';
      const watching = room.spectators > 0 ? ` · ${room.spectators} watching` : '';
      const humanLabel = `${room.humans} human${room.humans === 1 ? '' : 's'}`;
      const botLabel = `${room.bots} BOT${room.bots === 1 ? '' : 's'}`;
      const actionLabel = room.phase === 'live' ? 'Watch & back' : (room.phase === 'showdown' ? 'Watch' : 'Join');
      return `
        <div class="room-row">
          <div class="room-main">
            <img class="room-thumb" src="${esc(image)}" alt="" width="46" height="46" loading="lazy" />
            <div class="room-info">
              <strong>${esc(room.gameName)}</strong>
              <span class="room-code">${esc(room.code)}</span>
              <small>Host ${esc(room.hostName)} · ${esc(humanLabel)}, ${esc(botLabel)}${esc(watching)}</small>
            </div>
          </div>
          <div class="room-actions">
            <span class="phase-pill ${esc(room.phase)}">${esc(phaseLabel(room.phase))}</span>
            <button class="btn btn-outline btn-sm" type="button" data-action="join-room" data-code="${esc(room.code)}">${actionLabel}</button>
          </div>
        </div>`;
    }).join('');
  }

  /* ------------------------------ room render ------------------------------ */

  function cardHtml(card) {
    if (!card || card.hidden) {
      return '<span class="playing-card back" aria-label="Hidden card"><span class="card-back-mark" aria-hidden="true">♠</span></span>';
    }
    return `<span class="playing-card${card.red ? ' red' : ''}" aria-label="${esc(card.r)} of ${esc(card.s)}"><span class="card-rank">${esc(card.r)}</span><span class="card-suit" aria-hidden="true">${esc(card.s)}</span></span>`;
  }

  function dieHtml(value, hidden = false) {
    if (hidden || !value) {
      return '<span class="die back" aria-label="Hidden die">?</span>';
    }
    const pips = PIP_POSITIONS[value] || [];
    let cells = '';
    for (let i = 0; i < 9; i++) {
      cells += `<span class="die-cell">${pips.includes(i) ? '<span class="pip"></span>' : ''}</span>`;
    }
    return `<span class="die" role="img" aria-label="Die showing ${value}">${cells}</span>`;
  }

  function seatCardsHtml(seat, room) {
    if (room.phase === 'waiting') return '<div class="seat-cards"><span class="no-cards">Seat ready</span></div>';
    if (room.gameId === 'dice') {
      if (seat.dice && seat.dice.length === 2) {
        return `<div class="dice-row">${seat.dice.map((d) => dieHtml(d)).join('')}</div>`;
      }
      return `<div class="dice-row">${dieHtml(null, true)}${dieHtml(null, true)}</div>`;
    }
    if (seat.cards && seat.cards.length) {
      return `<div class="seat-cards">${seat.cards.map(cardHtml).join('')}</div>`;
    }
    return '<div class="seat-cards"><span class="no-cards">In play</span></div>';
  }

  function seatHtml(seat, room) {
    const tags = [];
    if (seat.isMe) tags.push('<span class="tag tag-you">YOU</span>');
    if (seat.isBot) tags.push('<span class="tag tag-bot">BOT</span>');
    if (seat.isHost) tags.push('<span class="tag tag-host" title="Room host">♛ HOST</span>');
    if (seat.away) tags.push('<span class="tag tag-auto">LEFT</span>');
    else if (seat.autopilot) tags.push('<span class="tag tag-auto">AUTO</span>');

    let subLine = '';
    if (room.phase !== 'waiting') {
      if (seat.handLabel) subLine = `<div class="hand-label">${esc(seat.handLabel)}</div>`;
      else if (room.phase === 'live' && !seat.isBot) subLine = '<div class="hand-label muted">Hand hidden</div>';
      else if (room.phase === 'live' && seat.isBot) subLine = '<div class="hand-label muted">BOT playing</div>';
    } else {
      subLine = '<div class="hand-label muted">Waiting for the deal</div>';
    }

    return `
      <div class="seat-card${seat.isMe ? ' is-me' : ''}${seat.isBot ? ' is-bot' : ''}${seat.isWinner ? ' is-winner' : ''}">
        ${seat.isWinner ? '<span class="winner-pill">WINNER</span>' : ''}
        <div class="seat-top">
          <span class="avatar${seat.isBot ? ' bot' : ''}" aria-hidden="true">${esc(initialOf(seat.name))}</span>
          <div class="seat-id">
            <strong title="${esc(seat.name)}">${esc(seat.name)}</strong>
            <div class="seat-tags">${tags.join('')}</div>
          </div>
          <span class="seat-coins" title="Practice chips">🪙 ${fmt(seat.coins)}</span>
        </div>
        ${seatCardsHtml(seat, room)}
        ${subLine}
      </div>`;
  }

  function personalResultText(room) {
    const round = room.round;
    if (!round) return '';
    const staked = (round.yourBets || []).reduce((sum, b) => sum + b.amount, 0);
    const paid = (round.yourBets || []).reduce((sum, b) => sum + b.payout, 0);
    if (room.you.role === 'spectator') {
      if (!round.yourBets || round.yourBets.length === 0) return '';
      const profit = paid - staked;
      if (profit > 0) return `You collected ${fmt(paid)} chips — profit +${fmt(profit)}.`;
      if (profit === 0) return `Your ${fmt(staked)}-chip stake was refunded.`;
      return `You lost ${fmt(staked - paid)} chips on this round.`;
    }
    const mine = room.seats.find((s) => s.isMe);
    if (!mine) return '';
    return mine.isWinner ? 'You won a share of the pot.' : 'You did not win this pot.';
  }

  function dealerHtml(room) {
    if (!room.dealer || room.gameId !== 'blackjack') return '';
    return `
      <div class="dealer-area">
        <div class="dealer-label">Dealer <span>${esc(room.dealer.label)}</span></div>
        <div class="cards-row">${room.dealer.cards.map(cardHtml).join('')}</div>
      </div>`;
  }

  function resultBannerHtml(room) {
    if (room.phase !== 'showdown' || !room.round) return '';
    const personal = personalResultText(room);
    return `
      <div class="result-banner" role="status">
        <span class="result-icon" aria-hidden="true">🏆</span>
        <div>
          <strong>Round result</strong>
          <p>${esc(room.round.message)}</p>
          ${room.round.refundNote ? `<small>${esc(room.round.refundNote)}</small>` : ''}
          ${personal ? `<span class="personal">${esc(personal)}</span>` : ''}
        </div>
      </div>`;
  }

  function actionPanelHtml(room) {
    const you = room.you;
    const round = room.round;
    const phase = room.phase;
    const parts = [];

    if (phase === 'waiting') {
      if (you.isHost) {
        if (you.role === 'spectator') {
          parts.push(`<button class="btn btn-primary btn-lg" type="button" data-action="take-seat" ${room.canTakeSeat ? '' : 'disabled'}>Take a seat</button>`);
          parts.push(`<p class="action-hint">${room.canTakeSeat ? 'Take a seat to start the next round.' : esc(room.takeSeatHint || 'Room is full of players.')}</p>`);
        } else {
          parts.push(`<button class="btn btn-primary btn-lg" type="button" data-action="start-round" ${room.canStart ? '' : 'disabled'}>Start round</button>`);
          parts.push(`<button class="btn btn-outline" type="button" data-action="add-bot" ${room.seatsFilled >= room.maxSeats ? 'disabled' : ''}>+ Add BOT seat</button>`);
          if (room.seats.some((s) => s.isBot)) {
            parts.push('<button class="btn btn-ghost" type="button" data-action="remove-bot">Remove BOT</button>');
          }
          parts.push(`<p class="action-hint">${room.canStart ? 'Open seats fill with clearly labeled BOT players when you start. Share the room code so friends can join.' : 'Take a seat to start the round.'}</p>`);
        }
      } else {
        parts.push(`<p class="action-hint waiting-hint">Waiting for <strong>${esc(room.hostName)}</strong> to start the next round.</p>`);
        if (room.canTakeSeat) {
          parts.push('<button class="btn btn-primary" type="button" data-action="take-seat">Take a seat</button>');
        } else if (room.takeSeatHint) {
          parts.push(`<p class="action-hint">${esc(room.takeSeatHint)}</p>`);
        }
      }
    } else if (phase === 'live') {
      const revealLabel = room.gameId === 'blackjack' ? 'Reveal & play dealer' : 'Reveal winner';
      if (you.role === 'player') {
        const mySeat = room.seats.find((s) => s.isMe);
        if (room.gameId === 'blackjack') {
          const done = !!mySeat?.done;
          parts.push(`<button class="btn btn-primary" type="button" data-action="hit" ${done ? 'disabled' : ''}>Hit</button>`);
          parts.push(`<button class="btn btn-outline" type="button" data-action="stand" ${done ? 'disabled' : ''}>Stand</button>`);
          parts.push(`<p class="action-hint">${done ? 'Your hand is finished. Watch the dealer and the other seats.' : 'Beat the dealer without going over 21. Backing stays open until the reveal.'}</p>`);
        } else {
          const myRaises = mySeat?.raises || 0;
          const raisesLeft = Math.max(0, (round.maxRaises || 0) - myRaises);
          parts.push('<span class="action-label">Raise the pot</span>');
          for (const amount of RAISE_STEPS) {
            const disabled = raisesLeft <= 0 || you.coins < amount;
            const reason = raisesLeft <= 0 ? 'Raise limit reached.' : (you.coins < amount ? 'Not enough chips.' : `Add ${fmt(amount)} to the pot.`);
            parts.push(`<button class="btn btn-outline raise-btn" type="button" data-action="raise" data-amount="${amount}" ${disabled ? 'disabled' : ''} title="${esc(reason)}">+${fmt(amount)}</button>`);
          }
          parts.push(`<p class="action-hint">${raisesLeft <= 0 ? 'You reached the raise limit for this round.' : `${raisesLeft} raise${raisesLeft > 1 ? 's' : ''} left for you. Your ante is already in the pot.`}</p>`);
        }
        if (you.isHost) {
          parts.push(`<button class="btn btn-gold-soft reveal-btn" type="button" id="btnReveal" data-action="reveal" disabled>${revealLabel}</button>`);
        }
      } else {
        if (you.wantSeat) {
          parts.push('<p class="action-hint waiting-hint">You are in line for a seat next round. Keep backing players while you wait.</p>');
        } else if (room.canTakeSeat) {
          parts.push('<button class="btn btn-primary" type="button" data-action="take-seat">Take a seat next round</button>');
        } else {
          parts.push(`<p class="action-hint waiting-hint">${esc(room.takeSeatHint || 'Room is full of players.')} You can still back a player below.</p>`);
        }
        if (you.isHost) {
          parts.push(`<button class="btn btn-gold-soft reveal-btn" type="button" id="btnReveal" data-action="reveal" disabled>${revealLabel}</button>`);
        }
        parts.push('<p class="action-hint">You are watching live. Back a player in the side panel to win a share of the pool.</p>');
      }
    } else if (phase === 'showdown') {
      parts.push(`<p class="action-hint waiting-hint">${you.isHost ? 'Next round starts automatically. You can start a new round when the table resets.' : 'Round finished. Get ready for the next one.'}</p>`);
    }
    return `<div class="action-row">${parts.join('')}</div>`;
  }

  function backPanelHtml(room) {
    const phase = room.phase;
    const round = room.round;
    const you = room.you;
    const spectator = you.role === 'spectator';
    const headerPool = round ? `<span class="pool-chip">Pool ${fmt(round.spectatorPool)}</span>` : '';
    let body = '';

    if (phase === 'waiting') {
      body += '<p class="side-note">Backing opens as soon as the next round starts. Take a seat to play, or stay in the audience and pick a winner.</p>';
      if (spectator && room.canTakeSeat) {
        body += '<button class="btn btn-outline btn-block" type="button" data-action="take-seat">Take a seat</button>';
      }
    } else if (phase === 'live') {
      if (!spectator) {
        body += '<p class="side-note">You are playing this round, so your chips are in the pot. The audience can see every hand right now and back a player. Join a live room from the lobby to watch and back players.</p>';
      } else {
        body += `<div class="amount-row" role="group" aria-label="Stake amount">${BACK_STEPS.map((amount) => `<button class="amount-chip${state.betAmount === amount ? ' active' : ''}" type="button" data-action="set-bet-amount" data-amount="${amount}">${amount}</button>`).join('')}</div>`;
        body += '<div class="back-list">';
        for (const seat of room.seats) {
          const backed = round.betsBySeat[seat.loginId] || 0;
          const disabled = !round.canBet || you.coins < state.betAmount || seat.away;
          const handClass = seat.handLabel ? 'back-hand' : 'back-hand muted';
          const handText = seat.handLabel || (room.gameId === 'dice' ? 'Rolling…' : (seat.isBot ? 'BOT player' : 'Player'));
          const tags = [];
          if (seat.isBot) tags.push('<span class="tag tag-bot">BOT</span>');
          if (seat.isHost) tags.push('<span class="tag tag-host">HOST</span>');
          if (seat.away) tags.push('<span class="tag tag-auto">LEFT</span>');
          body += `
            <div class="back-row${seat.isMe ? ' mine' : ''}">
              <div class="back-info">
                <div class="back-name"><strong>${esc(seat.name)}</strong>${tags.join('')}</div>
                <span class="${handClass}">${esc(handText)}</span>
                ${backed ? `<small class="back-staked">Backed: ${fmt(backed)}</small>` : ''}
              </div>
              <button class="btn btn-gold-outline btn-sm back-btn" type="button" data-action="back-player" data-seat="${esc(seat.loginId)}" ${disabled ? 'disabled' : ''}>Back ${fmt(state.betAmount)}</button>
            </div>`;
        }
        body += '</div>';
        if (you.coins < state.betAmount) {
          body += `<p class="side-note warn">Not enough chips for a ${fmt(state.betAmount)} stake. Add free chips or pick a smaller amount.</p>`;
        }
        if (round.yourBets?.length) {
          body += `<div class="your-bets"><span class="your-bets-label">Your bets this round</span>${round.yourBets.map((b) => `<span class="your-bet">${esc(b.seatName)} · ${fmt(b.amount)}</span>`).join('')}</div>`;
        }
        body += '<p class="side-note">The whole backers\' pool goes to people who backed a winning seat, split by stake. No house cut. If nobody backed the winner, every stake is refunded. Backing closes at the reveal.</p>';
      }
    } else if (phase === 'showdown') {
      body += '<div class="result-summary">';
      if (round.message) body += `<p class="result-text">${esc(round.message)}</p>`;
      if (round.yourBets?.length) {
        const staked = round.yourBets.reduce((sum, b) => sum + b.amount, 0);
        const paid = round.yourBets.reduce((sum, b) => sum + b.payout, 0);
        const profit = paid - staked;
        const cls = profit > 0 ? 'win' : (profit === 0 ? 'push' : 'lose');
        const title = profit > 0 ? `You collected ${fmt(paid)} chips` : (profit === 0 ? 'Your stake was refunded' : 'No winning tickets for you');
        const detail = profit > 0 ? `Profit +${fmt(profit)} on ${fmt(staked)} staked` : `Staked ${fmt(staked)}`;
        body += `<div class="your-result ${cls}"><strong>${title}</strong><span>${detail}</span></div>`;
      } else if (spectator) {
        body += '<p class="side-note">You did not place a bet this round. Backing opens again next round.</p>';
      } else {
        const mine = room.seats.find((s) => s.isMe);
        body += `<p class="side-note">${mine?.isWinner ? 'You won a share of the pot.' : 'You did not win this pot. Next round is coming up.'}</p>`;
      }
      body += '</div>';
      if (round.bets?.length) {
        body += `<div class="your-bets"><span class="your-bets-label">Backers this round</span>${round.bets.map((b) => `<span class="your-bet${b.mine ? ' mine' : ''}">${esc(b.bettorName)} → ${esc(b.seatName)} · ${fmt(b.amount)}${b.payout ? ` → ${fmt(b.payout)}` : ''}</span>`).join('')}</div>`;
      }
      body += '<p class="side-note">Next round starts automatically. Backing reopens when it does.</p>';
    }

    return `
      <section class="panel side-panel back-panel" aria-label="Back a player">
        <div class="panel-head">
          <div><span class="eyebrow">Back a player</span><h3>Pick who you think will win</h3></div>
          ${headerPool}
        </div>
        ${body}
      </section>`;
  }

  function feedHtml(room) {
    const log = (room.log || []).slice().reverse();
    return `
      <section class="panel side-panel feed-panel" aria-label="Live feed">
        <div class="panel-head">
          <div><span class="eyebrow">Table talk</span><h3>Live feed</h3></div>
        </div>
        <ul class="feed-list">
          ${log.map((item) => `<li class="feed-item ${esc(item.kind || 'info')}"><span class="feed-dot" aria-hidden="true"></span><p>${esc(item.text)}</p></li>`).join('')}
        </ul>
      </section>`;
  }

  function renderRoom() {
    const room = state.room;
    const container = $('#roomView');
    if (!room || !container) return;
    const meta = GAME_META[room.gameId] || { name: room.gameId };
    const phaseText = { waiting: 'Waiting', live: 'Live', showdown: 'Result' }[room.phase] || room.phase;
    const seats = room.seats || [];

    let timerText = 'Waiting for the host';
    if (room.phase === 'live') timerText = 'Backing closes soon';
    else if (room.phase === 'showdown') timerText = 'Next round soon';
    else if (room.you.isHost) timerText = 'Waiting for you to start';

    container.innerHTML = `
      <div class="container room-wrap">
        <div class="room-topline">
          <button class="btn btn-ghost btn-sm" type="button" data-action="go-lobby">← Lobby</button>
          <div class="room-title-group">
            <span class="room-title">${esc(nameOfGame(room.gameId))}</span>
            <button class="room-code-chip" type="button" data-action="copy-code" title="Copy room code">Room ${esc(room.code)} · Copy</button>
            <span class="phase-pill ${esc(room.phase)}">${esc(phaseText)}</span>
          </div>
          <span class="room-watching">${room.spectatorCount} watching · ${seats.length}/${room.maxSeats} seats</span>
        </div>

        <div class="room-layout">
          <div class="room-main">
            <div class="table-shell">
              <div class="table-head">
                <span class="dealer-badge">Dealer · ${esc(GAME_SHORT[room.gameId] || meta.name)}</span>
                <div class="pot-block"><span>Pot</span><strong>🪙 ${fmt(room.round ? room.round.pot : 0)}</strong></div>
                <div class="phase-timer" id="phaseTimer">${esc(timerText)}</div>
              </div>
              ${dealerHtml(room)}
              ${resultBannerHtml(room)}
              <div class="seats-grid count-${Math.min(5, Math.max(1, seats.length))}">
                ${seats.map((seat) => seatHtml(seat, room)).join('')}
              </div>
              <p class="table-note">Practice chips only · BOT players are always labeled · Fair crypto RNG</p>
            </div>

            <div class="action-panel" id="actionPanel" aria-label="Table actions">
              ${actionPanelHtml(room)}
            </div>
          </div>

          <aside class="room-side" aria-label="Betting and live updates">
            ${backPanelHtml(room)}
            ${feedHtml(room)}
          </aside>
        </div>
      </div>`;
    updateTimers();
  }

  function updateTimers() {
    const room = state.room;
    if (!room) return;
    const timerEl = $('#phaseTimer');
    if (!timerEl) return;
    const round = room.round;
    if (!round) return;
    const now = Date.now() + state.clockOffset;

    if (round.phase === 'live') {
      const secondsLeft = Math.max(0, Math.ceil((round.endsAt - now) / 1000));
      timerEl.innerHTML = `<span class="live-dot" aria-hidden="true"></span> Backing closes in <strong>${secondsLeft}s</strong>`;
      const revealBtn = $('#btnReveal');
      if (revealBtn) {
        const canReveal = now >= round.minRevealAt;
        if (revealBtn.disabled === canReveal) revealBtn.disabled = !canReveal;
        revealBtn.title = canReveal ? 'Reveal the hands and settle the round.' : 'Backing is open for a few more seconds.';
      }
    } else if (round.phase === 'showdown') {
      const secondsLeft = round.resetAt ? Math.max(0, Math.ceil((round.resetAt - now) / 1000)) : 0;
      timerEl.innerHTML = `Next round in <strong>${secondsLeft}s</strong>`;
    }
  }

  /* -------------------------------- actions -------------------------------- */

  async function handleQuickPlay(gameId) {
    if (state.busy) return;
    state.busy = true;
    try {
      const ensured = await ensureUser(readName());
      if (!ensured.ok) {
        toast(ensured.error || 'Could not update your name.', 'error');
        return;
      }
      const res = await emitAck('quickPlay', { gameId });
      if (!res.ok) {
        toast(res.error || 'Could not start Quick Play.', 'error');
        return;
      }
      playTone('click');
      enterRoomAck(res);
    } finally {
      state.busy = false;
    }
  }

  async function handleJoinRoom(code) {
    if (state.busy) return;
    state.busy = true;
    try {
      const ensured = await ensureUser(readName());
      if (!ensured.ok) {
        toast(ensured.error || 'Could not update your name.', 'error');
        return;
      }
      const res = await emitAck('joinRoom', { roomCode: code });
      if (!res.ok) {
        toast(res.error || 'Could not join the room.', 'error');
        return;
      }
      playTone('click');
      enterRoomAck(res);
    } finally {
      state.busy = false;
    }
  }

  /* ------------------------------ solo games ------------------------------- */

  function openSolo(gameId) {
    if (!state.user) {
      toast('Still connecting to the table. Try again in a moment.', 'error');
      return;
    }
    if (state.room) return;
    state.solo = { gameId, betType: 'red', amount: 100, result: null, busy: false, error: '', spinning: false };
    renderSoloDialog();
    const dialog = $('#soloDialog');
    if (dialog && !dialog.open) dialog.showModal();
  }

  function closeSolo() {
    const dialog = $('#soloDialog');
    if (dialog && dialog.open) dialog.close();
    state.solo = { gameId: null, betType: 'red', amount: 100, result: null, busy: false, error: '', spinning: false };
    if (dialog) dialog.innerHTML = '';
  }

  function soloShell(inner) {
    return `<div class="modal-card">${inner}</div>`;
  }

  function rouletteHtml() {
    const s = state.solo;
    const coins = state.user?.coins ?? 0;
    const result = s.result;
    let stageClass = 'roulette-result idle';
    let display = s.busy ? '…' : '?';
    let copy = 'Choose a bet type and stake, then spin.';
    if (result) {
      stageClass = `roulette-result ${esc(result.color)} pop`;
      display = result.number;
      copy = result.win
        ? `🎉 <strong>${esc(BET_AMOUNT_LABELS[result.betType] || result.betType)} wins!</strong> Returned ${fmt(result.gross)} chips (profit +${fmt(result.net)}).`
        : `No win this spin. The ball landed on <strong>${result.number} ${esc(result.color)}</strong>. You staked ${fmt(s.amount)}.`;
    } else if (s.busy) {
      copy = 'Spinning the wheel…';
    }
    const disabled = s.busy ? 'disabled' : '';
    const notEnough = coins < s.amount;
    return soloShell(`
      <button class="modal-close" type="button" data-action="close-solo" aria-label="Close game">✕</button>
      <span class="eyebrow">Instant · Solo · Practice chips</span>
      <h2 id="soloTitle">European Roulette</h2>
      <p class="modal-sub">A single-zero wheel with 37 pockets. Pick a bet and spin. Payouts include your stake. Red, black, odd, even, 1–18 and 19–36 pay 1:1. Green pays 35:1.</p>
      <div class="roulette-stage">
        <div class="${stageClass}" aria-live="polite">${esc(String(display))}</div>
        <div class="result-copy">${copy}</div>
      </div>
      <div class="solo-section">
        <span class="solo-label">Bet type</span>
        <div class="choice-grid">
          ${ROULETTE_BETS.map((bet) => `<button type="button" class="choice-chip${s.betType === bet.id ? ' active' : ''}" data-action="solo-bet" data-bet="${bet.id}" ${disabled}>${bet.dot ? `<span class="bet-dot ${bet.dot}" aria-hidden="true"></span>` : ''}${esc(bet.label)} · ${esc(bet.pay)}</button>`).join('')}
        </div>
      </div>
      <div class="solo-section">
        <span class="solo-label">Stake</span>
        <div class="amount-row">${BACK_STEPS.map((amount) => `<button type="button" class="amount-chip${s.amount === amount ? ' active' : ''}" data-action="solo-amount" data-amount="${amount}" ${disabled}>${amount}</button>`).join('')}</div>
      </div>
      <button type="button" class="btn btn-primary btn-lg btn-block" data-action="solo-spin" ${s.busy || notEnough ? 'disabled' : ''}>${s.busy ? 'Spinning…' : `Spin the wheel · ${fmt(s.amount)}`}</button>
      ${notEnough ? '<p class="modal-error">Not enough practice chips for this stake. Pick a smaller amount or add free chips.</p>' : ''}
      ${s.error ? `<p class="modal-error">${esc(s.error)}</p>` : ''}
      <p class="modal-note">Balance: <strong id="soloBalance">${fmt(coins)}</strong> practice chips. No real money.</p>
    `);
  }

  function slotsHtml() {
    const s = state.solo;
    const coins = state.user?.coins ?? 0;
    const result = s.result;
    const display = result ? result.reels : (s.spinning ? ['lemon', 'diamond', 'star'] : ['seven', 'diamond', 'bell']);
    let copy = 'Pick a stake and spin. Three 7s pay 100×.';
    if (result) {
      if (result.win) {
        if (result.multiplier > 1.2) {
          copy = `🎉 <strong>Three of a kind!</strong> ${esc(SLOT_LABELS[result.reels[0]] || '')} pays ${result.multiplier}×. Returned ${fmt(result.gross)} chips (profit +${fmt(result.net)}).`;
        } else {
          copy = `<strong>Pair!</strong> Two matching symbols pay 1.2×. Returned ${fmt(result.gross)} chips (profit +${fmt(result.net)}).`;
        }
      } else {
        copy = `No match this spin. You staked ${fmt(s.amount)}.`;
      }
    } else if (s.busy) {
      copy = 'Spinning the reels…';
    }
    const disabled = s.busy ? 'disabled' : '';
    const notEnough = coins < s.amount;
    return soloShell(`
      <button class="modal-close" type="button" data-action="close-solo" aria-label="Close game">✕</button>
      <span class="eyebrow">Instant · Solo · Practice chips</span>
      <h2 id="soloTitle">Lucky Slots</h2>
      <p class="modal-sub">Three reels, six symbols. Match all three for a big multiplier, or match any two for 1.2×. Payouts include your stake.</p>
      <div class="slot-machine">
        <div class="reels" aria-live="polite">
          ${display.map((id) => `<div class="reel${s.spinning ? ' spinning' : ''}"><span class="reel-glyph${id === 'seven' ? ' seven' : ''}">${SLOT_GLYPHS[id] || '?'}</span></div>`).join('')}
        </div>
        <div class="slot-copy">${copy}</div>
        <div class="paytable">
          ${SLOT_PAYTABLE.map(([combo, pay]) => `<div class="pay-row"><span>${combo}</span><span>${pay}</span></div>`).join('')}
        </div>
      </div>
      <div class="solo-section">
        <span class="solo-label">Stake</span>
        <div class="amount-row">${BACK_STEPS.map((amount) => `<button type="button" class="amount-chip${s.amount === amount ? ' active' : ''}" data-action="solo-amount" data-amount="${amount}" ${disabled}>${amount}</button>`).join('')}</div>
      </div>
      <button type="button" class="btn btn-primary btn-lg btn-block" data-action="solo-spin" ${s.busy || notEnough ? 'disabled' : ''}>${s.busy ? 'Spinning…' : `Spin the reels · ${fmt(s.amount)}`}</button>
      ${notEnough ? '<p class="modal-error">Not enough practice chips for this stake. Pick a smaller amount or add free chips.</p>' : ''}
      ${s.error ? `<p class="modal-error">${esc(s.error)}</p>` : ''}
      <p class="modal-note">Balance: <strong id="soloBalance">${fmt(coins)}</strong> practice chips. No real money.</p>
    `);
  }

  function renderSoloDialog() {
    const dialog = $('#soloDialog');
    if (!dialog) return;
    const s = state.solo;
    if (!s.gameId) {
      dialog.innerHTML = '';
      return;
    }
    dialog.innerHTML = s.gameId === 'roulette' ? rouletteHtml() : slotsHtml();
  }

  async function handleSoloSpin() {
    const session = state.solo;
    if (!session.gameId || session.busy) return;
    if (!state.user) return;
    if (state.user.coins < session.amount) {
      session.error = 'Not enough practice chips for this stake.';
      renderSoloDialog();
      return;
    }
    session.busy = true;
    session.error = '';
    session.result = null;
    session.spinning = true;
    renderSoloDialog();
    playTone('click');

    const startedAt = Date.now();
    const payload = { gameId: session.gameId, amount: session.amount };
    if (session.gameId === 'roulette') payload.betType = session.betType;
    const res = await emitAck('soloPlay', payload);
    const minimumSpin = session.gameId === 'slots' ? 750 : 450;
    const wait = Math.max(0, minimumSpin - (Date.now() - startedAt));
    if (wait > 0) await sleep(wait);
    if (state.solo !== session) return; // dialog was closed or reopened while waiting

    session.busy = false;
    session.spinning = false;
    if (!res.ok) {
      session.error = res.error || 'Could not finish the game. Please try again.';
      renderSoloDialog();
      playTone('lose');
      return;
    }
    session.result = res.result;
    if (state.user) state.user.coins = res.coins;
    setBalance(res.coins);
    renderSoloDialog();
    playTone(res.result.win ? 'win' : 'lose');
  }

  /* ------------------------------- event wiring ---------------------------- */

  function bindEvents() {
    document.addEventListener('click', async (event) => {
      const button = event.target.closest('[data-action]');
      if (!button || button.disabled) return;
      const action = button.dataset.action;

      if (action === 'go-lobby') {
        leaveRoom();
        return;
      }
      if (action === 'add-chips') {
        if (!state.user) return;
        const res = await emitAck('addChips', {});
        if (!res.ok) {
          toast(res.error || 'Could not add practice chips.', 'error');
          return;
        }
        setBalance(res.coins);
        toast('+1,000 free practice chips added.');
        playTone('click');
        if (state.solo.gameId) renderSoloDialog();
        return;
      }
      if (action === 'quick-play') {
        handleQuickPlay(button.dataset.game);
        return;
      }
      if (action === 'join-room') {
        handleJoinRoom(button.dataset.code);
        return;
      }
      if (action === 'solo-open') {
        const ensured = await ensureUser(readName());
        if (!ensured.ok) {
          toast(ensured.error || 'Could not open the game.', 'error');
          return;
        }
        openSolo(button.dataset.game);
        return;
      }
      if (action === 'refresh-lobby') {
        const ok = await fetchLobby();
        toast(ok ? 'Lobby refreshed.' : 'Could not refresh the lobby. Try again.', ok ? 'info' : 'error');
        return;
      }
      if (action === 'set-bet-amount') {
        const amount = Number(button.dataset.amount);
        if (BACK_STEPS.includes(amount)) {
          state.betAmount = amount;
          playTone('click');
          renderRoom();
        }
        return;
      }
      if (action === 'back-player') {
        const seatLoginId = button.dataset.seat;
        const amount = state.betAmount;
        button.disabled = true;
        const res = await emitAck('placeSpectatorBet', { seatLoginId, amount });
        if (!res.ok) {
          toast(res.error || 'Could not place your bet.', 'error');
          renderRoom();
          return;
        }
        setBalance(res.coins);
        toast(`Backed ${res.seatName} with ${fmt(amount)} chips.`);
        playTone('bet');
        return;
      }
      if (action === 'start-round') {
        const res = await emitAck('startRound', {});
        if (!res.ok) toast(res.error || 'Could not start the round.', 'error');
        return;
      }
      if (action === 'add-bot' || action === 'remove-bot') {
        const res = await emitAck(action === 'add-bot' ? 'addBot' : 'removeBot', {});
        if (!res.ok) toast(res.error || 'Could not update the BOT seat.', 'error');
        return;
      }
      if (action === 'raise') {
        const res = await emitAck('bet', { amount: Number(button.dataset.amount) });
        if (!res.ok) toast(res.error || 'Could not raise.', 'error');
        else playTone('bet');
        return;
      }
      if (action === 'hit') {
        const res = await emitAck('hit', {});
        if (!res.ok) toast(res.error || 'Could not hit.', 'error');
        else playTone('click');
        return;
      }
      if (action === 'stand') {
        const res = await emitAck('stand', {});
        if (!res.ok) toast(res.error || 'Could not stand.', 'error');
        else playTone('click');
        return;
      }
      if (action === 'reveal') {
        const res = await emitAck('showAll', {});
        if (!res.ok) toast(res.error || 'Could not reveal the round.', 'error');
        return;
      }
      if (action === 'take-seat') {
        const res = await emitAck('takeSeat', {});
        if (!res.ok) {
          toast(res.error || 'Could not take a seat.', 'error');
          return;
        }
        toast(res.seated ? 'You took a seat.' : 'You will be seated next round.');
        playTone('click');
        return;
      }
      if (action === 'copy-code') {
        const code = state.room?.code;
        if (!code) return;
        try {
          await navigator.clipboard.writeText(code);
          toast(`Room code ${code} copied.`);
        } catch (err) {
          toast(`Room code: ${code}`);
        }
        return;
      }
      if (action === 'close-solo') {
        closeSolo();
        return;
      }
      if (action === 'solo-bet') {
        if (state.solo.busy) return;
        state.solo.betType = button.dataset.bet;
        state.solo.result = null;
        state.solo.error = '';
        renderSoloDialog();
        playTone('click');
        return;
      }
      if (action === 'solo-amount') {
        if (state.solo.busy) return;
        const amount = Number(button.dataset.amount);
        if (!BACK_STEPS.includes(amount)) return;
        state.solo.amount = amount;
        state.solo.result = null;
        state.solo.error = '';
        renderSoloDialog();
        playTone('click');
        return;
      }
      if (action === 'solo-spin') {
        handleSoloSpin();
        return;
      }
    });

    const roomForm = $('#roomForm');
    if (roomForm) {
      roomForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (state.busy) return;
        const mode = event.submitter?.dataset.formAction === 'join' ? 'join' : 'host';
        const name = readName();
        if (!name) {
          toast('Enter a display name first.', 'error');
          $('#displayNameInput')?.focus();
          return;
        }
        state.busy = true;
        try {
          const ensured = await ensureUser(name);
          if (!ensured.ok) {
            toast(ensured.error || 'Could not update your name.', 'error');
            return;
          }
          const gameId = $('#hostGameSelect')?.value || 'teenpatti';
          const roomCode = ($('#roomCodeInput')?.value || '').trim().toUpperCase();
          if (!/^[A-Z0-9_-]{3,12}$/.test(roomCode)) {
            toast('Room code must be 3–12 letters, numbers, _ or -.', 'error');
            return;
          }
          const res = await emitAck(mode === 'host' ? 'hostRoom' : 'joinRoom', { gameId, roomCode });
          if (!res.ok) {
            toast(res.error || 'Could not enter the room.', 'error');
            return;
          }
          playTone('click');
          enterRoomAck(res);
        } finally {
          state.busy = false;
        }
      });
    }

    const nameInput = $('#displayNameInput');
    if (nameInput) {
      nameInput.addEventListener('change', () => {
        const value = nameInput.value.trim();
        if (value && [...value].length <= 20) localStorage.setItem('ra_name', value);
      });
      nameInput.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          roomForm?.requestSubmit();
        }
      });
    }

    const soundToggle = $('#soundToggle');
    if (soundToggle) {
      soundToggle.addEventListener('click', () => {
        state.soundOn = !state.soundOn;
        localStorage.setItem('ra_sound', state.soundOn ? 'on' : 'off');
        updateSoundButton();
        if (state.soundOn) playTone('click');
      });
    }

    const dialog = $('#soloDialog');
    if (dialog) {
      dialog.addEventListener('click', (event) => {
        if (event.target === dialog) closeSolo();
      });
      dialog.addEventListener('close', () => {
        state.solo = { gameId: null, betType: 'red', amount: 100, result: null, busy: false, error: '', spinning: false };
        dialog.innerHTML = '';
      });
    }

    socket.on('connect', onConnect);
    socket.on('disconnect', (reason) => {
      if (reason === 'io server disconnect') {
        toast('This tab was disconnected. Refresh the page to reconnect.', 'error');
      } else {
        toast('Connection lost. Reconnecting…', 'error');
      }
    });
    socket.on('sessionReplaced', () => {
      toast('This player signed in from another tab. Refresh this tab to reconnect.', 'error');
    });
    socket.on('roomState', onRoomState);
    socket.on('lobby', (payload) => {
      if (!payload) return;
      state.rooms = payload.rooms || [];
      renderGameGrid();
      renderRooms();
    });

    setInterval(updateTimers, 250);
  }

  function init() {
    state.soundOn = localStorage.getItem('ra_sound') !== 'off';
    updateSoundButton();
    bindEvents();
    renderHostGameSelect();
    renderGameGrid();
    renderRooms();
    updateProfileName();
    if (socket.connected) onConnect();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
