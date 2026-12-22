/**
 * Word data for the social posts: reads the app's words.json / decks.json and finds card art.
 * The app and cards repos are expected next to this one; override with ONIGIRI_APP_DIR / ONIGIRI_CARDS_DIR.
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const SIBLINGS = path.resolve(import.meta.dirname, '../..');
export const APP_DIR = path.resolve(process.env.ONIGIRI_APP_DIR ?? path.join(SIBLINGS, 'onigiri-sensei'));
export const CARDS_DIR = path.resolve(process.env.ONIGIRI_CARDS_DIR ?? path.join(SIBLINGS, 'onigiri-sensei-cards'));

const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const words = readJson(path.join(APP_DIR, 'data/words.json'));
const decks = readJson(path.join(APP_DIR, 'data/decks.json'));
const byId = new Map(words.map((w) => [w.id, w]));
export const releasedIds = new Set(decks.filter((d) => d.status === 'released').flatMap((d) => d.word_ids));

export const fileUrl = (p) => pathToFileURL(p).href;

/** Pristine 1024–2048px art: input/ first, then the cards bundled in the app. */
export function artPath(id) {
  return [path.join(CARDS_DIR, 'input', `${id}.jpg`), path.join(APP_DIR, 'assets/images/cards', `${id}.jpg`)]
    .find((p) => fs.existsSync(p)) ?? null;
}

// ─── Kana → romaji ───────────────────────────────────────────────────────────
// Long vowels stay as spelled (べんきょう → benkyou), like the app's own romaji.
const ROMAJI = {};
const rows = {
  '': 'あいうえお', k: 'かきくけこ', s: 'さしすせそ', t: 'たちつてと', n: 'なにぬねの', h: 'はひふへほ', m: 'まみむめも',
  r: 'らりるれろ', g: 'がぎぐげご', z: 'ざじずぜぞ', d: 'だぢづでど', b: 'ばびぶべぼ', p: 'ぱぴぷぺぽ',
};
for (const [c, row] of Object.entries(rows)) [...row].forEach((k, i) => { ROMAJI[k] = c + 'aiueo'[i]; });
Object.assign(ROMAJI, {
  し: 'shi', ち: 'chi', つ: 'tsu', ふ: 'fu', じ: 'ji', ぢ: 'ji', づ: 'zu', や: 'ya', ゆ: 'yu', よ: 'yo', わ: 'wa', を: 'o', ん: 'n',
  てぃ: 'ti', でぃ: 'di', ふぁ: 'fa', ふぃ: 'fi', ふぇ: 'fe', ふぉ: 'fo', しぇ: 'she', じぇ: 'je', ちぇ: 'che', うぃ: 'wi', うぇ: 'we',
});
for (const [k, c] of Object.entries({ き: 'ky', ぎ: 'gy', し: 'sh', じ: 'j', ち: 'ch', に: 'ny', ひ: 'hy', び: 'by', ぴ: 'py', み: 'my', り: 'ry' })) {
  ROMAJI[k + 'ゃ'] = c + 'a'; ROMAJI[k + 'ゅ'] = c + 'u'; ROMAJI[k + 'ょ'] = c + 'o';
}

export function toRomaji(kana) {
  const s = kana.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
  let out = '';
  let double = false;
  for (let i = 0; i < s.length;) {
    if (s[i] === 'っ') { double = true; i++; continue; }
    if (s[i] === 'ー') { out += out.at(-1); i++; continue; }
    const key = ROMAJI[s.slice(i, i + 2)] ? s.slice(i, i + 2) : s[i];
    let r = ROMAJI[key];
    if (r === undefined) throw new Error(`No romaji for "${key}" in ${kana}`);
    if (double) { r = (r.startsWith('ch') ? 't' : r[0]) + r; double = false; }
    if (out.endsWith('n') && s[i - 1] === 'ん' && /^[aiueoy]/.test(r)) out += "'";
    out += r;
    i += key.length;
  }
  return out;
}

// ─── Words ───────────────────────────────────────────────────────────────────
export const cap = (s) => s[0].toUpperCase() + s.slice(1);

/** The reading as a dictionary lists it: たべる, かわいい, げんき (no だ), くつ. */
function readingOf(w) {
  const dict = w.forms?.dictionary;
  if (!dict) return w.kana_prefix ?? w.word;   // katakana words (パーティー) carry no kana_prefix
  return w.adjective_type === 'na' ? dict.replace(/だ$/, '') : dict;
}

export function getWord(id) {
  const w = byId.get(id);
  if (!w) throw new Error(`Unknown word id "${id}" (see ${path.join(APP_DIR, 'data/words.json')})`);
  const kana = readingOf(w);
  return {
    id, type: w.type, kana, kanji: w.word === kana ? null : w.word, romaji: toRomaji(kana),
    en: w.meanings.en, forms: w.forms ?? {}, kanaPrefix: w.kana_prefix, kanjiPrefix: w.kanji_prefix, art: artPath(id),
  };
}

export function getWordWithArt(id) {
  const w = getWord(id);
  if (!w.art) throw new Error(`"${id}" has no art in input/ or the app: pick another word`);
  return w;
}

/** A form plus what changed from the dictionary form: たべる → たべない gives stem たべ, る → ない. */
export function getForm(word, form) {
  const kana = word.forms[form];
  if (!kana) throw new Error(`"${word.id}" has no form "${form}" (has: ${Object.keys(word.forms).join(', ')})`);
  const dict = word.forms.dictionary ?? word.kana;
  let n = 0;
  while (n < dict.length && dict[n] === kana[n]) n++;
  if (n === dict.length) n--;          // always show at least one changed kana
  const kanji = word.kanjiPrefix && kana.startsWith(word.kanaPrefix)
    ? word.kanjiPrefix + kana.slice(word.kanaPrefix.length) : null;
  return { form, kana, kanji, romaji: toRomaji(kana), stem: kana.slice(0, n), ending: kana.slice(n), from: dict.slice(n) };
}

// ─── Quiz options ────────────────────────────────────────────────────────────
/** Seeded, so re-rendering a post never reshuffles its answers. */
export function seededRng(seed) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.codePointAt(0), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle(list, rng) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const meaningSet = (en) => new Set(en.toLowerCase().replace(/^to /, '').split(/,\s*|\s*\(.*?\)/).filter(Boolean));

/** Three wrong answers of the same word type that look alike: similar length, shared first or last kana. */
export function pickDistractors(word, rng, exclude = []) {
  const mine = meaningSet(word.en);
  const seen = new Set([word.kana, ...exclude]);
  const pool = [];
  for (const id of releasedIds) {
    const o = getWord(id);
    if (o.type !== word.type || seen.has(o.kana)) continue;
    if ([...meaningSet(o.en)].some((m) => mine.has(m))) continue;
    seen.add(o.kana);
    const score = Math.abs(o.kana.length - word.kana.length) * 2
      - (o.kana[0] === word.kana[0] ? 2 : 0) - (o.kana.at(-1) === word.kana.at(-1) ? 1 : 0) + rng() * 2;
    pool.push({ kana: o.kana, score });
  }
  return pool.sort((a, b) => a.score - b.score).slice(0, 3).map((o) => o.kana);
}
