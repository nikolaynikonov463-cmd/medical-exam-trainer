const main = document.querySelector('#main');
const dialog = document.querySelector('#finish-dialog');
const warning = document.querySelector('#storage-warning');
const storageKey = 'mdk0301.trainer.v1';
const themeKey = 'mdk0301.theme';
const systemTheme = matchMedia('(prefers-color-scheme: dark)');
const icons = {
  moon: '<path d="M20 15.4A8.8 8.8 0 0 1 8.6 4a8.8 8.8 0 1 0 11.4 11.4Z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>',
  list: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6m-6 4h6m-6 4h4"/>',
  bookmark: '<path d="M6 4h12v16l-6-4-6 4Z"/>',
  review: '<path d="M5 19V5m0 14h15M9 15l4-5 3 2 4-6"/>',
};

let bank;
let pendingQuestions;
let state = { active: null, history: [] };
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
    if (saved && Array.isArray(saved.history)) state = saved;
  } catch {
    storageReady = false;
    showWarning('Браузер не смог прочитать сохранённый прогресс. Тест доступен в этой вкладке.');
  }
}

function persist() {
  if (!storageReady) return;
  try {
    localStorage.setItem(storageKey, JSON.stringify(state));
    warning.hidden = true;
  } catch {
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
  if (clockStart === undefined || !state.active) return;
  const now = performance.now();
  state.active.elapsed += now - clockStart;
  clockStart = now;
}

function stopClock() {
  if (clockStart === undefined) return;
  trackClock();
  clockStart = undefined;
  persist();
}

function startClock() {
  if (view === 'test' && !document.hidden && state.active && clockStart === undefined) {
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
  if (view === 'test' && next !== 'test') stopClock();
  view = next;
  window.scrollTo(0, 0);
}

function progressCounts() {
  const assessable = state.active.items.filter(item => !pendingQuestions.has(item.question.id));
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

function renderHome() {
  navigate('home');
  const active = state.active;
  const progress = active && progressCounts();
  main.innerHTML = `
    <section class="hero">
      <svg class="hero-mark" viewBox="0 0 160 160" fill="none" aria-hidden="true">
        <circle cx="80" cy="80" r="76" stroke="currentColor" stroke-width="1.2"/>
        <circle cx="80" cy="80" r="63" stroke="currentColor" stroke-width="1.2" stroke-dasharray="2 5"/>
        <path d="M29 81h25l12-27 21 51 12-24h32" stroke="currentColor" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>
      </svg>
      <p class="eyebrow">МДК 03.01 · Подготовка к зачёту</p>
      <h1>Медико-социальная<br>реабилитация и абилитация</h1>
      <p>${active ? `Ответы сохранены. Пройдено ${progress.answered} из ${progress.assessable} оцениваемых вопросов.` :
        'Пройдите пробный зачёт и разберите ответы по ключам исходного сборника.'}</p>
      <div class="actions">
        ${active ? action('resume', 'Продолжить тест →', 'primary') : action('full', 'Начать тест →', 'primary')}
      </div>
    </section>
    <div class="section-heading"><h2>Как проходит тест</h2></div>
    <section class="overview" aria-label="Формат подготовки">
      <article class="panel"><span class="tile-icon">${icon('list')}</span>
        <h3>${Math.min(200, bank.length)} вопросов за попытку</h3><p>Порядок вопросов и вариантов меняется при каждом запуске.</p>
      </article>
      <article class="panel"><span class="tile-icon">${icon('bookmark')}</span>
        <h3>Перерыв в любой момент</h3><p>Возвращайтесь к сохранённым ответам и меняйте их до завершения.</p>
      </article>
      <article class="panel"><span class="tile-icon">${icon('review')}</span>
        <h3>Разбор после теста</h3><p>Сверьте ответы с ключами и повторите вопросы, в которых ошиблись.</p>
      </article>
    </section>`;
}

function begin(questions, mode) {
  if (state.active) {
    renderTest(true);
    return;
  }
  state.active = {
    mode,
    index: 0,
    elapsed: 0,
    items: shuffle(questions).map(question => ({
      question,
      order: shuffle(question.options.map((_, i) => i)),
      selected: [],
    })),
  };
  persist();
  renderTest(true);
}

function updateProgress() {
  const { answered, assessable } = progressCounts();
  main.querySelector('#answered').textContent = `Пройдено ${answered} из ${assessable}`;
  main.querySelector('#remaining').textContent = `Осталось ${assessable - answered}`;
  const progress = main.querySelector('progress');
  progress.max = Math.max(1, assessable);
  progress.value = answered;
  main.querySelectorAll('.number').forEach((button, index) => {
    const item = state.active.items[index];
    const pending = pendingQuestions.has(item.question.id);
    const done = !pending && item.selected.length > 0;
    button.classList.toggle('done', done);
    button.setAttribute('aria-label', `Вопрос ${index + 1}, ${pending ? 'ожидает уточнения' : done ? 'есть ответ' : 'без ответа'}`);
  });
}

function renderTest(focus = false) {
  if (view !== 'test') navigate('test');
  const active = state.active;
  const { index, items } = active;
  const { question, order, selected } = items[index];
  const pending = pendingQuestions.get(question.id);
  const multi = question.correct.length > 1;
  const expanded = main.querySelector('.navigator details')?.open ?? innerWidth > 820;
  main.innerHTML = `
    <div class="test-grid">
      <section class="panel question">
        <p class="eyebrow">Вопрос ${index + 1} из ${items.length}</p>
        <div class="progress-labels" aria-live="polite"><p id="answered"></p><p id="remaining"></p></div>
        <progress aria-label="Прогресс по оцениваемым вопросам"></progress>
        <h1 id="question-title" tabindex="-1">${html(pending?.text ?? question.text)}</h1>
        ${pending ? '<p>Вопрос временно исключён из оценки.</p>' : `<p id="answer-hint">Выберите ${multi ? 'все подходящие варианты' : 'один вариант'}.</p>
        <div role="group" aria-labelledby="question-title" aria-describedby="answer-hint">
          ${order.map(option => `<label class="option">
            <input type="${multi ? 'checkbox' : 'radio'}" name="answer" value="${option}" ${selected.includes(option) ? 'checked' : ''}>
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
  const active = state.active;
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
  state.history.unshift(result);
  state.active = null;
  persist();
  renderResult(result);
}

function tally(result) {
  const stats = { total: result.items.length, correct: 0, wrong: 0, skipped: 0, excluded: 0 };
  for (const item of result.items) stats[excludeFromResult(item).status]++;
  stats.assessed = stats.total - stats.excluded;
  stats.percent = stats.assessed ? new Intl.NumberFormat('ru', { maximumFractionDigits: 1 })
    .format(100 * stats.correct / stats.assessed) + '%' : '—';
  return stats;
}

function renderResult(result) {
  navigate('result');
  const stats = tally(result);
  const items = result.items.map(excludeFromResult);
  const wrongIds = new Set(items.filter(item => item.status === 'wrong').map(item => item.id));
  const retryQuestions = bank.filter(question => wrongIds.has(question.id));
  const labels = { correct: 'Верно', wrong: 'Неверно', skipped: 'Пропущено', excluded: 'Не оценивается' };
  const metrics = [
    ['Всего вопросов', stats.total], ...(stats.excluded ? [['Оценивалось', stats.assessed]] : []),
    ['Правильных', stats.correct, 'correct'],
    ['Неправильных', stats.wrong, 'wrong'], ['Пропущено', stats.skipped],
    ['Доля правильных', stats.percent], ['Затрачено', duration(result.elapsed)],
  ];
  main.innerHTML = `
    <section class="panel result-head">
      <h1 tabindex="-1">Результаты теста</h1>
      <div class="metrics">${metrics.map(([label, value, style]) =>
        `<div class="metric ${style || ''}"><strong>${value}</strong><span>${label}</span></div>`).join('')}</div>
      <div class="actions">
        ${action('full', 'Пройти полный тест', 'primary')}
        ${retryQuestions.length ? action('retry', 'Повторить ошибки') : ''}
      </div>
    </section>
    <div class="section-heading"><h2>Разбор ответов</h2></div>
    <div class="result-list">
      ${items.map((item, index) => `<article class="panel review">
        <span class="eyebrow">${index + 1}. ${labels[item.status]} · Сборник № ${item.id}</span>
        <h3>${html(item.text)}</h3>
        ${item.status === 'excluded' ? '' : `<p class="${item.status}"><strong>Ваш ответ</strong> · ${item.selected.length ? item.selected.map(html).join(' / ') : 'Не выбран'}</p>
        <p class="correct"><strong>По ключу</strong> · ${item.correct.map(html).join(' / ')}</p>`}
      </article>`).join('')}
    </div>`;
  main.querySelector('[data-action="retry"]')?.addEventListener('click', () => begin(retryQuestions, 'retry'));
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
          <div><h2>${result.mode === 'retry' ? 'Работа над ошибками' : 'Полный тест'}</h2>
          <p>${formatDate.format(result.at)} · ${stats.correct} из ${stats.assessed} · ${stats.percent}</p></div>
          <button type="button" class="button secondary" data-result="${index}">Посмотреть разбор</button>
        </article>`;
      }).join('') : '<p class="panel">Завершённые попытки появятся здесь.</p>'}
    </div>`;
  main.querySelector('h1').focus({ preventScroll: true });
}

main.addEventListener('change', event => {
  if (view !== 'test' || event.target.name !== 'answer') return;
  const active = state.active;
  active.items[active.index].selected = [...main.querySelectorAll('input[name="answer"]:checked')]
    .map(input => Number(input.value));
  trackClock();
  persist();
  updateProgress();
});

main.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  const { action: command, index, step, result } = button.dataset;
  if (index !== undefined || step !== undefined) {
    const numbers = main.querySelector('.numbers');
    const scroll = numbers.scrollTop;
    state.active.index = index === undefined ? state.active.index + Number(step) : Number(index);
    trackClock();
    persist();
    renderTest(true);
    main.querySelector('.numbers').scrollTop = scroll;
    window.scrollTo(0, 0);
  } else if (result !== undefined) {
    renderResult(state.history[Number(result)]);
  } else if (command === 'full') {
    begin(shuffle(bank).slice(0, 200), 'full');
  } else if (command === 'resume') {
    renderTest(true);
  } else if (command === 'finish') {
    const { answered, assessable } = progressCounts();
    document.querySelector('#finish-summary').textContent =
      `Пройдено ${answered} из ${assessable}. Пропущено ${assessable - answered}. После завершения откроется разбор ответов.`;
    dialog.returnValue = '';
    dialog.showModal();
  }
});

dialog.addEventListener('close', () => {
  if (dialog.returnValue === 'finish' && state.active) complete();
});
document.querySelector('#home').addEventListener('click', () => bank && renderHome());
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
  if (!bank || event.key !== storageKey) return;
  clockStart = undefined;
  load();
  if (dialog.open) dialog.close('cancel');
  if (view === 'test' && state.active) renderTest();
  else if (view === 'history') renderHistory();
  else if (view !== 'result') renderHome();
});
setInterval(() => {
  if (clockStart === undefined) return;
  trackClock();
  persist();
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
