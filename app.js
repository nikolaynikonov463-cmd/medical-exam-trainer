import { mountStudyGuide } from './study-guide.js';

const main = document.querySelector('#main');
const dialog = document.querySelector('#finish-dialog');
const warning = document.querySelector('#storage-warning');
const storageKey = 'mdk0301.trainer.v1';
const themeKey = 'mdk0301.theme';
const blocks = Array.from({ length: 10 }, (_, index) => {
  const number = index + 1;
  return { number, mode: `block-${number}`, first: index * 20 + 1, last: number * 20 };
});
const blockByMode = new Map(blocks.map(block => [block.mode, block]));
const percentFormat = new Intl.NumberFormat('ru', { maximumFractionDigits: 1 });
const systemTheme = matchMedia('(prefers-color-scheme: dark)');
const icons = {
  moon: '<path d="M20 15.4A8.8 8.8 0 0 1 8.6 4a8.8 8.8 0 1 0 11.4 11.4Z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>',
};

let bank;
let pendingQuestions;
let state = { attempts: {}, history: [] };
let currentMode;
let view = 'home';
let clockStart;
let storageReady = true;

function icon(name) {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`;
}

function html(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char]);
}

function showWarning(message) {
  warning.hidden = false;
  warning.textContent = message;
  main.before(warning);
}

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if (saved && Array.isArray(saved.history)) {
      const attempts = saved.attempts ?? {};
      if (saved.active) {
        const mode = saved.active.mode === 'retry' ? 'retry' : 'full';
        attempts[mode] ??= { ...saved.active, mode };
      }
      state = { attempts, history: saved.history };
    }
  } catch {
    storageReady = false;
    showWarning('Браузер не смог прочитать сохранённый прогресс. Тест доступен в этой вкладке.');
  }
}

function persist(mode, result) {
  if (!storageReady) return;
  const previous = state;
  const attempt = previous.attempts[mode];
  load();
  if (!storageReady) {
    if (result) state.history.unshift(result);
    return;
  }
  if (attempt) state.attempts[mode] = attempt;
  else delete state.attempts[mode];
  if (result) state.history.unshift(result);
  try {
    localStorage.setItem(storageKey, JSON.stringify(state));
    warning.hidden = true;
  } catch {
    state = previous;
    if (result) state.history.unshift(result);
    storageReady = false;
    showWarning('Браузер не смог сохранить изменения. Они доступны в этой вкладке до её закрытия.');
  }
}

function setTheme() {
  let choice;
  try { choice = localStorage.getItem(themeKey); } catch { /* Системная тема доступна без хранилища. */ }
  const dark = (choice || (systemTheme.matches ? 'dark' : 'light')) === 'dark';
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  const button = document.querySelector('#theme');
  button.innerHTML = icon(dark ? 'sun' : 'moon');
  button.setAttribute('aria-label', dark ? 'Включить светлую тему' : 'Включить тёмную тему');
}

function shuffle(items) {
  const shuffled = [...items];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
}

function trackClock() {
  if (clockStart === undefined || !state.attempts[currentMode]) return;
  const now = performance.now();
  state.attempts[currentMode].elapsed += now - clockStart;
  clockStart = now;
}

function stopClock() {
  if (clockStart === undefined) return;
  trackClock();
  clockStart = undefined;
  persist(currentMode);
}

function startClock() {
  if (view === 'test' && !document.hidden && state.attempts[currentMode] && clockStart === undefined) {
    clockStart = performance.now();
  }
}

function duration(ms) {
  const seconds = Math.floor(ms / 1000);
  const hh = Math.floor(seconds / 3600);
  const mm = Math.floor(seconds / 60) % 60;
  const ss = seconds % 60;
  return hh ? `${hh} ч ${mm} мин ${ss} с` : `${mm} мин ${ss} с`;
}

function navigate(next) {
  if (view === 'test') stopClock();
  view = next;
  window.scrollTo(0, 0);
}

function progressCounts(attempt = state.attempts[currentMode]) {
  const assessable = attempt.items.filter(item => !pendingQuestions.has(item.question.id));
  const answered = assessable.filter(item => item.selected.length).length;
  return { answered, assessable: assessable.length };
}

function excludeFromResult(item) {
  const pending = pendingQuestions.get(item.id);
  return pending ? { id: pending.id, text: pending.text, selected: [], correct: [], status: 'excluded' } : item;
}

function action(name, label, style = 'secondary') {
  return `<button type="button" class="button ${style}" data-action="${name}">${label}</button>`;
}

function modeLabel(mode) {
  if (blockByMode.has(mode)) return `Блок ${blockByMode.get(mode).number}`;
  if (mode === 'random') return '20 случайных вопросов';
  if (mode === 'retry' || mode?.startsWith('retry:')) return 'Работа над ошибками';
  return 'Полный тест';
}

function blockQuestions(block) {
  return bank.filter(question => question.id >= block.first && question.id <= block.last);
}

function blockSummaries() {
  const summaries = new Map(blocks.map(block => [block.mode, { count: 0, latest: null, best: null }]));
  for (const result of state.history) {
    const summary = summaries.get(result.mode);
    if (!summary) continue;
    const stats = tally(result);
    summary.count++;
    summary.latest ??= stats;
    if (!summary.best || stats.rate > summary.best.rate) summary.best = stats;
  }
  return summaries;
}

function startButton(mode, label, style) {
  return `<button type="button" class="button ${style || 'secondary'}" data-mode="${mode}">${label}</button>`;
}

function renderHome() {
  navigate('home');
  const summaries = blockSummaries();
  const full = state.attempts.full;
  const random = state.attempts.random;
  main.innerHTML = `
    <section class="hero">
      <svg class="hero-mark" viewBox="0 0 160 160" fill="none" aria-hidden="true">
        <circle cx="80" cy="80" r="76" stroke="currentColor" stroke-width="1.2"/>
        <circle cx="80" cy="80" r="63" stroke="currentColor" stroke-width="1.2" stroke-dasharray="2 5"/>
        <path d="M29 81h25l12-27 21 51 12-24h32" stroke="currentColor" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>
      </svg>
      <p class="eyebrow">МДК 03.01 · Подготовка к зачёту</p>
      <h1>Медико-социальная<br>реабилитация и абилитация</h1>
      <div class="actions">
        ${startButton('full', full ? 'Продолжить полный тест' : 'Полный тест · 200 вопросов', 'primary')}
        ${startButton('random', random ? 'Продолжить случайный тест' : '20 случайных вопросов')}
        ${action('mistakes', 'Работа над ошибками')}
        ${action('statistics', 'Статистика')}
        ${action('guide', 'Вопросы и ответы')}
      </div>
    </section>
    <div class="section-heading"><h2>Блоки вопросов</h2></div>
    <section class="overview block-grid" aria-label="Блоки вопросов">
      ${blocks.map(block => {
        const { count, latest, best } = summaries.get(block.mode);
        const attempt = state.attempts[block.mode];
        const progress = attempt && progressCounts(attempt);
        const status = progress ? `В процессе · ${progress.answered} из ${progress.assessable}` :
          count ? 'Пройден' : 'Не начат';
        return `<article class="panel block-card">
          <h3>Блок ${block.number}</h3>
          <p>№ ${block.first}–${block.last} · ${blockQuestions(block).length} вопросов</p>
          <p class="block-status">${status}</p>
          <dl><div><dt>Последний</dt><dd>${latest?.percent ?? '—'}</dd></div>
            <div><dt>Лучший</dt><dd>${best?.percent ?? '—'}</dd></div>
            <div><dt>Попыток</dt><dd>${count}</dd></div></dl>
          ${startButton(block.mode, attempt ? 'Продолжить блок' : count ? 'Пройти блок повторно' : 'Начать блок')}
        </article>`;
      }).join('')}
    </section>`;
}

function renderGuide() {
  navigate('guide');
  const section = document.createElement('div');
  section.className = 'guide';
  main.replaceChildren(section);
  mountStudyGuide(section, bank, blocks, html);
}

function begin(questions, mode) {
  navigate('test');
  currentMode = mode;
  if (!state.attempts[mode]) {
    state.attempts[mode] = {
      mode,
      index: 0,
      elapsed: 0,
      items: shuffle(questions).map(question => ({
        question,
        order: shuffle(question.options.map((_, i) => i)),
        selected: [],
      })),
    };
    persist(mode);
  }
  renderTest(true);
}

function startMode(mode) {
  const block = blockByMode.get(mode);
  if (block) begin(blockQuestions(block), mode);
  else if (mode === 'full' || mode === 'random') {
    begin(shuffle(bank).slice(0, mode === 'full' ? 200 : 20), mode);
  }
}

function updateProgress() {
  const { answered, assessable } = progressCounts();
  main.querySelector('#answered').textContent = `Пройдено ${answered} из ${assessable}`;
  main.querySelector('#remaining').textContent = `Осталось ${assessable - answered}`;
  const progress = main.querySelector('progress');
  progress.max = Math.max(1, assessable);
  progress.value = answered;
  main.querySelectorAll('.number').forEach((button, index) => {
    const item = state.attempts[currentMode].items[index];
    const pending = pendingQuestions.has(item.question.id);
    const done = !pending && item.selected.length > 0;
    button.classList.toggle('done', done);
    button.setAttribute('aria-label', `Вопрос ${index + 1}, ${pending ? 'ожидает уточнения' : done ? 'есть ответ' : 'без ответа'}`);
  });
}

function renderTest(focus = false) {
  if (view !== 'test') navigate('test');
  const active = state.attempts[currentMode];
  const { index, items } = active;
  const { question, order, selected } = items[index];
  const pending = pendingQuestions.get(question.id);
  const multi = question.correct.length > 1;
  const expanded = main.querySelector('.navigator details')?.open ?? innerWidth > 820;
  main.innerHTML = `
    <div class="test-grid">
      <section class="panel question">
        <p class="eyebrow">${modeLabel(active.mode)} · Вопрос ${index + 1} из ${items.length}</p>
        <div class="progress-labels" aria-live="polite"><p id="answered"></p><p id="remaining"></p></div>
        <progress aria-label="Прогресс по оцениваемым вопросам"></progress>
        <h1 id="question-title" tabindex="-1">${html(pending?.text ?? question.text)}</h1>
        ${pending ? '<p>Вопрос временно исключён из оценки.</p>' : `<p id="answer-hint">Выберите ${multi ? 'все подходящие варианты' : 'один вариант'}.</p>
        <div role="group" aria-labelledby="question-title" aria-describedby="answer-hint">
          ${order.map(option => `<label class="option">
            <input type="${multi ? 'checkbox' : 'radio'}" name="answer" value="${html(option)}" ${selected.includes(option) ? 'checked' : ''}>
            <span>${html(question.options[option])}</span>
          </label>`).join('')}
        </div>`}
        <div class="actions">
          <button type="button" class="button secondary" data-step="-1" ${index === 0 ? 'disabled' : ''}>← Назад</button>
          ${index + 1 < items.length ? '<button type="button" class="button primary" data-step="1">Далее →</button>' :
            action('finish', 'Завершить тест', 'primary')}
        </div>
      </section>
      <aside class="panel navigator" aria-label="Навигация по вопросам">
        ${action('home', 'Главное меню')}
        <details ${expanded ? 'open' : ''}>
          <summary>Все вопросы</summary>
          <div class="numbers">
            ${items.map((_, i) => `<button type="button" class="number" data-index="${i}" ${i === index ? 'aria-current="true"' : ''}>${i + 1}</button>`).join('')}
          </div>
        </details>
        ${index + 1 < items.length ? action('finish', 'Завершить тест') : ''}
      </aside>
    </div>`;
  updateProgress();
  startClock();
  if (focus) main.querySelector('h1').focus({ preventScroll: true });
}

function complete() {
  stopClock();
  const active = state.attempts[currentMode];
  const result = {
    at: Date.now(),
    mode: active.mode,
    elapsed: active.elapsed,
    items: active.items.map(({ question, selected }) => {
      if (pendingQuestions.has(question.id)) return excludeFromResult(question);
      return {
        id: question.id,
        text: question.text,
        selected: selected.map(index => question.options[index]),
        correct: question.correct.map(index => question.options[index]),
        status: !selected.length ? 'skipped' :
          selected.length === question.correct.length && question.correct.every(index => selected.includes(index)) ?
            'correct' : 'wrong',
      };
    }),
  };
  delete state.attempts[currentMode];
  if (storageReady) persist(currentMode, result);
  else state.history.unshift(result);
  renderResult(result);
}

function tally(result) {
  const stats = { total: result.items.length, correct: 0, wrong: 0, skipped: 0, excluded: 0 };
  for (const item of result.items) stats[excludeFromResult(item).status]++;
  stats.assessed = stats.total - stats.excluded;
  stats.rate = stats.assessed ? stats.correct / stats.assessed : 0;
  stats.percent = stats.assessed ? percentFormat.format(100 * stats.rate) + '%' : '—';
  return stats;
}

function renderResult(result) {
  navigate('result');
  const stats = tally(result);
  const items = result.items.map(excludeFromResult);
  const wrongIds = new Set(items.filter(item => item.status === 'wrong').map(item => item.id));
  const retryQuestions = bank.filter(question => wrongIds.has(question.id));
  const block = blockByMode.get(result.mode);
  const nextBlock = block && blocks[block.number];
  const retryMode = `retry:${result.at}`;
  const labels = { correct: 'Верно', wrong: 'Неверно', skipped: 'Пропущено', excluded: 'Не оценивается' };
  const metrics = [
    ['Всего вопросов', stats.total], ...(stats.excluded ? [['Оценивалось', stats.assessed]] : []),
    ['Правильных', stats.correct, 'correct'],
    ['Неправильных', stats.wrong, 'wrong'], ['Пропущено', stats.skipped],
    ['Доля правильных', stats.percent], ['Затрачено', duration(result.elapsed)],
  ];
  main.innerHTML = `
    <section class="panel result-head">
      <p class="eyebrow">${modeLabel(result.mode)}</p>
      <h1 tabindex="-1">Результаты теста</h1>
      <div class="metrics">${metrics.map(([label, value, style]) =>
        `<div class="metric ${style || ''}"><strong>${value}</strong><span>${label}</span></div>`).join('')}</div>
      <div class="actions">
        ${block ? startButton(block.mode, state.attempts[block.mode] ? 'Продолжить блок' : 'Пройти блок повторно', 'primary') :
          startButton(result.mode === 'random' ? 'random' : 'full',
            result.mode === 'random' ? '20 случайных вопросов' : 'Пройти полный тест', 'primary')}
        ${retryQuestions.length ? action('retry', state.attempts[retryMode] ? 'Продолжить повторение ошибок' : 'Повторить ошибки') : ''}
        ${nextBlock ? startButton(nextBlock.mode, 'Перейти к следующему блоку') : ''}
        ${action('home', 'Вернуться в главное меню')}
      </div>
    </section>
    <div class="section-heading"><h2>Разбор ответов</h2></div>
    <div class="result-list">
      ${items.map((item, index) => `<article class="panel review">
        <span class="eyebrow">${index + 1}. ${labels[item.status]} · Сборник № ${html(item.id)}</span>
        <h3>${html(item.text)}</h3>
        ${item.status === 'excluded' ? '' : `<p class="${html(item.status)}"><strong>Ваш ответ</strong> · ${item.selected.length ? item.selected.map(html).join(' / ') : 'Не выбран'}</p>
        <p class="correct"><strong>По ключу</strong> · ${item.correct.map(html).join(' / ')}</p>`}
      </article>`).join('')}
    </div>`;
  main.querySelector('[data-action="retry"]')?.addEventListener('click', () => begin(retryQuestions, retryMode));
  main.querySelector('h1').focus({ preventScroll: true });
}

function renderHistory() {
  navigate('history');
  const formatDate = new Intl.DateTimeFormat('ru', { dateStyle: 'medium', timeStyle: 'short' });
  main.innerHTML = `
    <div class="history-head"><h1 tabindex="-1">История попыток</h1></div>
    <div class="history-list">
      ${state.history.length ? state.history.map((result, index) => {
        const stats = tally(result);
        return `<article class="panel history-row">
          <div><h2>${modeLabel(result.mode)}</h2>
          <p>${formatDate.format(result.at)} · ${stats.correct} из ${stats.assessed} · ${stats.percent}</p></div>
          <button type="button" class="button secondary" data-result="${index}">Посмотреть разбор</button>
        </article>`;
      }).join('') : '<p class="panel">Завершённые попытки появятся здесь.</p>'}
    </div>`;
  main.querySelector('h1').focus({ preventScroll: true });
}

function learningProgress() {
  const grades = new Map();
  for (const result of state.history) {
    for (const item of result.items) {
      if (pendingQuestions.has(item.id) || !['correct', 'wrong'].includes(item.status)) continue;
      const entry = grades.get(item.id) ?? { latest: item.status, correct: false, misses: 0 };
      if (item.status === 'correct') entry.correct = true;
      else entry.misses++;
      grades.set(item.id, entry);
    }
  }
  const questions = bank.filter(question => !pendingQuestions.has(question.id));
  const mastered = questions.filter(question => grades.get(question.id)?.correct).length;
  const mistakes = questions.filter(question => grades.get(question.id)?.latest === 'wrong')
    .map(question => ({ question, misses: grades.get(question.id).misses }))
    .sort((a, b) => b.misses - a.misses || a.question.id - b.question.id);
  return { total: questions.length, mastered, mistakes };
}

function renderStatistics(onlyMistakes = false) {
  navigate(onlyMistakes ? 'mistakes' : 'statistics');
  const { total, mastered, mistakes } = learningProgress();
  const summaries = blockSummaries();
  const completed = [...summaries.values()].filter(summary => summary.count > 0).length;
  const savedReviews = Object.keys(state.attempts).filter(mode => mode === 'retry' || mode.startsWith('retry:'));
  main.innerHTML = `
    <section class="panel result-head">
      <h1 tabindex="-1">${onlyMistakes ? 'Работа над ошибками' : 'Статистика подготовки'}</h1>
      ${onlyMistakes ? '<p>Здесь собраны вопросы, на которые вы в последний раз ответили неверно.</p>' : `
        <div class="metrics">
          <div class="metric"><strong>${completed} из 10</strong><span>Завершено блоков</span></div>
          <div class="metric"><strong>${mastered} из ${total}</strong><span>Вопросов с верным ответом хотя бы раз</span></div>
          <div class="metric"><strong>${mistakes.length}</strong><span>Вопросов для повторения</span></div>
        </div>
        <progress value="${mastered}" max="${Math.max(1, total)}" aria-label="Прогресс изучения вопросов"></progress>`}
      <div class="actions">
        ${mistakes.length && !state.attempts.retry ? action('review-all', 'Повторить ошибки из всех блоков', 'primary') : ''}
        ${action('home', 'Главное меню')}
      </div>
      ${savedReviews.length ? `<div class="actions">${savedReviews.map((mode, index) =>
        `<button type="button" class="button secondary" data-action="resume-review" data-review-mode="${html(mode)}">
          ${mode === 'retry' ? 'Продолжить общее повторение' : `Продолжить повторение № ${index + 1}`}
        </button>`).join('')}</div>` : ''}
    </section>
    ${onlyMistakes ? '' : `
      <div class="section-heading"><h2>Лучшие результаты по блокам</h2></div>
      <ul class="panel best-list">${blocks.map(block =>
        `<li><strong>Блок ${block.number}</strong><span>${summaries.get(block.mode).best?.percent ?? '—'}</span></li>`).join('')}</ul>`}
    <div class="section-heading"><h2>Вопросы для повторения</h2></div>
    <div class="result-list">${mistakes.length ? mistakes.map(({ question, misses }) =>
      `<article class="panel review">
        <p>Сборник № ${html(question.id)} · Неверных ответов: ${misses}</p>
        <h3>${html(question.text)}</h3>
      </article>`).join('') : '<p class="panel">Вопросов для повторения пока нет.</p>'}</div>`;
  main.querySelector('h1').focus({ preventScroll: true });
}

main.addEventListener('change', event => {
  if (view !== 'test' || event.target.name !== 'answer') return;
  const active = state.attempts[currentMode];
  active.items[active.index].selected = [...main.querySelectorAll('input[name="answer"]:checked')]
    .map(input => Number(input.value));
  trackClock();
  persist(currentMode);
  updateProgress();
});

main.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  const { action: command, index, step, result, mode } = button.dataset;
  if (index !== undefined || step !== undefined) {
    const numbers = main.querySelector('.numbers');
    const scroll = numbers.scrollTop;
    state.attempts[currentMode].index = index === undefined ? state.attempts[currentMode].index + Number(step) : Number(index);
    trackClock();
    persist(currentMode);
    renderTest(true);
    main.querySelector('.numbers').scrollTop = scroll;
    window.scrollTo(0, 0);
  } else if (result !== undefined) {
    renderResult(state.history[Number(result)]);
  } else if (mode) {
    startMode(mode);
  } else if (command === 'home') {
    renderHome();
  } else if (command === 'guide') {
    renderGuide();
  } else if (command === 'statistics' || command === 'mistakes') {
    renderStatistics(command === 'mistakes');
  } else if (command === 'review-all') {
    const { mistakes } = learningProgress();
    begin(mistakes.map(entry => entry.question), 'retry');
  } else if (command === 'resume-review') {
    const reviewMode = button.dataset.reviewMode;
    if (Object.hasOwn(state.attempts, reviewMode)) begin([], reviewMode);
  } else if (command === 'finish') {
    const { answered, assessable } = progressCounts();
    document.querySelector('#finish-summary').textContent =
      `Пройдено ${answered} из ${assessable}. Пропущено ${assessable - answered}. После завершения откроется разбор ответов.`;
    dialog.returnValue = '';
    dialog.showModal();
  }
});

dialog.addEventListener('close', () => {
  if (dialog.returnValue === 'finish' && state.attempts[currentMode]) complete();
});
document.querySelector('#home').addEventListener('click', () => bank && renderHome());
document.querySelector('#guide').addEventListener('click', () => bank && renderGuide());
document.querySelector('#history').addEventListener('click', () => bank && renderHistory());
document.querySelector('#theme').addEventListener('click', () => {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  try {
    localStorage.setItem(themeKey, next);
    setTheme();
  } catch {
    document.documentElement.dataset.theme = next;
    const button = document.querySelector('#theme');
    button.innerHTML = icon(next === 'dark' ? 'sun' : 'moon');
    button.setAttribute('aria-label', next === 'dark' ? 'Включить светлую тему' : 'Включить тёмную тему');
  }
});
systemTheme.addEventListener('change', setTheme);
document.addEventListener('visibilitychange', () => document.hidden ? stopClock() : startClock());
window.addEventListener('pagehide', stopClock);
window.addEventListener('pageshow', startClock);
window.addEventListener('storage', event => {
  if (!bank || !storageReady || event.key !== storageKey) return;
  const oldAttempt = state.attempts[currentMode];
  load();
  if (view === 'test' && JSON.stringify(oldAttempt) === JSON.stringify(state.attempts[currentMode])) return;
  clockStart = undefined;
  if (dialog.open) dialog.close('cancel');
  if (view === 'test' && state.attempts[currentMode]) renderTest();
  else if (view === 'history') renderHistory();
  else if (view === 'statistics' || view === 'mistakes') renderStatistics(view === 'mistakes');
  else if (view !== 'result' && view !== 'guide') renderHome();
});
setInterval(() => {
  if (clockStart === undefined) return;
  trackClock();
  persist(currentMode);
}, 5000);

setTheme();
load();
try {
  const response = await fetch('./questions.json', { cache: 'no-cache' });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const data = await response.json();
  if (!Array.isArray(data) || !data.length) throw new Error('В базе нет вопросов');
  bank = data;
  pendingQuestions = new Map(bank.filter(question => question.pending).map(question => [question.id, question]));
  renderHome();
} catch (error) {
  console.error(error);
  main.innerHTML = '<section class="panel"><h1>Не удалось загрузить вопросы</h1><p>Обновите страницу. При локальном запуске откройте приложение через HTTP-сервер.</p></section>';
} finally {
  main.setAttribute('aria-busy', 'false');
}
