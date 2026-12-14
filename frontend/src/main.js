// Точка входу фронтенду: підключаємо стилі й запускаємо роутер
import './styles/tokens.css';
import './styles/base.css';
import './styles/components.css';
import './styles/welcome.css';
import './styles/auth.css';
import './styles/quiz.css';
import './styles/results.css';
import './styles/home.css';
import './styles/nav.css';
import './styles/profile.css';
import './styles/pages.css';

import { startRouter } from './router.js';
import { initTheme } from './utils/theme.js';

initTheme(); // тема з Налаштувань (#242)

startRouter(document.querySelector('#app'));
