// Запити для сторінок з профілю, Scan, Progress, Share Profile і адмін-панелі.
// Бекенд ідентифікує користувача параметром ?user_id= (як в усьому API LUMI).
import { request, upload } from './client.js';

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

// ---------- My Favourite (#211, #267, #270) ----------
export const getFavourites = (userId) => request(`/favourites${q({ user_id: userId })}`);
export const addFavourite = (userId, productId) =>
  request(`/favourites${q({ user_id: userId })}`, { method: 'POST', body: { product_id: Number(productId) } });
export const removeFavourite = (userId, productId) =>
  request(`/favourites/${encodeURIComponent(productId)}${q({ user_id: userId })}`, { method: 'DELETE' });

// ---------- Routine: на сьогодні (#99) і з улюблених через LUMI AI (#183) ----------
export const getTodayRoutine = (userId) => request(`/main/routine/today${q({ user_id: userId })}`);
export const checkStep = (userId, stepId, done) =>
  request(`/main/routine/check${q({ user_id: userId })}`, { method: 'POST', body: { step_id: stepId, done } });
export const getRoutine = (userId) => request(`/routine${q({ user_id: userId })}`);
export const generateRoutine = (userId) => request(`/routine/generate${q({ user_id: userId })}`, { method: 'POST' });

// ---------- Scan / продукти (бекенд Даші: #193, #196, #202, #208; LUMI AI Насті: #181) ----------
// GET /products?search=  → [{ id, brand, name, price, image_url }]
// GET /products/{id}?user_id= → картка + is_safe, reasons, usage (гість без user_id — без оцінки)
// GET /products/recent?user_id= → останні 10 переглянутих
export const searchProducts = (query, limit = 20) => request(`/products${q({ search: query, limit })}`);
export const getProductByBarcode = (code) => request(`/products/barcode/${encodeURIComponent(code)}`);
export const getProduct = (id, userId) => request(`/products/${encodeURIComponent(id)}${q({ user_id: userId })}`);
export const getRecentProducts = (userId) => request(`/products/recent${q({ user_id: userId })}`);
export const recognizeProduct = (userId, file) => {
  const form = new FormData();
  form.append('file', file);
  return upload(`/products/recognize${q({ user_id: userId })}`, form);
};

// ---------- Progress і Reports (бекенд Даші: #221, #259; LUMI AI Насті: #224) ----------
// GET /progress/routine?period=7|30 → { morning_percent, evening_percent, total_percent, habits[], counted_days, from, to }
// GET /reports/summary?month=2026-12 → { routine: {...як вище}, active_days, best_streak, skin_assessments[] }
export const getRoutineProgress = (userId, period = 7) => request(`/progress/routine${q({ user_id: userId, period })}`);
export const getMonthlySummary = (userId, month) => request(`/reports/summary${q({ user_id: userId, month })}`);
export const getSkinProgress = (userId) => request(`/progress/skin${q({ user_id: userId })}`);
