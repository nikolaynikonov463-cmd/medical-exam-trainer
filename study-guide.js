const storageKey = 'mdk0301.study-guide.v1';
let progress = { favorites: [], studied: [], showAnswers: false };
let unsavedChanges = false;

function loadProgress() {
  const saved = JSON.parse(localStorage.getItem(storageKey));
  const ids = values => Array.isArray(values) ? [...new Set(values.filter(Number.isInteger))] : [];
  return {
    favorites: ids(saved?.favorites),
    studied: ids(saved?.studied),
    showAnswers: saved?.showAnswers === true,
  };
}

function normalize(text) {
  return text.toLocaleLowerCase('ru').replaceAll('ё', 'е').replace(/\s+/g, ' ').trim();
}

export function mountStudyGuide(root, bank, blocks, html) {
  let readFailed = false;
  try {
    if (!unsavedChanges) progress = loadProgress();
  } catch {
    readFailed = true;
  }
  const questions = [...bank].sort((a, b) => a.id - b.id).map(question => {
    const block = blocks.find(block => question.id >= block.first && question.id <= block.last);
    const answers = question.pending ? [] : question.correct.map(index => question.options[index]);
    return {
      ...question, block, answers,
      searchable: normalize([question.text, ...(question.pending ? [] : question.options)].join(' ')),
    };
  });
  const availableIds = new Set(questions.map(question => question.id));
  const overrides = new Set();
  root.innerHTML = `
    <section class="panel guide-head">
      <h1 tabindex="-1">Вопросы и ответы</h1>
      <p>Найдите вопрос из сборника, проверьте себя и отметьте изученное.</p>
      <div class="guide-stats" aria-live="polite"></div>
      <progress aria-label="Прогресс изучения справочника" max="${questions.length}"></progress>
      <p class="guide-warning" role="status" hidden></p>
    </section>
    <section class="panel guide-tools" aria-label="Поиск и фильтры">
      <label class="guide-field">Поиск
        <input type="search" data-guide-query placeholder="Номер, вопрос или ответ" autocomplete="off">
      </label>
      <label class="guide-field"><span id="guide-block-label">Блок</span>
        <select data-guide-block aria-labelledby="guide-block-label">
          <option value="">Все блоки</option>
          ${blocks.map(block => `<option value="${block.number}">Блок ${block.number}</option>`).join('')}
        </select>
      </label>
      <label class="guide-field"><span id="guide-collection-label">Подборка</span>
        <select data-guide-filter aria-labelledby="guide-collection-label">
          <option value="">Все вопросы</option>
          <option value="favorites">Избранное</option>
          <option value="studied">Изученные</option>
          <option value="unread">Не изученные</option>
        </select>
      </label>
      <label class="guide-check"><input type="checkbox" data-guide-reveal> Показывать правильные ответы</label>
    </section>
    <div class="section-heading"><h2>Вопросы сборника</h2><p data-guide-count role="status"></p></div>
    <div class="result-list guide-list"></div>`;

  const query = root.querySelector('[data-guide-query]');
  const blockFilter = root.querySelector('[data-guide-block]');
  const collection = root.querySelector('[data-guide-filter]');
  const reveal = root.querySelector('[data-guide-reveal]');
  const list = root.querySelector('.guide-list');
  const count = root.querySelector('[data-guide-count]');
  const stats = root.querySelector('.guide-stats');
  const bar = root.querySelector('progress');
  const storageWarning = root.querySelector('.guide-warning');
  if (readFailed || unsavedChanges) {
    storageWarning.hidden = false;
    storageWarning.textContent = unsavedChanges ? 'Отметки доступны до закрытия страницы.' :
      'Не удалось прочитать сохранения справочника.';
  }

  function draw() {
    const { favorites, studied, showAnswers } = progress;
    const studiedCount = studied.filter(id => availableIds.has(id)).length;
    const favoriteCount = favorites.filter(id => availableIds.has(id)).length;
    stats.innerHTML = `
      <div class="metric"><strong>${questions.length}</strong><span>Вопросов</span></div>
      <div class="metric"><strong>${studiedCount} из ${questions.length}</strong><span>Изучено</span></div>
      <div class="metric"><strong>${favoriteCount}</strong><span>В избранном</span></div>`;
    bar.value = studiedCount;
    bar.setAttribute('aria-valuetext', `Изучено ${studiedCount} из ${questions.length}`);
    reveal.checked = showAnswers;
    const term = normalize(query.value);
    const number = /^(?:№\s*)?(\d+)$/.exec(term);
    const filtered = questions.filter(question =>
      (!blockFilter.value || question.block?.number === Number(blockFilter.value)) &&
      (!collection.value || (collection.value === 'unread' ? !studied.includes(question.id) : progress[collection.value].includes(question.id))) &&
      (number ? question.id === Number(number[1]) : question.searchable.includes(term)));
    count.textContent = `Найдено: ${filtered.length}`;
    list.innerHTML = filtered.map(question => {
      const { id, block, text, answers, pending } = question;
      const visible = showAnswers !== overrides.has(id);
      const favorite = favorites.includes(id);
      const read = studied.includes(id);
      return `<article class="panel guide-card" data-guide-id="${id}">
        <p class="eyebrow">№ ${id}${block ? ` · Блок ${block.number}` : ''}</p>
        <h3>${html(text)}</h3>
        ${pending ? '<p>Правильный ответ появится после уточнения.</p>' : ''}
        <div class="actions">
          ${answers.length ? `<button type="button" class="button secondary" data-guide-action="answer" aria-expanded="${visible}" aria-controls="guide-answer-${id}">${visible ? 'Скрыть ответ' : 'Показать ответ'}</button>` : ''}
          <button type="button" class="button secondary guide-toggle" data-guide-action="favorites" aria-pressed="${favorite}"><span aria-hidden="true">${favorite ? '★' : '☆'}</span> Избранное</button>
          <button type="button" class="button secondary guide-toggle" data-guide-action="studied" aria-pressed="${read}"><span aria-hidden="true">${read ? '✓' : '○'}</span> Изучено</button>
        </div>
        ${answers.length ? `<div class="guide-answer correct" id="guide-answer-${id}" ${visible ? '' : 'hidden'}>
          <strong>${answers.length === 1 ? 'Правильный ответ' : 'Правильные ответы'}</strong>
          <ul>${visible ? answers.map(answer => `<li>${html(answer)}</li>`).join('') : ''}</ul>
        </div>` : ''}
      </article>`;
    }).join('') || '<p class="panel">Вопросы не найдены. Измените запрос или фильтры.</p>';
  }

  function save(update) {
    try {
      if (!unsavedChanges) progress = loadProgress();
    } catch {
      // Сохраняем текущие отметки в памяти, если хранилище недоступно.
    }
    update(progress);
    try {
      localStorage.setItem(storageKey, JSON.stringify(progress));
      unsavedChanges = false;
      storageWarning.hidden = true;
    } catch {
      unsavedChanges = true;
      storageWarning.hidden = false;
      storageWarning.textContent = 'Браузер не смог сохранить отметки. Они доступны до закрытия страницы.';
    }
    draw();
  }

  query.addEventListener('input', draw);
  blockFilter.addEventListener('change', draw);
  collection.addEventListener('change', draw);
  reveal.addEventListener('change', () => {
    const checked = reveal.checked;
    overrides.clear();
    save(saved => { saved.showAnswers = checked; });
  });
  list.addEventListener('click', event => {
    const button = event.target.closest('[data-guide-action]');
    if (!button) return;
    const card = button.closest('[data-guide-id]');
    const id = Number(card.dataset.guideId);
    const action = button.dataset.guideAction;
    if (action === 'answer') {
      if (!overrides.delete(id)) overrides.add(id);
      draw();
    } else {
      save(saved => {
        saved[action] = saved[action].includes(id) ? saved[action].filter(value => value !== id) : [...saved[action], id];
      });
    }
    (list.querySelector(`[data-guide-id="${id}"] [data-guide-action="${action}"]`) ?? collection).focus({ preventScroll: true });
  });
  draw();
  root.querySelector('h1').focus({ preventScroll: true });
}
