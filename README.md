# Royal Arena — Play-Money Social Casino

![Royal Arena casino lobby](public/images/hero.webp)

A play-money social casino with live multiplayer rooms, clearly labeled BOT players, back-a-player betting, and two solo games. No real money, no purchases, no cash prizes, and no rigged odds.

## Run it

You need Node.js 18 or newer.

```bash
npm install
npm start
```

Open http://localhost:3000 in your browser.

To play with a friend on the same network, share your computer's local IP address and port 3000.

On GitHub Pages, all six games are playable in local browser mode against BOT opponents. Practice chips are saved on that device. Hosting and joining online rooms requires the Node.js server started with `npm start`.

## Games

- **Teen Patti** — live multiplayer, 3-card hand ranking.
- **Dragon Tiger** — live multiplayer, highest card wins.
- **Blackjack Duel** — live multiplayer, hit or stand against the dealer.
- **Lucky Dice** — live multiplayer, highest two-dice total wins.
- **European Roulette** — solo instant game.
- **Lucky Slots** — solo instant game.

## Back a player

1. Join a room while a round is live (or click **Watch & back** in the lobby).
2. Choose a stake: 50, 100, 250 or 500 practice chips.
3. Pick a seat to back. Spectators can see every hand.
4. If that player wins, everyone who backed a winning seat shares the whole backers' pool by stake. If nobody backed a winner, all stakes are refunded.

## Fair play

- Outcomes use Node's `crypto` random number generator on the server.
- Empty seats are filled by BOT players. BOT seats are always labeled.
- Practice chips have no cash value.

## Files

- `index.html` — the page.
- `public/` — styles, browser code, images and fonts.
- `server.js` — Express + Socket.IO server.
- `engine.js` — card scoring, roulette, slots and payout math.
- `test/` — automated checks. Run `npm test`.
