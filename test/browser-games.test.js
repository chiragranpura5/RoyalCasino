'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('static browser mode lets a player finish a round in every game', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const listeners = {};
  const nodes = new Map();
  const makeNode = (selector) => {
    if (!nodes.has(selector)) {
      nodes.set(selector, {
        innerHTML: '',
        textContent: '',
        value: '',
        open: false,
        dataset: {},
        addEventListener(name, callback) { listeners[`${selector}:${name}`] = callback; },
        hasAttribute(name) { return name === 'data-local-game' && !!this.dataset.localGame; },
        removeAttribute(name) { delete this.attributes?.[name]; },
        showModal() { this.open = true; },
        close() { this.open = false; }
      });
    }
    return nodes.get(selector);
  };
  const rules = Array.from({ length: 4 }, (_, index) => ({
    title: { textContent: '' },
    text: { textContent: '' },
    querySelector(selector) { return selector === 'h3' ? this.title : this.text; },
    index
  }));
  const document = {
    addEventListener(name, callback) { listeners[`document:${name}`] = callback; },
    querySelector: makeNode,
    querySelectorAll(selector) {
      if (selector === '.hero-points li') return Array.from({ length: 3 }, () => ({ innerHTML: '' }));
      if (selector === '.rules-card') return rules;
      if (selector === '.footer-chip') return Array.from({ length: 3 }, () => ({ textContent: '' }));
      return [];
    }
  };
  const storage = new Map();
  const localStorage = {
    getItem(key) { return storage.has(key) ? storage.get(key) : null; },
    setItem(key, value) { storage.set(key, String(value)); }
  };
  vm.runInNewContext(source, {
    window: { scrollTo() {} },
    document,
    localStorage,
    Math,
    Set,
    Number,
    String
  });

  const click = (button) => listeners['document:click']({ target: { closest: () => button } });
  const dialog = makeNode('#soloDialog');
  for (const id of ['teenpatti', 'dragontiger', 'blackjack', 'dice', 'roulette', 'slots']) {
    click({ dataset: { localGame: id }, hasAttribute: () => true });
    assert.equal(dialog.open, true, `${id} opens from the game lobby`);
    click({ dataset: { gameAction: 'play-round' }, hasAttribute: () => false });
    if (id === 'blackjack' && !dialog.innerHTML.includes('Round result')) {
      click({ dataset: { gameAction: 'stand' }, hasAttribute: () => false });
    }
    assert.match(dialog.innerHTML, /Round result|returned to your balance|No win|lost .* chips|Tie\./i, `${id} shows a settled result`);
    const balance = Number(localStorage.getItem('ra_browser_coins'));
    assert.ok(Number.isSafeInteger(balance) && balance >= 0, `${id} settles a valid practice-chip balance`);
  }
});
