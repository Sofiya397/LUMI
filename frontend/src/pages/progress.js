// Прогрес / Progress (#215 — макет, #216 — адаптивність).
// 1. Серія днів і смужка останніх 7 днів, кільце «сьогодні».
// 2. Виконання рутини ранок/вечір/загалом за 7 або 30 днів (FR-33) + зміна до попереднього періоду.
// 3. Графік виконання по днях із трендом прогрес/стабільно/регрес (FR-34).
// 4. Календар догляду за 5 тижнів (теплова карта), сильні й слабкі кроки з порадами.
// 5. Досягнення і висновок LUMI AI про стан шкіри (#224).
// Бекенд Даші: GET /progress/routine?period=7|30 (#221), /reports/summary?month= (#259), /users/{id}/streak (#126).
// Графік і календар малюються з поля routine.daily (пропозиція до #221); поки його немає — показуємо пояснення.
import { getSession } from '../api/auth.js';
import { getStreak } from '../api/user.js';
import { getRoutineProgress, getMonthlySummary, getTodayRoutine, getSkinProgress } from '../api/pages.js';
import { appShell, bindAppShell, guestGate } from '../components/app-nav.js';
import { icon, esc, pageHead, emptyState, skeletonRows, errorText, formatDate, apiMissing } from '../components/ui.js';
import '../styles/progress.css';

const TREND = {
  progress: ['ok', '↑', 'Прогрес'],
  stable: ['muted', '→', 'Стабільно'],
  regress: ['bad', '↓', 'Регрес'],
};
const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'];
// поради для кроків, які найчастіше пропускають
const STEP_TIPS = {
  morning_spf: 'SPF — найважливіший крок проти пігментації і старіння. Тримай крем біля дзеркала.',
  morning_cleanse: 'Вранці достатньо м’якого гелю або просто води — це 30 секунд.',
  morning_serum: 'Нанеси сироватку одразу після вмивання, поки шкіра трохи волога.',
  morning_moisturize: 'Зволоження вранці допомагає SPF лягти рівно.',
  evening_remove: 'Демакіяж потрібен навіть без косметики — він знімає SPF і пил.',
  evening_cleanse: 'Вечірнє очищення — основа: без нього активи працюють гірше.',
  evening_active: 'Активи краще наносити 2–4 рази на тиждень — пропуск інколи не страшний.',
  evening_moisturize: 'Крем на ніч закріплює результат — спробуй ставити нагадування.',
};

const dayWord = (n) => {
  const a = n % 10;
  const b = n % 100;
  if (a === 1 && b !== 11) return 'день';
  if (a >= 2 && a <= 4 && (b < 12 || b > 14)) return 'дні';
  return 'днів';
};
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const shortDate = (s) => new Date(`${s}T00:00`).toLocaleDateString('uk-UA', { day: 'numeric', month: 'short' }).replace('.', '');
const avg = (list) => (list.length ? Math.round(list.reduce((t, d) => t + d.percent, 0) / list.length) : 0);
const level = (p) => (p === 0 ? 0 : p < 35 ? 1 : p < 70 ? 2 : p < 100 ? 3 : 4);

const ring = (pct, label, size = 'md') => `
  <div class="ring ring-${size}" style="--p:${pct}" role="img" aria-label="${label}: ${pct}%">
    <span><b>${pct}%</b>${label ? `<small>${label}</small>` : ''}</span>
  </div>`;

export function renderProgress(root) {
  const user = getSession();
  if (!user?.id) {
    root.innerHTML = appShell('progress', guestGate('Прогрес', 'Відстежуй серію днів і виконання рутини після реєстрації.'));
    return;
  }
  root.innerHTML = appShell(
    'progress',
    `<main class="app-page page-x progress-page">
      ${pageHead({
        title: 'Прогрес',
        sub: 'Як регулярно ти доглядаєш за шкірою — і що з цього виходить.',
        back: '',
        action: `<a class="btn btn-ghost btn-sm" href="#reports">${icon('file', 16)} Звіт за місяць</a>`,
      })}

      <section class="glass card streak-hero" id="hero">${skeletonRows(2)}</section>

      <section class="glass card" aria-labelledby="adh-title">
        <div class="card-head">
          <span class="card-ic">${icon('chart')}</span>
          <h2 id="adh-title">Виконання рутини</h2>
          <div class="segmented" role="group" aria-label="Період">
            <button type="button" class="on" data-days="7" aria-pressed="true">7 днів</button>
            <button type="button" data-days="30" aria-pressed="false">30 днів</button>
          </div>
        </div>
        <div id="adherence">${skeletonRows(4)}</div>
      </section>

      <div class="cards two progress-grid">
        <section class="glass card" aria-labelledby="cal-title">
          <div class="card-head"><span class="card-ic">${icon('list')}</span><h2 id="cal-title">Календар догляду</h2></div>
          <div id="calendar">${skeletonRows(3)}</div>
        </section>
        <section class="glass card" aria-labelledby="ach-title">
          <div class="card-head"><span class="card-ic">${icon('star')}</span><h2 id="ach-title">Досягнення</h2></div>
          <div id="achievements">${skeletonRows(3)}</div>
        </section>
      </div>

      <section class="glass card" aria-live="polite">
        <div class="card-head"><span class="card-ic">${icon('spark')}</span><h2>Стан шкіри від LUMI AI</h2></div>
        <div id="ai">${skeletonRows(3)}</div>
      </section>
    </main>`,
  );
  bindAppShell(root);
  load(root, user);
}

// Відповідь /progress/routine → дані для сторінки
function normalize(r) {
  if (!r) return null;
  let prev = null;
  const daily = Array.isArray(r.daily)
    ? r.daily.map((d) => {
        const percent = d.percent ?? (d.total ? Math.round((d.done * 100) / d.total) : 0);
        const trend = prev === null ? null : d.done > prev ? 'progress' : d.done < prev ? 'regress' : 'stable';
        prev = d.done;
        return { ...d, percent, trend };
      })
    : null;
  return {
    ...r,
    daily,
    by_step: (r.habits || []).map((h) => ({
      step_id: h.step_id,
      time: h.step_id.startsWith('morning') ? 'morning' : 'evening',
      step: ((n) => n.charAt(0).toUpperCase() + n.slice(1))(h.name.replace(/^(Ранок|Вечір):\s*/, '')),
      percent: h.percent,
    })),
  };
}

async function load(root, user) {
  const month = new Date().toISOString().slice(0, 7);
  const [streakRes, todayRes, weekRes, monthRes, summaryRes] = await Promise.allSettled([
    getStreak(user.id),
    getTodayRoutine(user.id),
    getRoutineProgress(user.id, 7),
    getRoutineProgress(user.id, 30),
    getMonthlySummary(user.id, month),
  ]);
  const streak = streakRes.value?.streak ?? 0;
  const today = todayRes.value;
  const periods = { 7: normalize(weekRes.value), 30: normalize(monthRes.value) };
  const err = weekRes.reason || monthRes.reason;
  const bestStreak = Math.max(streak, summaryRes.value?.best_streak || 0);

  paintHero(root, streak, today, periods[30]);
  paintCalendar(root, periods[30], err);
  paintAchievements(root, { streak, bestStreak, today, week: periods[7], month: periods[30] });

  const seg = root.querySelectorAll('[data-days]');
  const pick = (days) => {
    seg.forEach((b) => {
      const on = Number(b.dataset.days) === days;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    });
    paintAdherence(root, days, periods, err);
  };
  seg.forEach((b) => b.addEventListener('click', () => pick(Number(b.dataset.days))));
  pick(7);
  loadAi(root, user);
}

// ---------- 1. серія + тиждень + сьогодні ----------
function paintHero(root, streak, today, long) {
  const box = root.querySelector('#hero');
  const todayPct = today?.total ? Math.round((today.done_count * 100) / today.total) : null;
  const byDate = Object.fromEntries((long?.daily || []).map((d) => [d.date, d]));
  const week = [];
  for (let i = 6; i >= 0; i -= 1) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const key = iso(d);
    const pct = i === 0 && todayPct !== null ? todayPct : (byDate[key]?.percent ?? null);
    week.push({ key, pct, label: WEEKDAYS[(d.getDay() + 6) % 7], today: i === 0 });
  }
  const message =
    streak === 0
      ? 'Почни сьогодні — відміть хоча б один крок рутини.'
      : streak < 3
        ? 'Гарний старт! Три дні поспіль — і звичка почне формуватися.'
        : streak < 7
          ? 'Так тримати — до тижня поспіль зовсім трохи.'
          : 'Неймовірно! Шкіра любить регулярність — і ти це робиш.';

  box.innerHTML = `
    <div class="streak-main">
      <span class="flame ${streak ? 'lit' : ''}" aria-hidden="true">${icon('fire', 34)}</span>
      <div>
        <p class="eyebrow">Серія днів поспіль</p>
        <p class="streak-num"><b>${streak}</b> ${dayWord(streak)}</p>
        <p class="muted small">${message}</p>
      </div>
    </div>
    <ol class="week-strip" aria-label="Останні 7 днів">
      ${week
        .map(
          (d) => `
        <li class="${d.today ? 'today' : ''}" title="${shortDate(d.key)}: ${d.pct === null ? 'немає даних' : `${d.pct}%`}">
          <span class="dot lvl-${d.pct === null ? 'none' : level(d.pct)}">${d.pct === 100 ? icon('check', 14) : ''}</span>
          <small>${d.today ? 'Сьог.' : d.label}</small>
        </li>`,
        )
        .join('')}
    </ol>
    <a class="today-ring" href="#routine" aria-label="Відкрити рутину на сьогодні">
      ${todayPct === null ? ring(0, 'сьогодні', 'sm') : ring(todayPct, 'сьогодні', 'sm')}
      <span class="small">${today ? `${today.done_count} з ${today.total} кроків` : 'Рутина'} ${icon('arrow', 14)}</span>
    </a>`;
}

// ---------- 2–3. виконання за період ----------
// ширина графіка = ширина картки, тож підписи завжди 11px і на телефоні, і на ноутбуці
function chart(daily, width) {
  const W = Math.max(300, Math.round(width || 640));
  const H = 190;
  const P = { l: 34, r: 10, t: 14, b: 26 };
  const n = daily.length;
  const x = (i) => P.l + (n === 1 ? (W - P.l - P.r) / 2 : (i * (W - P.l - P.r)) / (n - 1));
  const y = (p) => P.t + ((100 - p) * (H - P.t - P.b)) / 100;
  const pts = daily.map((d, i) => [x(i), y(d.percent)]);
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
  const area = `${line} L${x(n - 1).toFixed(1)},${y(0)} L${x(0).toFixed(1)},${y(0)} Z`;
  const mean = avg(daily);
  const every = Math.max(1, Math.ceil(n / Math.floor((W - P.l) / 56)));
  return `
    <svg class="line-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Виконання рутини по днях, середнє ${mean}%">
      <defs>
        <linearGradient id="area-grad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="var(--accent2)" stop-opacity=".45" />
          <stop offset="1" stop-color="var(--accent2)" stop-opacity="0" />
        </linearGradient>
      </defs>
      ${[0, 50, 100]
        .map((g) => `<line class="grid" x1="${P.l}" x2="${W - P.r}" y1="${y(g)}" y2="${y(g)}" /><text class="axis" x="${P.l - 6}" y="${y(g) + 4}" text-anchor="end">${g}%</text>`)
        .join('')}
      <path d="${area}" fill="url(#area-grad)" />
      <line class="mean" x1="${P.l}" x2="${W - P.r}" y1="${y(mean)}" y2="${y(mean)}" />
      <text class="mean-label" x="${W - P.r}" y="${y(mean) - 6}" text-anchor="end">середнє ${mean}%</text>
      <path class="line" d="${line}" />
      ${daily
        .map(
          (d, i) => `<circle class="pt ${TREND[d.trend]?.[0] || 'muted'}" cx="${pts[i][0].toFixed(1)}" cy="${pts[i][1].toFixed(1)}" r="${n > 14 ? 3.5 : 5}"><title>${shortDate(d.date)}: ${d.done} з ${d.total} (${d.percent}%)${d.trend ? ` · ${TREND[d.trend][2]}` : ''}</title></circle>`,
        )
        .join('')}
      ${daily
        .map((d, i) => (i % every === 0 || i === n - 1 ? `<text class="axis" x="${pts[i][0].toFixed(1)}" y="${H - 6}" text-anchor="middle">${shortDate(d.date)}</text>` : ''))
        .join('')}
    </svg>`;
}

function insights(st) {
  const steps = [...st.by_step].sort((a, b) => b.percent - a.percent);
  const best = steps[0];
  const worst = steps[steps.length - 1];
  const items = [];
  if (best && best.percent > 0) {
    items.push(`<li class="ok">${icon('star', 18)}<span><b>Найкраще виходить:</b> ${best.time === 'morning' ? 'ранкове' : 'вечірнє'} «${esc(best.step.toLowerCase())}» — ${best.percent}% днів.</span></li>`);
  }
  if (worst && worst !== best && worst.percent < 70) {
    items.push(
      `<li class="bad">${icon('warn', 18)}<span><b>Найчастіше пропускаєш:</b> ${worst.time === 'morning' ? 'ранкове' : 'вечірнє'} «${esc(worst.step.toLowerCase())}» (${worst.percent}%). ${STEP_TIPS[worst.step_id] || ''}</span></li>`,
    );
  }
  const diff = st.morning_percent - st.evening_percent;
  if (Math.abs(diff) >= 10) {
    items.push(
      `<li>${icon(diff > 0 ? 'moon' : 'sun', 18)}<span>${diff > 0 ? 'Вечірня рутина відстає від ранкової' : 'Ранкова рутина відстає від вечірньої'} на ${Math.abs(diff)}%. ${diff > 0 ? 'Спробуй робити її одразу після вмивання, а не перед сном.' : 'Постав нагадування в Налаштуваннях.'}</span></li>`,
    );
  }
  return items.length ? `<ul class="insights">${items.join('')}</ul>` : '';
}

function paintAdherence(root, days, periods, err) {
  const box = root.querySelector('#adherence');
  const st = periods[days];
  if (!st) {
    box.innerHTML = emptyState({
      ic: 'chart',
      title: apiMissing(err) ? 'Статистика ще не підключена' : 'Не вдалося завантажити',
      text: apiMissing(err) ? 'Потрібен ендпоінт GET /progress/routine з гілки Даші (#221).' : errorText(err),
    });
    return;
  }
  if (!st.total_percent) {
    box.innerHTML = emptyState({
      ic: 'list',
      title: 'Поки немає відміток',
      text: `За ${days} днів не відмічено жодного кроку. Відмічай рутину щодня — і тут з’являться графіки.`,
      actions: '<a class="btn btn-primary btn-sm" href="#routine">До рутини</a>',
    });
    return;
  }
  // 7 днів порівнюємо із середнім за 30 днів
  const other = periods[30];
  const delta = days === 7 && other && other.counted_days > 7 ? st.total_percent - other.total_percent : null;
  const deltaBadge =
    delta === null
      ? ''
      : `<span class="badge ${delta > 0 ? 'ok' : delta < 0 ? 'bad' : 'muted'}">${delta > 0 ? '↑' : delta < 0 ? '↓' : '→'} ${Math.abs(delta)}% до середнього за 30 днів</span>`;
  const counted =
    st.counted_days < days
      ? `<p class="muted small">Рахуємо з ${formatDate(st.from)} — дня, коли з’явилась твоя рутина (${st.counted_days} ${dayWord(st.counted_days)}).</p>`
      : `<p class="muted small">За останні ${st.counted_days} ${dayWord(st.counted_days)}</p>`;
  const activeDays = st.daily ? st.daily.filter((d) => d.done > 0).length : null;
  const fullDays = st.daily ? st.daily.filter((d) => d.percent === 100).length : null;

  box.innerHTML = `
    <div class="adh-top">
      <div class="rings">
        ${ring(st.morning_percent, 'Ранок')}
        ${ring(st.evening_percent, 'Вечір')}
        ${ring(st.total_percent, 'Загалом', 'lg')}
      </div>
      <div class="adh-facts">
        ${deltaBadge}
        ${counted}
        ${activeDays !== null ? `<p><b>${activeDays}</b> з ${st.daily.length} днів з відмітками</p>` : ''}
        ${fullDays !== null ? `<p><b>${fullDays}</b> ${fullDays === 1 ? 'ідеальний день' : 'ідеальних днів'} — уся рутина</p>` : ''}
      </div>
    </div>
    ${
      st.daily
        ? `<h3 class="sub-title">По днях</h3>
    ${chart(st.daily, box.clientWidth)}
    <p class="hint legend"><span class="pt-key ok"></span> прогрес <span class="pt-key muted"></span> стабільно <span class="pt-key bad"></span> регрес — порівняно з попереднім днем</p>`
        : ''
    }
    ${insights(st)}
    <h3 class="sub-title">По кроках</h3>
    <ul class="step-bars">
      ${st.by_step
        .map(
          (s) => `
        <li>
          <span>${icon(s.time === 'morning' ? 'sun' : 'moon', 14)} ${esc(s.step)}</span>
          <div class="bar"><i style="width:${s.percent}%"></i></div>
          <b>${s.percent}%</b>
        </li>`,
        )
        .join('')}
    </ul>`;
}

// ---------- 4. календар (5 тижнів, від понеділка) ----------
function paintCalendar(root, long, err) {
  const box = root.querySelector('#calendar');
  if (!long?.daily) {
    box.innerHTML = emptyState({
      ic: 'list',
      title: 'Календар з’явиться разом з денною статистикою',
      text: long ? 'Бекенду потрібно віддавати по-денні відмітки (поле daily у /progress/routine).' : apiMissing(err) ? '' : errorText(err),
    });
    return;
  }
  const byDate = Object.fromEntries(long.daily.map((d) => [d.date, d]));
  const now = new Date();
  const start = new Date(now);
  start.setDate(now.getDate() - ((now.getDay() + 6) % 7) - 28); // понеділок 4 тижні тому
  const cells = [];
  for (let i = 0; i < 35; i += 1) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    const key = iso(d);
    const future = d > now;
    const info = byDate[key];
    cells.push(
      future
        ? '<span class="cal-cell future" aria-hidden="true"></span>'
        : `<span class="cal-cell lvl-${info ? level(info.percent) : 0}${key === iso(now) ? ' today' : ''}" title="${shortDate(key)}: ${info ? `${info.done} з ${info.total} (${info.percent}%)` : 'без відміток'}"><small>${d.getDate()}</small></span>`,
    );
  }
  box.innerHTML = `
    <div class="calendar" role="img" aria-label="Календар виконання рутини за 5 тижнів">
      ${WEEKDAYS.map((w) => `<span class="cal-head">${w}</span>`).join('')}
      ${cells.join('')}
    </div>
    <p class="hint cal-legend">Менше <span class="cal-cell lvl-0"></span><span class="cal-cell lvl-1"></span><span class="cal-cell lvl-2"></span><span class="cal-cell lvl-3"></span><span class="cal-cell lvl-4"></span> Більше</p>`;
}

// ---------- 5. досягнення ----------
function paintAchievements(root, { streak, bestStreak, today, week, month }) {
  const box = root.querySelector('#achievements');
  const fullToday = today?.total && today.done_count === today.total;
  const fullDays = month?.daily ? month.daily.filter((d) => d.percent === 100).length : fullToday ? 1 : 0;
  const list = [
    ['drop', 'Перший крок', 'Відміть рутину вперше', streak > 0 || (month?.total_percent || 0) > 0 || (today?.done_count || 0) > 0],
    ['fire', '3 дні поспіль', 'Серія з трьох днів', bestStreak >= 3],
    ['fire', 'Тиждень поспіль', 'Серія з семи днів', bestStreak >= 7],
    ['check', 'Ідеальний день', 'Уся рутина за день', fullDays >= 1 || fullToday],
    ['sun', 'Ранкова пташка', 'Ранок ≥ 80% за тиждень', (week?.morning_percent || 0) >= 80],
    ['moon', 'Вечірній ритуал', 'Вечір ≥ 80% за тиждень', (week?.evening_percent || 0) >= 80],
  ];
  const got = list.filter((x) => x[3]).length;
  box.innerHTML = `
    <p class="muted small">Отримано ${got} з ${list.length}</p>
    <ul class="badges">
      ${list
        .map(
          ([ic, title, text, ok]) => `
        <li class="ach ${ok ? 'got' : ''}">
          <span class="ach-ic">${icon(ok ? ic : 'lock', 20)}</span>
          <b>${title}</b>
          <span class="small">${text}</span>
        </li>`,
        )
        .join('')}
    </ul>`;
}

// ---------- 6. LUMI AI ----------
async function loadAi(root, user) {
  const box = root.querySelector('#ai');
  try {
    const data = await getSkinProgress(user.id);
    const last = data.latest;
    if (!last) {
      box.innerHTML = emptyState({ ic: 'spark', title: 'Ще немає висновку', text: 'Пройди тест і відмічай рутину кілька днів.' });
      return;
    }
    const [tone, arrow, label] = TREND[last.trend] || TREND.stable;
    box.innerHTML = `
      <div class="verdict ${tone}"><span class="trend-arrow">${arrow}</span><b>${label}</b><span class="muted small">${formatDate(last.created_at)}</span></div>
      <p>${esc(last.summary)}</p>
      ${last.next_steps?.length ? `<h3 class="sub-title">Що робити далі</h3><ul class="reasons">${last.next_steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ul>` : ''}
      ${
        data.history?.length > 1
          ? `<details class="history"><summary>Попередні висновки (${data.history.length - 1})</summary><ul class="list">${data.history
              .slice(1)
              .map(
                (h) =>
                  `<li class="list-item"><span class="badge ${TREND[h.trend]?.[0] || 'muted'}">${TREND[h.trend]?.[2] || esc(h.trend)}</span><span class="grow small">${esc(h.summary)}</span><span class="muted small">${formatDate(h.created_at)}</span></li>`,
              )
              .join('')}</ul></details>`
          : ''
      }
      <p class="hint">Поради LUMI мають довідковий характер і не замінюють консультацію дерматолога.</p>`;
  } catch (err) {
    if (apiMissing(err)) {
      box.innerHTML = emptyState({ ic: 'spark', title: 'LUMI AI ще не підключений', text: 'Висновок про стан шкіри з’явиться після злиття бекенду LUMI AI (#224).' });
      return;
    }
    const noConsent = err.status === 403;
    const noQuiz = err.status === 404;
    box.innerHTML = emptyState({
      ic: noConsent ? 'shield' : 'warn',
      title: noConsent ? 'Потрібна згода на LUMI AI' : noQuiz ? 'Спершу пройди тест' : 'LUMI AI зараз недоступний',
      text: noConsent
        ? 'Висновок будується на знеособленому профілі шкіри. Статистика вище працює і без згоди.'
        : noQuiz
          ? 'Висновок залежить від твого типу шкіри.'
          : 'Спробуй пізніше — статистика виконання вище вже доступна.',
      actions: noConsent
        ? '<a class="btn btn-ghost btn-sm" href="#settings">До налаштувань</a>'
        : noQuiz
          ? '<a class="btn btn-ghost btn-sm" href="#quiz">Пройти тест</a>'
          : '',
    });
  }
}
