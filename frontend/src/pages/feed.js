// Спільнота / Share Profile (#225 — макет, #226 — адаптивність).
// Стрічка постів від нових до старих (FR-41, #229), гість лише переглядає.
// Новий пост: фото JPG/PNG/WEBP до 5 МБ + опис до 500 символів (FR-42, #232), видалення свого поста.
import { getSession } from '../api/auth.js';
import { fileUrl } from '../api/client.js';
import { getFeed, createPost, deletePost } from '../api/pages.js';
import { appShell, bindAppShell } from '../components/app-nav.js';
import { icon, esc, pageHead, emptyState, skeletonRows, toast, confirmDialog, errorText, formatDate } from '../components/ui.js';
import '../styles/community.css';

const MAX_PHOTO = 5 * 1024 * 1024;
const TYPES = ['image/jpeg', 'image/png', 'image/webp'];

function postCard(p, me) {
  const mine = me && String(p.author?.id) === String(me.id);
  return `
    <article class="glass post" data-id="${p.id}">
      <header class="post-head">
        <span class="avatar">${esc(p.author?.icon || '?')}</span>
        <span class="grow"><b>${esc(p.author?.name || 'Користувачка LUMI')}</b><span class="muted small">${formatDate(p.created_at, true)}</span></span>
        ${mine ? `<button class="btn btn-ghost icon-only" type="button" data-delete="${p.id}" aria-label="Видалити пост">${icon('trash', 18)}</button>` : ''}
      </header>
      <img class="post-img" src="${esc(fileUrl(p.image_url))}" alt="Фото від ${esc(p.author?.name || 'користувачки')}" loading="lazy" />
      ${p.description ? `<p class="post-text">${esc(p.description)}</p>` : ''}
    </article>`;
}

export function renderFeed(root) {
  const user = getSession();
  const logged = Boolean(user?.id);
  root.innerHTML = appShell(
    'feed',
    `<main class="app-page page-x feed-page">
      ${pageHead({
        title: 'Спільнота',
        sub: 'Діліться результатами догляду й улюбленими засобами.',
        back: '',
        action: logged ? `<button class="btn btn-primary btn-sm" type="button" id="new-post">${icon('plus', 16)} Новий пост</button>` : '',
      })}
      ${
        logged
          ? ''
          : `<p class="note glass">${icon('info', 18)}<span>Ти переглядаєш як гість. <a href="#register">Зареєструйся</a>, щоб публікувати свої пости.</span></p>`
      }
      <form class="glass card post-form" id="post-form" hidden novalidate>
        <div class="card-head"><span class="card-ic">${icon('image')}</span><h2>Новий пост</h2></div>
        <label class="photo-drop" id="drop">
          <input type="file" id="photo" accept="image/jpeg,image/png,image/webp" />
          <img id="preview" alt="Попередній перегляд" hidden />
          <span id="drop-text">${icon('camera', 30)}<b>Обери фото</b><span class="muted small">JPG, PNG або WEBP до 5 МБ</span></span>
        </label>
        <p class="field-error" id="photo-error" role="alert"></p>
        <div class="field">
          <label for="description">Опис</label>
          <textarea class="input" id="description" maxlength="500" rows="3" placeholder="Що на фото? Яким засобом користуєшся?"></textarea>
          <span class="counter"><span id="count">0</span> / 500</span>
        </div>
        <p class="hint">${icon('shield', 14)} Пост бачать усі, навіть гості. Не публікуй фото документів та інших людей без їхньої згоди.</p>
        <div class="form-actions">
          <button class="btn btn-primary" type="submit">Опублікувати</button>
          <button class="btn btn-ghost" type="button" id="cancel">Скасувати</button>
        </div>
      </form>
      <div class="feed" id="feed">${skeletonRows(3)}</div>
      <div class="form-actions center"><button class="btn btn-ghost" type="button" id="more" hidden>Показати ще</button></div>
    </main>`,
  );
  bindAppShell(root);

  const feed = root.querySelector('#feed');
  const more = root.querySelector('#more');
  let page = 1;

  const load = async (reset = false) => {
    if (reset) {
      page = 1;
      feed.innerHTML = skeletonRows(3);
    }
    more.disabled = true;
    try {
      const data = await getFeed(page, 10);
      const html = data.posts.map((p) => postCard(p, user)).join('');
      if (page === 1) {
        feed.innerHTML =
          html ||
          emptyState({
            ic: 'users',
            title: 'Тут ще немає постів',
            text: logged ? 'Стань першою — поділись своїм доглядом!' : 'Скоро тут з’являться пости спільноти.',
          });
      } else feed.insertAdjacentHTML('beforeend', html);
      more.hidden = !data.has_more;
      more.disabled = false;
    } catch (err) {
      feed.innerHTML = emptyState({ ic: 'warn', title: 'Не вдалося завантажити стрічку', text: errorText(err) });
    }
  };
  more.addEventListener('click', () => {
    page += 1;
    load();
  });
  load(true);

  if (!logged) return;

  // видалення свого поста
  feed.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-delete]');
    if (!btn) return;
    const ok = await confirmDialog({ title: 'Видалити пост?', text: 'Пост і фото буде видалено назавжди.', ok: 'Видалити', danger: true });
    if (!ok) return;
    try {
      await deletePost(user.id, btn.dataset.delete);
      btn.closest('.post').remove();
      toast('Пост видалено');
      if (!feed.querySelector('.post')) load(true);
    } catch (err) {
      toast(errorText(err), 'bad');
    }
  });

  // форма нового поста
  const form = root.querySelector('#post-form');
  const photo = form.querySelector('#photo');
  const preview = form.querySelector('#preview');
  const dropText = form.querySelector('#drop-text');
  const photoError = form.querySelector('#photo-error');
  const desc = form.querySelector('#description');
  let file = null;

  const resetForm = () => {
    form.reset();
    file = null;
    preview.hidden = true;
    preview.removeAttribute('src');
    dropText.hidden = false;
    photoError.textContent = '';
    form.querySelector('#count').textContent = '0';
  };
  root.querySelector('#new-post').addEventListener('click', () => {
    form.hidden = !form.hidden;
    if (!form.hidden) form.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  form.querySelector('#cancel').addEventListener('click', () => {
    resetForm();
    form.hidden = true;
  });
  desc.addEventListener('input', () => (form.querySelector('#count').textContent = desc.value.length));
  photo.addEventListener('change', () => {
    const f = photo.files[0];
    photoError.textContent = '';
    if (!f) return;
    if (!TYPES.includes(f.type)) {
      photoError.textContent = 'Підтримуються лише JPG, PNG і WEBP';
      return;
    }
    if (f.size > MAX_PHOTO) {
      photoError.textContent = 'Фото має бути не більше 5 МБ';
      return;
    }
    file = f;
    preview.src = URL.createObjectURL(f);
    preview.hidden = false;
    dropText.hidden = true;
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!file) {
      photoError.textContent = 'Додай фото до поста';
      return;
    }
    const btn = form.querySelector('[type="submit"]');
    btn.disabled = true;
    try {
      await createPost(user.id, file, desc.value.trim());
      toast('Пост опубліковано');
      resetForm();
      form.hidden = true;
      load(true);
    } catch (err) {
      photoError.textContent = errorText(err);
    } finally {
      btn.disabled = false;
    }
  });
}
