/**
 * Publishes a rendered post to Instagram as a carousel.
 *
 *   npm run social:post -- miru-forms --dry-run   # check everything, upload and publish nothing
 *   npm run social:post -- miru-forms             # show the post, ask, then publish
 *     --yes     skip the question
 *     --again   allow a post that posted.json says is already up
 *
 * Needs IG_ACCESS_TOKEN in .env.local (setup: social/README.md).
 *
 * Instagram fetches the images itself, so they are put on the card CDN under a one-off path and
 * deleted again afterwards. The upload uses the cards repo's wrangler and its login.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { CARDS_DIR } from './data.mjs';

const API = 'https://graph.instagram.com';
const VERSION = 'v27.0';
const BUCKET = 'onigiri-cards';
const PREFIX = '7f8524dad4d5f442/social';        // sibling of the app's cards/ folder
const CDN = 'https://cdn.onigirisensei.com';

const DIR = import.meta.dirname;
const ENV_FILE = path.join(DIR, '../.env.local');
const LOG_FILE = path.join(DIR, 'posted.json');
const wait = (s) => new Promise((r) => setTimeout(r, s * 1000 * Number(process.env.SOCIAL_WAIT_SCALE ?? 1)));

/** An expected problem: shown as one line, without a stack trace. */
class Stop extends Error {}

// ─── The post on disk ────────────────────────────────────────────────────────
function loadPost(name) {
  const source = path.join(DIR, 'posts', `${name}.json`);
  if (!/^[\w-]+$/.test(name) || !fs.existsSync(source)) throw new Stop(`No post called "${name}" in social/posts/.`);
  const dir = path.join(DIR, 'out', name);
  const render = `Run: npm run social -- ${name}`;
  if (!fs.existsSync(path.join(dir, 'caption.txt'))) throw new Stop(`"${name}" isn't rendered yet. ${render}`);

  const files = fs.readdirSync(dir).filter((f) => /^\d+\.jpg$/.test(f)).sort().map((f) => path.join(dir, f));
  const rendered = Math.min(...files.map((f) => fs.statSync(f).mtimeMs));
  const inputs = [source, ...['templates.mjs', 'style.css', 'data.mjs', 'render.mjs'].map((f) => path.join(DIR, f))];
  const newer = inputs.find((f) => fs.statSync(f).mtimeMs > rendered);
  if (newer) throw new Stop(`${path.basename(newer)} changed after "${name}" was rendered. ${render}`);

  const caption = fs.readFileSync(path.join(dir, 'caption.txt'), 'utf8').trim();
  const alt = JSON.parse(fs.readFileSync(path.join(dir, 'alt.json'), 'utf8'));
  // Instagram's limits
  if (files.length < 2 || files.length > 20) throw new Stop(`A carousel takes 2 to 20 slides, this has ${files.length}.`);
  if (alt.length !== files.length) throw new Stop(`Slides and alt.json don't match. ${render}`);
  for (const f of files) if (fs.statSync(f).size > 8e6) throw new Stop(`${path.basename(f)} is over 8 MB.`);
  if (caption.length > 2200) throw new Stop(`The caption is ${caption.length} characters, the limit is 2200.`);
  if ((caption.match(/#/g) ?? []).length > 30) throw new Stop('The caption has more than 30 hashtags.');
  return { name, dir, files, caption, alt };
}

// ─── Instagram ───────────────────────────────────────────────────────────────
let token;

async function ig(method, endpoint, params = {}) {
  const body = new URLSearchParams({ ...params, access_token: token });
  const url = `${API}/${endpoint}`;
  let res, json;
  try {
    res = method === 'GET' ? await fetch(`${url}?${body}`) : await fetch(url, { method, body });
    json = await res.json();
  } catch (e) {
    throw new Error(`No usable answer from Instagram (${method} ${endpoint}): ${e.cause?.code ?? e.message}`);
  }
  if (!res.ok || json.error) {
    const { message = `HTTP ${res.status}`, code } = json.error ?? {};
    if (code === 190) throw new Stop(`Instagram refused the token: ${message}\nGenerate a new one and replace IG_ACCESS_TOKEN in .env.local (social/README.md, step 3).`);
    throw new Stop(`Instagram said: ${message}${code ? ` (code ${code})` : ''} [${method} ${endpoint}]`);
  }
  return json;
}

async function getAccount() {
  const json = await ig('GET', `${VERSION}/me`, { fields: 'user_id,username' });
  const me = Array.isArray(json.data) ? json.data[0] : json;     // the docs show it wrapped in data[]
  if (!me?.user_id) throw new Stop('Instagram did not return an account for this token.');
  return me;
}

/** Tokens last 60 days; renewing on every post keeps it alive. Instagram refuses in its first 24 hours, which is fine. */
async function renewToken() {
  try {
    const { access_token: fresh } = await ig('GET', 'refresh_access_token', { grant_type: 'ig_refresh_token' });
    if (!fresh || fresh === token) return;
    const env = fs.readFileSync(ENV_FILE, 'utf8');
    fs.writeFileSync(ENV_FILE, env.replace(/^(\s*(?:export\s+)?IG_ACCESS_TOKEN\s*=).*$/m, (_, key) => key + fresh), { mode: 0o600 });
    token = fresh;
  } catch {
    console.log('  (token not renewed this time: normal if it is under a day old)');
  }
}

async function waitUntilReady(id, what) {
  for (let i = 0; i < 40; i++) {
    const { status_code: status, status: detail } = await ig('GET', `${VERSION}/${id}`, { fields: 'status_code,status' });
    if (status === 'FINISHED') return;
    if (status === 'ERROR' || status === 'EXPIRED') throw new Stop(`Instagram couldn't process ${what}: ${detail ?? status}`);
    await wait(5);
  }
  throw new Stop(`Instagram was still processing ${what} after 3 minutes. Nothing was published; try again later.`);
}

// ─── Temporary image hosting ─────────────────────────────────────────────────
function r2(action, key, ...args) {
  try {
    execFileSync('npx', ['wrangler', 'r2', 'object', action, `${BUCKET}/${key}`, ...args, '--remote'], { cwd: CARDS_DIR, stdio: 'pipe' });
  } catch (e) {
    const msg = String(e.stderr || e.stdout || e).trim();
    if (/login|auth|unauthor/i.test(msg)) throw new Stop('Cloudflare needs a login. In onigiri-sensei-cards, run: npx wrangler login');
    throw new Stop(`Cloudflare ${action} failed for ${key}:\n${msg}`);
  }
}

async function upload(post, uploaded) {
  const folder = `${PREFIX}/${post.name}-${crypto.randomBytes(6).toString('hex')}`;
  const urls = [];
  for (const file of post.files) {
    const key = `${folder}/${path.basename(file)}`;
    uploaded.push(key);          // before the upload, so a half-failed one is cleaned up too
    r2('put', key, '--file', file, '--content-type', 'image/jpeg', '--cache-control', 'public, max-age=300');
    urls.push(`${CDN}/${key}`);
  }
  for (const url of urls) {
    const res = await fetch(url, { method: 'HEAD' });
    if (!res.ok) throw new Stop(`Uploaded, but not reachable (HTTP ${res.status}): ${url}`);
  }
  return urls;
}

// ─── Main ────────────────────────────────────────────────────────────────────
const readLog = () => (fs.existsSync(LOG_FILE) ? JSON.parse(fs.readFileSync(LOG_FILE, 'utf8')) : []);

async function main() {
  const { values: opt, positionals } = parseArgs({
    allowPositionals: true,
    options: { 'dry-run': { type: 'boolean' }, yes: { type: 'boolean' }, again: { type: 'boolean' } },
  });
  if (positionals.length !== 1) throw new Stop('Usage: npm run social:post -- <post> [--dry-run] [--yes] [--again]');

  const post = loadPost(positionals[0]);
  const before = readLog().find((p) => p.post === post.name);
  if (before && !opt.again) throw new Stop(`"${post.name}" was already posted on ${before.at.slice(0, 10)}: ${before.permalink ?? before.id}\nAdd --again to post it a second time.`);

  if (fs.existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);
  token = process.env.IG_ACCESS_TOKEN?.trim();
  if (!token && !opt['dry-run']) throw new Stop('No IG_ACCESS_TOKEN in .env.local. Setup steps: social/README.md');
  const account = token ? await getAccount() : null;

  console.log(`\nPost:     ${post.name}, ${post.files.length} slides (${path.relative(process.cwd(), post.dir)}/sheet.jpg)`);
  console.log(`Account:  ${account ? `@${account.username}` : 'no token yet'}`);
  console.log(`Caption:\n${post.caption.replace(/^/gm, '  │ ')}\n`);
  if (opt['dry-run']) return console.log('Dry run: the post is ready. Nothing was uploaded or published.');

  if (!opt.yes) {
    if (!process.stdin.isTTY) throw new Stop('Nobody here to confirm. Run it in a terminal, or add --yes.');
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const answer = await rl.question(`Publish this to @${account.username} now? (y/N) `);
    rl.close();
    if (!/^y(es)?$/i.test(answer.trim())) return console.log('Not published.');
  }

  await renewToken();
  const uploaded = [];
  try {
    console.log('Uploading the slides…');
    const urls = await upload(post, uploaded);

    console.log('Handing them to Instagram…');
    const children = [];
    for (const [i, image_url] of urls.entries()) {
      const { id } = await ig('POST', `${VERSION}/${account.user_id}/media`, { image_url, is_carousel_item: 'true', alt_text: post.alt[i].slice(0, 1000) });
      children.push(id);
    }
    for (const [i, id] of children.entries()) await waitUntilReady(id, `slide ${i + 1}`);
    const { id: carousel } = await ig('POST', `${VERSION}/${account.user_id}/media`, { media_type: 'CAROUSEL', children: children.join(','), caption: post.caption });
    await waitUntilReady(carousel, 'the carousel');

    console.log('Publishing…');
    let media;
    try {
      media = await ig('POST', `${VERSION}/${account.user_id}/media_publish`, { creation_id: carousel });
    } catch (e) {
      // Never retried: the post may have gone up even though the answer got lost.
      throw new Stop(`${e.message}\nCheck @${account.username} before trying again: the post may be up already.`);
    }
    const entry = { post: post.name, id: media.id, at: new Date().toISOString() };
    const save = () => fs.writeFileSync(LOG_FILE, JSON.stringify([...log, entry], null, 2) + '\n');
    const log = readLog();
    save();                      // first thing after publishing, so a later hiccup can't lead to a double post
    try {
      entry.permalink = (await ig('GET', `${VERSION}/${media.id}`, { fields: 'permalink' })).permalink;
      save();
    } catch { /* the link is a nicety */ }
    console.log(`\nPublished to @${account.username}: ${entry.permalink ?? `media ${media.id}`}`);
  } finally {
    for (const key of uploaded) {
      try { r2('delete', key); } catch { console.warn(`  ! could not delete the temporary copy: ${BUCKET}/${key}`); }
    }
  }
}

try {
  await main();
} catch (e) {
  console.error(`\n✖ ${e instanceof Stop ? e.message : e.stack}`);
  process.exitCode = 1;
}
