// Про нас / About Us (#284 — макет, #285 — адаптивність): статична сторінка про ідею продукту і команду (FR-46).
import { getSession } from '../api/auth.js';
import { appShell, bindAppShell } from '../components/app-nav.js';
import { icon, pageHead } from '../components/ui.js';
import '../styles/info-pages.css';

const FEATURES = [
  ['drop', 'Тест шкіри', '10 питань — і LUMI визначає тип і потреби шкіри.'],
  ['search', 'Аналіз складу', 'Пошук засобу за назвою, штрих-кодом чи фото й оцінка, чи підходить він тобі.'],
  ['list', 'Рутина', 'Ранковий і вечірній догляд з твоїх улюблених засобів і щоденні відмітки.'],
  ['chart', 'Прогрес', 'Серія днів, відсоток виконання і тренд стану шкіри.'],
  ['spark', 'LUMI AI', 'Поради й аналіз — лише за твоєю згодою і зі знеособленим профілем.'],
  ['users', 'Спільнота', 'Діліться результатами догляду в Share Profile.'],
];

const PRINCIPLES = [
  ['shield', 'Згода', 'Профіль шкіри йде в LUMI AI лише за окремою згодою, яку можна відкликати.'],
  ['lock', 'Мінімум даних', 'Ім’я, email і стать ніколи не передаються — тільки потрібні для поради поля.'],
  ['check', 'Перевірка', 'Кожен профіль перевіряється за JSON Schema перед передачею.'],
  ['file', 'Журнал аудиту', 'Хто, коли, які дані й кому передав — записується, адміністратор бачить журнал.'],
];

const TEAM = [
  ['Ганна Ярич', 'Бізнес-аналітик, Product Owner'],
  ['Дар’я Бурлай', 'Архітектор, проєкт-менеджер, розробник БД'],
  ['Анастасія Бурцьо', 'Бекенд-розробник, LUMI AI'],
  ['Аліна Слота', 'Фронтенд-розробник'],
  ['Софія Федорук', 'Scrum-майстер, тестувальник'],
];

const tile = ([ic, title, text]) => `
  <div class="about-tile">
    <span class="card-ic">${icon(ic)}</span>
    <b>${title}</b>
    <p class="muted small">${text}</p>
  </div>`;

export function renderAbout(root) {
  const logged = Boolean(getSession()?.id);
  root.innerHTML = appShell(
    'profile',
    `<main class="app-page page-x about-page">
      ${pageHead({ title: 'Про LUMI', back: logged ? '#profile' : '#home', backText: logged ? 'Профіль' : 'Головна' })}

      <section class="glass card about-hero">
        <p class="eyebrow">Clean code, clean face</p>
        <h2 class="about-lead">LUMI — персональний помічник з догляду за шкірою, який чесно поводиться з твоїми даними.</h2>
        <p class="muted">Ми зробили LUMI як командний проєкт з дисципліни «Проєктування інформаційних систем» у Львівській політехніці
          на тему «Data Governance by Design»: персональні поради для шкіри будуються на чутливих даних,
          тож керування ними закладене в архітектуру з першого дня.</p>
      </section>

      <section class="about-block" aria-labelledby="about-what">
        <h2 class="block-title" id="about-what">Що вміє LUMI</h2>
        <div class="about-grid">${FEATURES.map(tile).join('')}</div>
      </section>

      <section class="about-block" aria-labelledby="about-data">
        <h2 class="block-title" id="about-data">Як ми бережемо дані</h2>
        <div class="about-grid four">${PRINCIPLES.map(tile).join('')}</div>
        <a class="link-arrow" href="#privacy-policy">Детальніше в Політиці обробки даних ${icon('arrow', 16)}</a>
      </section>

      <section class="about-block" aria-labelledby="about-team">
        <h2 class="block-title" id="about-team">Команда</h2>
        <ul class="team-grid">
          ${TEAM.map(
            ([name, role]) => `
            <li class="glass team-card">
              <span class="avatar" aria-hidden="true">${name.charAt(0)}</span>
              <b>${name}</b>
              <span class="muted small">${role}</span>
            </li>`,
          ).join('')}
        </ul>
        <p class="muted small">Студентки групи ОІ-32, Національний університет «Львівська політехніка», 2026.</p>
      </section>
    </main>`,
  );
  bindAppShell(root);
}
