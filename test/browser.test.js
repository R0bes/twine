'use strict';
/* End-to-end tests in a real (headless) Chrome or Chromium.
   Skipped when no browser is found; set CHROME_PATH to point at one. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'),
  path = require('path');
const { startServer, ROOT } = require('./server');

const CANDIDATES = [
  process.env.CHROME_PATH,
  '/usr/bin/google-chrome-stable',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
];
const chrome = CANDIDATES.find(p => p && fs.existsSync(p));
let puppeteer = null;
try {
  puppeteer = require('puppeteer-core');
} catch (e) {}
const skip = !chrome
  ? 'no Chrome/Chromium found (set CHROME_PATH)'
  : !puppeteer
    ? 'puppeteer-core not installed'
    : false;

const sleep = ms => new Promise(r => setTimeout(r, ms));

test('browser', { skip }, async t => {
  const srv = await startServer();
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] });
  t.after(async () => {
    await browser.close();
    await srv.stop();
  });

  // a fresh browser profile per person, collecting page errors (web fonts may be offline: ignored)
  async function person(query = `?k=${srv.key}`) {
    const ctx = await browser.createBrowserContext();
    const page = await ctx.newPage();
    page.errors = [];
    page.on('pageerror', e => page.errors.push(e.message));
    page.on('console', m => {
      if (
        m.type() === 'error' &&
        !/fonts\.(googleapis|gstatic)/.test(m.text()) &&
        !/ERR_NAME|ERR_INTERNET/.test(m.text())
      )
        page.errors.push(m.text());
    });
    await page.setViewport({ width: 1400, height: 900 });
    await page.goto(srv.url + '/' + query);
    return page;
  }
  async function join(page, name) {
    await page.waitForSelector('#jn');
    await page.type('#jn', name);
    await page.click('[data-jgo]');
  }
  const whoAmI = page => page.evaluate(() => localStorage.getItem('tw-me'));

  await t.test('two people opening the link at the same time get different slots', async () => {
    const [a, b] = await Promise.all([person(), person()]);
    await Promise.all([a.waitForSelector('#jn'), b.waitForSelector('#jn')]); // both dialogs open
    await join(a, 'Mira');
    await sleep(500);
    await join(b, 'Kai');
    await sleep(500);
    assert.deepStrictEqual([await whoAmI(a), await whoAmI(b)], ['a', 'b']);
    const names = await b.evaluate(() => [people.a.n, people.b.n]);
    assert.deepStrictEqual(names, ['Mira', 'Kai']);
    assert.deepStrictEqual([...a.errors, ...b.errors], []);
  });

  await t.test('the example board imports completely', async () => {
    const page = await person();
    const p = await page.waitForSelector('#join .jp'); // both slots taken now: "who are you?"
    await p.click();
    const file = path.join(ROOT, 'examples', 'demo.json');
    const expected = JSON.parse(fs.readFileSync(file, 'utf8')).items.length;
    const [chooser] = await Promise.all([
      page.waitForFileChooser(),
      page.evaluate(() => document.querySelector('#impf').click())
    ]);
    await chooser.accept([file]);
    await page.waitForFunction(n => items.size === n, { timeout: 15000 }, expected);
    assert.match(await page.$eval('#bt', e => e.textContent), /Der verpasste Filmabend/);
    assert.ok((await page.$$eval('#flow .it', e => e.length)) > 20, 'cards are rendered');
    assert.deepStrictEqual(page.errors, []);
  });

  await t.test('a link with a wrong key is refused', async () => {
    const page = await person('?k=wrong');
    await page.waitForFunction(() => /Kein Zugang/.test(document.querySelector('#toast').textContent), {
      timeout: 10000
    });
  });
});
