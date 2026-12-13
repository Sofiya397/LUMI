// Оцінка сервісу / Rate Us (#279 — макет, #280 — адаптивність).
// Одна оцінка 1–5 зірок на користувача з відгуком до 30 символів, її можна змінити (FR-45, #283).
import { getSession } from '../api/auth.js';
import { saveRating, getMyRating } from '../api/pages.js';
import { appShell, bindAppShell, guestGate } from '../components/app-nav.js';
import { icon, pageHead, formatDate, toast, errorText } from '../components/ui.js';
import '../styles/info-pages.css';

const LABELS = ['', 'Погано', 'Так собі', 'Нормально', 'Добре', 'Чудово!'];
const MAX_REVIEW = 30;

export function renderRate(root) {
  const user = getSession();
  if (!user?.id) {
    root.innerHTML = appShell('profile', guestGate('Оцінка сервісу', 'Оцінити LUMI можна після реєстрації — одна оцінка на акаунт.'));
    return;
  }

  root.innerHTML = appShell(
    'profile',
    `<main class="app-page page-x rate-page">
      ${pageHead({ title: 'Оцінка сервісу', sub: 'Розкажи, як тобі LUMI — це допоможе зробити його кращим.', back: '#profile', backText: 'Профіль' })}
      <section class="glass card rate-card" aria-labelledby="rate-title">
        <h2 class="rate-q" id="rate-title">Як тобі LUMI?</h2>
        <form id="rate-form" novalidate>
          <fieldset class="stars" aria-describedby="stars-label">
            <legend class="sr-only">Оцінка від 1 до 5 зірок</legend>
            ${[1, 2, 3, 4, 5]
              .map(
                (n) => `<label class="star" title="${LABELS[n]}">
                  <input type="radio" name="stars" value="${n}" aria-label="${n} з 5 — ${LABELS[n]}" />
                  ${icon('star', 40)}
                </label>`,
              )
              .join('')}
          </fieldset>
          <p class="stars-label" id="stars-label" aria-live="polite">Обери від 1 до 5 зірок</p>
          <div class="field">
            <label for="review">Відгук (необов’язково)</label>
            <input class="input" id="review" name="review" maxlength="${MAX_REVIEW}" placeholder="Коротко, до ${MAX_REVIEW} символів" />
            <span class="counter" id="review-counter">0 / ${MAX_REVIEW}</span>
          </div>
          <p class="field-error" id="rate-error"></p>
          <button class="btn btn-primary btn-block" type="submit">Надіслати оцінку</button>
        </form>
        <p class="muted small rate-prev" id="rate-prev" hidden></p>
      </section>
    </main>`,
  );
  bindAppShell(root);

  const form = root.querySelector('#rate-form');
  const label = root.querySelector('#stars-label');
  const review = form.review;
  const counter = root.querySelector('#review-counter');
  const prev = root.querySelector('#rate-prev');
  const submit = form.querySelector('button[type="submit"]');

  const paint = (n) => {
    form.querySelectorAll('.star').forEach((s, i) => s.classList.toggle('on', i < n));
    label.textContent = n ? `${n} з 5 — ${LABELS[n]}` : 'Обери від 1 до 5 зірок';
  };
  const selected = () => Number(form.querySelector('input[name="stars"]:checked')?.value || 0);

  form.querySelectorAll('.star').forEach((s, i) => {
    s.addEventListener('mouseenter', () => paint(i + 1));
    s.addEventListener('mouseleave', () => paint(selected()));
  });
  form.addEventListener('change', () => {
    paint(selected());
    root.querySelector('#rate-error').textContent = '';
  });
  review.addEventListener('input', () => {
    counter.textContent = `${review.value.length} / ${MAX_REVIEW}`;
  });

  const showPrev = (r) => {
    prev.hidden = false;
    prev.textContent = `Твоя оцінка від ${formatDate(r.updated_at)}: ${r.stars} з 5${r.review ? ` — «${r.review}»` : ''}. Можеш змінити її будь-коли.`;
    submit.textContent = 'Оновити оцінку';
  };

  getMyRating(user.id)
    .then((r) => {
      form.querySelector(`input[value="${r.stars}"]`).checked = true;
      review.value = r.review || '';
      counter.textContent = `${review.value.length} / ${MAX_REVIEW}`;
      paint(r.stars);
      showPrev(r);
    })
    .catch(() => {
      /* 404 — ще не оцінювала */
    });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const stars = selected();
    if (!stars) {
      root.querySelector('#rate-error').textContent = 'Обери кількість зірок';
      return;
    }
    submit.disabled = true;
    try {
      const data = await saveRating(user.id, { stars, review: review.value.trim() });
      toast(data.message || 'Дякуємо за оцінку!');
      showPrev({ ...data, updated_at: new Date().toISOString().slice(0, 10) });
    } catch (err) {
      root.querySelector('#rate-error').textContent = errorText(err);
    } finally {
      submit.disabled = false;
    }
  });
}
