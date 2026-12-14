// Підтримка LUMI / Contact Us (#271 — макет, #272 — адаптивність).
// Звернення: тема до 30 символів, повідомлення до 100 (FR-43, #275). Пошта підтримки (FR-44, #278).
// Писати можуть і гості — тоді email вводиться вручну.
import { getSession } from '../api/auth.js';
import { sendSupport, getSupportEmail } from '../api/pages.js';
import { appShell, bindAppShell } from '../components/app-nav.js';
import { icon, esc, pageHead, toast, errorText, fieldErrors } from '../components/ui.js';
import { isEmail } from '../utils/validate.js';
import '../styles/info-pages.css';

const LIMITS = { subject: 30, message: 100 };

export function renderContact(root) {
  const user = getSession();
  const logged = Boolean(user?.id);
  root.innerHTML = appShell(
    'profile',
    `<main class="app-page page-x">
      ${pageHead({
        title: 'Підтримка LUMI',
        sub: 'Щось не працює, є питання щодо даних чи ідея? Напиши нам — відповімо на email.',
        back: logged ? '#profile' : '#home',
        backText: logged ? 'Профіль' : 'Головна',
      })}
      <div class="cards two contact-cards">
        <section class="glass card span-2-lg" aria-labelledby="contact-title">
          <div class="card-head"><span class="card-ic">${icon('mail')}</span><h2 id="contact-title">Нове звернення</h2></div>
          <form class="form-grid" id="contact-form" novalidate>
            <div class="field">
              <label for="email">Твій email для відповіді</label>
              <input class="input" id="email" name="email" type="email" autocomplete="email" value="${esc(user?.email || '')}" placeholder="olena@example.com" />
              <p class="field-error" id="email-error"></p>
            </div>
            <div class="field">
              <label for="subject">Тема</label>
              <input class="input" id="subject" name="subject" maxlength="${LIMITS.subject}" placeholder="Наприклад: не працює тест" />
              <span class="counter" data-for="subject">0 / ${LIMITS.subject}</span>
              <p class="field-error" id="subject-error"></p>
            </div>
            <div class="field">
              <label for="message">Повідомлення</label>
              <textarea class="input" id="message" name="message" maxlength="${LIMITS.message}" rows="3" placeholder="Коротко опиши, що сталося"></textarea>
              <span class="counter" data-for="message">0 / ${LIMITS.message}</span>
              <p class="field-error" id="message-error"></p>
            </div>
            <div class="form-actions">
              <button class="btn btn-primary" type="submit">${icon('mail', 18)} Надіслати</button>
            </div>
          </form>
          <div class="sent-state" id="sent" hidden>
            <span class="empty-ic">${icon('check', 26)}</span>
            <b>Звернення надіслано</b>
            <p class="muted small">Ми відповімо на <span id="sent-email"></span>.</p>
            <button class="btn btn-ghost btn-sm" type="button" id="again">Написати ще</button>
          </div>
        </section>

        <aside class="glass card" aria-labelledby="mail-title">
          <div class="card-head"><span class="card-ic">${icon('info')}</span><h2 id="mail-title">Інші способи</h2></div>
          <p class="muted small">Можна написати напряму на пошту підтримки:</p>
          <a class="support-mail" id="support-mail" href="#">${icon('mail', 18)}<span>завантаження…</span></a>
          <p class="note">${icon('shield', 18)}<span>Питання про те, які дані зберігає LUMI і що йде в LUMI AI, — у
            <a href="#privacy-policy">Політиці обробки даних</a>.</span></p>
        </aside>
      </div>
    </main>`,
  );
  bindAppShell(root);

  getSupportEmail()
    .then(({ support_email: mail }) => {
      const a = root.querySelector('#support-mail');
      a.href = `mailto:${mail}`;
      a.querySelector('span').textContent = mail;
    })
    .catch(() => {
      root.querySelector('#support-mail span').textContent = 'Пошта недоступна — сервер не відповідає';
    });

  const form = root.querySelector('#contact-form');
  for (const name of Object.keys(LIMITS)) {
    const input = form[name];
    const counter = form.querySelector(`[data-for="${name}"]`);
    input.addEventListener('input', () => {
      counter.textContent = `${input.value.length} / ${LIMITS[name]}`;
      counter.classList.toggle('over', input.value.length >= LIMITS[name]);
    });
  }

  const setErr = (field, text) => {
    root.querySelector(`#${field}-error`).textContent = text || '';
    form[field].setAttribute('aria-invalid', text ? 'true' : 'false');
  };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = {
      email: form.email.value.trim(),
      subject: form.subject.value.trim(),
      message: form.message.value.trim(),
    };
    setErr('email', isEmail(body.email) ? '' : 'Введи коректний email');
    setErr('subject', body.subject ? '' : 'Вкажи тему');
    setErr('message', body.message ? '' : 'Напиши повідомлення');
    if (!isEmail(body.email) || !body.subject || !body.message) return;

    const btn = form.querySelector('button[type="submit"]');
    btn.disabled = true;
    try {
      await sendSupport(logged ? user.id : null, body);
      form.hidden = true;
      root.querySelector('#sent-email').textContent = body.email;
      root.querySelector('#sent').hidden = false;
    } catch (err) {
      const fields = fieldErrors(err);
      if (Object.keys(fields).length) Object.entries(fields).forEach(([k, v]) => form[k] && setErr(k, v));
      else toast(errorText(err), 'bad');
    } finally {
      btn.disabled = false;
    }
  });

  root.querySelector('#again').addEventListener('click', () => {
    form.subject.value = '';
    form.message.value = '';
    form.querySelectorAll('.counter').forEach((c) => (c.textContent = c.textContent.replace(/^\d+/, '0')));
    root.querySelector('#sent').hidden = true;
    form.hidden = false;
  });
}
