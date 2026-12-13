// Розділи, які ще в роботі: місце в меню вже є, вміст з'явиться у своїх задачах.
// Гість (#120) може відкривати загальні розділи; особисті показують «Потрібен акаунт».
import { getSession } from '../api/auth.js';
import { appShell, bindAppShell, guestGate } from '../components/app-nav.js';

const PAGES = {
  scan: {
    title: 'Аналіз складу',
    text: 'Знайди засіб за назвою, штрих-кодом або фото — LUMI покаже склад і чи підходить він тобі.',
  },
  feed: {
    title: 'Спільнота',
    text: 'Діліться результатами догляду й улюбленими засобами.',
  },
  progress: {
    title: 'Прогрес',
    text: 'Статистика виконаної рутини за тиждень і місяць.',
  },
  routine: {
    title: 'Моя рутина',
    text: 'Ранкові й вечірні кроки догляду з відмітками.',
  },
  reports: {
    title: 'Звіти',
    text: 'Підсумки догляду за місяць і PDF-звіт.',
  },
  support: {
    title: 'Підтримка LUMI',
    text: 'Напиши нам, якщо щось не працює.',
  },
  rate: {
    title: 'Оцінка сервісу',
    text: 'Розкажи, як тобі LUMI.',
  },
};

// розділи з особистими даними — лише з акаунтом
const PRIVATE = {
  progress: 'Твоя статистика догляду зберігається в акаунті. Зареєструйся, щоб відмічати рутину й бачити прогрес.',
  routine: 'Рутина складається за результатами тесту. Зареєструйся й пройди тест.',
  reports: 'Місячні звіти про догляд доступні після реєстрації.',
};

// розділи, що відкриваються з профілю: у меню підсвічується «Профіль»
const FROM_PROFILE = ['routine', 'reports', 'support', 'rate'];

const SPARK =
  '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/></svg>';

export function renderSoon(root, id) {
  const page = PAGES[id];
  const active = FROM_PROFILE.includes(id) ? 'profile' : id;
  if (!getSession()?.id && PRIVATE[id]) {
    root.innerHTML = appShell(active, guestGate(page.title, PRIVATE[id]));
    return;
  }
  root.innerHTML = appShell(
    active,
    `<main class="soon-page page-x">
      <section class="glass soon-card">
        <span class="widget-ic">${SPARK}</span>
        <span class="soon">Скоро</span>
        <h1 class="display">${page.title}</h1>
        <p class="muted">${page.text}</p>
        <a class="btn btn-ghost" href="#home">На головну</a>
      </section>
    </main>`,
  );
  bindAppShell(root);
}
