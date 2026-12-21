'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { setup, skip, sleep } = require('./browser-harness');

test('browser: start', { skip }, async t => {
  const { srv, browser, person } = await setup(t);

  await t.test('a wrong code is sent by itself, turns red and is cleared; the icon grid can be dismissed', async () => {
    const page = await person('Eve');
    await page.waitForSelector('#join', { visible: true });
    await page.click('#join');
    assert.ok(await page.$eval('main', e => e.classList.contains('coding')));
    await sleep(500);
    for (const i of [0, 1, 2, 3, 4]) await page.click(`#grid [data-i="${i}"]`);
    await page.waitForSelector('#join.bad', { timeout: 10000 });
    await page.waitForFunction(() => !document.querySelector('#join.bad, #join i.on'));
    await page.$eval('#join', e => e.click());
    assert.ok(await page.$eval('main', e => !e.classList.contains('coding')));
    await page.click('#join');
    await page.mouse.click(20, 300);
    assert.ok(await page.$eval('main', e => !e.classList.contains('coding')));
  });

  await t.test('the visiting card needs a letter, and a click next to it confirms', async () => {
    const page = await (await browser.createBrowserContext()).newPage();
    await page.bringToFront();
    await page.goto(srv.url);
    await page.waitForSelector('#prof', { visible: true });
    await page.keyboard.press('Enter');
    await page.mouse.click(5, 300);
    await sleep(300);
    assert.strictEqual(await page.$eval('#prof', e => e.dataset.state), 'center');
    await page.type('#pn', 'B');
    await page.mouse.click(5, 300);
    await page.waitForSelector('#prof[data-state="pill"]');
    assert.strictEqual(await page.$eval('#pn', e => e.value), 'B');
  });

  await t.test('the lock opens by itself once the password is typed, and locks again on click', async () => {
    const page = await person('Ada');
    await page.waitForSelector('#lock', { visible: true });
    await page.click('#lock');
    await sleep(400);
    await page.keyboard.type('secret');
    assert.strictEqual(await page.$eval('#stars', e => e.textContent), '******');
    await page.waitForSelector('#lock[aria-pressed="true"]');
    assert.ok(await page.$eval('#lockbox', e => !e.classList.contains('typing')));
    await page.click('#lock');
    await page.waitForSelector('#lock[aria-pressed="false"]');
  });
});
