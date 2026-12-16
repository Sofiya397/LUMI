// Запити для сторінок з профілю, Scan, Progress, Share Profile і адмін-панелі.
// Бекенд ідентифікує користувача параметром ?user_id= (як в усьому API LUMI).
import { API_URL, request, upload } from './client.js';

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

// ---------- Share Profile (#229, #232) ----------
export const getFeed = (page = 1, limit = 10) => request(`/posts${q({ page, limit })}`);
export const createPost = (userId, photo, description) => {
  const form = new FormData();
  form.append('photo', photo);
  form.append('description', description);
  return upload(`/posts${q({ user_id: userId })}`, form);
};
export const deletePost = (userId, postId) =>
  request(`/posts/${encodeURIComponent(postId)}${q({ user_id: userId })}`, { method: 'DELETE' });

// ---------- Адмін-панель (#287) ----------
export const adminUsers = (adminId) => request(`/admin/users${q({ user_id: adminId })}`);
export const adminAudit = (adminId, filters = {}) => request(`/admin/audit${q({ user_id: adminId, ...filters })}`);
// статистика оцінок (#297): { average, count, distribution: {"1".."5"}, reviews: [{ user_id, username, stars, review, updated_at }] }
export const adminRatingStats = (adminId) => request(`/admin/ratings/stats${q({ user_id: adminId })}`);
// блокування і видалення користувачів, видалення постів (#300, FR-50)
export const adminBlockUser = (adminId, targetId, blocked) =>
  request(`/admin/users/${encodeURIComponent(targetId)}/block${q({ user_id: adminId })}`, { method: 'PATCH', body: { blocked } });
export const adminDeleteUser = (adminId, targetId) =>
  request(`/admin/users/${encodeURIComponent(targetId)}${q({ user_id: adminId })}`, { method: 'DELETE' });
export const adminDeletePost = (adminId, postId) =>
  request(`/admin/posts/${encodeURIComponent(postId)}${q({ user_id: adminId })}`, { method: 'DELETE' });
// каталог продуктів (#294, FR-48)
export const adminCreateProduct = (adminId, body) => request(`/admin/products${q({ user_id: adminId })}`, { method: 'POST', body });
export const adminUpdateProduct = (adminId, productId, body) =>
  request(`/admin/products/${encodeURIComponent(productId)}${q({ user_id: adminId })}`, { method: 'PUT', body });
export const adminDeleteProduct = (adminId, productId) =>
  request(`/admin/products/${encodeURIComponent(productId)}${q({ user_id: adminId })}`, { method: 'DELETE' });
// email підтримки (#303)
export const adminSetSupportEmail = (adminId, email) =>
  request(`/admin/settings/support-email${q({ user_id: adminId })}`, { method: 'PUT', body: { email } });

// Аналіз результатів тесту і топ-3 засоби від LUMI AI (#178)
export const shareProfile = (userId) => request(`/ai/share-profile${q({ user_id: userId })}`, { method: 'POST' });

// ---------- LUMI AI: чат (#187, FR-37), порівняння (#205, FR-26), рекомендації (#182, FR-28) ----------
// POST /ai/chat { message ≤500 } → { reply, profile_used }; GET /ai/chat/history → { messages: [{ role, content, created_at }] }
// GET /products/compare?ids=1,2 → { products: [{..., safety, safety_note}], ingredients: { common, only_first, only_second } }
// GET /recommendations → { recommendations: [{ case, advice, products: [{ id, brand, name, price, shop_url }] }] }
export const getChatHistory = (userId) => request(`/ai/chat/history${q({ user_id: userId })}`);
export const sendChatMessage = (userId, message) => request(`/ai/chat${q({ user_id: userId })}`, { method: 'POST', body: { message } });
export const clearChat = (userId) => request(`/ai/chat/history${q({ user_id: userId })}`, { method: 'DELETE' });
export const compareProducts = (userId, ids) => request(`/products/compare${q({ ids: ids.join(','), user_id: userId })}`);
export const getRecommendations = (userId) => request(`/recommendations${q({ user_id: userId })}`);

// ---------- Головна (#97, #91, порада дня #179) і PDF-звіт (#262) ----------
// GET /main/completeness → { date, done, total, percent }
// GET /main/reminder?tz=Europe/Kyiv → { type: morning|evening|motivation|no_routine, text, link, undone[] }
// GET /reports/pdf?month=&download=true|false → application/pdf
export const getAdvice = (userId) => request(`/main/advice${q({ user_id: userId })}`);
export const getCompleteness = (userId) => request(`/main/completeness${q({ user_id: userId })}`);
export const getReminder = (userId, tz = userTimeZone()) => request(`/main/reminder${q({ user_id: userId, tz })}`);
export const reportPdfUrl = (userId, month, download = false) =>
  `${API_URL}/reports/pdf${q({ user_id: userId, month, download: download ? 'true' : undefined })}`;

function userTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Kyiv';
  } catch {
    return 'Europe/Kyiv';
  }
}
