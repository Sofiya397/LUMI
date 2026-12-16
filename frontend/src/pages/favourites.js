// Улюблені засоби / My Favourite (#263 — макет, #264 — адаптивність).
// Список (#267) з позначкою, чи підходить засіб профілю шкіри, видалення з підтвердженням (FR-30, #270).
// Додаються засоби зі сторінки Scan (#211). З улюблених LUMI AI складає рутину (#183).
import { getSession } from '../api/auth.js';
import { getFavourites, removeFavourite } from '../api/pages.js';
import { appShell, bindAppShell, guestGate } from '../components/app-nav.js';
import { icon, esc, pageHead, emptyState, skeletonRows, toast, confirmDialog, errorText } from '../components/ui.js';
import '../styles/scan.css';

const SAFE = {
  true: '<span class="badge ok">✓ Підходить</span>',
  false: '<span class="badge bad">⚠ Може не підійти</span>',
  null: '<span class="badge muted">Пройди тест для оцінки</span>',
};

export function renderFavourites(root) {
  const user = getSession();
  if (!user?.id) {
    root.innerHTML = appShell('profile', guestGate('Улюблені засоби', 'Зберігай засоби в улюблені після реєстрації — з них LUMI складе рутину.'));
    return;
  }
  root.innerHTML = appShell(
    'profile',
    `<main class="app-page page-x">
      ${pageHead({
        title: 'Улюблені засоби',
        sub: 'Засоби, які ти зберегла. З них LUMI AI складає ранкову й вечірню рутину.',
        back: '#profile',
        backText: 'Профіль',
        action: `<a class="btn btn-primary btn-sm" href="#scan">${icon('plus', 16)} Додати засіб</a>`,
      })}
      <section class="glass card" id="favs">${skeletonRows(4)}</section>
    </main>`,
  );
  bindAppShell(root);
  load(root, user);
}

async function load(root, user) {
  const box = root.querySelector('#favs');
  let list;
  try {
    list = await getFavourites(user.id);
  } catch (err) {
    box.innerHTML = emptyState({ ic: 'warn', title: 'Не вдалося завантажити', text: errorText(err) });
    return;
  }
  if (!list.length) {
    box.innerHTML = emptyState({
      ic: 'heart',
      title: 'Тут поки порожньо',
      text: 'Знайди засіб у «Аналізі складу» і натисни «В улюблені».',
      actions: `<a class="btn btn-primary btn-sm" href="#scan">${icon('search', 16)} До пошуку</a>`,
    });
    return;
  }
  const risky = list.filter((f) => f.is_safe === false).length;
  box.innerHTML = `
    <div class="fav-summary">
      <span class="badge">${list.length} ${list.length === 1 ? 'засіб' : list.length < 5 ? 'засоби' : 'засобів'}</span>
      ${risky ? `<span class="badge bad">${risky} може не підійти</span>` : ''}
      <a class="link-arrow" href="#routine">Скласти рутину ${icon('arrow', 16)}</a>
    </div>
    <ul class="fav-grid">
      ${list
        .map(
          (f) => `
        <li class="fav-item" data-id="${f.id}">
          <a class="fav-link" href="#scan?id=${f.id}">
            <span class="product-thumb">${f.image_url ? `<img src="${esc(f.image_url)}" alt="" loading="lazy" />` : icon('drop', 22)}</span>
            <span class="grow"><b>${esc(f.name)}</b><span class="muted small">${esc(f.brand || '')}</span>${SAFE[String(f.is_safe)] || SAFE.null}</span>
          </a>
          <button class="btn btn-ghost icon-only" type="button" data-remove="${f.id}" aria-label="Видалити ${esc(f.name)} з улюблених">${icon('trash', 18)}</button>
        </li>`,
        )
        .join('')}
    </ul>`;

  box.querySelectorAll('[data-remove]').forEach((btn) =>
    btn.addEventListener('click', async () => {
      const item = btn.closest('.fav-item');
      const name = item.querySelector('b').textContent;
      const ok = await confirmDialog({
        title: 'Видалити з улюблених?',
        text: `«${name}» зникне з улюблених і з рутини, складеної LUMI.`,
        ok: 'Видалити',
        danger: true,
      });
      if (!ok) return;
      btn.disabled = true;
      try {
        await removeFavourite(user.id, btn.dataset.remove);
        toast('Видалено з улюблених — рутину LUMI перебудує автоматично');
        load(root, user);
      } catch (err) {
        btn.disabled = false;
        toast(errorText(err), 'bad');
      }
    }),
  );
}
