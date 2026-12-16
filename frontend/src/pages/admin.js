// Адмін-панель (#287 — макет, #288 — адаптивність). Доступ лише з роллю admin (FR-47, #130).
// Вхід адміністратора (#290): #admin без сесії показує окрему форму входу; акаунт без ролі admin не пускає.
// Адміністратор не користується застосунком як звичайний користувач: після входу він бачить лише
// цей кабінет (роутер перекидає з будь-якої сторінки застосунку сюди).
// Окремий «кабінет адміністратора»: власне бічне меню (на телефоні — меню-стрічка зверху),
// розділи відкриваються за адресою #admin?tab=… (працює «Назад» у браузері).
// Розділи:
// - Огляд: ключові цифри, останні події аудиту, нові пости і відгуки
// - Користувачі (#130): пошук, блокування/розблокування і видалення (FR-50, #300)
// - Журнал аудиту з фільтрами (#131)
// - Продукти: пошук, додавання, редагування, видалення (FR-48, #294)
// - Оцінки: середня, розподіл зірок, відгуки (FR-49, #297)
// - Модерація: пости спільноти з видаленням (FR-50, #300)
// - Підтримка: зміна email, на який приходять звернення (FR-44, #303)
import { getSession, loginUser, saveSession, clearSession } from '../api/auth.js';
import {
  updateProfile,
  updatePassword,
  adminUsers,
  adminAudit,
  adminRatingStats,
  adminBlockUser,
  adminDeleteUser,
  adminDeletePost,
  adminCreateProduct,
  adminUpdateProduct,
  adminDeleteProduct,
  adminSetSupportEmail,
  getSupportEmail,
  getFeed,
  searchProducts,
  getProduct,
} from '../api/pages.js';
import { fileUrl } from '../api/client.js';
import { appShell, bindAppShell } from '../components/app-nav.js';
import { icon, esc, emptyState, skeletonRows, errorText, formatDate, apiMissing, toast, confirmDialog, fieldErrors, hashParams } from '../components/ui.js';
import '../styles/community.css';

const SECTIONS = [
  ['overview', 'chart', 'Огляд', 'Ключові цифри й останні події'],
  ['users', 'users', 'Користувачі', 'Пошук, блокування, видалення'],
  ['products', 'drop', 'Продукти', 'Каталог засобів'],
  ['posts', 'image', 'Модерація', 'Пости спільноти'],
  ['ratings', 'star', 'Оцінки', 'Відгуки про LUMI'],
  ['audit', 'file', 'Журнал аудиту', 'Хто, що і коли зробив'],
  ['support', 'mail', 'Налаштування', 'Email підтримки'],
  ['account', 'user', 'Мій акаунт', 'Ім’я, email, пароль'],
];

const ACTIONS = {
  register: 'Реєстрація',
  login: 'Вхід',
  consent_granted: 'Згоду надано',
  consent_revoked: 'Згоду відкликано',
  quiz_saved: 'Тест збережено',
  profile_shared: 'Профіль передано в LUMI AI',
  profile_updated: 'Профіль змінено',
  password_changed: 'Пароль змінено',
  audit_viewed: 'Перегляд журналу',
  user_deleted: 'Користувача видалено',
  user_blocked: 'Користувача заблоковано',
  user_unblocked: 'Користувача розблоковано',
  post_deleted: 'Пост видалено',
  product_created: 'Продукт додано',
  product_updated: 'Продукт змінено',
  product_deleted: 'Продукт видалено',
  settings_updated: 'Налаштування змінено',
};
// дії, за якими бекенд дозволяє фільтрувати журнал (audit.ACTIONS)
const FILTERABLE = ['register', 'login', 'consent_granted', 'consent_revoked', 'quiz_saved', 'profile_shared', 'audit_viewed', 'user_deleted', 'profile_updated', 'password_changed'];
const RESULTS = { success: ['ok', 'Успіх'], denied: ['bad', 'Відмовлено'], error: ['bad', 'Помилка'], invalid: ['bad', 'Невалідно'] };

const SHOW = {
  overview: showOverview,
  users: showUsers,
  audit: showAudit,
  products: showProducts,
  ratings: showRatings,
  posts: showModeration,
  support: showSupport,
  account: showAccount,
};

export function renderAdmin(root) {
  const user = getSession();
  if (!user?.id) {
    renderAdminLogin(root);
    return;
  }
  if (user.role !== 'admin') {
    root.innerHTML = appShell(
      'admin',
      `<main class="app-page page-x">
        <section class="glass card">${emptyState({
          ic: 'lock',
          title: 'Доступ лише для адміністраторів',
          text: `Акаунт ${esc(user.email || user.username || '')} не має ролі admin. Реєстрація адміністратора неможлива — роль видає команда LUMI.`,
          actions: '<button class="btn btn-primary btn-sm" type="button" id="switch">Увійти як адміністратор</button><a class="btn btn-ghost btn-sm" href="#home">На головну</a>',
        })}</section>
      </main>`,
    );
    bindAppShell(root);
    root.querySelector('#switch').addEventListener('click', () => {
      clearSession();
      renderAdminLogin(root);
    });
    return;
  }

  const tab = SHOW[hashParams().tab] ? hashParams().tab : 'overview';
  const [, , title, sub] = SECTIONS.find((x) => x[0] === tab);
  root.innerHTML = adminShell(
    tab,
    user,
    `<header class="admin-head">
      <div>
        <p class="eyebrow">Адмін-панель LUMI</p>
        <h1 class="display admin-title">${title}</h1>
        <p class="muted small">${sub}</p>
      </div>
    </header>
    <section class="glass card admin-panel" id="panel" aria-live="polite">${skeletonRows(5)}</section>`,
  );
  root.querySelectorAll('[data-admin-logout]').forEach((b) =>
    b.addEventListener('click', () => {
      clearSession();
      location.hash = 'admin';
    }),
  );
  SHOW[tab](root.querySelector('#panel'), user);
}

// Оболонка адмінки: своє меню замість меню застосунку
function adminShell(active, user, content) {
  const links = SECTIONS.map(
    ([id, ic, label]) =>
      `<a class="adm-link${id === active ? ' on' : ''}" href="#admin?tab=${id}"${id === active ? ' aria-current="page"' : ''}>${icon(ic, 18)}<span>${label}</span></a>`,
  ).join('');
  const name = user.username || user.email || 'Адміністратор';
  return `
    <div class="admin-shell">
      <aside class="adm-side glass" aria-label="Меню адмін-панелі">
        <a class="adm-brand" href="#admin?tab=overview"><img src="/logo.svg" width="32" height="32" alt="" /><b>LUMI</b><span>admin</span></a>
        <nav class="adm-links">${links}</nav>
        <div class="adm-user">
          <span class="avatar" aria-hidden="true">${esc(name.charAt(0).toUpperCase())}</span>
          <span class="grow"><b>${esc(name)}</b><span class="muted small">Адміністратор</span></span>
        </div>
        <div class="adm-foot">
          <button class="btn btn-ghost btn-sm" type="button" data-admin-logout>${icon('logout', 16)} Вийти</button>
        </div>
      </aside>
      <div class="adm-topbar glass">
        <a class="adm-brand" href="#admin?tab=overview"><img src="/logo.svg" width="28" height="28" alt="" /><b>LUMI</b><span>admin</span></a>
        <button class="btn btn-ghost btn-sm icon-only" type="button" data-admin-logout aria-label="Вийти">${icon('logout', 16)}</button>
      </div>
      <nav class="adm-chips" aria-label="Розділи адмін-панелі">${links}</nav>
      <main class="adm-main page-x">${content}</main>
    </div>`;
}

// ---------- огляд ----------
async function showOverview(panel, admin) {
  panel.classList.add('overview');
  panel.innerHTML = `
    <div class="kpis" id="kpis">${skeletonRows(2)}</div>
    <div class="cards two">
      <section class="ov-block"><div class="card-head"><h2>Останні події</h2><a class="link-arrow" href="#admin?tab=audit">Журнал ${icon('arrow', 14)}</a></div><div id="ov-audit">${skeletonRows(4)}</div></section>
      <section class="ov-block"><div class="card-head"><h2>Нові пости</h2><a class="link-arrow" href="#admin?tab=posts">Модерація ${icon('arrow', 14)}</a></div><div id="ov-posts">${skeletonRows(3)}</div></section>
    </div>
    <section class="ov-block"><div class="card-head"><h2>Останні відгуки</h2><a class="link-arrow" href="#admin?tab=ratings">Усі оцінки ${icon('arrow', 14)}</a></div><div id="ov-reviews">${skeletonRows(2)}</div></section>`;

  const [usersR, ratingsR, auditR, postsR] = await Promise.allSettled([
    adminUsers(admin.id),
    adminRatingStats(admin.id),
    adminAudit(admin.id, { limit: 200 }), // один запит: кожен перегляд журналу теж пишеться в аудит
    getFeed(1, 6),
  ]);
  const shortDate = (v) =>
    v ? new Date(v.replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(v) ? '' : 'Z')).toLocaleString('uk-UA', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
  const recent = auditR.value?.items?.slice(0, 8) || [];
  const denied = auditR.value ? auditR.value.items.filter((r) => r.result === 'denied').length : null;
  const users = usersR.value || [];
  const blocked = users.filter((u) => u.is_blocked).length;
  const weekAgo = Date.now() - 7 * 864e5;
  const newUsers = users.filter((u) => u.created_at && new Date(u.created_at.replace(' ', 'T')) > weekAgo).length;
  const kpi = (ic, value, label, href, tone = '') => `
    <a class="kpi glass ${tone}" href="${href}">
      <span class="card-ic">${icon(ic)}</span>
      <b>${value}</b>
      <span class="muted small">${label}</span>
    </a>`;
  panel.querySelector('#kpis').innerHTML = [
    kpi('users', usersR.value ? users.length : '—', `користувачів · +${newUsers} за тиждень`, '#admin?tab=users'),
    kpi('lock', usersR.value ? blocked : '—', 'заблоковано', '#admin?tab=users'),
    kpi('star', ratingsR.value?.count ? `${ratingsR.value.average.toFixed(1)} ★` : '—', `середня оцінка · ${ratingsR.value?.count ?? 0} відгуків`, '#admin?tab=ratings'),
    kpi('shield', denied ?? '—', 'відмов у доступі (останні 200 подій)', '#admin?tab=audit', denied ? 'warn' : ''),
  ].join('');

  panel.querySelector('#ov-audit').innerHTML = recent.length
    ? `<ul class="ov-list">${recent
        .map((r) => {
          const [tone, label] = RESULTS[r.result] || ['muted', r.result];
          return `<li><span class="badge ${tone}">${esc(label)}</span><span class="grow small"><b>${esc(ACTIONS[r.action] || r.action)}</b> · id ${r.actor_id ?? '—'}</span><span class="muted small nowrap">${shortDate(r.created_at)}</span></li>`;
        })
        .join('')}</ul>`
    : `<p class="muted small">${auditR.reason ? errorText(auditR.reason) : 'Подій ще немає.'}</p>`;

  const posts = postsR.value?.posts || [];
  panel.querySelector('#ov-posts').innerHTML = posts.length
    ? `<div class="ov-posts">${posts
        .map((p) => `<a href="#admin?tab=posts" title="${esc(p.author?.name || '')}: ${esc(p.description || '')}"><img src="${esc(fileUrl(p.image_url))}" alt="" loading="lazy" /></a>`)
        .join('')}</div>`
    : '<p class="muted small">Постів ще немає.</p>';

  const reviews = (ratingsR.value?.reviews || []).slice(0, 3);
  panel.querySelector('#ov-reviews').innerHTML = reviews.length
    ? `<ul class="ov-list">${reviews
        .map((r) => `<li>${stars(r.stars)}<span class="grow small"><b>${esc(r.username)}</b> ${esc(r.review || '')}</span><span class="muted small nowrap">${shortDate(r.updated_at)}</span></li>`)
        .join('')}</ul>`
    : '<p class="muted small">Відгуків ще немає.</p>';
}

async function showUsers(panel, admin) {
  panel.innerHTML = skeletonRows(5);
  try {
    const users = await adminUsers(admin.id);
    const admins = users.filter((u) => u.role === 'admin').length;
    const hasBlockedField = users.some((u) => 'is_blocked' in u);
    panel.innerHTML = `
      <div class="card-head">
        <h2>Користувачі</h2>
        <span class="badge">${users.length} усього</span>
        <span class="badge muted">${admins} адмін.</span>
      </div>
      <div class="users-tools">
        <label class="search-box">${icon('search', 18)}<input class="input" id="filter" type="search" placeholder="Пошук за ім’ям або email" aria-label="Пошук користувачів" /></label>
        <div class="segmented" role="group" aria-label="Фільтр">
          <button type="button" class="on" data-show="all">Усі</button>
          <button type="button" data-show="user">Користувачі</button>
          <button type="button" data-show="admin">Адміни</button>
          ${hasBlockedField ? '<button type="button" data-show="blocked">Заблоковані</button>' : ''}
        </div>
      </div>
      <div class="table-wrap">
        <table class="table stack">
          <thead><tr><th>ID</th><th>Ім’я</th><th>Email</th><th>Роль</th>${hasBlockedField ? '<th>Статус</th>' : ''}<th>Зареєстровано</th><th><span class="sr-only">Дії</span></th></tr></thead>
          <tbody>
            ${users
              .map(
                (u) => `
              <tr class="${u.is_blocked ? 'row-blocked' : ''}" data-role="${u.role}" data-blocked="${u.is_blocked ? 1 : 0}" data-search="${esc(`${u.username} ${u.email}`.toLowerCase())}">
                <td data-label="ID">${u.id}</td>
                <td data-label="Ім’я"><b>${esc(u.username)}</b></td>
                <td data-label="Email">${esc(u.email)}</td>
                <td data-label="Роль"><span class="badge ${u.role === 'admin' ? '' : 'muted'}">${u.role === 'admin' ? 'Адмін' : 'Користувач'}</span></td>
                ${hasBlockedField ? `<td data-label="Статус" class="status-cell"><span class="badge ${u.is_blocked ? 'bad' : 'ok'}">${u.is_blocked ? 'Заблокований' : 'Активний'}</span></td>` : ''}
                <td data-label="Зареєстровано">${formatDate(u.created_at)}</td>
                <td class="row-actions" data-label="Дії">${
                  u.role === 'admin'
                    ? ''
                    : `<button class="btn btn-ghost btn-sm" type="button" data-block="${u.id}" data-blocked="${u.is_blocked ? 1 : 0}">${u.is_blocked ? 'Розблокувати' : 'Заблокувати'}</button>
                       <button class="btn btn-ghost btn-sm btn-danger icon-only" type="button" data-delete-user="${u.id}" aria-label="Видалити ${esc(u.username)}">${icon('trash', 16)}</button>`
                }</td>
              </tr>`,
              )
              .join('')}
          </tbody>
        </table>
      </div>`;
    let show = 'all';
    const applyFilter = () => {
      const v = panel.querySelector('#filter').value.trim().toLowerCase();
      panel.querySelectorAll('tbody tr').forEach((tr) => {
        const byText = !v || tr.dataset.search.includes(v);
        const byKind = show === 'all' || (show === 'blocked' ? tr.dataset.blocked === '1' : tr.dataset.role === show);
        tr.hidden = !(byText && byKind);
      });
    };
    panel.querySelector('#filter').addEventListener('input', applyFilter);
    panel.querySelectorAll('[data-show]').forEach((b) =>
      b.addEventListener('click', () => {
        show = b.dataset.show;
        panel.querySelectorAll('[data-show]').forEach((x) => x.classList.toggle('on', x === b));
        applyFilter();
      }),
    );
    panel.querySelector('tbody').addEventListener('click', async (e) => {
      const block = e.target.closest('[data-block]');
      const del = e.target.closest('[data-delete-user]');
      if (block) {
        const willBlock = block.dataset.blocked !== '1';
        const name = block.closest('tr').querySelector('b').textContent;
        if (willBlock && !(await confirmDialog({ title: `Заблокувати ${name}?`, text: 'Користувач не зможе увійти, його пости зникнуть зі стрічки. Розблокувати можна будь-коли.', ok: 'Заблокувати', danger: true }))) return;
        block.disabled = true;
        try {
          const r = await adminBlockUser(admin.id, block.dataset.block, willBlock);
          block.dataset.blocked = r.is_blocked ? '1' : '0';
          block.textContent = r.is_blocked ? 'Розблокувати' : 'Заблокувати';
          const tr = block.closest('tr');
          tr.classList.toggle('row-blocked', r.is_blocked);
          tr.dataset.blocked = r.is_blocked ? '1' : '0';
          const st = tr.querySelector('.status-cell .badge');
          if (st) {
            st.className = `badge ${r.is_blocked ? 'bad' : 'ok'}`;
            st.textContent = r.is_blocked ? 'Заблокований' : 'Активний';
          }
          toast(r.is_blocked ? `${name} заблоковано` : `${name} розблоковано`);
        } catch (err) {
          toast(errorText(err), 'bad');
        } finally {
          block.disabled = false;
        }
      }
      if (del) {
        const row = del.closest('tr');
        const name = row.querySelector('b').textContent;
        if (!(await confirmDialog({ title: `Видалити ${name}?`, text: 'Акаунт і всі дані користувача (тест, рутина, улюблені, пости) буде видалено назавжди.', ok: 'Видалити', danger: true }))) return;
        try {
          await adminDeleteUser(admin.id, del.dataset.deleteUser);
          row.remove();
          toast(`${name} видалено`);
        } catch (err) {
          toast(errorText(err), 'bad');
        }
      }
    });
  } catch (err) {
    panel.innerHTML = emptyState({ ic: 'warn', title: 'Не вдалося завантажити', text: errorText(err) });
  }
}

async function showAudit(panel, admin) {
  panel.innerHTML = `
    <div class="card-head"><h2>Журнал аудиту</h2><span class="badge" id="audit-count">…</span></div>
    <form class="form-grid audit-filters" id="filters">
      <div class="field">
        <label for="f-action">Дія</label>
        <select class="input" id="f-action"><option value="">Усі</option>${FILTERABLE.map((k) => `<option value="${k}">${ACTIONS[k]}</option>`).join('')}</select>
      </div>
      <div class="field">
        <label for="f-result">Результат</label>
        <select class="input" id="f-result"><option value="">Усі</option>${Object.entries(RESULTS)
          .map(([k, [, v]]) => `<option value="${k}">${v}</option>`)
          .join('')}</select>
      </div>
      <div class="field">
        <label for="f-actor">ID користувача</label>
        <input class="input" id="f-actor" type="number" min="1" placeholder="Будь-який" />
      </div>
    </form>
    <div id="audit">${skeletonRows(5)}</div>`;

  const form = panel.querySelector('#filters');
  const load = async () => {
    const box = panel.querySelector('#audit');
    box.innerHTML = skeletonRows(5);
    try {
      const data = await adminAudit(admin.id, {
        action: form.querySelector('#f-action').value,
        result: form.querySelector('#f-result').value,
        actor_id: form.querySelector('#f-actor').value,
        limit: 200,
      });
      panel.querySelector('#audit-count').textContent = `${data.count} записів`;
      box.innerHTML = data.items.length
        ? `<div class="table-wrap"><table class="table stack">
            <thead><tr><th>Час</th><th>Хто</th><th>Дія</th><th>Дані</th><th>Кому</th><th>Результат</th></tr></thead>
            <tbody>${data.items
              .map((r) => {
                const [tone, label] = RESULTS[r.result] || ['muted', r.result];
                return `<tr>
                  <td data-label="Час">${formatDate(r.created_at, true)}</td>
                  <td data-label="Хто">${r.actor_id ?? '—'}</td>
                  <td data-label="Дія">${esc(ACTIONS[r.action] || r.action)}</td>
                  <td data-label="Дані">${esc(r.dataset || '—')}</td>
                  <td data-label="Кому">${esc(r.consumer || '—')}</td>
                  <td data-label="Результат"><span class="badge ${tone}">${esc(label)}</span>${r.reason ? `<span class="muted small"> ${esc(r.reason)}</span>` : ''}</td>
                </tr>`;
              })
              .join('')}</tbody></table></div>`
        : emptyState({ ic: 'file', title: 'Записів не знайдено', text: 'Зміни фільтри.' });
    } catch (err) {
      box.innerHTML = emptyState({ ic: 'warn', title: 'Не вдалося завантажити', text: errorText(err) });
    }
  };
  form.addEventListener('change', load);
  form.addEventListener('submit', (e) => e.preventDefault());
  load();
}

// ---------- статистика оцінок (FR-49, #297) ----------
const stars = (n) => `<span class="stars-inline" aria-label="${n} з 5">${'★'.repeat(n)}<i>${'★'.repeat(5 - n)}</i></span>`;

async function showRatings(panel, admin) {
  panel.innerHTML = skeletonRows(5);
  let data;
  try {
    data = await adminRatingStats(admin.id);
  } catch (err) {
    panel.innerHTML = `<div class="card-head"><h2>Статистика оцінок</h2></div>${emptyState({
      ic: apiMissing(err) ? 'info' : 'warn',
      title: apiMissing(err) ? 'Розділ чекає на бекенд' : 'Не вдалося завантажити',
      text: apiMissing(err) ? 'Потрібен GET /admin/ratings/stats (#297, гілка Даші).' : errorText(err),
    })}`;
    return;
  }
  if (!data.count) {
    panel.innerHTML = `<div class="card-head"><h2>Статистика оцінок</h2></div>${emptyState({ ic: 'star', title: 'Оцінок ще немає', text: 'Тут з’явиться середня оцінка й відгуки користувачів.' })}`;
    return;
  }
  const max = Math.max(...Object.values(data.distribution), 1);
  panel.innerHTML = `
    <div class="card-head"><h2>Статистика оцінок</h2><span class="badge">${data.count} оцінок</span></div>
    <div class="rating-summary">
      <div class="rating-avg">
        <b>${data.average.toFixed(1)}</b>
        ${stars(Math.round(data.average))}
        <span class="muted small">середня з ${data.count}</span>
      </div>
      <ul class="rating-dist">
        ${[5, 4, 3, 2, 1]
          .map((n) => {
            const c = data.distribution[String(n)] || 0;
            return `<li><span>${n} ★</span><div class="bar"><i style="width:${Math.round((c * 100) / max)}%"></i></div><b>${c}</b></li>`;
          })
          .join('')}
      </ul>
    </div>
    <h3 class="sub-title">Відгуки (${data.reviews.length})</h3>
    ${
      data.reviews.length
        ? `<ul class="list">${data.reviews
            .map(
              (r) => `
          <li class="list-item review-item">
            <span class="avatar">${esc((r.username || '?').charAt(0).toUpperCase())}</span>
            <span class="grow"><b>${esc(r.username)}</b> ${stars(r.stars)}<span class="muted small">${esc(r.review)}</span></span>
            <span class="muted small">${formatDate(r.updated_at)}</span>
          </li>`,
            )
            .join('')}</ul>`
        : '<p class="muted small">Користувачі поставили зірки без текстових відгуків.</p>'
    }`;
}

// ---------- продукти (FR-48, #294) ----------
const PRODUCT_FIELDS = [
  ['name', 'Назва', 'text', true],
  ['brand', 'Бренд', 'text', true],
  ['category', 'Категорія', 'text', true],
  ['price', 'Ціна, грн', 'number', false],
  ['barcode', 'Штрих-код', 'text', false],
  ['country', 'Країна', 'text', false],
  ['shop_url', 'Посилання на магазин', 'url', false],
  ['image_url', 'Посилання на фото', 'url', false],
  ['effects', 'Позначки (через кому)', 'text', false],
  ['ingredients', 'Склад (INCI, через кому)', 'textarea', false],
  ['description', 'Опис', 'textarea', false],
];

function productForm(p = {}) {
  return `
    <form class="form-grid product-form" id="product-form" novalidate>
      ${PRODUCT_FIELDS.map(
        ([k, label, type, req]) => `
        <div class="field${type === 'textarea' ? ' span-all' : ''}">
          <label for="pf-${k}">${label}${req ? ' *' : ''}</label>
          ${
            type === 'textarea'
              ? `<textarea class="input" id="pf-${k}" name="${k}" rows="3">${esc(p[k] ?? '')}</textarea>`
              : `<input class="input" id="pf-${k}" name="${k}" type="${type}" ${type === 'number' ? 'min="0" step="1"' : ''} value="${esc(p[k] ?? '')}" ${req ? 'required' : ''} />`
          }
          <p class="field-error" data-error="${k}"></p>
        </div>`,
      ).join('')}
      <p class="field-error span-all" id="pf-error" role="alert"></p>
      <div class="form-actions span-all">
        <button class="btn btn-primary" type="submit">${p.id ? 'Зберегти зміни' : 'Додати продукт'}</button>
        <button class="btn btn-ghost" type="button" id="pf-cancel">Скасувати</button>
        ${p.id ? `<button class="btn btn-ghost btn-danger" type="button" id="pf-delete">${icon('trash', 16)} Видалити</button>` : ''}
      </div>
    </form>`;
}

function readProductForm(form, isNew) {
  const body = {};
  PRODUCT_FIELDS.forEach(([k, , type]) => {
    const v = form.elements[k].value.trim();
    if (v === '') {
      if (!isNew) body[k] = null; // очистити необов'язкове поле
      return;
    }
    body[k] = type === 'number' ? Number(v) : v;
  });
  if (!isNew) ['name', 'brand', 'category'].forEach((k) => body[k] === null && delete body[k]);
  return body;
}

async function showProducts(panel, admin) {
  panel.innerHTML = `
    <div class="card-head"><h2>Каталог продуктів</h2><button class="btn btn-primary btn-sm" type="button" id="new-product">${icon('plus', 16)} Додати</button></div>
    <label class="search-box">${icon('search', 18)}<input class="input" id="p-search" type="search" placeholder="Знайди продукт за назвою або брендом (від 2 символів)" aria-label="Пошук продуктів" /></label>
    <div class="prod-layout">
      <div id="p-body">${emptyState({ ic: 'search', title: 'Знайди продукт', text: 'Введи назву або бренд — від 2 символів.' })}</div>
      <div class="prod-editor glass" id="p-edit">${emptyState({ ic: 'drop', title: 'Обери продукт зі списку', text: 'Або натисни «Додати», щоб створити новий.' })}</div>
    </div>`;
  const body = panel.querySelector('#p-body');
  const editor = panel.querySelector('#p-edit');
  const resetEditor = () =>
    (editor.innerHTML = emptyState({ ic: 'drop', title: 'Обери продукт зі списку', text: 'Або натисни «Додати», щоб створити новий.' }));
  const input = panel.querySelector('#p-search');
  let timer;

  const list = async () => {
    const v = input.value.trim();
    if (v.length < 2) return;
    body.innerHTML = skeletonRows(4);
    try {
      const items = await searchProducts(v, 30);
      body.innerHTML = items.length
        ? `<div class="list">${items
            .map(
              (p) => `
          <button class="list-item product-row" type="button" data-edit="${p.id}">
            <span class="grow"><b>${esc(p.name)}</b><span class="muted small">${esc(p.brand || '')}${p.price ? ` · ${p.price} грн` : ''} · id ${p.id}</span></span>
            ${icon('arrow', 18)}
          </button>`,
            )
            .join('')}</div>`
        : emptyState({ ic: 'search', title: 'Нічого не знайдено', text: 'Спробуй іншу назву або додай продукт.' });
    } catch (err) {
      body.innerHTML = emptyState({ ic: 'warn', title: 'Не вдалося знайти', text: errorText(err) });
    }
  };
  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(list, 300);
  });

  const openForm = (p = {}) => {
    editor.innerHTML = `<h3 class="sub-title">${p.id ? `Редагування: ${esc(p.name)}` : 'Новий продукт'}</h3>${p.id ? `<p class="muted small">id ${p.id} · <a href="#scan?id=${p.id}" target="_blank" rel="noopener">відкрити на сайті ↗</a></p>` : ''}${productForm(p)}`;
    const form = editor.querySelector('#product-form');
    if (window.innerWidth < 1000) editor.scrollIntoView({ behavior: 'smooth', block: 'start' });
    form.elements.name.focus({ preventScroll: true });
    form.querySelector('#pf-cancel').addEventListener('click', resetEditor);
    form.querySelector('#pf-delete')?.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: `Видалити «${p.name}»?`,
        text: 'Продукт зникне з каталогу, улюблених і рутин користувачів; їхні рутини перебудуються автоматично.',
        ok: 'Видалити',
        danger: true,
      });
      if (!ok) return;
      try {
        await adminDeleteProduct(admin.id, p.id);
        toast('Продукт видалено');
        resetEditor();
        if (input.value.trim().length >= 2) list();
      } catch (err) {
        toast(errorText(err), 'bad');
      }
    });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      form.querySelectorAll('[data-error]').forEach((el) => (el.textContent = ''));
      form.querySelector('#pf-error').textContent = '';
      const missing = ['name', 'brand', 'category'].filter((k) => !form.elements[k].value.trim());
      if (missing.length) {
        missing.forEach((k) => (form.querySelector(`[data-error="${k}"]`).textContent = 'Обов’язкове поле'));
        return;
      }
      const btn = form.querySelector('[type="submit"]');
      btn.disabled = true;
      try {
        const r = p.id
          ? await adminUpdateProduct(admin.id, p.id, readProductForm(form, false))
          : await adminCreateProduct(admin.id, readProductForm(form, true));
        toast(r.message || 'Збережено');
        openForm(r.product);
        if (input.value.trim().length >= 2) list();
      } catch (err) {
        const errs = fieldErrors(err);
        Object.entries(errs).forEach(([k, msg]) => {
          const el = form.querySelector(`[data-error="${k}"]`);
          if (el) el.textContent = msg;
        });
        if (!Object.keys(errs).length) form.querySelector('#pf-error').textContent = errorText(err);
      } finally {
        btn.disabled = false;
      }
    });
  };

  panel.querySelector('#new-product').addEventListener('click', () => openForm());
  body.addEventListener('click', async (e) => {
    const row = e.target.closest('[data-edit]');
    if (!row) return;
    body.querySelectorAll('[data-edit]').forEach((x) => x.classList.toggle('on', x === row));
    editor.innerHTML = skeletonRows(4);
    try {
      openForm(await getProduct(row.dataset.edit));
    } catch (err) {
      editor.innerHTML = emptyState({ ic: 'warn', title: 'Не вдалося відкрити', text: errorText(err) });
    }
  });
}

// ---------- модерація постів (FR-50, #300) ----------
async function showModeration(panel, admin) {
  panel.innerHTML = `
    <div class="card-head"><h2>Модерація спільноти</h2></div>
    <p class="muted small">Видалений пост зникає зі стрічки для всіх, але лишається в базі для аудиту. Пости заблокованих користувачів у стрічці не показуються.</p>
    <div class="mod-grid" id="mod"></div>
    <div class="form-actions center"><button class="btn btn-ghost" type="button" id="mod-more" hidden>Показати ще</button></div>`;
  const box = panel.querySelector('#mod');
  const more = panel.querySelector('#mod-more');
  let page = 1;
  const load = async () => {
    if (page === 1) box.innerHTML = skeletonRows(3);
    try {
      const data = await getFeed(page, 12);
      const html = data.posts
        .map(
          (p) => `
        <article class="mod-post" data-id="${p.id}">
          <img src="${esc(fileUrl(p.image_url))}" alt="" loading="lazy" />
          <div class="grow">
            <b>${esc(p.author?.name || '—')}</b>
            <span class="muted small">${formatDate(p.created_at, true)} · автор id ${p.author?.id ?? '—'}</span>
            ${p.description ? `<span class="small">${esc(p.description)}</span>` : ''}
          </div>
          <button class="btn btn-ghost btn-sm btn-danger icon-only" type="button" data-del-post="${p.id}" aria-label="Видалити пост">${icon('trash', 16)}</button>
        </article>`,
        )
        .join('');
      if (page === 1) box.innerHTML = html || emptyState({ ic: 'users', title: 'Постів немає', text: 'Коли користувачі щось опублікують, пости з’являться тут.' });
      else box.insertAdjacentHTML('beforeend', html);
      more.hidden = !data.has_more;
    } catch (err) {
      box.innerHTML = emptyState({ ic: 'warn', title: 'Не вдалося завантажити', text: errorText(err) });
    }
  };
  more.addEventListener('click', () => {
    page += 1;
    load();
  });
  box.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-del-post]');
    if (!btn) return;
    if (!(await confirmDialog({ title: 'Видалити пост?', text: 'Пост зникне зі стрічки для всіх користувачів.', ok: 'Видалити', danger: true }))) return;
    try {
      await adminDeletePost(admin.id, btn.dataset.delPost);
      btn.closest('.mod-post').remove();
      toast('Пост видалено');
    } catch (err) {
      toast(errorText(err), 'bad');
    }
  });
  load();
}

// ---------- email підтримки (FR-44, #303) ----------
async function showSupport(panel, admin) {
  panel.innerHTML = skeletonRows(2);
  let current = '';
  try {
    current = (await getSupportEmail()).support_email || '';
  } catch {
    /* покажемо порожнє поле */
  }
  panel.innerHTML = `
    <div class="card-head"><h2>Email підтримки</h2></div>
    <p class="muted small">На цю адресу пересилаються звернення зі сторінки «Підтримка LUMI», і її бачать користувачі.</p>
    <form class="form-grid" id="support-form" novalidate>
      <div class="field">
        <label for="support-email">Email</label>
        <input class="input" id="support-email" type="email" value="${esc(current)}" autocomplete="off" />
        <p class="field-error" id="support-error" role="alert"></p>
      </div>
      <div class="form-actions"><button class="btn btn-primary" type="submit">Зберегти</button></div>
    </form>`;
  const form = panel.querySelector('#support-form');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = form.querySelector('#support-email');
    const err = form.querySelector('#support-error');
    err.textContent = '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.value.trim())) {
      err.textContent = 'Введи коректний email';
      return;
    }
    try {
      const r = await adminSetSupportEmail(admin.id, input.value.trim());
      input.value = r.support_email;
      toast('Email підтримки оновлено');
    } catch (e2) {
      err.textContent = errorText(e2);
    }
  });
}

// ---------- вхід адміністратора (#290, FR-47) ----------
function renderAdminLogin(root) {
  root.innerHTML = `
    <main class="auth-page admin-login page-x">
      <section class="glass auth-card admin-login-card">
        <span class="widget-ic">${icon('lock', 24)}</span>
        <h1 class="display">Вхід для адміністратора</h1>
        <p class="muted">Панель керування LUMI. Доступ лише для акаунтів з роллю admin.</p>
        <form class="form-grid" id="admin-login" novalidate>
          <div class="field">
            <label for="a-email">Email</label>
            <input class="input" id="a-email" type="email" autocomplete="username" required />
          </div>
          <div class="field">
            <label for="a-pass">Пароль</label>
            <input class="input" id="a-pass" type="password" autocomplete="current-password" required />
          </div>
          <p class="field-error" id="a-error" role="alert"></p>
          <button class="btn btn-primary" type="submit">Увійти</button>
        </form>
        <a class="link-arrow" href="#welcome">Я користувач — на сайт LUMI ${icon('arrow', 16)}</a>
      </section>
    </main>`;
  const form = root.querySelector('#admin-login');
  const err = root.querySelector('#a-error');
  form.querySelector('#a-email').focus();
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    err.textContent = '';
    const email = form.querySelector('#a-email').value.trim().toLowerCase();
    const password = form.querySelector('#a-pass').value;
    if (!email || !password) {
      err.textContent = 'Введи email і пароль';
      return;
    }
    const btn = form.querySelector('[type="submit"]');
    btn.disabled = true;
    try {
      const r = await loginUser({ email, password });
      if (r.role !== 'admin') {
        err.textContent = 'Цей акаунт не має прав адміністратора.';
        return;
      }
      saveSession({ id: r.user_id, username: r.username, role: r.role, email });
      renderAdmin(root);
    } catch (e2) {
      err.textContent = errorText(e2);
    } finally {
      btn.disabled = false;
    }
  });
}

// ---------- мій акаунт адміністратора ----------
function showAccount(panel, admin) {
  panel.innerHTML = `
    <div class="cards two">
      <form class="form-grid" id="acc-profile" novalidate>
        <h3 class="sub-title">Профіль</h3>
        <div class="field"><label for="acc-name">Ім’я</label><input class="input" id="acc-name" value="${esc(admin.username || '')}" maxlength="50" /></div>
        <div class="field"><label for="acc-email">Email</label><input class="input" id="acc-email" type="email" value="${esc(admin.email || '')}" /></div>
        <p class="muted small">Роль: <span class="badge">Адміністратор</span>. Роль видає команда LUMI скриптом create_admin.py, зареєструватися адміном неможливо.</p>
        <p class="field-error" id="acc-error" role="alert"></p>
        <div class="form-actions"><button class="btn btn-primary" type="submit">Зберегти</button></div>
      </form>
      <form class="form-grid" id="acc-pass" novalidate>
        <h3 class="sub-title">Пароль</h3>
        <div class="field"><label for="acc-cur">Поточний пароль</label><input class="input" id="acc-cur" type="password" autocomplete="current-password" /></div>
        <div class="field"><label for="acc-new">Новий пароль</label><input class="input" id="acc-new" type="password" autocomplete="new-password" /></div>
        <div class="field"><label for="acc-rep">Повтори новий пароль</label><input class="input" id="acc-rep" type="password" autocomplete="new-password" /></div>
        <p class="field-error" id="pass-error" role="alert"></p>
        <div class="form-actions"><button class="btn btn-primary" type="submit">Змінити пароль</button></div>
      </form>
    </div>`;

  panel.querySelector('#acc-profile').addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = panel.querySelector('#acc-error');
    err.textContent = '';
    const username = panel.querySelector('#acc-name').value.trim();
    const email = panel.querySelector('#acc-email').value.trim().toLowerCase();
    if (!username || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      err.textContent = 'Введи ім’я і коректний email';
      return;
    }
    try {
      await updateProfile(admin.id, { username, email });
      saveSession({ ...admin, username, email });
      toast('Профіль оновлено');
    } catch (e2) {
      err.textContent = errorText(e2);
    }
  });

  panel.querySelector('#acc-pass').addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = panel.querySelector('#pass-error');
    err.textContent = '';
    const cur = panel.querySelector('#acc-cur').value;
    const next = panel.querySelector('#acc-new').value;
    if (next.length < 6) {
      err.textContent = 'Новий пароль — мінімум 6 символів';
      return;
    }
    if (next !== panel.querySelector('#acc-rep').value) {
      err.textContent = 'Паролі не збігаються';
      return;
    }
    try {
      await updatePassword(admin.id, { current_password: cur, new_password: next });
      e.target.reset();
      toast('Пароль змінено');
    } catch (e2) {
      err.textContent = errorText(e2);
    }
  });
}
