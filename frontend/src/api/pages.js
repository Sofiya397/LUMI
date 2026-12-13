// Запити для сторінок з профілю, Scan, Progress, Share Profile і адмін-панелі.
// Бекенд ідентифікує користувача параметром ?user_id= (як в усьому API LUMI).
import { request } from './client.js';

const q = (params) => {
  const s = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== ''));
  return s.toString() ? `?${s}` : '';
};

// ---------- Settings (#237, #242) і згоди (#132, UC-06) ----------
export const updateProfile = (userId, body) => request(`/users/me${q({ user_id: userId })}`, { method: 'PUT', body });
export const updatePassword = (userId, body) =>
  request(`/users/me/password${q({ user_id: userId })}`, { method: 'PUT', body });
export const getSettings = (userId) => request(`/users/me/settings${q({ user_id: userId })}`);
export const updateSettings = (userId, body) =>
  request(`/users/me/settings${q({ user_id: userId })}`, { method: 'PUT', body });
export const getConsents = (userId) => request(`/consents${q({ user_id: userId })}`);
export const setConsent = (userId, type, granted) =>
  request(`/consents${q({ user_id: userId })}`, { method: 'POST', body: { type, granted } });
export const deleteAccount = (userId) => request(`/users/${encodeURIComponent(userId)}`, { method: 'DELETE' });

// ---------- Contact Us (#275, #278) ----------
export const sendSupport = (userId, body) => request(`/contact${q({ user_id: userId })}`, { method: 'POST', body });
export const getSupportEmail = () => request('/settings/support-email');

// ---------- Rate Us (#283) ----------
export const saveRating = (userId, body) => request(`/ratings${q({ user_id: userId })}`, { method: 'POST', body });
export const getMyRating = (userId) => request(`/ratings/me${q({ user_id: userId })}`);
