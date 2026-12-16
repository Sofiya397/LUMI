// Чат з LUMI AI (FR-37, бекенд #187).
// POST /ai/chat { message ≤500 } → { reply, profile_used }; історія — GET /ai/chat/history; «Новий чат» — DELETE.
// Профіль шкіри йде в LUMI AI лише за згоди ai_profile_sharing (Налаштування) — сторінка про це каже.
import { getSession } from '../api/auth.js';
import { getChatHistory, sendChatMessage, clearChat, getConsents } from '../api/pages.js';
import { appShell, bindAppShell, guestGate } from '../components/app-nav.js';
import { icon, esc, pageHead, skeletonRows, toast, confirmDialog, errorText, apiMissing, hashParams } from '../components/ui.js';
import '../styles/chat.css';

const MAX = 500;
const SUGGESTIONS = [
  'Як правильно наносити SPF?',
  'Чи можна поєднувати ретинол і вітамін C?',
  'Що робити, якщо шкіра шелушиться?',
  'Як підібрати очищення для жирної шкіри?',
];

const time = (s) => (s ? new Date(s.replace(' ', 'T') + (s.endsWith('Z') ? '' : 'Z')).toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' }) : '');

function bubble(role, text, at) {
  return `
    <li class="msg msg-${role}">
      ${role === 'assistant' ? `<span class="msg-avatar" aria-hidden="true">${icon('spark', 16)}</span>` : ''}
      <div class="msg-bubble">
        <p>${esc(text)}</p>
        ${at ? `<time>${time(at)}</time>` : ''}
      </div>
    </li>`;
}

export function renderChat(root) {
  const user = getSession();
  if (!user?.id) {
    root.innerHTML = appShell('home', guestGate('Чат з LUMI AI', 'Запитуй про засоби, компоненти й свою рутину після реєстрації.'));
    return;
  }
  root.innerHTML = appShell(
    'home',
    `<main class="app-page page-x chat-page">
      ${pageHead({
        title: 'Чат з LUMI AI',
        sub: 'Запитай про засіб, компонент або свою рутину.',
        back: '#home',
        backText: 'Головна',
        action: `<button class="btn btn-ghost btn-sm" type="button" id="new-chat">${icon('plus', 16)} Новий чат</button>`,
      })}
      <section class="glass chat-card">
        <p class="note chat-note" id="profile-note" hidden></p>
        <ol class="chat-log" id="log" aria-live="polite" aria-label="Повідомлення">${skeletonRows(3)}</ol>
        <form class="chat-form" id="chat-form" novalidate>
          <label class="sr-only" for="message">Повідомлення для LUMI AI</label>
          <textarea class="input" id="message" rows="1" maxlength="${MAX}" placeholder="Напиши питання…"></textarea>
          <button class="btn btn-primary icon-only send-btn" type="submit" aria-label="Надіслати">${icon('arrow', 20)}</button>
          <span class="counter"><span id="count">0</span> / ${MAX}</span>
        </form>
        <p class="hint chat-hint">LUMI AI дає довідкові поради і не замінює консультацію дерматолога.</p>
      </section>
    </main>`,
  );
  bindAppShell(root);

  const log = root.querySelector('#log');
  const form = root.querySelector('#chat-form');
  const input = root.querySelector('#message');
  const count = root.querySelector('#count');
  const scrollDown = () => log.scrollTo({ top: log.scrollHeight, behavior: 'smooth' });

  const showEmpty = () => {
    log.innerHTML = `
      <li class="chat-empty">
        <span class="msg-avatar big" aria-hidden="true">${icon('spark', 26)}</span>
        <b>Привіт! Я LUMI AI</b>
        <span class="muted small">Спитай що завгодно про догляд за шкірою. Наприклад:</span>
        <div class="chips-row">${SUGGESTIONS.map((t) => `<button class="suggest-chip" type="button" data-suggest="${esc(t)}">${esc(t)}</button>`).join('')}</div>
      </li>`;
  };

  // підказка про згоду: без неї LUMI AI відповідає загально
  getConsents(user.id)
    .then((c) => {
      if (!c?.ai_profile_sharing?.granted) {
        const note = root.querySelector('#profile-note');
        note.innerHTML = `${icon('info', 18)}<span>LUMI AI відповідає загально, бо не бачить твого профілю шкіри. <a href="#settings">Дозволити в Налаштуваннях</a> · <a href="#privacy-policy?section=ai">Що передається?</a></span>`;
        note.hidden = false;
      }
    })
    .catch(() => {});

  getChatHistory(user.id)
    .then((data) => {
      if (!data.messages.length) showEmpty();
      else log.innerHTML = data.messages.map((m) => bubble(m.role, m.content, m.created_at)).join('');
      log.scrollTop = log.scrollHeight;
    })
    .catch((err) => {
      if (apiMissing(err)) {
        log.innerHTML = `<li class="chat-empty"><b>Чат ще не підключено</b><span class="muted small">Потрібен бекенд LUMI AI (#187).</span></li>`;
        form.hidden = true;
      } else showEmpty();
    });

  // висота поля росте разом з текстом
  const grow = () => {
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight, 160)}px`;
    count.textContent = input.value.length;
  };
  input.addEventListener('input', grow);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      form.requestSubmit();
    }
  });

  const send = async (text) => {
    const message = text.trim();
    if (!message) return;
    log.querySelector('.chat-empty')?.remove();
    log.insertAdjacentHTML('beforeend', bubble('user', message, new Date().toISOString()));
    log.insertAdjacentHTML('beforeend', `<li class="msg msg-assistant typing" id="typing"><span class="msg-avatar" aria-hidden="true">${icon('spark', 16)}</span><div class="msg-bubble"><span class="dots" aria-label="LUMI AI пише"><i></i><i></i><i></i></span></div></li>`);
    scrollDown();
    form.querySelector('button').disabled = true;
    try {
      const r = await sendChatMessage(user.id, message);
      root.querySelector('#typing')?.remove();
      log.insertAdjacentHTML('beforeend', bubble('assistant', r.reply, new Date().toISOString()));
    } catch (err) {
      root.querySelector('#typing')?.remove();
      log.insertAdjacentHTML(
        'beforeend',
        `<li class="msg msg-error"><div class="msg-bubble"><p>${esc(
          err.status === 503 ? 'LUMI AI тимчасово недоступний. Спробуй ще раз трохи згодом.' : errorText(err),
        )}</p><button class="btn btn-link" type="button" data-retry="${esc(message)}">Надіслати ще раз</button></div></li>`,
      );
    } finally {
      form.querySelector('button').disabled = false;
      scrollDown();
    }
  };

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = input.value;
    if (!text.trim()) return;
    input.value = '';
    grow();
    send(text);
  });
  log.addEventListener('click', (e) => {
    const s = e.target.closest('[data-suggest]');
    const r = e.target.closest('[data-retry]');
    if (s) send(s.dataset.suggest);
    if (r) {
      r.closest('.msg-error').remove();
      log.lastElementChild?.classList.contains('msg-user') && log.lastElementChild.remove();
      send(r.dataset.retry);
    }
  });

  root.querySelector('#new-chat').addEventListener('click', async () => {
    const ok = await confirmDialog({ title: 'Почати новий чат?', text: 'Історія цієї розмови буде видалена.', ok: 'Почати новий' });
    if (!ok) return;
    try {
      await clearChat(user.id);
      showEmpty();
      toast('Почато новий чат');
    } catch (err) {
      toast(errorText(err), 'bad');
    }
  });

  // #chat?q=... — питання з картки продукту
  const { q } = hashParams();
  if (q) {
    input.value = q;
    grow();
    input.focus();
  }
}
