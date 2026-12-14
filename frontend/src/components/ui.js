// Спільні дрібниці для сторінок застосунку: іконки, екранування тексту, шапка сторінки,
// сповіщення (toast), діалог підтвердження, дати й параметри з адреси (#scan?id=5).

const ICONS = {
  arrowLeft: '<path d="m15 6-6 6 6 6"/>',
  arrow: '<path d="m9 6 6 6-6 6"/>',
  check: '<path d="m5 12 5 5 9-10"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  heart: '<path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7a4.3 4.3 0 0 1 7.5 2.8C19.5 15.4 12 20 12 20z"/>',
  search: '<circle cx="11" cy="11" r="6"/><path d="m20 20-4.2-4.2"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  barcode: '<path d="M4 5v14M7 5v14M10 5v14M14 5v14M16 5v14M20 5v14"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
  spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>',
  shield: '<path d="M12 3 5 6v5.5c0 4.3 3 7.8 7 9.5 4-1.7 7-5.2 7-9.5V6z"/><path d="m9 12 2.2 2.2L15.5 10"/>',
  warn: '<path d="M12 4 2.5 20h19z"/><path d="M12 10v4M12 17h.01"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  user: '<circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20c.9-3.8 3.9-6 7.5-6s6.6 2.2 7.5 6"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  palette: '<path d="M12 3a9 9 0 1 0 0 18c1.4 0 2-1 2-2 0-1.3-1-1.6-1-3 0-1 .8-2 2-2h2a4 4 0 0 0 4-4c0-4-4-7-9-7z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10" cy="7" r="1"/><circle cx="15" cy="7" r="1"/>',
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
  logout: '<path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  star: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>',
  image: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 8"/>',
  chart: '<path d="M4 20h16M7 16v-4M12 16V8M17 16v-6"/>',
  file: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 13h6M9 17h6"/>',
  users: '<circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 19c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5"/><circle cx="17" cy="9.5" r="2.5"/><path d="M15.8 14.3c2.3.2 4 1.8 4.6 4.7"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/>',
  drop: '<path d="M12 3s6 7 6 11a6 6 0 0 1-12 0c0-4 6-11 6-11z"/>',
  fire: '<path d="M12 21c4 0 7-2.8 7-6.8 0-3.2-2-5.7-3.6-7.2.1 1.9-.9 3.4-2.3 3.4C13 7.6 11.5 5 9 3c.3 3-3 5.4-3 10.2C6 18.2 8.6 21 12 21z"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
};

export function icon(name, size = 20) {
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;
}

// текст від користувача чи бекенду вставляємо в HTML лише так
export function esc(text) {
  return String(text ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

// Параметри після «?» у хеші: #scan?id=5 → { id: '5' }
export function hashParams() {
  const query = location.hash.split('?')[1] || '';
  return Object.fromEntries(new URLSearchParams(query));
}

// Шапка підсторінки: «назад», заголовок, підзаголовок
export function pageHead({ title, sub = '', back = '#profile', backText = 'Назад', action = '' }) {
  return `
    <header class="page-head">
      ${back ? `<a class="back-chip" href="${back}">${icon('arrowLeft', 18)}<span>${backText}</span></a>` : ''}
      <div class="page-head-row">
        <div>
          <h1 class="display page-title">${title}</h1>
          ${sub ? `<p class="muted page-sub">${sub}</p>` : ''}
        </div>
        ${action}
      </div>
    </header>`;
}

// Порожній стан / стан помилки всередині картки
export function emptyState({ ic = 'info', title, text = '', actions = '' }) {
  return `
    <div class="empty-state">
      <span class="empty-ic">${icon(ic, 26)}</span>
      <b>${title}</b>
      ${text ? `<p class="muted small">${text}</p>` : ''}
      ${actions ? `<div class="empty-actions">${actions}</div>` : ''}
    </div>`;
}

export function skeletonRows(n = 3) {
  return `<div class="skeleton-list" aria-hidden="true">${'<i></i>'.repeat(n)}</div>`;
}

// Коротке сповіщення внизу екрана
let toastTimer;
export function toast(text, tone = 'ok') {
  let el = document.querySelector('.toast');
  if (!el) {
    el = document.createElement('div');
    el.className = 'toast';
    el.setAttribute('role', 'status');
    document.body.append(el);
  }
  el.textContent = text;
  el.dataset.tone = tone;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3200);
}

// Діалог підтвердження (видалення тощо). Повертає Promise<boolean>.
export function confirmDialog({ title, text = '', ok = 'Так', cancel = 'Скасувати', danger = false }) {
  return new Promise((resolve) => {
    const dialog = document.createElement('dialog');
    dialog.className = 'lumi-dialog glass';
    dialog.innerHTML = `
      <form method="dialog" class="dialog-body">
        <h2>${title}</h2>
        ${text ? `<p class="muted">${text}</p>` : ''}
        <div class="dialog-actions">
          <button class="btn btn-ghost" value="cancel">${cancel}</button>
          <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" value="ok">${ok}</button>
        </div>
      </form>`;
    document.body.append(dialog);
    dialog.addEventListener('close', () => {
      resolve(dialog.returnValue === 'ok');
      dialog.remove();
    });
    dialog.showModal();
  });
}

const MONTHS = ['січня', 'лютого', 'березня', 'квітня', 'травня', 'червня', 'липня', 'серпня', 'вересня', 'жовтня', 'листопада', 'грудня'];

// '2026-12-13 10:15:00' або '2026-12-13' → '13 грудня 2026, 10:15'
export function formatDate(value, withTime = false) {
  if (!value) return '';
  const [d, t = ''] = String(value).replace('T', ' ').split(' ');
  const [y, m, day] = d.split('-').map(Number);
  if (!y || !m || !day) return String(value);
  const base = `${day} ${MONTHS[m - 1]} ${y}`;
  return withTime && t ? `${base}, ${t.slice(0, 5)}` : base;
}

// Ендпоінта ще немає на сервері (гілку бекенду не злито) — FastAPI віддає 404 «Not Found» або 405
export function apiMissing(err) {
  return (err?.status === 404 && err?.detail === 'Not Found') || err?.status === 405;
}

// Помилка запиту → зрозумілий текст
export function errorText(err, fallback = 'Щось пішло не так. Спробуй ще раз.') {
  if (!err) return fallback;
  if (err.status === 0) return err.message;
  if (typeof err.detail === 'string') return err.detail;
  if (err.detail && typeof err.detail === 'object') {
    if (err.detail.message) return err.detail.message;
    const first = Array.isArray(err.detail) ? err.detail[0]?.msg : Object.values(err.detail)[0];
    if (typeof first === 'string') return first;
  }
  return err.message || fallback;
}

// Помилки полів 422 від FastAPI → { поле: текст }
export function fieldErrors(err) {
  const out = {};
  const detail = err?.detail;
  if (Array.isArray(detail)) {
    for (const item of detail) {
      const field = item?.loc?.[item.loc.length - 1];
      if (field && !out[field]) out[field] = String(item.msg || '').replace(/^Value error, /, '');
    }
  } else if (detail && typeof detail === 'object' && !detail.message) {
    Object.assign(out, detail);
  }
  return out;
}
