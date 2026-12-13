// Тема оформлення (#242, FR-39): 'light' | 'dark' | 'system'.
// Застосовуємо одразу на сторінці й запам'ятовуємо в браузері, щоб тема трималась і після перезавантаження.
const KEY = 'lumi_theme';

export function applyTheme(theme) {
  const root = document.documentElement;
  if (theme === 'light' || theme === 'dark') root.dataset.theme = theme;
  else delete root.dataset.theme;
  try {
    localStorage.setItem(KEY, theme || 'system');
  } catch {
    /* приватний режим — лише на цю сесію */
  }
}

export function initTheme() {
  try {
    applyTheme(localStorage.getItem(KEY) || 'system');
  } catch {
    /* немає доступу до сховища — тема системна */
  }
}
