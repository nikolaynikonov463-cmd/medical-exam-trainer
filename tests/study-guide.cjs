const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium, devices } = require('playwright');
const bank = require('../questions.json');

const url = process.env.TEST_URL || 'http://127.0.0.1:3000/';
const screenshotDir = process.env.SCREENSHOT_DIR;
const legacyKey = 'mdk0301.trainer.v1';
const guideKey = 'mdk0301.study-guide.v1';
const legacy = {
  active: { mode: 'full', index: 0, elapsed: 100, items: [
    { question: bank[0], order: [0, 1, 2, 3], selected: [0] },
  ] },
  history: [{ mode: 'full', at: 1760000000000, elapsed: 100, items: [] }],
};

async function run() {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  const errors = [];
  const traffic = [];
  try {
    const desktop = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
    desktop.on('pageerror', error => errors.push(error.message));
    desktop.on('request', request => traffic.push(new URL(request.url()).origin));
    await desktop.addInitScript(({key, value}) => {
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(value));
    }, {key: legacyKey, value: legacy});
    await desktop.goto(url);
    await desktop.getByRole('button', { name: 'Вопросы и ответы', exact: true }).click();
    const card = id => desktop.locator(`[data-guide-id="${id}"]`);
    const search = desktop.getByRole('searchbox');
    const block = desktop.getByLabel('Блок', { exact: true });
    const collection = desktop.getByLabel('Подборка', { exact: true });
    const reveal = desktop.getByRole('checkbox', { name: 'Показывать правильные ответы' });
    assert.equal(await desktop.locator('.guide-card').count(), 200);
    assert.deepEqual(await desktop.locator('.guide-card').evaluateAll(cards => cards.map(card => Number(card.dataset.guideId))),
      bank.map(question => question.id));
    assert.equal(await desktop.locator('.guide-answer li').count(), 0);
    for (let n = 1; n <= 10; n++) {
      await block.selectOption(String(n));
      const ids = await desktop.locator('.guide-card').evaluateAll(cards => cards.map(card => Number(card.dataset.guideId)));
      assert.deepEqual(ids, Array.from({length: 20}, (_, index) => (n - 1) * 20 + index + 1));
    }
    await block.selectOption('');
    await search.fill('№ 40');
    assert.equal(await desktop.locator('.guide-card').count(), 1);
    assert.equal(await card(40).locator('h3').textContent(), bank[39].text);
    await card(40).getByRole('button', {name:'Показать ответ'}).click();
    assert.equal(await card(40).locator('.guide-answer li').textContent(), bank[39].options[bank[39].correct[0]]);
    await card(40).getByRole('button', {name:'Скрыть ответ'}).click();
    assert.equal(await card(40).locator('.guide-answer li').count(), 0);
    await card(40).getByRole('button', {name:'Избранное'}).click();
    await card(40).getByRole('button', {name:'Изучено'}).click();
    await search.fill('профессиональная реабилитация');
    assert(await card(40).isVisible());
    await search.fill(bank[39].options[bank[39].correct[0]].slice(0, 45).toUpperCase());
    assert(await card(40).isVisible());
    await search.fill(bank[39].options[1].slice(0, 28).toUpperCase());
    assert(await card(40).isVisible());
    await block.selectOption('1');
    assert.equal(await card(40).count(), 0);
    await block.selectOption('');
    await search.fill('198');
    assert.equal(await desktop.locator('.guide-card').count(), 1);
    assert.equal(await card(198).locator('h3').textContent(), bank[197].text);
    assert.equal(await card(198).getByRole('button', {name:'Показать ответ'}).count(), 0);
    await search.fill('<img src=x onerror=alert(1)>');
    assert.equal(await desktop.locator('.guide-card, .guide-list img').count(), 0);
    await search.fill('');
    await reveal.check();
    for (const question of bank) {
      const expected = question.pending ? [] : question.correct.map(index => question.options[index]);
      assert.deepEqual(await card(question.id).locator('.guide-answer li').allTextContents(), expected);
    }
    await card(40).getByRole('button', {name:'Скрыть ответ'}).click();
    assert.equal(await card(40).locator('.guide-answer li').count(), 0);
    assert(await card(41).locator('.guide-answer').isVisible());
    await collection.selectOption('favorites');
    assert.equal(await desktop.locator('.guide-card').count(), 1);
    await collection.selectOption('studied');
    assert.equal(await desktop.locator('.guide-card').count(), 1);
    await collection.selectOption('unread');
    assert.equal(await desktop.locator('.guide-card').count(), 199);
    await desktop.reload();
    await desktop.getByRole('button', {name:'Открыть справочник'}).click();
    assert.equal(await reveal.isChecked(), true);
    assert.equal(await card(40).getByRole('button', {name:'Избранное'}).getAttribute('aria-pressed'), 'true');
    assert.equal(await card(40).getByRole('button', {name:'Изучено'}).getAttribute('aria-pressed'), 'true');
    assert.match(await desktop.locator('.guide-stats').textContent(), /1 из 200/);
    assert.deepEqual(await desktop.evaluate(key => JSON.parse(localStorage.getItem(key)), legacyKey), legacy);
    await block.selectOption('2');
    await collection.selectOption('favorites');
    if (screenshotDir) await desktop.screenshot({path: path.join(screenshotDir, 'study-guide-desktop.png'), fullPage:true});
    await card(40).getByRole('button', {name:'Избранное'}).click();
    assert.equal(await desktop.locator('.guide-card').count(), 0);
    await collection.selectOption('studied');
    await card(40).getByRole('button', {name:'Изучено'}).click();
    assert.equal(await desktop.locator('.guide-card').count(), 0);
    assert.deepEqual(await desktop.evaluate(key => JSON.parse(localStorage.getItem(key)), guideKey),
      {favorites:[], studied:[], showAnswers:true});
    await desktop.locator('#home').click();
    await desktop.getByRole('button', {name:'Продолжить полный тест'}).click();
    assert.equal(await desktop.locator('input:checked').inputValue(), '0');

    const mobile = await browser.newPage({ ...devices['iPhone SE'], colorScheme:'dark' });
    mobile.on('pageerror', error => errors.push(error.message));
    await mobile.goto(url);
    await mobile.getByRole('button', { name: 'Вопросы и ответы', exact: true }).click();
    await mobile.getByLabel('Блок', {exact:true}).selectOption('10');
    await mobile.getByRole('searchbox').fill('198');
    assert.equal(await mobile.locator('.guide-card').count(), 1);
    assert.equal(await mobile.locator('[data-guide-id="198"] .guide-answer').count(), 0);
    for (const width of [320, 375]) {
      await mobile.setViewportSize({width,height:900});
      assert(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    if (screenshotDir) await mobile.screenshot({path: path.join(screenshotDir, 'study-guide-mobile.png'), fullPage:true});
    assert.deepEqual(errors, []);
    assert.deepEqual([...new Set(traffic)], [new URL(url).origin]);
    console.log('PASS: 200 entries and original keys, all filters, answer visibility, favorites, study marks, statistics, reload, legacy data, mobile widths, and no external traffic');
  } finally {
    await browser.close();
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
