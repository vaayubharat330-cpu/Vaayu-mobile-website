'use strict';

// Goods VAAYU does not carry. The customer must declare, at booking, that the parcel
// holds none of these. The same list is shown in the apps (GET /api/orders/policy).
// Words in the customer's goods notes are also checked, so an order that names a
// banned item is stopped before a driver is sent.

const PROHIBITED_ITEMS = [
  { code: 'EXPLOSIVES', label: 'Explosives, fireworks and crackers', words: ['explosive', 'firework', 'cracker', 'patakha', 'patake', 'gunpowder', 'detonator', 'dynamite', 'bomb'] },
  { code: 'FLAMMABLE', label: 'Gas cylinders, petrol, diesel, kerosene and other flammables', words: ['gas cylinder', 'cylinder', 'lpg', 'cng', 'cooking gas', 'gas tank', 'petrol', 'gasoline', 'diesel', 'kerosene', 'paint thinner', 'thinner', 'flammable', 'inflammable'] },
  { code: 'WEAPONS', label: 'Weapons and ammunition', words: ['firearm', 'gun', 'pistol', 'rifle', 'revolver', 'ammunition', 'ammo', 'bullet', 'cartridge round', 'weapon', 'sword'] },
  { code: 'DRUGS', label: 'Drugs, narcotics and medicines without a prescription', words: ['ganja', 'cannabis', 'marijuana', 'weed', 'charas', 'narcotic', 'heroin', 'cocaine', 'mdma', 'opium', 'drug'] },
  { code: 'ALCOHOL', label: 'Alcohol and tobacco in bulk', words: ['alcohol', 'liquor', 'whisky', 'whiskey', 'beer', 'wine', 'rum', 'vodka', 'brandy', 'toddy', 'cigarette', 'cigar', 'tobacco', 'gutka', 'gutkha'] },
  { code: 'VALUABLES', label: 'Cash, gold, jewellery and other valuables', words: ['cash', 'currency notes', 'gold', 'jewellery', 'jewelry', 'jewel', 'silver', 'diamond', 'gem'] },
  { code: 'LIVE_ANIMALS', label: 'Live animals and birds', words: ['live animal', 'live bird', 'live fish', 'livestock', 'puppy', 'puppies', 'kitten', 'pet dog', 'pet cat', 'chicken alive', 'hen', 'goat'] },
  { code: 'HAZARDOUS', label: 'Acids, poisons and other hazardous chemicals', words: ['acid', 'poison', 'pesticide', 'insecticide', 'toxic', 'radioactive', 'hazardous', 'corrosive'] },
  { code: 'ILLEGAL', label: 'Stolen, counterfeit or illegal goods', words: ['stolen', 'counterfeit', 'fake currency', 'fake note'] },
];

// Ordinary goods whose names contain a banned word. These phrases are taken out of the
// text before the check, so "wine glasses" or "cash register" can still be booked.
const SAFE_PHRASES = [
  'wine glass', 'wine glasses', 'wine rack', 'wine opener', 'beer mug', 'beer mugs', 'beer glass', 'beer glasses',
  'cash register', 'cash counting machine', 'cash box', 'cash drawer', 'cash on delivery',
  'gold plated', 'gold-plated', 'gold colour', 'gold color', 'gold coloured', 'gold colored', 'gold paint', 'gold foil', 'gold finish',
  'silver plated', 'silver-plated', 'silver colour', 'silver color', 'silver foil', 'silver paint', 'silver finish', 'silver paper',
  'hydraulic cylinder', 'pneumatic cylinder', 'engine cylinder', 'cylinder head', 'cylinder block', 'cylindrical',
  'acid free', 'acid-free', 'glue gun', 'hot glue gun', 'spray gun', 'paint gun', 'nail gun', 'staple gun', 'massage gun', 'toy gun', 'water gun',
  'drug free', 'drug-free', 'bullet journal', 'gem clip', 'diamond cutter', 'diamond blade', 'diamond painting',
  'cigarette lighter', 'bath bomb', 'drug store', 'medical store drugs list', 'weed trimmer', 'weed remover', 'weed killer free', 'hen house', 'chicken feed',
];

// Plural or common inflected endings that still name the banned item: cylinders, pistols, puppies.
const SUFFIX = '(?:s|es)?';


const DECLARATION_TEXT = 'I confirm this parcel has no prohibited items and the details I gave are true.';
const DECLARATION_VERSION = '2026-12-05';

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Lower-case, join dotted or spaced-out short words (L.P.G, l p g), keep letters/digits/spaces.
function normalise(text) {
  let t = String(text || '').toLowerCase();
  t = t.replace(/\b(?:[a-z][.\s]){2,}[a-z]\b\.?/g, (m) => m.replace(/[.\s]/g, ''));
  t = t.replace(/[^a-z0-9]+/g, ' ');
  return ` ${t.trim()} `;
}

const SAFE_NORMALISED = SAFE_PHRASES.map((p) => normalise(p).trim()).sort((a, b) => b.length - a.length);
const WORD_PATTERNS = PROHIBITED_ITEMS.flatMap((item) => item.words.map((w) => ({
  item, word: w, re: new RegExp(` ${escapeRegex(normalise(w).trim())}${SUFFIX} `),
})));

// Returns the first banned item named in the text, or null.
function findProhibitedInText(text) {
  let t = normalise(text);
  if (!t.trim()) return null;
  for (const safe of SAFE_NORMALISED) t = t.split(` ${safe} `).join(' ').split(` ${safe}s `).join(' ');
  t = ` ${t.replace(/\s+/g, ' ').trim()} `;
  for (const p of WORD_PATTERNS) {
    if (p.re.test(t)) return { code: p.item.code, label: p.item.label, word: p.word };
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
  SAFE_PHRASES,
  DECLARATION_TEXT,
  DECLARATION_VERSION,
  findProhibitedInText,
  checkGoods,
  declarationRecord,
  publicList,
};
