// Налаштування (#233 — макет, #234 — адаптивність).
// Профіль і пароль (#237, FR-38), тема / мова / нагадування (#242, FR-39),
// керування згодами (UC-06, FR-09: #132), вихід (FR-40) і видалення акаунта (UC-10, FR-15).
import { getSession, saveSession, clearSession } from '../api/auth.js';
import {
  updateProfile,
  updatePassword,
  getSettings,
  updateSettings,
  getConsents,
  setConsent,
  deleteAccount,
} from '../api/pages.js';
import { appShell, bindAppShell, guestGate } from '../components/app-nav.js';
import { icon, esc, pageHead, toast, confirmDialog, formatDate, errorText, fieldErrors } from '../components/ui.js';
import { isEmail } from '../utils/validate.js';
import { navigate } from '../router.js';
import { applyTheme } from '../utils/theme.js';

function sectionCard(id, ic, title, body, sub = '') {
  return `
    <section class="glass card" id="${id}" aria-labelledby="${id}-title">
      <div class="card-head"><span class="card-ic">${icon(ic)}</span><h2 id="${id}-title">${title}</h2></div>
      ${sub ? `<p class="muted small">${sub}</p>` : ''}
      ${body}
    </section>`;
}

function view(user) {
  const profile = sectionCard(
    'set-profile',
    'user',
    'Профіль',
    `<form class="form-grid two" id="profile-form" novalidate>
      <div class="field">
        <label for="username">Ім’я</label>
        <input class="input" id="username" name="username" maxlength="50" autocomplete="name" value="${esc(user.username || '')}" />
        <p class="field-error" id="username-error"></p>
      </div>
      <div class="field">
        <label for="email">Email</label>
        <input class="input" id="email" name="email" type="email" autocomplete="email" value="${esc(user.email || '')}" />
        <p class="field-error" id="email-error"></p>
      </div>
      <div class="form-actions span-all">
        <button class="btn btn-primary btn-sm" type="submit">Зберегти</button>
        <span class="hint">Для акаунтів Google та Apple email змінюється у провайдера.</span>
      </div>
    </form>`,
  );

  const password = sectionCard(
    'set-password',
    'lock',
    'Пароль',
    `<form class="form-grid" id="password-form" novalidate>
      <div class="field">
        <label for="current_password">Поточний пароль</label>
        <input class="input" id="current_password" name="current_password" type="password" autocomplete="current-password" />
        <p class="field-error" id="current_password-error"></p>
      </div>
      <div class="form-grid two">
        <div class="field">
          <label for="new_password">Новий пароль</label>
          <input class="input" id="new_password" name="new_password" type="password" autocomplete="new-password" placeholder="Мінімум 6 символів" />
          <p class="field-error" id="new_password-error"></p>
        </div>
        <div class="field">
          <label for="repeat_password">Повтори пароль</label>
          <input class="input" id="repeat_password" name="repeat_password" type="password" autocomplete="new-password" />
          <p class="field-error" id="repeat_password-error"></p>
        </div>
      </div>
      <div class="form-actions"><button class="btn btn-primary btn-sm" type="submit">Змінити пароль</button></div>
    </form>`,
  );

  const look = sectionCard(
    'set-look',
    'palette',
    'Оформлення і мова',
    `<div class="field">
      <span class="label-like">Тема</span>
      <div class="segmented" role="radiogroup" aria-label="Тема" id="theme-group">
        <button type="button" data-theme="light" role="radio">${icon('sun', 16)} Світла</button>
        <button type="button" data-theme="dark" role="radio">${icon('moon', 16)} Темна</button>
        <button type="button" data-theme="system" role="radio">Як у системі</button>
      </div>
    </div>
    <div class="field">
      <label for="language">Мова</label>
      <select class="input" id="language">
        <option value="uk">Українська</option>
        <option value="en">English</option>
      </select>
      <p class="hint">Вибір зберігається в акаунті; англійська версія інтерфейсу — у планах.</p>
    </div>`,
  );

  const reminders = sectionCard(
    'set-reminders',
    'bell',
    'Нагадування про догляд',
    `<label class="switch-row">
      <span class="switch-text"><b>Нагадувати про рутину</b><span class="muted small">Вранці й увечері у вибраний час</span></span>
      <span class="switch"><input type="checkbox" id="reminders_enabled" /><span></span></span>
    </label>
    <div class="form-grid two">
      <div class="field">
        <label for="morning_time">${icon('sun', 14)} Ранок</label>
        <input class="input" type="time" id="morning_time" />
      </div>
      <div class="field">
        <label for="evening_time">${icon('moon', 14)} Вечір</label>
        <input class="input" type="time" id="evening_time" />
      </div>
    </div>
    <p class="field-error" id="settings-error"></p>
    <div class="form-actions"><button class="btn btn-primary btn-sm" type="button" id="save-reminders">Зберегти час</button></div>`,
  );

  const privacy = sectionCard(
    'set-privacy',
    'shield',
    'Конфіденційність і згоди',
    `<label class="switch-row">
      <span class="switch-text">
        <b>Обробка персональних даних</b>
        <span class="muted small">Обов’язкова, щоб акаунт працював. Щоб її відкликати — видали акаунт.</span>
        <span class="hint" id="dp-date"></span>
      </span>
      <span class="switch"><input type="checkbox" id="consent-dp" checked disabled /><span></span></span>
    </label>
    <label class="switch-row">
      <span class="switch-text">
        <b>Передача профілю шкіри в LUMI AI</b>
        <span class="muted small">Знеособлений профіль (без імені, email і статі) для аналізу тесту, порад, рутини й прогресу.
          Без цієї згоди AI-функції не працюють.</span>
        <span class="hint" id="ai-date"></span>
      </span>
      <span class="switch"><input type="checkbox" id="consent-ai" /><span></span></span>
    </label>
    <a class="link-arrow" href="#privacy-policy">Політика обробки даних ${icon('arrow', 16)}</a>`,
    'Кожна зміна згоди записується в журнал аудиту.',
  );

  const account = sectionCard(
    'set-account',
    'logout',
    'Акаунт',
    `<div class="form-actions">
      <button class="btn btn-ghost" type="button" data-logout>${icon('logout', 18)} Вийти з акаунта</button>
      <button class="btn btn-danger" type="button" id="delete-account">${icon('trash', 18)} Видалити акаунт</button>
    </div>
    <p class="muted small">Разом з акаунтом назавжди видаляться відповіді тесту, відмітки рутини, улюблені, пости й оцінка.</p>`,
  );

  return `
    <main class="app-page page-x">
      ${pageHead({ title: 'Налаштування', sub: 'Профіль, пароль, вигляд застосунку, нагадування і твої згоди.', back: '#profile', backText: 'Профіль' })}
      <div class="cards two settings-cards">
        ${profile}
        ${password}
        ${look}
        ${reminders}
        ${privacy}
        ${account}
      </div>
    </main>`;
}

export function renderSettings(root) {
  const user = getSession();
  if (!user?.id) {
    root.innerHTML = appShell(
      'profile',
      guestGate('Налаштування', 'Налаштування зберігаються в акаунті. Зареєструйся, щоб змінювати їх.'),
    );
    return;
  }
  root.innerHTML = appShell('profile', view(user));
  bindAppShell(root);

  bindProfile(root, user);
  bindPassword(root, user);
  bindLook(root, user);
  bindConsents(root, user);
  bindDelete(root, user);
}

function setErr(root, field, text) {
  const el = root.querySelector(`#${field}-error`);
  if (el) el.textContent = text || '';
  root.querySelector(`#${field}`)?.setAttribute('aria-invalid', text ? 'true' : 'false');
}

function busy(btn, on) {
  btn.disabled = on;
}

function bindProfile(root, user) {
  const form = root.querySelector('#profile-form');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const username = form.username.value.trim();
    const email = form.email.value.trim();
    setErr(root, 'username', username ? '' : 'Введи своє ім’я');
    setErr(root, 'email', isEmail(email) ? '' : 'Введи коректний email');
    if (!username || !isEmail(email)) return;
    const btn = form.querySelector('button');
    busy(btn, true);
    try {
      const data = await updateProfile(user.id, { username, email });
      saveSession({ ...getSession(), username: data.username, email: data.email });
      toast('Профіль оновлено');
    } catch (err) {
      const fields = fieldErrors(err);
      if (fields.username || fields.email) {
        setErr(root, 'username', fields.username);
        setErr(root, 'email', fields.email);
      } else toast(errorText(err), 'bad');
    } finally {
      busy(btn, false);
    }
  });
}

function bindPassword(root, user) {
  const form = root.querySelector('#password-form');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const current = form.current_password.value;
    const next = form.new_password.value;
    const repeat = form.repeat_password.value;
    const tooLong = new TextEncoder().encode(next).length > 72;
    setErr(root, 'current_password', current ? '' : 'Введи поточний пароль');
    setErr(root, 'new_password', next.length < 6 ? 'Пароль — мінімум 6 символів' : tooLong ? 'Пароль занадто довгий' : '');
    setErr(root, 'repeat_password', repeat !== next ? 'Паролі не збігаються' : '');
    if (!current || next.length < 6 || tooLong || repeat !== next) return;
    const btn = form.querySelector('button');
    busy(btn, true);
    try {
      await updatePassword(user.id, { current_password: current, new_password: next });
      form.reset();
      toast('Пароль змінено');
    } catch (err) {
      if (err.status === 400) setErr(root, 'current_password', errorText(err));
      else toast(errorText(err), 'bad');
    } finally {
      busy(btn, false);
    }
  });
}

async function bindLook(root, user) {
  const themeGroup = root.querySelector('#theme-group');
  const language = root.querySelector('#language');
  const reminders = root.querySelector('#reminders_enabled');
  const morning = root.querySelector('#morning_time');
  const evening = root.querySelector('#evening_time');

  const markTheme = (theme) =>
    themeGroup.querySelectorAll('button').forEach((b) => {
      b.classList.toggle('on', b.dataset.theme === theme);
      b.setAttribute('aria-checked', String(b.dataset.theme === theme));
    });

  let settings;
  try {
    settings = await getSettings(user.id);
  } catch (err) {
    toast(errorText(err), 'bad');
    return;
  }
  markTheme(settings.theme);
  applyTheme(settings.theme);
  language.value = settings.language;
  reminders.checked = settings.reminders_enabled;
  morning.value = settings.morning_time;
  evening.value = settings.evening_time;
  const syncTimes = () => {
    morning.disabled = evening.disabled = !reminders.checked;
  };
  syncTimes();

  const save = async (patch, okText) => {
    try {
      settings = await updateSettings(user.id, patch);
      root.querySelector('#settings-error').textContent = '';
      if (okText) toast(okText);
      return true;
    } catch (err) {
      const fields = fieldErrors(err);
      root.querySelector('#settings-error').textContent = fields.morning_time || fields.evening_time || errorText(err);
      return false;
    }
  };

  themeGroup.addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-theme]');
    if (!btn) return;
    markTheme(btn.dataset.theme);
    applyTheme(btn.dataset.theme);
    await save({ theme: btn.dataset.theme }, 'Тему змінено');
  });
  language.addEventListener('change', () => save({ language: language.value }, 'Мову збережено'));
  reminders.addEventListener('change', async () => {
    syncTimes();
    await save({ reminders_enabled: reminders.checked }, reminders.checked ? 'Нагадування увімкнено' : 'Нагадування вимкнено');
  });
  root.querySelector('#save-reminders').addEventListener('click', () =>
    save({ morning_time: morning.value, evening_time: evening.value }, 'Час нагадувань збережено'),
  );
}

async function bindConsents(root, user) {
  const ai = root.querySelector('#consent-ai');
  const show = (data) => {
    const dp = data.data_processing || {};
    const aiData = data.ai_profile_sharing || {};
    ai.checked = Boolean(aiData.granted);
    root.querySelector('#dp-date').textContent = dp.changed_at ? `Надано ${formatDate(dp.changed_at, true)}` : '';
    root.querySelector('#ai-date').textContent = aiData.changed_at
      ? `${aiData.granted ? 'Надано' : 'Відкликано'} ${formatDate(aiData.changed_at, true)}`
      : 'Ще не надавалась';
  };
  try {
    show(await getConsents(user.id));
  } catch (err) {
    toast(errorText(err), 'bad');
  }
  ai.addEventListener('change', async () => {
    const want = ai.checked;
    if (!want) {
      const ok = await confirmDialog({
        title: 'Відкликати згоду?',
        text: 'LUMI AI більше не отримуватиме твій профіль: аналіз тесту, поради дня, рутина з улюблених і оцінка прогресу перестануть працювати.',
        ok: 'Відкликати',
      });
      if (!ok) {
        ai.checked = true;
        return;
      }
    }
    ai.disabled = true;
    try {
      await setConsent(user.id, 'ai_profile_sharing', want);
      show(await getConsents(user.id));
      toast(want ? 'Згоду надано' : 'Згоду відкликано');
    } catch (err) {
      ai.checked = !want;
      toast(errorText(err), 'bad');
    } finally {
      ai.disabled = false;
    }
  });
}

function bindDelete(root, user) {
  root.querySelector('#delete-account').addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: 'Видалити акаунт назавжди?',
      text: 'Відповіді тесту, відмітки, улюблені, рутина, пости й оцінка будуть видалені. Скасувати це неможливо.',
      ok: 'Видалити',
      danger: true,
    });
    if (!ok) return;
    try {
      await deleteAccount(user.id);
      clearSession();
      toast('Акаунт видалено');
      navigate('welcome');
    } catch (err) {
      toast(errorText(err), 'bad');
    }
  });
}
