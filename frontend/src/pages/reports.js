// Звіти / Reports (#255 — макет, #256 — адаптивність).
// Статистика за обраний місяць (FR-35) і місячний звіт у PDF (FR-36): звіт відкривається
// в новій вкладці (#report-print?month=2026-12) і зберігається як PDF через діалог друку браузера.
// Бекенд Даші: GET /reports/summary?user_id=&month=РРРР-ММ (#259) →
//   { routine: { morning_percent, evening_percent, total_percent, habits[], counted_days, from, to },
//     active_days, best_streak, skin_assessments[] }
import { getSession } from '../api/auth.js';
import { getMonthlySummary } from '../api/pages.js';
import { appShell, bindAppShell, guestGate } from '../components/app-nav.js';
import { icon, esc, pageHead, emptyState, skeletonRows, errorText, hashParams, apiMissing, formatDate } from '../components/ui.js';
import '../styles/progress.css';

const pad = (n) => String(n).padStart(2, '0');
const thisMonth = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
};
const monthName = (m) => {
  const [y, mm] = m.split('-').map(Number);
  const s = new Date(y, mm - 1, 1).toLocaleDateString('uk-UA', { month: 'long', year: 'numeric' });
  return s.charAt(0).toUpperCase() + s.slice(1).replace(' р.', '');
};
const shift = (m, delta) => {
  const [y, mm] = m.split('-').map(Number);
  const d = new Date(y, mm - 1 + delta, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
};

const TREND = { progress: ['ok', '↑ Прогрес'], stable: ['muted', '→ Стабільно'], regress: ['bad', '↓ Регрес'] };

function statsBlock(sum) {
  const r = sum.routine;
  return `
    <div class="report-kpis">
      <div><b>${r.total_percent}%</b><span>виконання загалом</span></div>
      <div><b>${r.morning_percent}%</b><span>ранкова рутина</span></div>
      <div><b>${r.evening_percent}%</b><span>вечірня рутина</span></div>
      <div><b>${sum.active_days}</b><span>активних днів з ${r.counted_days}</span></div>
      <div><b>${sum.best_streak}</b><span>найдовша серія</span></div>
      <div><b>${sum.skin_assessments.length}</b><span>висновків LUMI AI</span></div>
    </div>
    <h3 class="sub-title">Виконання по кроках</h3>
    <ul class="step-bars">
      ${r.habits
        .map((h) => `<li><span>${esc(h.name)}</span><div class="bar"><i style="width:${h.percent}%"></i></div><b>${h.percent}%</b></li>`)
        .join('')}
    </ul>
    ${
      sum.skin_assessments.length
        ? `<h3 class="sub-title">Стан шкіри за місяць (LUMI AI)</h3>
    <ul class="list">${sum.skin_assessments
      .map((a) => {
        const [tone, label] = TREND[a.trend] || ['muted', esc(a.trend)];
        return `<li class="list-item"><span class="badge ${tone}">${label}</span><span class="grow small">${esc(a.summary)}</span><span class="muted small">${formatDate(a.created_at)}</span></li>`;
      })
      .join('')}</ul>`
        : ''
    }`;
}

export function renderReports(root) {
  const user = getSession();
  if (!user?.id) {
    root.innerHTML = appShell('profile', guestGate('Звіти', 'Місячні звіти про догляд доступні після реєстрації.'));
    return;
  }
  let month = hashParams().month || thisMonth();
  root.innerHTML = appShell(
    'profile',
    `<main class="app-page page-x">
      ${pageHead({ title: 'Звіти', sub: 'Підсумки догляду за місяць — переглянь тут або збережи як PDF.', back: '#profile', backText: 'Профіль' })}
      <section class="glass card">
        <div class="month-bar">
          <button class="btn btn-ghost icon-only" type="button" data-shift="-1" aria-label="Попередній місяць">${icon('arrowLeft', 18)}</button>
          <h2 id="month-title" aria-live="polite"></h2>
          <button class="btn btn-ghost icon-only" type="button" data-shift="1" aria-label="Наступний місяць">${icon('arrow', 18)}</button>
        </div>
        <div id="report">${skeletonRows(4)}</div>
        <div class="form-actions">
          <a class="btn btn-primary" id="pdf" target="_blank" rel="noopener">${icon('download', 18)} Відкрити PDF-звіт</a>
        </div>
        <p class="hint">Звіт відкриється в новій вкладці — обери «Зберегти як PDF» у вікні друку.</p>
      </section>
    </main>`,
  );
  bindAppShell(root);

  const load = async () => {
    root.querySelector('#month-title').textContent = monthName(month);
    root.querySelector('[data-shift="1"]').disabled = month >= thisMonth();
    root.querySelector('#pdf').href = `#report-print?month=${month}`;
    const box = root.querySelector('#report');
    box.innerHTML = skeletonRows(4);
    try {
      const sum = await getMonthlySummary(user.id, month);
      box.innerHTML = sum.active_days
        ? statsBlock(sum)
        : emptyState({ ic: 'file', title: 'За цей місяць даних немає', text: 'Відмічай кроки рутини — і тут з’явиться звіт.' });
    } catch (err) {
      box.innerHTML = emptyState({
        ic: 'warn',
        title: apiMissing(err) ? 'Статистика ще не підключена' : 'Не вдалося завантажити',
        text: apiMissing(err) ? 'Потрібен ендпоінт GET /reports/summary з гілки Даші (#259).' : errorText(err),
      });
    }
  };
  root.querySelectorAll('[data-shift]').forEach((b) =>
    b.addEventListener('click', () => {
      month = shift(month, Number(b.dataset.shift));
      load();
    }),
  );
  load();
}

// Друкована версія звіту — відкривається в новій вкладці
export async function renderReportPrint(root) {
  const user = getSession();
  const month = hashParams().month || thisMonth();
  document.title = `LUMI — звіт за ${monthName(month)}`;
  if (!user?.id) {
    location.hash = 'login';
    return;
  }
  root.innerHTML = `<main class="print-report">${skeletonRows(4)}</main>`;
  const box = root.querySelector('.print-report');
  try {
    const sum = await getMonthlySummary(user.id, month);
    const r = sum.routine;
    box.innerHTML = `
      <header class="print-head">
        <div><b class="print-logo">LUMI</b><span>Clean code, clean face</span></div>
        <div class="print-meta">Звіт про догляд<br /><b>${monthName(month)}</b><br />${esc(user.username || '')}</div>
      </header>
      <p class="muted">${r.from ? `Період: ${formatDate(r.from)} — ${formatDate(r.to)}.` : 'За цей місяць рутина ще не велась.'} Дані з твоїх щоденних відміток рутини.</p>
      ${statsBlock(sum)}
      <p class="hint">Сформовано ${new Date().toLocaleString('uk-UA')}. Поради LUMI не замінюють консультацію дерматолога.</p>
      <div class="no-print form-actions">
        <button class="btn btn-primary" type="button" id="print">${icon('download', 18)} Зберегти як PDF</button>
        <button class="btn btn-ghost" type="button" id="close">Закрити</button>
      </div>`;
    box.querySelector('#print').addEventListener('click', () => window.print());
    box.querySelector('#close').addEventListener('click', () => (history.length > 1 ? history.back() : window.close()));
    setTimeout(() => window.print(), 400);
  } catch (err) {
    box.innerHTML = emptyState({ ic: 'warn', title: 'Не вдалося сформувати звіт', text: errorText(err) });
  }
}
