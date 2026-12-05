'use strict';
const test = require('node:test');
const assert = require('node:assert');
const g = require('../../src/services/goodsPolicy');

test('banned item in goods notes is refused', () => {
  const r = g.checkGoods({ declared: true, goodsCategory: 'Household items', goodsNotes: 'two LPG cylinders' });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'PROHIBITED_GOODS');
  assert.strictEqual(r.item, 'FLAMMABLE');
});

test('ordinary goods pass, and look-alike words do not trip the check', () => {
  assert.strictEqual(g.checkGoods({ declared: true, goodsCategory: 'Electronics', goodsNotes: 'glue gun, cat food, pet bottles, silverware' }).ok, true);
});

test('declaration ticked off is refused; absent is allowed and recorded as not declared', () => {
  assert.strictEqual(g.checkGoods({ declared: false }).code, 'PROHIBITED_DECLARATION_REQUIRED');
  assert.strictEqual(g.checkGoods({}).ok, true);
  assert.strictEqual(g.declarationRecord(undefined).declared, false);
  const rec = g.declarationRecord(true, new Date('2026-12-05T10:00:00Z'));
  assert.strictEqual(rec.declared, true);
  assert.strictEqual(rec.text, g.DECLARATION_TEXT);
  assert.strictEqual(rec.at, '2026-12-05T10:00:00.000Z');
});

test('public list has labels only', () => {
  const list = g.publicList();
  assert.ok(list.length >= 8);
  assert.ok(list.every(i => i.code && i.label && !i.words));
});

test('plurals, capitals and dotted spellings of banned items are caught', () => {
  const hits = ['2 gas cylinders', 'Fireworks for Diwali', '5 pistols', 'EXPLOSIVES', 'diamonds', 'puppies', 'L.P.G', 'l p g refill',
    'petrol cans', 'guns', 'beer bottles', 'gold coins', 'cash 50000', 'kittens', 'acid', 'old bullets', '3 cylinders'];
  for (const t of hits) assert.ok(g.findProhibitedInText(t), `should be refused: ${t}`);
});

test('ordinary goods with a banned word inside their name can be booked', () => {
  const fine = ['wine glasses set', 'cash register', 'gold-plated photo frame', 'silver foil rolls', 'hydraulic cylinder for JCB',
    'beer mugs', 'acid-free paper', 'hot glue guns', 'golden retriever toy', 'gunny bags', 'sofa and 2 cylindrical vases',
    'cement 50 bags', 'rummy cards', 'bath bombs', 'Furniture & appliances', 'Clothes & textiles', 'Construction material'];
  for (const t of fine) assert.strictEqual(g.findProhibitedInText(t), null, `should be allowed: ${t}`);
});
