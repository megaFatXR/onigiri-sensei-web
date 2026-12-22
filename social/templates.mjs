/** Post templates. Each takes a post (see posts/*.json) and returns { slides: [html], caption }. */
import path from 'node:path';
import fs from 'node:fs';
import { APP_DIR, cap, fileUrl, getForm, getWord, getWordWithArt, pickDistractors, releasedIds, seededRng, shuffle } from './data.mjs';

// The Instagram handle, shown in every slide's footer.
const BRAND = '@onigirisensei.app';
const ICON = fileUrl(path.join(APP_DIR, 'assets/images/icon.png'));

const COLORS = {
  coral: { bg: '#FF7168', accent: '#E6F24B' }, sky: { bg: '#5BB8FF', accent: '#FFA3EA' },
  bubblegum: { bg: '#FFA3EA', accent: '#E6F24B' }, lime: { bg: '#E6F24B', accent: '#FFA3EA' },
  gold: { bg: '#FFBE3B', accent: '#5BB8FF' }, violet: { bg: '#6C47FF', accent: '#E6F24B', dark: true },
};
const ORDER = Object.keys(COLORS);

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const lines = (s) => esc(s).replace(/\n/g, '<br>');
const arrow = `<svg class="arrow" viewBox="0 0 74 44" fill="none" stroke="currentColor" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 22H67M49 5l18 17-18 17"/></svg>`;
const check = `<svg viewBox="0 0 100 100" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M20 54l21 21 40-46" stroke="#111" stroke-width="27"/><path d="M20 54l21 21 40-46" stroke="#fff" stroke-width="14"/></svg>`;
const spark = (style, fill = '#fff') => `<svg class="spark" style="${style}" viewBox="0 0 30 30"><path d="M15 2 L18 12 L28 15 L18 18 L15 28 L12 18 L2 15 L12 12 Z" fill="${fill}"/></svg>`;

function colorOf(name) {
  if (!COLORS[name]) throw new Error(`Unknown color "${name}" (use ${ORDER.join(', ')})`);
  return COLORS[name];
}
function slide(color, body, { cue = 'Swipe', extra = '' } = {}) {
  const c = colorOf(color);
  return `<section class="slide${c.dark ? ' on-dark' : ''}" style="--bg:${c.bg};--accent:${c.accent}">${extra}
    <div class="main">${body}</div>
    <div class="footer"><span class="brand"><img src="${ICON}">${esc(BRAND)}</span>${cue ? `<span class="cue">${esc(cue)}${arrow}</span>` : ''}</div>
  </section>`;
}
const art = (w) => `<img src="${fileUrl(w.art)}">`;
const card = (w, { width, cls = '', badge = '', label = true }) =>
  `<div class="card ${cls}" style="--w:${width}px">${badge}${art(w)}${label ? `<div class="label" data-fit>${esc(cap(w.en))}</div>` : ''}</div>`;
const reading = (kanji, romaji) =>
  `<div class="reading" data-fit>${kanji ? `<span class="jp">${kanji}</span><span class="dot">·</span>` : ''}${esc(romaji)}</div>`;

const outro = (color, headline, sub) => slide(color, `
  <span class="tag">Free on iOS &amp; Android</span>
  <img class="icon" src="${ICON}">
  <h1 class="headline md">${lines(headline)}</h1>
  <p class="sub">${lines(sub)}</p>`, { cue: '', extra: spark('left:120px;top:420px') + spark('right:130px;top:250px;width:62px;height:62px') });

const recap = (color, title, rowsHtml, n) => slide(color, `
  <div><span class="tag">Save this for later</span></div>
  <h1 class="headline md" data-fit>${esc(title)}</h1>
  <div class="list" style="--row-h:${Math.min(142, Math.floor(860 / n))}px">${rowsHtml}</div>`);
const recapRow = ({ img = '', kana, romaji, en }) => `<div class="row">${img}
  <div class="l"><div class="jp" data-fit>${kana}</div><div class="ro" data-fit>${esc(romaji)}</div></div>
  <div class="m"><div class="en" data-fit>${esc(en)}</div></div></div>`;

const CTA = 'Drill these in Onigiri Sensei, free on iOS and Android. Link in bio.';
const TAGS = '#learnjapanese #japanese #jlptn5 #nihongo #日本語';

/** A post's word entry: an id, or { id, en, wrong } to override the English or the wrong answers. */
const entryWord = (e) => {
  const w = getWordWithArt(e.id ?? e);
  return { ...w, en: e.en ?? w.en };
};

// ─── quiz ────────────────────────────────────────────────────────────────────
function quiz(post) {
  const rng = seededRng(post.name);
  const start = ORDER.indexOf(post.color ?? 'coral');
  colorOf(post.color ?? 'coral');
  const n = post.words.length;
  const slides = [];
  const answers = [];
  post.words.forEach((entry, i) => {
    const w = entryWord(entry);
    const wrong = entry.wrong ?? pickDistractors(w, rng, post.words.map((e) => getWord(e.id ?? e).kana));
    if (wrong.length !== 3 || wrong.includes(w.kana)) throw new Error(`${w.id}: needs 3 wrong answers that differ from ${w.kana}`);
    const options = shuffle([w.kana, ...wrong], rng);
    const letter = 'ABCD'[options.indexOf(w.kana)];
    const color = ORDER[(start + i) % ORDER.length];
    const title = i === 0 ? (post.title ?? 'How do you say this in Japanese?') : 'How about this one?';
    slides.push(slide(color, `
      <span class="tag">${n > 1 ? `Question ${i + 1} of ${n}` : 'Quick quiz'}</span>
      <h1 class="headline" style="font-size:66px" data-fit>${esc(title)}</h1>
      ${card(w, { width: 495, cls: i % 2 ? 'tilt-r' : 'tilt-l' })}
      <div class="options">${options.map((o, k) => `<div class="option"><span class="letter">${'ABCD'[k]}</span><div class="fitbox"><div class="jp" data-fit>${o}</div></div></div>`).join('')}</div>`,
      { cue: 'Answer' }));
    slides.push(slide(color, `
      <span class="tag r">Answer: ${letter}</span>
      ${card(w, { width: 585, cls: i % 2 ? 'tilt-l' : 'tilt-r', badge: `<div class="badge tr check">${check}</div>` })}
      <div class="bubble"><div class="big jp" data-fit>${w.kana}</div>${reading(w.kanji, w.romaji)}</div>`,
      { cue: i < n - 1 ? 'Next one' : n > 1 ? 'Your score' : 'Swipe', extra: spark('left:80px;top:250px') }));
    answers.push(`${letter}`);
  });
  slides.push(outro(ORDER[(start + n) % ORDER.length], n > 1 ? `How many\ndid you get?` : 'Did you\nget it?', n > 1 ? 'Tell us your score in the comments.\nMore quizzes in the app, link in bio.' : 'Tell us in the comments.\nMore quizzes in the app, link in bio.'));
  return {
    slides,
    caption: `${post.title ?? 'How do you say this in Japanese?'} 🍙\n\n${n > 1 ? `${n} questions. Comment your score, no peeking!` : 'Comment your answer before you swipe!'}\n\n${CTA}\n\n${TAGS}`,
  };
}

// ─── words: a themed mini lesson ─────────────────────────────────────────────
function words(post) {
  if (!post.title) throw new Error('words posts need a "title"');
  if (post.words.length < 3 || post.words.length > 8) throw new Error('words posts take 3 to 8 words');
  const ws = post.words.map(entryWord);
  const color = post.color ?? 'bubblegum';
  // The cover's three cards; the first is the big one in the middle.
  const [m, l, r] = (post.cover ?? ws.slice(0, 3).map((w) => w.id)).map((id) => {
    const w = ws.find((x) => x.id === id);
    if (!w) throw new Error(`cover word "${id}" is not one of the post's words`);
    return w;
  });
  const slides = [slide(color, `
    <div class="collage">${card(l, { width: 400, cls: 'c-l', label: false })}${card(r, { width: 400, cls: 'c-r', label: false })}${card(m, { width: 540, cls: 'c-m', label: false })}</div>
    <div><span class="tag" style="margin-bottom:34px">${esc(post.tag ?? 'Mini lesson')}</span>
    <h1 class="headline">${lines(post.title)}</h1></div>`, { extra: spark('left:84px;top:110px') + spark('right:90px;top:150px;width:60px;height:60px', '#5BB8FF') })];
  ws.forEach((w, i) => slides.push(slide(color, `
    <span class="tag${i % 2 ? ' r' : ''}">${i + 1} of ${ws.length}</span>
    ${card(w, { width: 585, cls: i % 2 ? 'tilt-r' : 'tilt-l' })}
    <div class="bubble"><div class="big jp" data-fit>${w.kana}</div>${reading(w.kanji, w.romaji)}</div>`)));
  slides.push(recap(color, post.recap ?? 'All in one place', ws.map((w) => recapRow({ img: art(w), kana: w.kana, romaji: w.romaji, en: cap(w.en) })).join(''), ws.length));
  slides.push(outro(color, 'Make them\nstick.', 'Drill these words in the app.\nLink in bio.'));
  return {
    slides,
    caption: `${post.title.replace(/\n/g, ' ')} 🍙\n\n${ws.map((w) => `${w.kana}${w.kanji ? ` (${w.kanji})` : ''}: ${w.en}`).join('\n')}\n\nSave this post so you can come back to it.\n\n${CTA}\n\n${TAGS}`,
  };
}

// ─── conjugation: one word through its forms ─────────────────────────────────
const en = JSON.parse(fs.readFileSync(path.join(APP_DIR, 'src/i18n/locales/en.json'), 'utf8')).card;
const camel = (s) => s.replace(/_(\w)/g, (_, c) => c.toUpperCase());

// The app's own grammar names. Its formNames for the て-forms are usage hints, not names.
const formName = (f) => {
  const name = /^tai/.test(f) ? en.formNames[camel(f)] : en.forms[camel(f)];
  return cap(name ?? f.replace(/_/g, ' ')) + (/^masu_/.test(f) ? ' (polite)' : '');
};

function conjugation(post) {
  const w = entryWord({ id: post.word, en: post.en });
  const color = post.color ?? 'sky';
  // forms: { "negative": "don't eat", … }. The English is written per post: "ate" can't be derived.
  const forms = Object.entries(post.forms).map(([f, meaning]) => ({ ...getForm(w, f), en: meaning, name: formName(f) }));
  if (forms.length < 2 || forms.length > 8) throw new Error('conjugation posts take 2 to 8 forms');
  const dict = w.forms.dictionary;
  const slides = [slide(color, `
    ${card(w, { width: 620, cls: 'tilt-l', label: false, badge: `<div class="badge tr">${post.badge ?? w.kanji ?? w.kana}</div>` }).replace('--w:620px', '--w:620px;padding-bottom:20px')}
    <div><span class="tag" style="margin-bottom:34px">${esc(post.tag ?? 'Conjugation')}</span>
    <h1 class="headline">${lines(post.title ?? `One ${w.type},\n${forms.length} forms`)}</h1></div>`, { extra: spark('left:90px;top:120px') })];
  // No art here: one picture can't illustrate both "ate" and "don't eat".
  forms.forEach((f, i) => slides.push(slide(color, `
    <span class="tag${i % 2 ? ' r' : ''}">${esc(f.name)}</span>
    <h1 class="headline" data-fit>${esc(f.en)}</h1>
    <div class="form-panel"><div class="big jp" data-fit>${f.stem}<span class="hl">${f.ending}</span></div>${reading(f.kanji, f.romaji)}</div>
    <div class="swap" data-fit><span class="chip jp">${f.from}</span>${arrow}<span class="chip new jp">${f.ending}</span></div>`)));
  // "recap": false in the post leaves this slide out.
  if (post.recap !== false) slides.push(recap(color, `${dict} at a glance`, [
    recapRow({ kana: dict, romaji: w.romaji, en: w.en }),
    ...forms.map((f) => recapRow({ kana: `${f.stem}<span class="hl">${f.ending}</span>`, romaji: f.romaji, en: f.en })),
  ].join(''), forms.length + 1));
  slides.push(outro(color, 'Now make\nit stick.', 'Drill every form in the app.\nLink in bio.'));
  return {
    slides,
    caption: `${(post.title ?? `One ${w.type}, ${forms.length} forms`).replace(/\n/g, ' ')} 🍙\n\n${dict}: ${w.en}\n${forms.map((f) => `${f.kana}: ${f.en}`).join('\n')}\n\nWhich verb should we do next?\n\n${CTA}\n\n${TAGS}`,
  };
}

const TEMPLATES = { quiz, words, conjugation };

export function buildPost(post) {
  const build = TEMPLATES[post.template];
  if (!build) throw new Error(`Unknown template "${post.template}" (use ${Object.keys(TEMPLATES).join(', ')})`);
  const ids = post.word ? [post.word] : post.words.map((e) => e.id ?? e);
  const unreleased = ids.filter((id) => !releasedIds.has(id));
  if (unreleased.length) console.warn(`  ! not in a released deck, so players can't find it yet: ${unreleased.join(', ')}`);
  const built = build(post);
  return { ...built, caption: post.caption ?? built.caption };   // a "caption" in the post file wins
}
