// Простий роутер на хешах: #welcome, #register, #login ...
// Нова сторінка = новий рядок у ROUTES.
import { getSession } from './api/auth.js';
import { renderWelcome } from './pages/welcome.js';
import { renderRegister } from './pages/register.js';
import { renderLogin } from './pages/login.js';
import { renderHome } from './pages/home.js';
import { renderQuiz } from './pages/quiz.js';
import { renderResults } from './pages/results.js';
import { renderProfile } from './pages/profile.js';
import { renderSettings } from './pages/settings.js';
import { renderContact } from './pages/contact.js';
import { renderRate } from './pages/rate.js';
import { renderAbout } from './pages/about.js';
import { renderPrivacyPolicy } from './pages/privacy-policy.js';
import { renderScan, renderCompare } from './pages/scan.js';
import { renderFavourites } from './pages/favourites.js';
import { renderRoutine } from './pages/routine.js';
import { renderProgress } from './pages/progress.js';
import { renderReports, renderReportPrint } from './pages/reports.js';
import { renderFeed } from './pages/feed.js';
import { renderAdmin } from './pages/admin.js';
import { renderChat } from './pages/chat.js';
import { mountChatFab } from './components/chat-fab.js';

const ROUTES = {
  welcome: (root) => renderWelcome(root),
  register: (root) => renderRegister(root),
  login: (root) => renderLogin(root),
  home: (root) => renderHome(root),
  quiz: (root) => renderQuiz(root),
  results: (root) => renderResults(root),
  profile: (root) => renderProfile(root),
  scan: (root) => renderScan(root),
  feed: (root) => renderFeed(root),
  progress: (root) => renderProgress(root),
  // розділи, що відкриваються з профілю (#6)
  settings: (root) => renderSettings(root),
  privacy: (root) => renderSettings(root), // старе посилання «Мої дані» → згоди тепер у Налаштуваннях
  favourites: (root) => renderFavourites(root),
  routine: (root) => renderRoutine(root),
  reports: (root) => renderReports(root),
  'report-print': (root) => renderReportPrint(root),
  support: (root) => renderContact(root),
  rate: (root) => renderRate(root),
  about: (root) => renderAbout(root),
  'privacy-policy': (root) => renderPrivacyPolicy(root),
  admin: (root) => renderAdmin(root),
  chat: (root) => renderChat(root),
  compare: (root) => renderCompare(root),
};

// при відкритті застосунку — стартова сторінка (#1)
const DEFAULT_ROUTE = 'welcome';

// Адміністратор не користується застосунком як звичайний користувач (#287):
// з будь-якої сторінки, крім цих, його перекидає в кабінет адміністратора.
const ADMIN_ROUTES = ['admin', 'privacy-policy'];

export function navigate(name) {
  location.hash = name;
}

// Посилання без # (наприклад, localhost:5173/admin) → #admin, щоб не відкривалась стартова сторінка
function normalizePath() {
  const path = location.pathname.replace(/^\/+|\/+$/g, '');
  if (!path) return;
  const hash = location.hash || (ROUTES[path] ? `#${path}` : '');
  history.replaceState(null, '', `/${hash}`);
}

export function startRouter(root) {
  normalizePath();
  const render = () => {
    // #scan?id=5 → сторінка scan, параметри читає сама сторінка (hashParams у components/ui.js)
    const name = location.hash.slice(1).split('?')[0];
    if (getSession()?.role === 'admin' && !ADMIN_ROUTES.includes(name)) {
      location.replace('#admin');
      return;
    }
    const page = ROUTES[name] || ROUTES[DEFAULT_ROUTE];
    page(root);
    mountChatFab(ROUTES[name] ? name : DEFAULT_ROUTE);
    window.scrollTo(0, 0);
  };
  window.addEventListener('hashchange', render);
  render();
}
