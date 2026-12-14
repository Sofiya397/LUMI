// Політика обробки даних LUMI — посилання з форми реєстрації і з Налаштувань.
// Тексти відповідають тому, що реально робить бекенд: які таблиці, які згоди,
// що йде в LUMI AI (skin_profile.py), журнал аудиту (audit.py), видалення акаунта.
import { appShell, bindAppShell } from '../components/app-nav.js';
import { icon, hashParams } from '../components/ui.js';

const SECTIONS = [
  {
    id: 'what',
    ic: 'list',
    title: 'Які дані ми збираємо',
    body: `
      <ul class="policy-list">
        <li><b>Акаунт:</b> ім’я, email і пароль (пароль зберігається лише як хеш bcrypt, у відкритому вигляді його не знає ніхто).
          Для входу через Google / Apple — ім’я та email від провайдера.</li>
        <li><b>Відповіді тесту шкіри:</b> вік, стать, тип і чутливість шкіри, проблеми, сон, перебування на сонці, догляд, бюджет.</li>
        <li><b>Догляд:</b> відмітки виконаних кроків рутини, улюблені засоби, складена рутина.</li>
        <li><b>Те, що ти публікуєш сама:</b> пости у Share Profile (фото й опис), звернення в підтримку, оцінка застосунку.</li>
        <li><b>Налаштування:</b> тема, мова, час нагадувань.</li>
      </ul>`,
  },
  {
    id: 'why',
    ic: 'spark',
    title: 'Навіщо',
    body: `<p>Щоб визначити тип шкіри, скласти рутину, рахувати серію днів і прогрес, показувати улюблені засоби
      та відповідати на звернення. Дані не продаються і не використовуються для реклами.</p>`,
  },
  {
    id: 'ai',
    ic: 'shield',
    title: 'Що передається в LUMI AI',
    body: `
      <p>Персональні поради, аналіз тесту, оцінку прогресу й рутину робить сервіс <b>LUMI AI</b>
        (працює на мовній моделі Google Gemini). Дані туди йдуть <b>лише якщо ти дала окрему згоду</b>
        «Передача профілю шкіри в LUMI AI». Її можна дати під час реєстрації або в Налаштуваннях і будь-коли відкликати.</p>
      <div class="policy-split">
        <div class="policy-box ok"><b>${icon('check', 16)} Передається</b>
          <p>знеособлений профіль шкіри: вікова група, тип і чутливість шкіри, проблеми, висипання, сон,
            сонце, поточний догляд, бюджет; для рутини — назви твоїх улюблених засобів.</p></div>
        <div class="policy-box bad"><b>${icon('close', 16)} Не передається ніколи</b>
          <p>ім’я, email, пароль, стать, id акаунта.</p></div>
      </div>
      <p>Перед передачею профіль перевіряється за JSON Schema, а кожна спроба — успішна чи відхилена —
        записується в журнал аудиту. Фото продукту для розпізнавання надсилається в LUMI AI лише на час запиту
        і не зберігається.</p>`,
  },
  {
    id: 'who',
    ic: 'users',
    title: 'Хто бачить твої дані',
    body: `<ul class="policy-list">
        <li><b>Ти</b> — усі свої дані.</li>
        <li><b>Інші користувачі</b> — лише пости, які ти сама опублікувала (ім’я і фото/опис поста).</li>
        <li><b>Адміністратор</b> — список акаунтів і журнал аудиту (хто, коли, які дані, кому передав, результат).
          Відповіді тесту й профіль шкіри адміністратор не бачить.</li>
      </ul>`,
  },
  {
    id: 'rights',
    ic: 'user',
    title: 'Твої права',
    body: `<ul class="policy-list">
        <li>Переглянути й змінити ім’я, email і пароль — у <a href="#settings">Налаштуваннях</a>.</li>
        <li>Надати або відкликати згоду на передачу профілю в LUMI AI — там само, у розділі «Конфіденційність».</li>
        <li>Видалити акаунт: разом з ним видаляються відповіді тесту, відмітки, улюблені, рутина, пости й оцінка.</li>
        <li>Поставити питання щодо даних — через <a href="#support">Підтримку LUMI</a>.</li>
      </ul>`,
  },
];

export function renderPrivacyPolicy(root) {
  root.innerHTML = appShell(
    '',
    `<main class="app-page page-x policy-page">
      <header class="page-head">
        <button class="back-chip" type="button" id="policy-back">${icon('arrowLeft', 18)}<span>Назад</span></button>
        <h1 class="display page-title">Політика обробки даних</h1>
        <p class="muted page-sub">Коротко і чесно: що LUMI зберігає, навіщо, що йде в LUMI AI і як цим керувати.
          LUMI — навчальний проєкт команди «Clean code, clean face», обробка відповідає Закону України
          «Про захист персональних даних».</p>
      </header>
      <nav class="policy-toc glass" aria-label="Зміст">
        ${SECTIONS.map((s) => `<a href="#privacy-policy?section=${s.id}" data-section="${s.id}">${s.title}</a>`).join('')}
      </nav>
      <div class="policy-sections">
        ${SECTIONS.map(
          (s) => `
          <section class="glass card policy-section" id="policy-${s.id}">
            <div class="card-head"><span class="card-ic">${icon(s.ic)}</span><h2>${s.title}</h2></div>
            ${s.body}
          </section>`,
        ).join('')}
      </div>
    </main>`,
  );
  bindAppShell(root);
  // відкрито з реєстрації в новій вкладці — історії немає, тоді просто на головну
  root.querySelector('#policy-back').addEventListener('click', () => {
    if (history.length > 1) history.back();
    else location.hash = 'home';
  });

  // перехід до розділу: #privacy-policy?section=ai
  const scrollTo = (id) => root.querySelector(`#policy-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const { section } = hashParams();
  if (section) requestAnimationFrame(() => scrollTo(section));
  root.querySelectorAll('[data-section]').forEach((a) =>
    a.addEventListener('click', (e) => {
      e.preventDefault();
      scrollTo(a.dataset.section);
    }),
  );
}
