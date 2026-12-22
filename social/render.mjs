/**
 * Renders Instagram carousels from posts/*.json into out/<post>/:
 * JPEG slides (Instagram's API takes nothing else), caption.txt, alt.json and sheet.jpg.
 *
 *   npm run social                                 # every post
 *   npm run social -- feelings                     # just these posts
 *   npm run social -- new quiz megane boushi kutsu --name quiz-clothes [--title "…"] [--color sky]
 *   npm run social -- new words suki kirai kowai --name likes --title "Say how\nyou feel"
 *     ("new" writes posts/<name>.json, then renders it; edit the file and re-render to tweak)
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import puppeteer from 'puppeteer';
import { APP_DIR, fileUrl } from './data.mjs';
import { buildPost } from './templates.mjs';

const W = 1080, H = 1350;
const DIR = import.meta.dirname;
const POSTS = path.join(DIR, 'posts');
const OUT = path.join(DIR, 'out');

const { values: opt, positionals } = parseArgs({
  allowPositionals: true,
  options: { name: { type: 'string' }, title: { type: 'string' }, color: { type: 'string' } },
});

let names = positionals;
if (positionals[0] === 'new') {
  const [, template, ...ids] = positionals;
  if (!['quiz', 'words'].includes(template) || !ids.length || !/^[\w-]+$/.test(opt.name ?? '')) {
    throw new Error('Usage: new <quiz|words> <wordId…> --name <post-name> [--title "…"] [--color …]. For conjugation posts, copy posts/taberu-forms.json.');
  }
  const file = path.join(POSTS, `${opt.name}.json`);
  if (fs.existsSync(file)) throw new Error(`${file} already exists`);
  const post = { template, ...(opt.title && { title: opt.title.replaceAll('\\n', '\n') }), ...(opt.color && { color: opt.color }), words: ids };
  buildPost({ ...post, name: opt.name });       // fail before writing a broken post
  fs.writeFileSync(file, JSON.stringify(post, null, 2) + '\n');
  names = [opt.name];
}
if (!names.length) names = fs.readdirSync(POSTS).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5));

const font = (family, weight, file) =>
  `@font-face{font-family:'${family}';font-weight:${weight};src:url('${fileUrl(path.join(APP_DIR, 'node_modules/@expo-google-fonts', file))}')}`;
const FONTS = [
  font('Fredoka', 500, 'fredoka/500Medium/Fredoka_500Medium.ttf'),
  font('Fredoka', 600, 'fredoka/600SemiBold/Fredoka_600SemiBold.ttf'),
  font('Fredoka', 700, 'fredoka/700Bold/Fredoka_700Bold.ttf'),
  font('Zen Maru Gothic', 900, 'zen-maru-gothic/900Black/ZenMaruGothic_900Black.ttf'),
].join('\n');
const page$ = (body, css = '') => `<!DOCTYPE html><meta charset="utf-8"><style>${FONTS}\n${fs.readFileSync(path.join(DIR, 'style.css'), 'utf8')}\n${css}</style>${body}`;

const browser = await puppeteer.launch();
try {
  const page = await browser.newPage();
  await page.setViewport({ width: W, height: H });

  for (const name of names) {
    console.log(name);
    const post = JSON.parse(fs.readFileSync(path.join(POSTS, `${name}.json`), 'utf8'));
    const { slides, caption } = buildPost({ ...post, name });
    const dir = path.join(OUT, name);
    fs.rmSync(dir, { recursive: true, force: true });   // a shorter re-render must not leave old slides behind
    fs.mkdirSync(dir, { recursive: true });

    // Loaded from a file, not setContent: about:blank may not read file:// images.
    const html = path.join(dir, 'slides.html');
    fs.writeFileSync(html, page$(slides.join('\n')));
    await page.goto(fileUrl(html), { waitUntil: 'load' });
    const problems = await page.evaluate(async () => {
      await document.fonts.ready;
      const issues = [];
      for (const f of document.fonts) if (f.status === 'error') issues.push(`font failed: ${f.family} ${f.weight}`);
      for (const img of document.images) if (!img.naturalWidth) issues.push(`image failed: ${img.src}`);
      for (const el of document.querySelectorAll('[data-fit]')) {
        let size = parseFloat(getComputedStyle(el).fontSize);
        while (el.scrollWidth > el.clientWidth && size > 20) {
          size -= 1;
          el.style.fontSize = `${size}px`;
          for (const kid of el.querySelectorAll('.jp')) kid.style.fontSize = 'inherit';
        }
      }
      document.querySelectorAll('.slide').forEach((s, i) => {
        const main = s.querySelector('.main');
        if (main.scrollHeight > main.clientHeight + 1) issues.push(`slide ${i + 1}: content is ${main.scrollHeight - main.clientHeight}px too tall`);
        for (const t of s.querySelectorAll('.headline, .tag, .big, .option, .chip, .badge')) {
          const r = t.getBoundingClientRect(), b = s.getBoundingClientRect();
          if (r.left < b.left + 30 || r.right > b.right - 30) issues.push(`slide ${i + 1}: "${t.textContent.trim()}" runs too close to the edge`);
        }
      });
      return issues;
    });
    if (problems.length) throw new Error(`${name}:\n  ${problems.join('\n  ')}`);

    const files = [];
    const alt = await page.$$eval('.slide .main', (els) => els.map((e) => e.innerText.replace(/\s+/g, ' ').trim()));
    for (const [i, el] of (await page.$$('.slide')).entries()) {
      const file = `${String(i + 1).padStart(2, '0')}.jpg`;
      await el.screenshot({ path: path.join(dir, file), type: 'jpeg', quality: 95 });
      files.push(file);
    }
    fs.writeFileSync(path.join(dir, 'caption.txt'), caption + '\n');
    fs.writeFileSync(path.join(dir, 'alt.json'), JSON.stringify(alt, null, 2) + '\n');

    // Contact sheet, for checking a whole post at a glance.
    fs.writeFileSync(html, `<body style="margin:0;display:inline-flex;flex-wrap:wrap;gap:16px;padding:16px;width:1784px;background:#2A2A2E">${files.map((f) => `<img src="${f}" width="426">`).join('')}`);
    await page.goto(fileUrl(html), { waitUntil: 'load' });
    await (await page.$('body')).screenshot({ path: path.join(dir, 'sheet.jpg'), type: 'jpeg', quality: 88 });
    fs.rmSync(html);
    console.log(`  ${files.length} slides → ${path.relative(process.cwd(), dir)}`);
  }
} finally {
  await browser.close();
}
