// Головна сторінка (#83, адаптивність — #89). Меню — components/app-nav.js.
// Гість (#120) теж бачить головну, а замість профілю — заклик зареєструватися.
// Серія днів догляду (#94) — той самий GET /users/{id}/streak, що й у профілі (#126).
// 1. Звертання на ім'я, введене при реєстрації (бекенд #100, поки — з сесії).
// 2. Поточна дата.
// 3. Профіль шкіри з результатів тесту.
// Вимоги головної (FR-19…FR-21) і задачі: #98 чек-лист «Моя рутина сьогодні» у дві колонки (ранок/вечір)
// з відмітками; після відмітки оновлюються відсоток виконання (#96), серія днів (#94) і нагадування (#90).
// #92 порада дня від LUMI AI окремим блоком. Тип шкіри береться з бекенду, якщо тест пройдено на іншому пристрої.
// 4. Нагадування про рутину (#91): GET /main/reminder?tz= — ранок/вечір/мотивація/немає рутини.
// 5. Живі віджети: виконання рутини за сьогодні (#97, GET /main/completeness), останні переглянуті засоби,
//    прогрес за 7 днів, улюблені. Гість бачить ті самі віджети з закликом зареєструватися.
// 6. Порада дня від LUMI AI (#179, GET /main/advice) замість локальної, якщо бекенд відповів.
// 7. Віджет чату з LUMI AI (FR-37, #187): останнє повідомлення або підказки, перехід у #chat.
import { getSession } from '../api/auth.js';
import { getUserName, getStreak, getSkinType } from '../api/user.js';
import {
  getCompleteness,
  getReminder,
  getTodayRoutine,
  getRecentProducts,
  getRoutineProgress,
  getFavourites,
  getAdvice,
  getChatHistory,
  checkStep,
} from '../api/pages.js';
import { apiMissing } from '../components/ui.js';
import '../styles/progress.css';
import { loadLastAnswers, buildProfile } from '../data/skin-profile.js';
import { appShell, bindAppShell } from '../components/app-nav.js';

const ICONS = {
  drop: '<path d="M12 3s6 7 6 11a6 6 0 0 1-12 0c0-4 6-11 6-11z"/>',
  flask: '<path d="M9 3h6M10 3v6l-5.5 9.2A2 2 0 0 0 6.2 21h11.6a2 2 0 0 0 1.7-2.8L14 9V3M7.5 15h9"/>',
  spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>',
  chart: '<path d="M3 21h18M6 17v-5M11 17V7M16 17v-8M21 17V4"/>',
  heart: '<path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7a4.3 4.3 0 0 1 7.5 2.8C19.5 15.4 12 20 12 20z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  logout: '<path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10"/>',
  arrow: '<path d="m9 6 6 6-6 6"/>',
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0"/>',
  check: '<path d="m5 12 5 5 9-10"/>',
  fire: '<path d="M12 21c4 0 7-2.8 7-6.8 0-3.2-2-5.7-3.6-7.2.1 1.9-.9 3.4-2.3 3.4C13 7.6 11.5 5 9 3c.3 3-3 5.4-3 10.2C6 18.2 8.6 21 12 21z"/>',
};
const icon = (name, size = 20) =>
  `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;

const esc = (text) =>
  String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// Віджети головної. Для гостя — заглушки з описом; для користувачки — живі дані (крім чату).
const SOON_WIDGETS = [
  {
    id: 'routine',
    icon: 'drop',
    title: 'Моя рутина сьогодні',
    text: 'Відмічай ранкові та вечірні кроки догляду — серія днів росте з кожним днем.',
    rows: ['Ранок', 'Вечір'],
  },
  {
    id: 'scan',
    icon: 'flask',
    title: 'Аналіз складу',
    text: 'Знайди засіб за назвою, штрих-кодом або фото — LUMI покаже склад і позначки.',
    rows: ['Остання перевірка'],
  },
  {
    id: 'ai',
    icon: 'spark',
    title: 'Чат з LUMI AI',
    text: 'Запитай про засіб, компонент або свою рутину.',
    rows: ['Нове повідомлення'],
  },
  {
    id: 'progress',
    icon: 'chart',
    title: 'Прогрес догляду',
    text: 'Статистика виконаної рутини за тиждень і місяць, календар догляду й досягнення.',
    chart: true,
  },
  {
    id: 'favorites',
    icon: 'heart',
    title: 'Улюблені засоби',
    text: 'Зберігай засоби, які тобі підходять, — з них LUMI складе рутину.',
    rows: ['Засіб', 'Засіб'],
  },
];

function soonWidget(w) {
  const inner = w.chart
    ? `<div class="empty-chart" aria-hidden="true">${[40, 65, 30, 80, 55, 70, 45].map((h) => `<i style="height:${h}%"></i>`).join('')}</div>`
    : `<div class="empty-rows" aria-hidden="true">${w.rows.map((r) => `<div><span>${r}</span><i></i></div>`).join('')}</div>`;
  return `
    <section class="glass widget widget-soon widget-${w.id}" aria-labelledby="w-${w.id}">
      <div class="widget-head">
        <span class="widget-ic">${icon(w.icon)}</span>
        <h2 id="w-${w.id}">${w.title}</h2>
        ${w.id === 'scan' ? '' : '<span class="soon">Після входу</span>'}
      </div>
      <p class="muted small">${w.text}</p>
      ${inner}
      ${w.id === 'scan' ? `<a class="link-arrow" href="#scan">Спробувати ${icon('arrow', 16)}</a>` : ''}
    </section>`;
}

// Серія днів догляду (#94). Поки дані вантажаться — скелетон.
function streakCard() {
  return `
    <a class="glass streak-card" href="#profile" id="streak" aria-live="polite">
      <span class="streak-fire">${icon('fire', 26)}</span>
      <span class="streak-text">
        <b class="streak-num"><i class="streak-skeleton"></i></b>
        <span class="streak-sub muted small">Серія догляду</span>
      </span>
    </a>`;
}

function dayWord(n) {
  const a = n % 10;
  const b = n % 100;
  if (a === 1 && b !== 11) return 'день';
  if (a >= 2 && a <= 4 && (b < 12 || b > 14)) return 'дні';
  return 'днів';
}

function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

async function loadStreak(root, userId) {
  const card = root.querySelector('#streak');
  if (!card) return;
  const num = card.querySelector('.streak-num');
  const sub = card.querySelector('.streak-sub');
  try {
    const data = await getStreak(userId);
    const n = Number(data?.streak) || 0;
    const doneToday = data?.last_active_date === todayISO();
    if (n > 0) {
      card.classList.add('on');
      num.textContent = `${n} ${dayWord(n)} поспіль`;
      sub.textContent = doneToday ? 'Сьогодні догляд уже відмічено ✓' : 'Відміть догляд сьогодні, щоб не перервати серію';
    } else {
      num.textContent = 'Почни серію';
      sub.textContent = 'Відміть перший крок догляду сьогодні';
    }
  } catch {
    num.textContent = 'Серія догляду';
    sub.textContent = 'Не вдалося завантажити — перевір, чи запущено бекенд';
  }
}

function formatToday() {
  const now = new Date();
  const text = now.toLocaleDateString('uk-UA', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// ---------- живі віджети (лише для користувачки) ----------
const LIVE = {
  routine: { icon: 'drop', title: 'Моя рутина сьогодні', href: '#routine', more: 'Відкрити рутину' },
  scan: { icon: 'flask', title: 'Аналіз складу', href: '#scan', more: 'Знайти засіб' },
  progress: { icon: 'chart', title: 'Прогрес догляду', href: '#progress', more: 'Уся статистика' },
  favorites: { icon: 'heart', title: 'Улюблені засоби', href: '#favourites', more: 'Усі улюблені' },
  chat: { icon: 'spark', title: 'Чат з LUMI AI', href: '#chat', more: 'Відкрити чат' },
};

function liveWidget(id) {
  const w = LIVE[id];
  return `
    <section class="glass widget widget-live widget-${id}" aria-labelledby="w-${id}">
      <div class="widget-head">
        <span class="widget-ic">${icon(w.icon)}</span>
        <h2 id="w-${id}">${w.title}</h2>
      </div>
      <div class="widget-body" id="wb-${id}" aria-live="polite"><div class="empty-rows" aria-hidden="true"><div><span></span><i></i></div><div><span></span><i></i></div></div></div>
      <a class="link-arrow" href="${w.href}">${w.more} ${icon('arrow', 16)}</a>
    </section>`;
}

const ring = (pct) => `<div class="ring ring-sm" style="--p:${pct}" role="img" aria-label="Виконано ${pct}%"><span><b>${pct}%</b></span></div>`;
const note = (text) => `<p class="muted small">${text}</p>`;

// ---------- #98 + #96: чек-лист на сьогодні і відсоток виконання ----------
function routineCard() {
  return `
    <section class="glass widget widget-routine" aria-labelledby="w-routine">
      <div class="widget-head">
        <span class="widget-ic">${icon('drop')}</span>
        <h2 id="w-routine">Моя рутина сьогодні</h2>
        <a class="link-arrow head-link" href="#routine">Уся рутина ${icon('arrow', 16)}</a>
      </div>
      <div class="completeness" id="completeness" aria-live="polite">
        <div class="completeness-top"><b id="c-pct">—</b><span class="muted small" id="c-text">завантаження…</span></div>
        <div class="completeness-bar" role="progressbar" aria-label="Виконання рутини сьогодні" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i id="c-bar" style="width:0%"></i></div>
      </div>
      <div class="today-cols" id="today-steps"><div class="empty-rows" aria-hidden="true"><div><span></span><i></i></div><div><span></span><i></i></div></div></div>
    </section>`;
}

async function refreshCompleteness(root, userId) {
  try {
    const c = await getCompleteness(userId);
    root.querySelector('#c-pct').textContent = `${c.percent}%`;
    root.querySelector('#c-text').textContent =
      c.total && c.done === c.total ? `усі ${c.total} кроків виконано 🎉` : `${c.done} з ${c.total} кроків виконано`;
    root.querySelector('#c-bar').style.width = `${c.percent}%`;
    root.querySelector('.completeness-bar').setAttribute('aria-valuenow', String(c.percent));
  } catch (err) {
    root.querySelector('#c-text').textContent = apiMissing(err) ? 'відсоток з’явиться після злиття бекенду (#97)' : 'не вдалося завантажити';
  }
}

function paintSteps(root, data) {
  const col = (time, emoji, title) => {
    const steps = data.steps.filter((st) => st.time === time);
    return `
      <div class="today-col">
        <h3>${emoji} ${title}</h3>
        <ul class="today-list">
          ${steps
            .map(
              (st) => `
            <li>
              <label class="today-step${st.done ? ' done' : ''}">
                <input type="checkbox" data-step="${esc(st.step_id)}" ${st.done ? 'checked' : ''} />
                <span class="tick" aria-hidden="true">${icon('check', 14)}</span>
                <span><b>${esc(st.step)}</b><small>${esc(st.what || '')}</small></span>
              </label>
            </li>`,
            )
            .join('')}
        </ul>
      </div>`;
  };
  root.querySelector('#today-steps').innerHTML = col('morning', '☀️', 'Ранок') + col('evening', '🌙', 'Вечір');
}

async function loadRoutineWidget(root, userId) {
  const box = root.querySelector('#today-steps');
  refreshCompleteness(root, userId);
  try {
    paintSteps(root, await getTodayRoutine(userId));
  } catch (err) {
    box.innerHTML = `<p class="muted small">${
      err.status === 404 ? 'Рутина з’явиться після тесту шкіри.' : 'Не вдалося завантажити рутину.'
    } <a href="#routine">До моєї рутини</a></p>`;
    return;
  }
  box.addEventListener('change', async (e) => {
    const input = e.target.closest('input[data-step]');
    if (!input) return;
    input.disabled = true;
    input.closest('.today-step').classList.toggle('done', input.checked);
    try {
      await checkStep(userId, input.dataset.step, input.checked);
      // після відмітки: відсоток (#96), серія (#94), нагадування (#90)
      await Promise.all([refreshCompleteness(root, userId), loadStreak(root, userId), loadReminder(root, userId), loadProgressWidget(root, userId)]);
    } catch {
      input.checked = !input.checked;
      input.closest('.today-step').classList.toggle('done', input.checked);
    } finally {
      input.disabled = false;
    }
  });
}

async function loadScanWidget(root, userId) {
  const box = root.querySelector('#wb-scan');
  try {
    const recent = (await getRecentProducts(userId)).slice(0, 2);
    box.innerHTML = recent.length
      ? `<p class="muted small">Нещодавно переглянуті</p><ul class="w-list">${recent
          .map((p) => `<li><a href="#scan?id=${p.id}"><b>${esc(p.name)}</b> <span class="muted">${esc(p.brand || '')}</span></a></li>`)
          .join('')}</ul>`
      : note('Знайди засіб за назвою, штрих-кодом або фото — LUMI покаже, чи підходить він твоїй шкірі.');
  } catch {
    box.innerHTML = note('Знайди засіб за назвою, штрих-кодом або фото.');
  }
}

async function loadProgressWidget(root, userId) {
  const box = root.querySelector('#wb-progress');
  try {
    const p = await getRoutineProgress(userId, 7);
    const daily = p.daily || [];
    box.innerHTML = `
      <div class="w-row"><b class="w-big">${p.total_percent}%</b><span class="muted small">виконання за 7 днів</span></div>
      ${
        daily.length
          ? `<div class="mini-bars" role="img" aria-label="Виконання по днях за тиждень">${daily
              .map((d) => {
                const pct = d.total ? Math.round((d.done * 100) / d.total) : 0;
                const day = new Date(`${d.date}T00:00`).toLocaleDateString('uk-UA', { weekday: 'short' });
                return `<span title="${day}: ${pct}%"><i style="height:${Math.max(pct, 4)}%"></i><small>${day}</small></span>`;
              })
              .join('')}</div>`
          : ''
      }`;
  } catch {
    box.innerHTML = note('Відмічай рутину щодня — тут з’явиться статистика.');
  }
}

async function loadFavouritesWidget(root, userId) {
  const box = root.querySelector('#wb-favorites');
  try {
    const list = await getFavourites(userId);
    box.innerHTML = list.length
      ? `<ul class="w-list">${list
          .slice(0, 3)
          .map(
            (f) =>
              `<li><a href="#scan?id=${f.id}"><b>${esc(f.name)}</b> <span class="muted">${esc(f.brand || '')}</span></a>${f.is_safe === false ? ' <span class="w-warn" title="Може не підійти">⚠</span>' : ''}</li>`,
          )
          .join('')}</ul>${list.length > 3 ? note(`і ще ${list.length - 3}`) : ''}`
      : note('Додавай засоби в улюблені на сторінці «Аналіз складу» — з них LUMI складе рутину.');
  } catch {
    box.innerHTML = note('Зберігай засоби, які тобі підходять, — з них LUMI складе рутину.');
  }
}

async function loadChatWidget(root, userId) {
  const box = root.querySelector('#wb-chat');
  try {
    const { messages } = await getChatHistory(userId);
    const last = [...messages].reverse().find((m) => m.role === 'assistant');
    box.innerHTML = last
      ? `<p class="muted small">Остання відповідь</p><p class="chat-preview">${esc(last.content)}</p>`
      : `<p class="muted small">Запитай про засіб, компонент або свою рутину.</p>
         <ul class="w-list"><li><a href="#chat?q=${encodeURIComponent('Як правильно наносити SPF?')}">Як правильно наносити SPF?</a></li>
         <li><a href="#chat?q=${encodeURIComponent('Чи можна поєднувати ретинол і вітамін C?')}">Чи можна поєднувати ретинол і вітамін C?</a></li></ul>`;
  } catch {
    box.innerHTML = note('Запитай про засіб, компонент або свою рутину.');
  }
}

// ---------- #92: порада дня від LUMI AI (оновлюється раз на добу, FR-19) ----------
function adviceCard(fallback) {
  return `
    <section class="glass widget widget-advice" aria-labelledby="w-advice">
      <div class="widget-head">
        <span class="widget-ic">${icon('spark')}</span>
        <h2 id="w-advice">Порада дня</h2>
        <span class="advice-from" id="advice-from">порада дня</span>
      </div>
      <p class="advice-title" id="advice-title"></p>
      <p class="advice-text" id="advice-text">${esc(fallback)}</p>
      <p class="small advice-note" id="advice-note" hidden></p>
      <p class="muted small">Порада довідкова і не замінює консультацію дерматолога.</p>
    </section>`;
}

async function loadAdvice(root, userId) {
  const show = (a, label, note = '') => {
    root.querySelector('#advice-title').textContent = a.title || '';
    root.querySelector('#advice-text').textContent = a.text;
    root.querySelector('#advice-from').textContent = label;
    const n = root.querySelector('#advice-note');
    n.innerHTML = note;
    n.hidden = !note;
  };
  try {
    const a = await getAdvice(userId); // персональна порада від LUMI AI, раз на добу
    if (a?.text) show(a, a.general ? 'загальна порада' : 'для твоєї шкіри');
  } catch (err) {
    // без згоди / без тесту / LUMI AI недоступний — загальна порада дня (той самий ендпоінт без user_id)
    const note =
      err.status === 403
        ? 'Персональна порада — після згоди на LUMI AI. <a href="#settings">Налаштування</a>'
        : err.status === 404
          ? 'Персональна порада — після тесту шкіри. <a href="#quiz">Пройти тест</a>'
          : '';
    try {
      const g = await getAdvice();
      if (g?.text) show(g, 'загальна порада', note);
    } catch {
      /* лишається базова порада */
    }
  }
}

// ---------- нагадування (#91) ----------
// Коли рутина є, чекліст «Моя рутина сьогодні» нижче вже показує, що лишилось, тому окрему плашку
// не дублюємо. Плашка лишається лише без рутини — з кнопкою «До моєї рутини» (#90).
async function loadReminder(root, userId) {
  const box = root.querySelector('#reminder');
  try {
    const r = await getReminder(userId);
    if (r.type !== 'no_routine') {
      box.hidden = true;
      return;
    }
    const tone = { morning: 'warn', evening: 'warn', motivation: 'ok', no_routine: 'info' }[r.type] || 'info';
    const ic = { morning: 'sun', evening: 'bell', motivation: 'check', no_routine: 'spark' }[r.type] || 'bell';
    const link = r.type === 'no_routine' ? '#routine' : r.link || '#routine';
    const linkText = r.type === 'no_routine' ? 'До моєї рутини' : r.type === 'motivation' ? 'Моя рутина' : 'Відмітити кроки';
    box.className = `glass reminder reminder-${tone}`;
    box.innerHTML = `
      <span class="widget-ic">${icon(ic)}</span>
      <p>${esc(r.text)}</p>
      ${link ? `<a class="btn btn-sm ${tone === 'warn' ? 'btn-primary' : 'btn-ghost'}" href="${link}">${linkText}</a>` : ''}`;
    box.hidden = false;
  } catch {
    box.hidden = true; // без нагадування головна працює як раніше
  }
}

// тест пройдено на іншому пристрої: локальних відповідей немає, але тип шкіри є на сервері
const SKIN_NAMES = { dry: 'суха', oily: 'жирна', combination: 'комбінована', normal: 'нормальна' };
async function loadRemoteProfile(root, userId) {
  const box = root.querySelector('#profile-remote');
  if (!box) return;
  try {
    const type = await getSkinType(userId);
    if (!type) return;
    box.innerHTML = `
      <p class="profile-type">Тип шкіри: <em>${esc(SKIN_NAMES[type] || type)}</em></p>
      <div class="widget-links">
        <a class="link-arrow" href="#quiz">Пройти тест знову ${icon('arrow', 16)}</a>
      </div>`;
  } catch {
    /* лишається заклик пройти тест */
  }
}

export function renderHome(root) {
  const user = getSession();
  const guest = !user?.id; // #120: гість переглядає застосунок без реєстрації

  const answers = guest ? null : loadLastAnswers(user.id);
  const profile = answers ? buildProfile(answers) : null;
  const initial = guest ? '' : (user.username || user.email || '?').trim().charAt(0).toUpperCase();

  const guestCard = `
      <section class="glass widget widget-profile" aria-labelledby="w-profile">
        <div class="widget-head">
          <span class="widget-ic">${icon('sun')}</span>
          <h2 id="w-profile">Профіль шкіри</h2>
        </div>
        <p class="muted">Зареєструйся й пройди тест з 10 питань — LUMI визначить тип шкіри й складе догляд саме для тебе.</p>
        <div class="widget-links">
          <a class="btn btn-primary" href="#register">Зареєструватися</a>
          <a class="btn btn-ghost" href="#login">Увійти</a>
        </div>
      </section>`;

  const profileCard = guest
    ? guestCard
    : profile
    ? `
      <section class="glass widget widget-profile" aria-labelledby="w-profile">
        <div class="widget-head">
          <span class="widget-ic">${icon('sun')}</span>
          <h2 id="w-profile">Профіль шкіри</h2>
        </div>
        <p class="profile-type">Тип шкіри: <em>${esc(profile.type.name.toLowerCase())}</em></p>
        <p class="muted profile-about">${esc(profile.type.about)}</p>
        <ul class="result-tags">${profile.tags
          .slice(0, 4)
          .map((t) => `<li class="tag ${t.tone}">${esc(t.text)}</li>`)
          .join('')}</ul>
        <div class="widget-links">
          <a class="link-arrow" href="#results">Мої результати ${icon('arrow', 16)}</a>
          <a class="link-arrow muted" href="#quiz">Пройти тест знову ${icon('arrow', 16)}</a>
        </div>
      </section>`
    : `
      <section class="glass widget widget-profile" aria-labelledby="w-profile">
        <div class="widget-head">
          <span class="widget-ic">${icon('sun')}</span>
          <h2 id="w-profile">Профіль шкіри</h2>
        </div>
        <div id="profile-remote">
          <p class="muted">Ти ще не проходила тест. 10 питань — і LUMI складе профіль твоєї шкіри.</p>
          <a class="btn btn-primary" href="#quiz">Пройти тест</a>
        </div>
      </section>`;

  root.innerHTML = appShell('home', `
    <div class="home-page">
      <header class="home-bar page-x">
        <a class="logo-link" href="#home"><img src="/logo.svg" width="34" height="34" alt="" /><b>LUMI</b></a>
        ${
          guest
            ? `<div class="home-user"><a class="btn btn-ghost btn-sm" href="#login">Увійти</a></div>`
            : `<div class="home-user">
          <span class="avatar" aria-hidden="true">${esc(initial)}</span>
          <button class="btn btn-ghost btn-sm" type="button" data-logout>${icon('logout', 18)}<span>Вийти</span></button>
        </div>`
        }
      </header>

      <main class="home-main page-x">
        <section class="home-hello">
          <div class="home-hello-text">
            <p class="eyebrow" id="today">${formatToday()}</p>
            <h1 class="display">${guest ? 'Привіт!' : `Привіт, <em id="user-name">${esc(user.username || '')}</em>`}</h1>
            <p class="muted home-sub">${guest ? 'Знайомся з LUMI — усі особисті функції відкриються після реєстрації' : 'Гарного дня для твоєї шкіри 🌸'}</p>
          </div>
          ${guest ? '' : streakCard()}
        </section>

        ${guest ? '' : '<div class="glass reminder" id="reminder" role="status" hidden></div>'}

        ${
          guest
            ? `<div class="home-grid">${profileCard}${SOON_WIDGETS.map(soonWidget).join('')}</div>`
            : `<div class="home-top">
          ${routineCard()}
          <div class="home-side">
            ${adviceCard(profile ? profile.tips[0] : 'Наноси SPF щодня, навіть у хмарну погоду, — це найпростіший крок проти пігментації і старіння.')}
            ${profileCard}
          </div>
        </div>
        <div class="home-grid">
          ${['progress', 'scan', 'favorites', 'chat'].map(liveWidget).join('')}
        </div>`
        }
      </main>
    </div>
  `);
  bindAppShell(root);

  if (!guest) {
    loadStreak(root, user.id);
    loadReminder(root, user.id);
    loadRoutineWidget(root, user.id);
    loadScanWidget(root, user.id);
    loadProgressWidget(root, user.id);
    loadFavouritesWidget(root, user.id);
    loadChatWidget(root, user.id);
    loadAdvice(root, user.id);
    if (!profile) loadRemoteProfile(root, user.id);
  }

  // ім'я з бекенду (#100)
  if (!guest) getUserName(user).then((name) => {
    const el = root.querySelector('#user-name');
    if (el && name) el.textContent = name;
  });
}
