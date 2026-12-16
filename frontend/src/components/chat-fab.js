// Плаваюча кнопка чату з LUMI AI (#186): на сторінках застосунку для користувачки, що увійшла.
// Не показується на самому чаті, на стартових сторінках і в адмінці.
import { getSession } from '../api/auth.js';
import '../styles/chat.css';

const HIDDEN_ON = ['chat', 'welcome', 'login', 'register', 'quiz', 'admin', 'report-print', 'privacy-policy'];

const SPARK =
  '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/></svg>';

export function mountChatFab(route) {
  document.querySelector('.chat-fab')?.remove();
  const s = getSession();
  if (!s?.id || s.role === 'admin' || HIDDEN_ON.includes(route)) return; // адміну чат не потрібен
  const a = document.createElement('a');
  a.className = 'chat-fab';
  a.href = '#chat';
  a.setAttribute('aria-label', 'Чат з LUMI AI');
  a.title = 'Чат з LUMI AI';
  a.innerHTML = `${SPARK}<span>LUMI AI</span>`;
  document.body.appendChild(a);
}
