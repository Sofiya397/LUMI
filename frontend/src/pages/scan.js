// Аналіз складу / Scan (#189 — макет, #190 — адаптивність).
// Пошук продукту за назвою або брендом від 2 символів (FR-22), за штрих-кодом (FR-23),
// за фото упаковки через LUMI AI (FR-24, #181), картка продукту зі складом і оцінкою
// безпечності для користувачки (FR-25, #180); гість бачить картку без оцінки.
// Додати в улюблені (FR-30, #211), нещодавно переглянуті — останні 10 (FR-27, #208).
// Сторінки: #scan — пошук; #scan?id=5 — картка продукту.
// Порівняння двох засобів (FR-26, #205): #compare?ids=1,2; рекомендації в межах бюджету (FR-28, #182).
// Бекенд: GET /products?search=, /products/barcode/{code}, /products/{id}?user_id= (з is_safe, reasons, usage),
// /products/recent?user_id= — Даша; POST /products/recognize — LUMI AI (Настя).
import { getSession } from '../api/auth.js';
import {
  searchProducts,
  getProductByBarcode,
  getProduct,
  getRecentProducts,
  recognizeProduct,
  addFavourite,
  getFavourites,
  compareProducts,
  getRecommendations,
} from '../api/pages.js';
import { appShell, bindAppShell } from '../components/app-nav.js';
import { icon, esc, pageHead, emptyState, skeletonRows, toast, errorText, hashParams, apiMissing } from '../components/ui.js';
import '../styles/scan.css';

const MAX_PHOTO = 5 * 1024 * 1024;

const price = (p) => (p ? `${p} грн` : '');

// перший засіб, обраний для порівняння, — до закриття вкладки
const SLOT = 'lumi_compare';
const getSlot = () => {
  try {
    return JSON.parse(sessionStorage.getItem(SLOT) || 'null');
  } catch {
    return null;
  }
};
const setSlot = (v) => {
  try {
    if (v) sessionStorage.setItem(SLOT, JSON.stringify(v));
    else sessionStorage.removeItem(SLOT);
  } catch {
    /* без порівняння між сторінками */
  }
};

function productRow(p) {
  return `
    <a class="list-item product-row" href="#scan?id=${p.id}">
      <span class="product-thumb">${p.image_url ? `<img src="${esc(p.image_url)}" alt="" loading="lazy" />` : icon('drop', 22)}</span>
      <span class="grow"><b>${esc(p.name)}</b><span class="muted small">${esc(p.brand || '')}${p.category ? ` · ${esc(p.category)}` : ''}${p.price ? ` · ${price(p.price)}` : ''}</span></span>
      ${icon('arrow', 18)}
    </a>`;
}

// ---------- пошук ----------
function searchView(logged) {
  return `
    <main class="app-page page-x scan-page">
      ${pageHead({
        title: 'Аналіз складу',
        sub: 'Знайди засіб за назвою, штрих-кодом або фото — і LUMI покаже склад і чи підходить він твоїй шкірі.',
        back: '',
      })}
      <section class="glass card scan-search">
        <div class="tabs" role="tablist" aria-label="Спосіб пошуку">
          <button class="tab on" type="button" role="tab" aria-selected="true" data-mode="name">${icon('search', 16)} Назва</button>
          <button class="tab" type="button" role="tab" aria-selected="false" data-mode="barcode">${icon('barcode', 16)} Штрих-код</button>
          <button class="tab" type="button" role="tab" aria-selected="false" data-mode="photo">${icon('camera', 16)} Фото</button>
        </div>

        <div class="scan-mode" data-panel="name">
          <label class="search-box">
            ${icon('search', 20)}
            <input class="input" id="q" type="search" autocomplete="off" placeholder="Наприклад: ceramide, The Ordinary" aria-label="Назва або бренд" />
          </label>
          <p class="hint">Мінімум 2 символи. Шукаємо за назвою і брендом.</p>
        </div>

        <form class="scan-mode form-grid" data-panel="barcode" hidden novalidate>
          <div class="field">
            <label for="code">Штрих-код (EAN-13)</label>
            <input class="input" id="code" inputmode="numeric" maxlength="14" placeholder="13 цифр з упаковки" />
          </div>
          <div class="form-actions">
            <button class="btn btn-primary btn-sm" type="submit">Знайти</button>
            <button class="btn btn-ghost btn-sm" type="button" id="camera-btn" hidden>${icon('camera', 16)} Сканувати камерою</button>
          </div>
          <video class="scan-video" id="video" playsinline muted hidden></video>
        </form>

        <div class="scan-mode" data-panel="photo" hidden>
          ${
            logged
              ? `<label class="photo-drop">
                  <input type="file" id="photo" accept="image/jpeg,image/png" />
                  ${icon('image', 30)}
                  <b>Обери фото упаковки</b>
                  <span class="muted small">JPG або PNG до 5 МБ. Фото надсилається в LUMI AI лише для розпізнавання і не зберігається.</span>
                </label>`
              : `<p class="note">${icon('info', 18)}<span>Розпізнавання за фото працює після входу. <a href="#login">Увійти</a></span></p>`
          }
        </div>
      </section>

      <div id="compare-banner"></div>
      <section class="glass card" aria-live="polite" id="results">
        ${emptyState({ ic: 'search', title: 'Почни пошук', text: 'Введи назву засобу, штрих-код або завантаж фото.' })}
      </section>
      ${logged ? '<section class="glass card" id="recs" aria-live="polite" hidden></section>' : ''}
    </main>`;
}

export function renderScan(root) {
  const { id } = hashParams();
  if (id) {
    renderProductCard(root, id);
    return;
  }
  const user = getSession();
  root.innerHTML = appShell('scan', searchView(Boolean(user?.id)));
  bindAppShell(root);
  paintCompareBanner(root);
  if (user?.id) loadRecommendations(root, user.id);

  const results = root.querySelector('#results');
  const showList = (items) => {
    results.innerHTML = items.length
      ? `<p class="muted small">Знайдено: ${items.length}</p><div class="list">${items.map(productRow).join('')}</div>`
      : emptyState({ ic: 'search', title: 'Нічого не знайдено', text: 'Спробуй іншу назву або бренд англійською, як на упаковці.' });
  };
  const showError = (err) => {
    const missing = apiMissing(err);
    results.innerHTML = emptyState({
      ic: 'warn',
      title: missing ? 'Пошук ще не підключено' : 'Не вдалося знайти',
      text: missing ? 'Бекенд пошуку продуктів (#193, гілка Даші) ще не злитий у main.' : errorText(err),
    });
  };

  // вкладки
  const tabs = root.querySelectorAll('.tab');
  tabs.forEach((t) =>
    t.addEventListener('click', () => {
      tabs.forEach((x) => {
        x.classList.toggle('on', x === t);
        x.setAttribute('aria-selected', String(x === t));
      });
      root.querySelectorAll('[data-panel]').forEach((p) => (p.hidden = p.dataset.panel !== t.dataset.mode));
      stopCamera();
    }),
  );

  // 1. пошук за назвою з затримкою
  const q = root.querySelector('#q');
  let timer;
  let lastQuery = '';
  q.addEventListener('input', () => {
    clearTimeout(timer);
    const value = q.value.trim();
    if (value.length < 2) {
      results.innerHTML = emptyState({ ic: 'search', title: 'Почни пошук', text: 'Введи щонайменше 2 символи.' });
      if (!value) showRecent();
      return;
    }
    timer = setTimeout(async () => {
      lastQuery = value;
      results.innerHTML = skeletonRows(4);
      try {
        const items = await searchProducts(value);
        if (lastQuery === value) showList(items);
      } catch (err) {
        showError(err);
      }
    }, 300);
  });
  q.focus();

  // нещодавно переглянуті — поки пошук порожній
  const showRecent = async () => {
    if (!user?.id) return;
    try {
      const recent = await getRecentProducts(user.id);
      if (recent.length && q.value.trim().length < 2) {
        results.innerHTML = `<div class="card-head"><span class="card-ic">${icon('list')}</span><h2>Нещодавно переглянуті</h2></div><div class="list">${recent.map(productRow).join('')}</div>`;
      }
    } catch {
      /* без списку — лишається підказка «Почни пошук» */
    }
  };
  showRecent();

  // 2. штрих-код
  const form = root.querySelector('[data-panel="barcode"]');
  const findByCode = async (code) => {
    if (!/^\d{8,14}$/.test(code)) {
      results.innerHTML = emptyState({ ic: 'warn', title: 'Перевір штрих-код', text: 'Штрих-код — це 8–14 цифр.' });
      return;
    }
    results.innerHTML = skeletonRows(1);
    try {
      const product = await getProductByBarcode(code);
      location.hash = `scan?id=${product.id}`;
    } catch (err) {
      if (err.status === 404 && err.detail === 'Продукт не знайдено') {
        results.innerHTML = emptyState({ ic: 'barcode', title: 'Такого штрих-коду немає в базі', text: 'Спробуй знайти засіб за назвою.' });
      } else showError(err);
    }
  };
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    findByCode(form.code.value.trim());
  });

  // сканування камерою — лише де браузер має BarcodeDetector (Chrome на Android, Edge…)
  let stream;
  const video = root.querySelector('#video');
  const cameraBtn = root.querySelector('#camera-btn');
  function stopCamera() {
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
    video.hidden = true;
  }
  if ('BarcodeDetector' in window && navigator.mediaDevices?.getUserMedia) {
    cameraBtn.hidden = false;
    cameraBtn.addEventListener('click', async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        video.srcObject = stream;
        video.hidden = false;
        await video.play();
        const detector = new window.BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a'] });
        const tick = async () => {
          if (!stream) return;
          const codes = await detector.detect(video).catch(() => []);
          if (codes[0]) {
            stopCamera();
            form.code.value = codes[0].rawValue;
            findByCode(codes[0].rawValue);
          } else requestAnimationFrame(tick);
        };
        tick();
      } catch {
        toast('Немає доступу до камери — введи штрих-код вручну', 'bad');
      }
    });
  }
  window.addEventListener('hashchange', stopCamera, { once: true });

  // 3. фото
  root.querySelector('#photo')?.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (!['image/jpeg', 'image/png'].includes(file.type)) {
      toast('Підтримуються лише JPG і PNG', 'bad');
      return;
    }
    if (file.size > MAX_PHOTO) {
      toast('Фото має бути не більше 5 МБ', 'bad');
      return;
    }
    results.innerHTML = `${skeletonRows(1)}<p class="muted small">LUMI AI розпізнає продукт…</p>`;
    try {
      const data = await recognizeProduct(user.id, file);
      location.hash = `scan?id=${data.product.id}`;
    } catch (err) {
      if (apiMissing(err)) {
        results.innerHTML = emptyState({ ic: 'spark', title: 'Розпізнавання ще не підключено', text: 'Потрібен бекенд LUMI AI (#181).' });
        return;
      }
      results.innerHTML = emptyState({
        ic: err.status === 403 ? 'shield' : 'warn',
        title: err.status === 403 ? 'Потрібна згода на LUMI AI' : 'Не вдалося розпізнати',
        text: errorText(err),
        actions: err.status === 403 ? '<a class="btn btn-ghost btn-sm" href="#settings">До налаштувань</a>' : '',
      });
    }
  });
}

// ---------- картка продукту ----------
async function renderProductCard(root, id) {
  const user = getSession();
  const logged = Boolean(user?.id);
  root.innerHTML = appShell(
    'scan',
    `<main class="app-page page-x">
      ${pageHead({ title: 'Картка продукту', back: '#scan', backText: 'До пошуку' })}
      <div id="card">${skeletonRows(4)}</div>
    </main>`,
  );
  bindAppShell(root);
  const box = root.querySelector('#card');

  let p;
  try {
    p = await getProduct(id, user?.id); // з user_id бекенд додає оцінку і запам’ятовує перегляд
  } catch (err) {
    box.innerHTML = `<section class="glass card">${emptyState({ ic: 'warn', title: 'Продукт не знайдено', text: errorText(err) })}</section>`;
    return;
  }

  const effects = (p.effects || '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
  const ingredients = (p.ingredients || '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);

  box.innerHTML = `
    <div class="cards two product-cards">
      <section class="glass card product-main">
        <div class="product-hero">
          <span class="product-thumb big">${p.image_url ? `<img src="${esc(p.image_url)}" alt="" />` : icon('drop', 36)}</span>
          <div class="grow">
            <p class="eyebrow">${esc(p.brand || '')}</p>
            <h2 class="product-name">${esc(p.name)}</h2>
            <p class="muted small">${[p.category, p.country].filter(Boolean).map(esc).join(' · ')}</p>
          </div>
        </div>
        <div class="product-meta">
          ${p.price ? `<span class="badge">${price(p.price)}</span>` : ''}
          ${p.barcode ? `<span class="badge muted">${icon('barcode', 14)} ${esc(p.barcode)}</span>` : ''}
        </div>
        <div class="form-actions">
          ${logged ? `<button class="btn btn-primary" type="button" id="fav">${icon('heart', 18)} В улюблені</button>` : ''}
          ${p.shop_url ? `<a class="btn btn-ghost" href="${esc(p.shop_url)}" target="_blank" rel="noopener">${icon('link', 18)} Де купити</a>` : ''}
          ${logged ? `<button class="btn btn-ghost" type="button" id="compare">${icon('list', 18)} <span id="compare-text">Порівняти</span></button>` : ''}
          ${logged ? `<a class="btn btn-ghost" href="#chat?q=${encodeURIComponent(`Що скажеш про ${p.brand || ''} ${p.name}? Чи підійде він мені?`)}">${icon('spark', 18)} Запитати LUMI AI</a>` : ''}
        </div>
        ${effects.length ? `<div><p class="label-like">Позначки зі складу</p><ul class="chips">${effects.map((e) => `<li class="badge muted">${esc(e)}</li>`).join('')}</ul></div>` : ''}
      </section>

      <section class="glass card" id="safety" aria-live="polite">
        <div class="card-head"><span class="card-ic">${icon('shield')}</span><h2>Чи підходить мені</h2></div>
        ${
          logged
            ? `${skeletonRows(2)}<p class="muted small">LUMI AI оцінює засіб за твоїм профілем шкіри…</p>`
            : emptyState({
                ic: 'user',
                title: 'Оцінка — після входу',
                text: 'LUMI порівняє склад з твоїм профілем шкіри.',
                actions: '<a class="btn btn-primary btn-sm" href="#register">Зареєструватися</a><a class="btn btn-ghost btn-sm" href="#login">Увійти</a>',
              })
        }
      </section>

      <section class="glass card span-all">
        <details class="ingredients">
          <summary><b>Склад</b> <span class="muted small">${ingredients.length} інгредієнтів</span></summary>
          <p class="ingredients-text">${ingredients.map(esc).join(', ') || 'Склад не вказано'}</p>
        </details>
      </section>
    </div>`;

  if (!logged) return;

  // порівняння: перший клік запам’ятовує засіб, на картці іншого — відкриває порівняння
  const slot = getSlot();
  const cmp = root.querySelector('#compare');
  const cmpText = root.querySelector('#compare-text');
  if (slot && String(slot.id) !== String(p.id)) cmpText.textContent = `Порівняти з «${slot.name}»`;
  else if (slot) cmpText.textContent = 'Обрано для порівняння';
  cmp.addEventListener('click', () => {
    const cur = getSlot();
    if (cur && String(cur.id) !== String(p.id)) {
      setSlot(null);
      location.hash = `compare?ids=${cur.id},${p.id}`;
      return;
    }
    setSlot({ id: p.id, name: p.name });
    cmpText.textContent = 'Обрано для порівняння';
    toast('Тепер відкрий інший засіб і натисни «Порівняти»');
  });

  // уже в улюблених?
  const favBtn = root.querySelector('#fav');
  const markFav = () => {
    favBtn.innerHTML = `${icon('check', 18)} В улюблених`;
    favBtn.classList.replace('btn-primary', 'btn-ghost');
    favBtn.disabled = true;
  };
  getFavourites(user.id)
    .then((list) => list.some((f) => String(f.id) === String(p.id)) && markFav())
    .catch(() => {});
  favBtn.addEventListener('click', async () => {
    favBtn.disabled = true;
    try {
      await addFavourite(user.id, p.id);
      markFav();
      toast('Додано в улюблені — рутину LUMI перебудує автоматично');
    } catch (err) {
      if (err.status === 409) markFav();
      else {
        favBtn.disabled = false;
        toast(errorText(err), 'bad');
      }
    }
  });

  // оцінка безпечності: бекенд повертає її разом з карткою (LUMI AI або перевірка позначок зі складу)
  const safety = root.querySelector('#safety');
  const head = safety.querySelector('.card-head').outerHTML;
  if (p.is_safe === null || p.is_safe === undefined) {
    safety.innerHTML = `${head}${emptyState({
      ic: 'drop',
      title: 'Спершу пройди тест',
      text: 'Оцінка залежить від твого типу шкіри і проблем, які ти вказала в тесті.',
      actions: '<a class="btn btn-primary btn-sm" href="#quiz">Пройти тест</a>',
    })}`;
    return;
  }
  // причини: від LUMI AI — { ingredient, explanation }, від перевірки складу — рядки
  const reasons = (p.reasons || []).map((r) =>
    typeof r === 'string' ? `<li>${esc(r)}</li>` : `<li><b>${esc(r.ingredient)}</b> — ${esc(r.explanation)}</li>`,
  );
  safety.innerHTML = `${head}
    <div class="verdict ${p.is_safe ? 'ok' : 'bad'}">
      ${icon(p.is_safe ? 'check' : 'warn', 22)}
      <b>${p.is_safe ? 'Підходить твоїй шкірі' : 'Може не підійти твоїй шкірі'}</b>
    </div>
    ${reasons.length ? `<ul class="reasons">${reasons.join('')}</ul>` : ''}
    ${
      p.usage
        ? `<p class="note">${icon('spark', 18)}<span><b>LUMI AI радить:</b> ${esc(p.usage)}</span></p>`
        : `<p class="hint">${icon('info', 14)} Оцінка за позначками зі складу і твоїм тестом. Детальну пораду дасть LUMI AI, коли його підключать.</p>`
    }
    <p class="hint">Поради LUMI мають довідковий характер і не замінюють консультацію дерматолога.</p>`;
}

// ---------- банер «обрано для порівняння» ----------
function paintCompareBanner(root) {
  const box = root.querySelector('#compare-banner');
  const slot = getSlot();
  if (!slot) {
    box.innerHTML = '';
    return;
  }
  box.innerHTML = `
    <p class="note glass compare-banner">${icon('list', 18)}
      <span>Для порівняння обрано <b>${esc(slot.name)}</b>. Знайди другий засіб і натисни «Порівняти».</span>
      <button class="btn btn-link" type="button" id="slot-clear">Скасувати</button>
    </p>`;
  box.querySelector('#slot-clear').addEventListener('click', () => {
    setSlot(null);
    paintCompareBanner(root);
  });
}

// ---------- рекомендації в межах бюджету (FR-28, #182) ----------
async function loadRecommendations(root, userId) {
  const box = root.querySelector('#recs');
  try {
    const data = await getRecommendations(userId);
    const recs = (data.recommendations || []).slice(0, 3);
    if (!recs.length) return;
    box.innerHTML = `
      <div class="card-head"><span class="card-ic">${icon('spark')}</span><h2>Рекомендації для тебе</h2></div>
      <p class="muted small">LUMI AI підібрав засоби під твій профіль шкіри в межах бюджету з тесту.</p>
      <div class="cards three recs">
        ${recs
          .map(
            (r) => `
          <article class="rec">
            <b class="rec-case">${esc(r.case)}</b>
            <p class="small">${esc(r.advice)}</p>
            <ul class="w-list">${r.products
              .map((p) => `<li><a href="#scan?id=${p.id}"><b>${esc(p.name)}</b> <span class="muted">${esc(p.brand || '')}${p.price ? ` · ${p.price} грн` : ''}</span></a></li>`)
              .join('')}</ul>
          </article>`,
          )
          .join('')}
      </div>`;
    box.hidden = false;
  } catch {
    // без згоди, тесту чи AI рекомендацій просто немає — пошук працює як завжди
  }
}

// ---------- порівняння двох засобів (FR-26, #205) ----------
export async function renderCompare(root) {
  const user = getSession();
  const ids = (hashParams().ids || '').split(',').filter(Boolean);
  root.innerHTML = appShell(
    'scan',
    `<main class="app-page page-x">
      ${pageHead({ title: 'Порівняння засобів', back: '#scan', backText: 'До пошуку' })}
      <div id="cmp">${skeletonRows(5)}</div>
    </main>`,
  );
  bindAppShell(root);
  const box = root.querySelector('#cmp');
  if (!user?.id) {
    box.innerHTML = `<section class="glass card">${emptyState({ ic: 'user', title: 'Порівняння — після входу', text: 'Увійди, щоб порівнювати засоби з урахуванням твоєї шкіри.', actions: '<a class="btn btn-primary btn-sm" href="#login">Увійти</a>' })}</section>`;
    return;
  }
  if (ids.length !== 2) {
    box.innerHTML = `<section class="glass card">${emptyState({ ic: 'list', title: 'Обери два засоби', text: 'Відкрий засіб, натисни «Порівняти», потім відкрий другий.', actions: '<a class="btn btn-primary btn-sm" href="#scan">До пошуку</a>' })}</section>`;
    return;
  }
  let data;
  try {
    data = await compareProducts(user.id, ids);
  } catch (err) {
    box.innerHTML = `<section class="glass card">${emptyState({
      ic: 'warn',
      title: apiMissing(err) ? 'Порівняння ще не підключено' : 'Не вдалося порівняти',
      text: apiMissing(err) ? 'Потрібен бекенд GET /products/compare (#205).' : errorText(err),
    })}</section>`;
    return;
  }
  const [a, b] = data.products;
  const ing = data.ingredients;
  const verdict = (p) =>
    p.safety
      ? `<span class="badge ${p.safety.is_safe ? 'ok' : 'bad'}">${p.safety.is_safe ? '✓ Підходить' : '⚠ Може не підійти'}</span>`
      : `<span class="badge muted" title="${esc(p.safety_note || '')}">Без оцінки</span>`;
  const head = (p) => `
    <div class="cmp-head">
      <span class="product-thumb big">${p.image_url ? `<img src="${esc(p.image_url)}" alt="" />` : icon('drop', 30)}</span>
      <span class="eyebrow">${esc(p.brand || '')}</span>
      <a class="cmp-name" href="#scan?id=${p.id}">${esc(p.name)}</a>
    </div>`;
  const row = (label, f) => `<tr><th scope="row">${label}</th><td>${f(a)}</td><td>${f(b)}</td></tr>`;
  const list = (items, empty) => (items.length ? `<ul class="ing-list">${items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : `<p class="muted small">${empty}</p>`);
  const reasons = (p) =>
    p.safety?.reasons?.length
      ? `<ul class="reasons small">${p.safety.reasons.map((r) => (typeof r === 'string' ? `<li>${esc(r)}</li>` : `<li><b>${esc(r.ingredient)}</b> — ${esc(r.explanation)}</li>`)).join('')}</ul>`
      : `<span class="muted small">${esc(p.safety_note || '—')}</span>`;
  const cheaper = a.price && b.price && a.price !== b.price ? (a.price < b.price ? a : b) : null;

  box.innerHTML = `
    <section class="glass card">
      <div class="table-wrap">
        <table class="table cmp-table">
          <thead><tr><th><span class="sr-only">Параметр</span></th><th>${head(a)}</th><th>${head(b)}</th></tr></thead>
          <tbody>
            ${row('Категорія', (p) => esc(p.category || '—'))}
            ${row('Ціна', (p) => (p.price ? `<b>${p.price} грн</b>${cheaper === p ? ' <span class="badge ok">дешевше</span>' : ''}` : '—'))}
            ${row('Для моєї шкіри', verdict)}
            ${row('Чому', reasons)}
            ${row('Купити', (p) => (p.shop_url ? `<a href="${esc(p.shop_url)}" target="_blank" rel="noopener">Де купити ↗</a>` : '—'))}
          </tbody>
        </table>
      </div>
    </section>
    <section class="glass card">
      <div class="card-head"><span class="card-ic">${icon('drop')}</span><h2>Склад</h2></div>
      <div class="cards three">
        <div><h3 class="sub-title">Спільні (${ing.common.length})</h3>${list(ing.common, 'Спільних інгредієнтів немає')}</div>
        <div><h3 class="sub-title">Лише в «${esc(a.name)}» (${ing.only_first.length})</h3>${list(ing.only_first, '—')}</div>
        <div><h3 class="sub-title">Лише в «${esc(b.name)}» (${ing.only_second.length})</h3>${list(ing.only_second, '—')}</div>
      </div>
    </section>
    <p class="hint">Оцінка LUMI має довідковий характер і не замінює консультацію дерматолога.</p>`;
}
