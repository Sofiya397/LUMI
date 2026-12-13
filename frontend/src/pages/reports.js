// Звіти / Reports (#255 — макет, #256 — адаптивність).
// Статистика за обраний місяць (FR-35) і місячний звіт у PDF (FR-36): звіт відкривається
// в новій вкладці (#report-print?month=2026-12) і зберігається як PDF через діалог друку браузера.
import { getSession } from '../api/auth.js';
import { getRoutineStats } from '../api/pages.js';
import { appShell, bindAppShell, guestGate } from '../components/app-nav.js';
import { icon, esc, pageHead, emptyState, skeletonRows, errorText, hashParams, apiMissing } from '../components/ui.js';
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

function statsBlock(st) {
  return `
    <div class="report-kpis">
      <div><b>${st.total_percent}%</b><span>виконання загалом</span></div>
      <div><b>${st.morning_percent}%</b><span>ранкова рутина</span></div>
      <div><b>${st.evening_percent}%</b><span>вечірня рутина</span></div>
      <div><b>${st.active_days}</b><span>активних днів з ${st.days}</span></div>
      <div><b>${st.full_days}</b><span>днів з повною рутиною</span></div>
      <div><b>${st.best_streak}</b><span>найдовша серія</span></div>
    </div>
    <h3 class="sub-title">Виконання по кроках</h3>
    <ul class="step-bars">
      ${st.by_step
        .map(
          (s) => `<li><span>${s.time === 'morning' ? 'Ранок' : 'Вечір'} · ${esc(s.step)}</span><div class="bar"><i style="width:${s.percent}%"></i></div><b>${s.percent}%</b></li>`,
        )
        .join('')}
    </ul>`;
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
      const st = await getRoutineStats(user.id, { month });
      box.innerHTML = st.active_days
        ? statsBlock(st)
        : emptyState({ ic: 'file', title: 'За цей місяць даних немає', text: 'Відмічай кроки рутини — і тут з’явиться звіт.' });
    } catch (err) {
      box.innerHTML = emptyState({
        ic: 'warn',
        title: apiMissing(err) ? 'Статистика ще не підключена' : 'Не вдалося завантажити',
        text: apiMissing(err) ? 'Потрібен ендпоінт GET /main/routine/stats (#259).' : errorText(err),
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
    const st = await getRoutineStats(user.id, { month });
    box.innerHTML = `
      <header class="print-head">
        <div><b class="print-logo">LUMI</b><span>Clean code, clean face</span></div>
        <div class="print-meta">Звіт про догляд<br /><b>${monthName(month)}</b><br />${esc(user.username || '')}</div>
      </header>
      <p class="muted">Період: ${st.from} — ${st.to}. Дані з твоїх щоденних відміток рутини.</p>
      ${statsBlock(st)}
      <h3 class="sub-title">По днях</h3>
      <table class="table print-table">
        <thead><tr><th>Дата</th><th>Виконано</th><th>%</th><th>Тренд</th></tr></thead>
        <tbody>${st.daily
          .map((d) => `<tr><td>${d.date}</td><td>${d.done} з ${d.total}</td><td>${d.percent}%</td><td>${{ progress: '↑ прогрес', stable: '→ стабільно', regress: '↓ регрес' }[d.trend] || '—'}</td></tr>`)
          .join('')}</tbody>
      </table>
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
