'use strict';

// Goods VAAYU does not carry. The customer must declare, at booking, that the parcel
// holds none of these. The same list is shown in the apps (GET /api/orders/policy).
// Words in the customer's goods notes are also checked, so an order that names a
// banned item is stopped before a driver is sent.

const PROHIBITED_ITEMS = [
  { code: 'EXPLOSIVES', label: 'Explosives, fireworks and crackers', words: ['explosive', 'firework', 'cracker', 'crackers', 'gunpowder', 'detonator'] },
  { code: 'FLAMMABLE', label: 'Gas cylinders, petrol, diesel, kerosene and other flammables', words: ['gas cylinder', 'lpg', 'cylinder', 'petrol', 'diesel', 'kerosene', 'thinner', 'flammable'] },
  { code: 'WEAPONS', label: 'Weapons and ammunition', words: ['firearm', 'pistol', 'rifle', 'revolver', 'ammunition', 'bullets', 'weapon', 'weapons'] },
  { code: 'DRUGS', label: 'Drugs, narcotics and medicines without a prescription', words: ['ganja', 'cannabis', 'narcotic', 'narcotics', 'heroin', 'cocaine', 'mdma'] },
  { code: 'ALCOHOL', label: 'Alcohol and tobacco in bulk', words: ['alcohol', 'liquor', 'whisky', 'whiskey', 'beer', 'wine', 'rum', 'vodka', 'cigarette', 'cigarettes', 'gutka'] },
  { code: 'VALUABLES', label: 'Cash, gold, jewellery and other valuables', words: ['cash', 'gold', 'jewellery', 'jewelry', 'silver', 'diamond'] },
  { code: 'LIVE_ANIMALS', label: 'Live animals and birds', words: ['live animal', 'live animals', 'live bird', 'live birds', 'livestock', 'puppy', 'kitten'] },
  { code: 'HAZARDOUS', label: 'Acids, poisons and other hazardous chemicals', words: ['acid', 'poison', 'pesticide', 'toxic', 'radioactive', 'hazardous'] },
  { code: 'ILLEGAL', label: 'Stolen, counterfeit or illegal goods', words: ['stolen', 'counterfeit', 'fake currency'] },
];

const DECLARATION_TEXT = 'I confirm this parcel has no prohibited items and the details I gave are true.';
const DECLARATION_VERSION = '2026-12-05';

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Returns the first banned item named in the text, or null.
function findProhibitedInText(text) {
  const t = String(text || '').toLowerCase();
  if (!t.trim()) return null;
  for (const item of PROHIBITED_ITEMS) {
    for (const w of item.words) {
      if (new RegExp(`(^|[^a-z])${escapeRegex(w)}([^a-z]|$)`).test(t)) return { code: item.code, label: item.label, word: w };
    }
  }
  return null;
}

// Checks a booking. `declared` is the customer's tick: true, false or absent.
// Absent is allowed for older clients (web portal, bulk upload) and recorded as such;
// an explicit false is refused.
function checkGoods({ declared, goodsCategory, goodsNotes }) {
  if (declared === false) {
    return { ok: false, code: 'PROHIBITED_DECLARATION_REQUIRED', error: 'Please confirm the parcel has no prohibited items before booking.' };
  }
  const hit = findProhibitedInText(`${goodsCategory || ''} ${goodsNotes || ''}`);
  if (hit) {
    return {
      ok: false,
      code: 'PROHIBITED_GOODS',
      error: `VAAYU can't carry this: "${hit.word}" is in the list of prohibited items (${hit.label}). Remove it from the parcel and the description to book.`,
      item: hit.code,
    };
  }
  return { ok: true };
}

function declarationRecord(declared, now = new Date()) {
  if (declared !== true) return { declared: false, text: null, version: null, at: null };
  return { declared: true, text: DECLARATION_TEXT, version: DECLARATION_VERSION, at: now.toISOString() };
}

function publicList() {
  return PROHIBITED_ITEMS.map(({ code, label }) => ({ code, label }));
}

module.exports = {
  PROHIBITED_ITEMS,
  DECLARATION_TEXT,
  DECLARATION_VERSION,
  findProhibitedInText,
  checkGoods,
  declarationRecord,
  publicList,
};
