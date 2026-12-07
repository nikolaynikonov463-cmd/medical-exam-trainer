const assert = require('node:assert/strict');
const { chromium, devices } = require('playwright');
const url = process.env.TEST_URL || 'http://127.0.0.1:3000/';
const key = 'mdk0301.trainer.v1';
const bank = require('../questions.json');
const pending = bank[197].text;
const read = page => page.evaluate(key => JSON.parse(localStorage.getItem(key)), key);
const button = (page, name) => page.getByRole('button', { name, exact: true });
const selectMode = (page, mode) => page.locator(`[data-mode="${mode}"]`).click();
const input = (page, value) => page.locator(`input[name=answer][value="${value}"]`);
const metrics = async page => (await page.locator('.metric strong').allTextContents()).slice(0, -1);
const errors = [], outside = [], csp = [];
const home = page => page.locator('#home').click();
const jump = (page, attempt, id) => page.locator(`[data-index="${attempt.items.findIndex(i => i.question.id === id)}"]`).click();
const finish = async page => {
  await button(page, 'Завершить тест').click();
  await button(page, 'Завершить').click();
  await page.getByRole('heading', { name: 'Результаты теста' }).waitFor();
};
const fits = async page => assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  const newPage = async options => {
    const page = await browser.newPage(options);
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => {
      if (new URL(request.url()).origin !== new URL(url).origin) outside.push(request.url());
    });
    page.on('console', message => {
      if (/content security policy/i.test(message.text())) csp.push(message.text());
    });
    return page;
  };
  try {
    const page = await newPage();
    await page.goto(url);
    await page.locator('.block-card').first().waitFor();
    assert.equal(await page.locator('.block-card').count(), 10);
    for (let n = 1; n <= 10; n++) {
      const mode = `block-${n}`;
      await selectMode(page, mode);
      const attempt = (await read(page)).attempts[mode];
      const ids = attempt.items.map(x => x.question.id);
      const expected = Array.from({length:20}, (_, i) => (n-1)*20+i+1);
      assert.deepEqual([...ids].sort((a,b) => a-b), expected);
      assert.notDeepEqual(ids, expected);
      for (const item of attempt.items) {
        assert.deepEqual([...item.order].sort(), item.question.options.map((_, i) => i));
      }
      assert(attempt.items.some(item => item.order.length === 4 && item.order[0] !== 0));
      if (n === 1 || n === 2) {
        await jump(page, attempt, expected[0]);
        await input(page, 1).check();
      }
      await home(page);
    }
    const before = await read(page);
    assert.equal(Object.keys(before.attempts).length, 10);
    await page.reload();
    await selectMode(page, 'block-1');
    assert.equal(await input(page, 1).isChecked(), true);
    assert.equal(await page.locator('#answered').textContent(), 'Пройдено 1 из 20');
    assert.deepEqual((await read(page)).attempts['block-1'].items, before.attempts['block-1'].items);
    assert.deepEqual((await read(page)).attempts['block-2'], before.attempts['block-2']);
    await finish(page);
    assert.deepEqual(await metrics(page), ['20','0','1','19','0%']);
    await button(page, 'Повторить ошибки').click();
    assert.deepEqual(Object.values((await read(page)).attempts).find(x => x.mode.startsWith('retry:')).items.map(x=>x.question.id), [1]);
    await home(page);
    await selectMode(page, 'block-2');
    assert.equal(await input(page, 1).isChecked(), true);
    await jump(page, before.attempts['block-2'], 40);
    await input(page, bank[39].correct[0]).check();
    await finish(page);
    assert.deepEqual(await metrics(page), ['20','1','1','18','5%']);
    await button(page, 'Перейти к следующему блоку').click();
    await page.getByText('Блок 3 · Вопрос 1 из 20').waitFor();
    await home(page);

    await selectMode(page, 'block-10');
    const tenth = (await read(page)).attempts['block-10'];
    await jump(page, tenth, 198);
    await page.getByRole('heading', { name: pending }).waitFor();
    assert.equal(await page.locator('input[name=answer]').count(), 0);
    assert.equal(await page.locator('#remaining').textContent(), 'Осталось 19');
    await jump(page, tenth, 181);
    await input(page, 0).check();
    await finish(page);
    assert.deepEqual(await metrics(page), ['20','19','1','0','18','5,3%']);
    assert.equal(await page.locator('.review').filter({ hasText: pending }).locator('p').count(), 0);
    await button(page, 'Вернуться в главное меню').click();
    const card = page.locator('.block-card').filter({ has: page.getByRole('heading',{ name: 'Блок 10',exact:true }) });
    assert.match(await card.textContent(), /Пройден.*Последний5,3%.*Лучший5,3%.*Попыток1/s);

    await button(page, 'Статистика').click();
    assert.equal(await page.locator('.best-list li').count(), 10);
    assert.deepEqual(await metrics(page).then(values => values.slice(0,2)), ['3 из 10', '2 из 199']);
    assert.equal(await page.locator('.result-list .review').count(), 2);
    await button(page, 'Повторить ошибки из всех блоков').click();
    const retry = (await read(page)).attempts.retry;
    assert.deepEqual(retry.items.map(x => x.question.id).sort((a,b) => a-b), [1,21]);
    await jump(page, retry, 1);
    await input(page, 0).check();
    await finish(page);
    await button(page, 'Вернуться в главное меню').click();
    await button(page, 'Работа над ошибками').click();
    assert.equal(await page.locator('.result-list .review').count(), 1);
    assert.match(await page.locator('.result-list .review').textContent(), /№ 21/);
    await button(page, 'Продолжить повторение № 1').click();
    await page.getByText('Работа над ошибками · Вопрос 1 из 1').waitFor();

    await home(page);
    await selectMode(page, 'block-10');
    const repeat = (await read(page)).attempts['block-10'];
    assert.equal(repeat.items.filter(x => x.selected.length).length, 0);
    assert.deepEqual(repeat.items.map(x => x.question.id).sort((a,b)=>a-b), tenth.items.map(x => x.question.id).sort((a,b)=>a-b));
    assert.notDeepEqual(repeat.items.map(x => x.question.id), tenth.items.map(x => x.question.id));
    await finish(page);
    await home(page);
    assert.match(await card.textContent(), /Последний0%.*Лучший5,3%.*Попыток2/s);
    await selectMode(page, 'random');
    const firstRandom = (await read(page)).attempts.random;
    assert.equal(new Set(firstRandom.items.map(x => x.question.id)).size, 20);
    assert(firstRandom.items.every(x => bank.some(q => q.id === x.question.id)));
    await finish(page);
    await selectMode(page, 'random');
    const nextRandom = (await read(page)).attempts.random;
    assert.notDeepEqual(nextRandom.items.map(x => x.question.id).sort(), firstRandom.items.map(x => x.question.id).sort());
    await home(page);
    await selectMode(page, 'full');
    const full = (await read(page)).attempts.full;
    assert.equal(new Set(full.items.map(x => x.question.id)).size, 200);
    assert.equal(await page.locator('#remaining').textContent(), 'Осталось 199');
    await finish(page);
    assert.deepEqual(await metrics(page), ['200','199','0','0','199','0%']);
    await page.locator('#history').click();
    assert.match(await page.locator('.history-list').textContent(), /Полный тест.*20 случайных вопросов.*Блок 10/s);

    const legacy = {active:{mode:'full',index:0,elapsed:1000,items:bank.map(q => ({
      question:q, order:q.options.map((_,i)=>i),selected:q.id===1?[0]:[],
    }))},history:[{mode:'full',at:Date.now()-4000,elapsed:500,
      items:[{id:198,text:'Старый вопрос',selected:['Вариант'],correct:['Ключ'],status:'wrong'},
        {id:1,text:'<img src=x onerror=alert(1)>',selected:['<script>alert(1)</script>'],correct:['Ключ'],status:'correct'}],
    }]};
    const mobile = await newPage(devices['iPhone SE']);
    await mobile.addInitScript(({key,legacy}) => {
      if (!localStorage.getItem(key)) localStorage.setItem(key,JSON.stringify(legacy));
    }, {key,legacy});
    await mobile.goto(url);
    await button(mobile, 'Продолжить полный тест').click();
    await fits(mobile);
    assert.equal(await input(mobile,0).isChecked(),true);
    await home(mobile);
    await selectMode(mobile,'block-1');
    await home(mobile);
    assert.equal((await read(mobile)).history.length,1);
    await selectMode(mobile,'full');
    assert.equal(await input(mobile,0).isChecked(),true);
    await mobile.locator('#history').click();
    await button(mobile, 'Посмотреть разбор').click();
    assert.equal(await mobile.locator('.review img, .review script').count(),0);
    assert.match(await mobile.locator('.result-list').textContent(), /<img src=x onerror=alert\(1\)>/);
    assert.equal(await mobile.locator('.review').filter({hasText:pending}).locator('p').count(),0);
    await home(mobile);
    await fits(mobile);
    await button(mobile,'Включить тёмную тему').click();
    await button(mobile,'Статистика').click();
    await fits(mobile);
    await mobile.reload();
    assert.equal(await mobile.locator('html').getAttribute('data-theme'),'dark');
    await mobile.evaluate(() => {
      const script = document.createElement('script');
      script.textContent = 'document.documentElement.dataset.injected = "yes"';
      document.head.append(script);
    });
    assert.equal(await mobile.locator('html').getAttribute('data-injected'),null);
    assert.equal(csp.length,1);
    const oldRetry = await newPage({ viewport: { width: 320, height: 700 } });
    const retrySnapshot = {
      active: { mode: 'retry', index: 0, elapsed: 900, items: [
        { question: bank[0], order: [2, 1, 0, 3], selected: [1] },
      ] },
      history: legacy.history,
    };
    await oldRetry.addInitScript(({key, retrySnapshot}) => {
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(retrySnapshot));
    }, {key, retrySnapshot});
    await oldRetry.goto(url);
    await fits(oldRetry);
    await button(oldRetry, 'Работа над ошибками').click();
    await button(oldRetry, 'Продолжить общее повторение').click();
    await fits(oldRetry);
    assert.equal(await input(oldRetry, 1).isChecked(), true);
    await finish(oldRetry);
    await fits(oldRetry);
    assert.deepEqual((await read(oldRetry)).history[1], retrySnapshot.history[0]);
    assert.deepEqual(await metrics(oldRetry), ['1','0','1','0','0%']);
    assert.deepEqual(errors,[]);
    assert.deepEqual(outside,[]);
    console.log('PASS: ten fixed blocks, shuffles, independent storage, legacy progress/history, random/full, retries, percentages, mobile, theme, CSP, no external traffic');
  } finally { await browser.close(); }
})().catch(err => { console.error(err); process.exitCode = 1; });
