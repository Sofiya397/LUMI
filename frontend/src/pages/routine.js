// Моя рутина / My Routine (#247 — макет, #248 — адаптивність).
// 1. Чек-лист на сьогодні: ранок і вечір, відмітки, відсоток виконання, скидається о 00:00 (FR-20, #99).
//    Відмітки рахуються в серію днів (вогник) на головній і в профілі.
// 2. Рутина з улюблених засобів від LUMI AI (FR-31, #183): SPF лише вранці, кислоти й ретиноїди — ввечері.
//    Після зміни улюблених бекенд перебудовує її сам (#254), сторінка про це каже (#253).
import { getSession } from '../api/auth.js';
import { getTodayRoutine, checkStep, getRoutine, generateRoutine } from '../api/pages.js';
import { appShell, bindAppShell, guestGate } from '../components/app-nav.js';
import { icon, esc, pageHead, emptyState, skeletonRows, toast, errorText, apiMissing } from '../components/ui.js';
import '../styles/progress.css';

const PERIODS = [
  ['morning', 'sun', 'Ранок'],
  ['evening', 'moon', 'Вечір'],
];

export function renderRoutine(root) {
  const user = getSession();
  if (!user?.id) {
    root.innerHTML = appShell('profile', guestGate('Моя рутина', 'Рутина складається за результатами тесту. Зареєструйся й пройди тест.'));
    return;
  }
  root.innerHTML = appShell(
    'profile',
    `<main class="app-page page-x">
      ${pageHead({ title: 'Моя рутина', sub: 'Відмічай кроки догляду щодня — так росте твоя серія 🔥', back: '#profile', backText: 'Профіль' })}
      <section class="glass card today-card" aria-labelledby="today-title">
        <div class="card-head">
          <span class="card-ic">${icon('check')}</span>
          <h2 id="today-title">Сьогодні</h2>
          <span class="badge" id="today-pct">0%</span>
        </div>
        <div class="bar" aria-hidden="true"><i id="today-bar" style="width:0%"></i></div>
        <div class="cards two" id="today">${skeletonRows(4)}</div>
        <p class="hint" id="today-hint">Відмітки скидаються о 00:00. Кроки підібрані за твоїм тестом шкіри.</p>
      </section>

      <section class="glass card" aria-labelledby="ai-title">
        <div class="card-head">
          <span class="card-ic">${icon('spark')}</span>
          <h2 id="ai-title">Рутина з моїх улюблених засобів</h2>
        </div>
        <p class="muted small">LUMI AI розставляє твої улюблені засоби по кроках: SPF — лише вранці, кислоти й ретиноїди — лише ввечері. Коли ти додаєш або видаляєш улюблений засіб, рутина перебудовується автоматично.</p>
        <div id="ai-routine">${skeletonRows(3)}</div>
      </section>
    </main>`,
  );
  bindAppShell(root);
  loadToday(root, user);
  loadAiRoutine(root, user);
}

// ---------- чек-лист на сьогодні ----------
function paintToday(root, data) {
  const pct = data.total ? Math.round((data.done_count * 100) / data.total) : 0;
  root.querySelector('#today-pct').textContent = `${data.done_count} з ${data.total} · ${pct}%`;
  root.querySelector('#today-bar').style.width = `${pct}%`;
  root.querySelector('#today-hint').textContent = data.from_favourites
    ? 'Відмітки скидаються о 00:00. Кроки — за твоїм тестом шкіри, засоби — з твоєї рутини LUMI AI з улюблених.'
    : 'Відмітки скидаються о 00:00. Кроки підібрані за твоїм тестом шкіри. Додай улюблені засоби — і LUMI AI підставить їх у кроки.';
  root.querySelector('#today').innerHTML = PERIODS.map(([period, ic, title]) => {
    const steps = data.steps.filter((s) => s.time === period);
    return `
      <div class="routine-col">
        <h3>${icon(ic, 18)} ${title}</h3>
        <ul class="checklist">
          ${steps
            .map(
              (s) => `
            <li>
              <label class="check-step${s.done ? ' done' : ''}">
                <input type="checkbox" data-step="${esc(s.step_id)}" ${s.done ? 'checked' : ''} />
                <span class="tick">${icon('check', 16)}</span>
                <span class="grow"><b>${esc(s.step)}</b><span class="muted small">${esc(s.what)}</span></span>
              </label>
            </li>`,
            )
            .join('')}
        </ul>
      </div>`;
  }).join('');
}

async function loadToday(root, user) {
  const box = root.querySelector('#today');
  try {
    paintToday(root, await getTodayRoutine(user.id));
  } catch (err) {
    box.innerHTML = apiMissing(err)
      ? emptyState({ ic: 'list', title: 'Чек-лист ще не підключено', text: 'Потрібен бекенд рутини на сьогодні (#99, PR #305).' })
      : emptyState({ ic: 'warn', title: 'Не вдалося завантажити рутину', text: errorText(err) });
    return;
  }
  box.addEventListener('change', async (e) => {
    const input = e.target.closest('input[data-step]');
    if (!input) return;
    input.disabled = true;
    try {
      const data = await checkStep(user.id, input.dataset.step, input.checked);
      paintToday(root, data);
      if (data.done_count === data.total) toast('Усю рутину на сьогодні виконано 🎉');
    } catch (err) {
      input.checked = !input.checked;
      input.disabled = false;
      toast(errorText(err), 'bad');
    }
  });
}

// ---------- рутина з улюблених (LUMI AI) ----------
function aiSteps(data) {
  return `
    <div class="cards two">
      ${PERIODS.map(
        ([period, ic, title]) => `
        <div class="routine-col">
          <h3>${icon(ic, 18)} ${title}</h3>
          ${
            data[period]?.length
              ? `<ol class="ai-steps">${data[period]
                  .map(
                    (s) => `
                <li>
                  <span class="step-num">${s.order}</span>
                  <span class="grow">
                    <b>${esc(s.step)}</b>
                    <a class="small" href="#scan?id=${s.product_id}">${esc(s.brand || '')} — ${esc(s.name)}</a>
                    ${s.tip ? `<span class="muted small">${esc(s.tip)}</span>` : ''}
                  </span>
                </li>`,
                  )
                  .join('')}</ol>`
              : '<p class="muted small">Немає кроків для цієї пори доби.</p>'
          }
        </div>`,
      ).join('')}
    </div>`;
}

async function loadAiRoutine(root, user) {
  const box = root.querySelector('#ai-routine');
  const actions = (label) => `
    <div class="form-actions">
      <button class="btn btn-primary btn-sm" type="button" id="gen">${icon('spark', 16)} ${label}</button>
      <a class="btn btn-ghost btn-sm" href="#favourites">${icon('heart', 16)} Улюблені засоби</a>
    </div>`;

  const bindGenerate = () =>
    box.querySelector('#gen')?.addEventListener('click', async (e) => {
      e.target.disabled = true;
      box.insertAdjacentHTML('beforeend', '<p class="muted small" id="gen-wait">LUMI AI складає рутину…</p>');
      try {
        const data = await generateRoutine(user.id);
        box.innerHTML = aiSteps(data) + actions('Перескласти');
        bindGenerate();
        toast('Рутину складено');
      } catch (err) {
        box.querySelector('#gen-wait')?.remove();
        e.target.disabled = false;
        showError(err);
      }
    });

  const showError = (err) => {
    if (apiMissing(err)) {
      box.innerHTML = emptyState({ ic: 'spark', title: 'LUMI AI ще не підключений', text: 'Рутина з улюблених з’явиться після злиття бекенду LUMI AI (#183).' });
      return;
    }
    const map = {
      400: ['heart', 'Додай засоби в улюблені', '<a class="btn btn-primary btn-sm" href="#scan">До пошуку засобів</a>'],
      403: ['shield', 'Потрібна згода на LUMI AI', '<a class="btn btn-ghost btn-sm" href="#settings">До налаштувань</a>'],
      404: ['drop', 'Спершу пройди тест', '<a class="btn btn-ghost btn-sm" href="#quiz">Пройти тест</a>'],
    };
    const [ic, title, act] = map[err.status] || ['warn', 'LUMI AI зараз недоступний', ''];
    box.innerHTML = emptyState({ ic, title, text: errorText(err), actions: act }) + (map[err.status] ? '' : actions('Спробувати ще'));
    bindGenerate();
  };

  try {
    const data = await getRoutine(user.id);
    if (data.morning.length || data.evening.length) box.innerHTML = aiSteps(data) + actions('Перескласти');
    else
      box.innerHTML =
        emptyState({ ic: 'spark', title: 'Рутину ще не складено', text: 'Додай кілька засобів в улюблені — і LUMI AI розставить їх по кроках.' }) +
        actions('Скласти рутину');
    bindGenerate();
  } catch (err) {
    if (apiMissing(err)) showError(err);
    else box.innerHTML = emptyState({ ic: 'warn', title: 'Не вдалося завантажити', text: errorText(err) });
  }
}
