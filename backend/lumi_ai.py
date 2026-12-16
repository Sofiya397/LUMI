"""Передача профілю шкіри в LUMI AI (UC-07, #144) і аналіз квізу з топ-3 (#178, #106).

Порядок: користувач → згода → профіль з опитування → JSON Schema → LUMI AI (Gemini через ai_service) → журнал.
У LUMI AI йде лише профіль зі схеми та список кандидатів з каталогу: без email, імені, статі, id користувача.
"""
from urllib.parse import quote_plus

from fastapi import APIRouter, HTTPException

from ai_service import ask_lumi_ai
from audit import log_event
from consents import has_consent
from database import get_connection
from skin_profile import get_skin_profile, validate_skin_profile

CONSUMER = "LUMI AI"
CANDIDATES_LIMIT = 25

router = APIRouter(prefix="/ai", tags=["LUMI AI"])
main_router = APIRouter(prefix="/main", tags=["Main"])

GENERAL_ADVICE = {
    "title": "Почни з базового догляду",
    "text": "Очищення, зволоження і щоденний SPF — основа здорової шкіри. "
            "Пройди опитування LUMI, щоб отримувати персональні поради щодня.",
}

# Ключові слова для попереднього відбору кандидатів (поле effects у каталозі англійською)
SKIN_TYPE_KEYWORDS = {
    "dry": ["dry", "hydrat", "ceramide", "hyaluron"],
    "oily": ["oily", "matt", "sebum", "niacinamide"],
    "combination": ["combination", "oily", "niacinamide", "hydrat"],
    "normal": ["normal", "hydrat", "spf"],
}
CONCERN_KEYWORDS = {
    "acne": ["acne", "salicylic", "bha"],
    "pores": ["pore", "niacinamide"],
    "pigmentation": ["pigment", "brighten", "vitamin c"],
    "wrinkles": ["wrinkle", "retin", "peptide", "anti-aging"],
    "dryness": ["dry", "hydrat", "hyaluron"],
    "redness": ["redness", "sooth", "centella", "irritation"],
}
BUDGET_MAX = {"lt_300": 300, "300_700": 700, "700_1500": 1500, "gt_1500": None}


def _ensure_user_exists(user_id: int):
    conn = get_connection()
    try:
        row = conn.execute("SELECT id FROM users WHERE id = ?", (user_id,)).fetchone()
    finally:
        conn.close()
    if row is None:
        raise HTTPException(status_code=404, detail="Користувача не знайдено")


def _checked_profile(user_id: int) -> dict:
    """Кроки 1–4: користувач, згода, профіль, JSON Schema."""
    _ensure_user_exists(user_id)

    if not has_consent(user_id, "ai_profile_sharing"):
        log_event(user_id, "profile_shared", "skin_profile", "denied",
                  consumer=CONSUMER, reason="немає згоди ai_profile_sharing")
        raise HTTPException(
            status_code=403,
            detail='Потрібна згода на передачу профілю в LUMI AI. Надайте її: POST /consents з {"type": "ai_profile_sharing", "granted": true} або при реєстрації consent_ai_profile_sharing: true',
        )

    profile = get_skin_profile(user_id)
    if profile is None:
        log_event(user_id, "profile_shared", "skin_profile", "denied",
                  consumer=CONSUMER, reason="опитування не пройдене")
        raise HTTPException(status_code=404, detail="Спершу пройдіть опитування")

    errors = validate_skin_profile(profile)
    if errors:
        log_event(user_id, "profile_shared", "skin_profile", "invalid",
                  consumer=CONSUMER, reason=errors[0][:255])
        raise HTTPException(status_code=422,
                            detail={"message": "Профіль не пройшов перевірку", "errors": errors})
    return profile


def _candidates(profile: dict) -> list[dict]:
    """Попередній відбір кандидатів з каталогу за типом шкіри, проблемами і бюджетом."""
    keywords = list(SKIN_TYPE_KEYWORDS.get(profile["skin_type"], []))
    for concern in profile.get("concerns", []):
        keywords += CONCERN_KEYWORDS.get(concern, [])
    max_price = BUDGET_MAX.get(profile.get("budget"))

    conn = get_connection()
    try:
        rows = conn.execute(
            "SELECT id, brand, name, category, effects, price, shop_url FROM products"
        ).fetchall()
    finally:
        conn.close()

    scored = []
    for row in rows:
        if max_price and row["price"] and row["price"] > max_price:
            continue
        text = " ".join(str(row[k] or "") for k in ("name", "category", "effects")).lower()
        score = sum(1 for word in keywords if word in text)
        scored.append((score, row["id"], dict(row)))
    scored.sort(key=lambda item: (-item[0], item[1]))
    return [item[2] for item in scored[:CANDIDATES_LIMIT]]


def _shop_url(product: dict) -> str:
    if product.get("shop_url"):
        return product["shop_url"]
    title = f"{product.get('brand') or ''} {product['name']}".strip()
    return "https://www.google.com/search?q=" + quote_plus(f"{title} купити")

_SKIN_UA = {"dry": "суха", "oily": "жирна", "combination": "комбінована", "normal": "нормальна"}
_CONCERN_TIPS = {
    "acne": "висипання — засоби з BHA (саліциловою кислотою) 2–3 рази на тиждень і некомедогенне зволоження",
    "pores": "розширені пори — ніацинамід і м'яке очищення двічі на день",
    "pigmentation": "пігментація — вітамін C вранці і SPF 50 щодня",
    "wrinkles": "перші зморшки — ретиноїди ввечері, починаючи з 2 разів на тиждень",
    "dryness": "сухість — кераміди, гіалуронова кислота і щільніший крем на ніч",
    "redness": "почервоніння — заспокійливі компоненти (центела, пантенол) без спирту й ароматизаторів",
}


def _offline_analysis(profile: dict) -> str:
    """Аналіз за правилами з профілю шкіри — коли LUMI AI не відповідає (немає ключа чи інтернету)."""
    skin = _SKIN_UA.get(profile.get("skin_type"), "нормальна")
    parts = [f"Твій тип шкіри — {skin}."]
    if profile.get("sensitivity") == "high":
        parts.append("Шкіра чутлива, тож нові засоби вводь по одному і спершу тестуй на невеликій ділянці.")
    tips = [_CONCERN_TIPS[c] for c in profile.get("concerns", []) if c in _CONCERN_TIPS]
    if tips:
        parts.append("Головні задачі: " + "; ".join(tips[:2]) + ".")
    if profile.get("sun_exposure") in ("1h_3h", "gt_3h"):
        parts.append("Ти багато часу на сонці — SPF онови кожні 2–3 години.")
    parts.append("Основа догляду: м'яке очищення, зволоження і SPF щодня.")
    return " ".join(parts)[:600]


_ADVICE_BY_CONCERN = {
    "acne": ("Не чіпай висипання", "Не видавлюй запалення — так лишаються сліди. Точково нанеси засіб із саліциловою кислотою ввечері."),
    "pores": ("Пори і ніацинамід", "Ніацинамід 5–10 % вранці вирівнює тон і візуально звужує пори. Не забудь SPF зверху."),
    "pigmentation": ("SPF проти плям", "Пігментація темнішає від сонця навіть узимку: SPF 50 щодня і вітамін C вранці."),
    "wrinkles": ("Ретиноїди поступово", "Почни ретиноїд 2 рази на тиждень ввечері і додавай частоту, коли шкіра звикне."),
    "dryness": ("Зволож вологу шкіру", "Наноси крем на ще трохи вологу шкіру після вмивання — так він краще утримує воду."),
    "redness": ("Без спирту й ароматизаторів", "Для почервоніння обирай засоби з центелою чи пантенолом і вмивайся прохолодною водою."),
}


def _offline_advice(profile: dict, today: str) -> dict:
    """Порада дня за правилами: щодня інша, з урахуванням проблем шкіри з профілю."""
    pool = [_ADVICE_BY_CONCERN[c] for c in profile.get("concerns", []) if c in _ADVICE_BY_CONCERN]
    skin = _SKIN_UA.get(profile.get("skin_type"), "нормальна")
    pool.append(("SPF щодня", f"Для шкіри типу «{skin}» SPF — головний крок дня. Наноси його останнім вранці."))
    title, text = pool[date.fromisoformat(today).toordinal() % len(pool)]
    return {"title": title, "text": text}


def _offline_share(profile: dict, candidates: list[dict]) -> dict:
    """Запасний варіант без LUMI AI (немає ключа / інтернету): аналіз за правилами."""
    top = [{
        "id": p["id"], "brand": p["brand"], "name": p["name"],
        "category": p["category"], "price": p["price"],
        "reason": "Підходить під твій тип шкіри і бюджет",
        "shop_url": _shop_url(p),
    } for p in candidates[:3]]
    return {
        "message": "Профіль передано в LUMI AI (офлайн-режим)",
        "shared_fields": sorted(profile.keys()),
        "skin_type": profile["skin_type"],
        "analysis": _offline_analysis(profile),
        "top_products": top,
        "mode": "offline",
    }


@router.post("/share-profile")
def share_profile(user_id: int):
    """Аналіз результатів квізу і топ-3 засоби (#178, #106)."""
    profile = _checked_profile(user_id)
    candidates = _candidates(profile)
    by_id = {p["id"]: p for p in candidates}

    prompt_products = [
        {"id": p["id"], "brand": p["brand"], "name": p["name"], "category": p["category"],
         "effects": (p["effects"] or "")[:150], "price": p["price"]}
        for p in candidates
    ]
    try:
        result = ask_lumi_ai(user_id, "quiz_analysis",
                             {"profile": profile, "products": prompt_products})
    except HTTPException as e:
        if e.status_code != 503:
            raise
        return _offline_share(profile, candidates)

    top = []
    for item in result.get("top_products", []):
        product = by_id.get(item.get("id")) if isinstance(item, dict) else None
        if product and all(t["id"] != product["id"] for t in top):
            top.append({
                "id": product["id"], "brand": product["brand"], "name": product["name"],
                "category": product["category"], "price": product["price"],
                "reason": str(item.get("reason", ""))[:300],
                "shop_url": _shop_url(product),
            })
        if len(top) == 3:
            break

    if not result.get("analysis") or not top:
        return _offline_share(profile, candidates)

    return {
        "message": "Профіль передано в LUMI AI",
        "shared_fields": sorted(profile.keys()),
        "skin_type": result.get("skin_type", profile["skin_type"]),
        "analysis": str(result["analysis"])[:600],
        "top_products": top,
    }


# ---------- #179: порада дня на головній ----------
from datetime import date, datetime


def _init_advice_cache():
    conn = get_connection()
    try:
        conn.execute('''
            CREATE TABLE IF NOT EXISTS ai_daily_advice (
                user_id INTEGER NOT NULL,
                advice_date DATE NOT NULL,
                title TEXT NOT NULL,
                text TEXT NOT NULL,
                PRIMARY KEY (user_id, advice_date),
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            )
        ''')
        conn.commit()
    finally:
        conn.close()


_init_advice_cache()


def _time_of_day() -> str:
    hour = datetime.now().hour
    if hour < 12:
        return "ранок"
    if hour < 18:
        return "день"
    return "вечір"


def _user_routine(user_id: int) -> list[dict]:
    """Улюблені продукти як рутина; якщо таблиці ще немає — порожній список."""
    conn = get_connection()
    try:
        rows = conn.execute('''
            SELECT p.brand, p.name, p.category
            FROM favorite_products f JOIN products p ON p.id = f.product_id
            WHERE f.user_id = ?
        ''', (user_id,)).fetchall()
        return [dict(r) for r in rows]
    except Exception:
        return []
    finally:
        conn.close()


@router.get("/advice")
@main_router.get("/advice")
def daily_advice(user_id: int | None = None):
    """Порада дня (#179, #93): раз на день, кешується. Без user_id — загальна порада без AI."""
    today = date.today().isoformat()
    if user_id is None:
        return {"date": today, **GENERAL_ADVICE, "cached": False, "general": True}
    profile = _checked_profile(user_id)

    conn = get_connection()
    try:
        cached = conn.execute(
            "SELECT title, text FROM ai_daily_advice WHERE user_id = ? AND advice_date = ?",
            (user_id, today),
        ).fetchone()
    finally:
        conn.close()
    if cached:
        return {"date": today, "title": cached["title"], "text": cached["text"], "cached": True}

    try:
        result = ask_lumi_ai(user_id, "daily_advice", {
            "profile": profile,
            "routine": _user_routine(user_id),
            "time_of_day": _time_of_day(),
            "date": today,
        })
    except HTTPException as e:
        if e.status_code != 503:
            raise
        # LUMI AI недоступний (немає ключа / інтернету) — порада за правилами з профілю, без кешу
        return {"date": today, **_offline_advice(profile, today), "cached": False, "mode": "offline"}
    title = str(result.get("title", "")).strip()[:60]
    text = str(result.get("text", "")).strip()[:300]
    if not title or not text:
        return {"date": today, **_offline_advice(profile, today), "cached": False, "mode": "offline"}

    conn = get_connection()
    try:
        conn.execute(
            "INSERT OR REPLACE INTO ai_daily_advice (user_id, advice_date, title, text) VALUES (?, ?, ?, ?)",
            (user_id, today, title, text),
        )
        conn.commit()
    finally:
        conn.close()

    return {"date": today, "title": title, "text": text, "cached": False}



# ---------- #180: безпечність продукту і рекомендація щодо використання ----------
import json as _json


def _init_safety_cache():
    conn = get_connection()
    try:
        conn.execute('''
            CREATE TABLE IF NOT EXISTS ai_product_safety (
                user_id INTEGER NOT NULL,
                product_id INTEGER NOT NULL,
                quiz_version TEXT NOT NULL,
                result TEXT NOT NULL,
                PRIMARY KEY (user_id, product_id),
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            )
        ''')
        conn.commit()
    finally:
        conn.close()


_init_safety_cache()


def _quiz_version(user_id: int) -> str:
    """Коли користувач востаннє проходив опитування — змінюється після PUT /sendAnswers."""
    conn = get_connection()
    try:
        row = conn.execute(
            "SELECT updated_at FROM quiz_answers WHERE user_id = ?", (user_id,)
        ).fetchone()
    finally:
        conn.close()
    return str(row["updated_at"]) if row else ""


def product_safety(user_id: int, product_id: int) -> dict:
    """is_safe / reasons / usage; кеш для пари користувач + продукт (#180)."""
    conn = get_connection()
    try:
        product = conn.execute(
            "SELECT id, brand, name, category, ingredients, effects, description "
            "FROM products WHERE id = ?", (product_id,)
        ).fetchone()
    finally:
        conn.close()
    if product is None:
        raise HTTPException(status_code=404, detail="Продукт не знайдено")

    profile = _checked_profile(user_id)
    version = _quiz_version(user_id)

    conn = get_connection()
    try:
        cached = conn.execute(
            "SELECT quiz_version, result FROM ai_product_safety WHERE user_id = ? AND product_id = ?",
            (user_id, product_id),
        ).fetchone()
    finally:
        conn.close()
    if cached and cached["quiz_version"] == version:
        return {**_json.loads(cached["result"]), "cached": True}

    product_data = {k: (str(product[k] or ""))[:1500] for k in
                    ("brand", "name", "category", "ingredients", "effects", "description")}
    result = ask_lumi_ai(user_id, "product_safety",
                         {"profile": profile, "product": product_data})

    if not isinstance(result.get("is_safe"), bool) or not str(result.get("usage", "")).strip():
        raise HTTPException(status_code=503, detail="LUMI AI тимчасово недоступний")
    reasons = [
        {"ingredient": str(r.get("ingredient", ""))[:100],
         "explanation": str(r.get("explanation", ""))[:300]}
        for r in result.get("reasons", []) if isinstance(r, dict)
    ]
    data = {"product_id": product_id, "is_safe": result["is_safe"],
            "reasons": reasons, "usage": str(result["usage"])[:500]}

    conn = get_connection()
    try:
        conn.execute(
            "INSERT OR REPLACE INTO ai_product_safety (user_id, product_id, quiz_version, result) "
            "VALUES (?, ?, ?, ?)",
            (user_id, product_id, version, _json.dumps(data, ensure_ascii=False)),
        )
        conn.commit()
    finally:
        conn.close()
    return {**data, "cached": False}


@router.get("/products/{product_id}/safety")
def product_safety_endpoint(product_id: int, user_id: int):
    return product_safety(user_id, product_id)


# ---------- #181, #199: розпізнавання продукту за фото ----------
from difflib import SequenceMatcher

from fastapi import File, UploadFile

products_router = APIRouter(prefix="/products", tags=["Products"])

ALLOWED_IMAGE_TYPES = {"image/jpeg", "image/png"}
MAX_IMAGE_BYTES = 5 * 1024 * 1024
NOT_FOUND_TEXT = "Продукт не знайдено. Спробуй інше фото або штрих-код"


def _find_product(brand: str, name: str):
    """Шукає продукт у базі за брендом і найсхожішою назвою."""
    brand, name = brand.strip().lower(), name.strip().lower()
    if not name:
        return None
    conn = get_connection()
    try:
        rows = conn.execute(
            "SELECT id, brand, name, category, price, shop_url, image_url FROM products "
            "WHERE lower(brand) LIKE ? OR lower(name) LIKE ?",
            (f"%{brand}%" if brand else "%", f"%{name.split()[0]}%"),
        ).fetchall()
    finally:
        conn.close()

    best, best_score = None, 0.0
    for row in rows:
        score = SequenceMatcher(None, name, (row["name"] or "").lower()).ratio()
        if brand and brand in (row["brand"] or "").lower():
            score += 0.3
        if score > best_score:
            best, best_score = row, score
    return dict(best) if best and best_score >= 0.6 else None


@products_router.post("/recognize")
async def recognize_product(user_id: int, file: UploadFile = File(...)):
    """Фото упаковки → бренд і назва від AI → продукт з бази. Фото ніде не зберігається."""
    if file.content_type not in ALLOWED_IMAGE_TYPES:
        raise HTTPException(status_code=422, detail="Підтримуються лише JPG і PNG")
    image = await file.read(MAX_IMAGE_BYTES + 1)  # фото лише в пам'яті
    if len(image) > MAX_IMAGE_BYTES:
        raise HTTPException(status_code=422, detail="Фото має бути не більше 5 МБ")
    if not image:
        raise HTTPException(status_code=422, detail="Порожній файл")

    _ensure_user_exists(user_id)
    result = ask_lumi_ai(user_id, "product_recognition", {},
                         image=image, mime_type=file.content_type)
    del image

    product = _find_product(str(result.get("brand", "")), str(result.get("name", "")))
    if product is None:
        raise HTTPException(status_code=404, detail=NOT_FOUND_TEXT)
    return {"recognized": {"brand": result.get("brand"), "name": result.get("name")},
            "product": product}


# ---------- #182, #214: персональні рекомендації ----------
recommendations_router = APIRouter(tags=["Recommendations"])


def _init_recommendations_cache():
    conn = get_connection()
    try:
        conn.execute('''
            CREATE TABLE IF NOT EXISTS ai_recommendations (
                user_id INTEGER PRIMARY KEY,
                quiz_version TEXT NOT NULL,
                result TEXT NOT NULL,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            )
        ''')
        conn.commit()
    finally:
        conn.close()


_init_recommendations_cache()


@recommendations_router.get("/recommendations")
def personal_recommendations(user_id: int):
    """До 3 рекомендацій для окремих випадків; кеш до нового проходження опитування."""
    profile = _checked_profile(user_id)
    version = _quiz_version(user_id)

    conn = get_connection()
    try:
        cached = conn.execute(
            "SELECT quiz_version, result FROM ai_recommendations WHERE user_id = ?", (user_id,)
        ).fetchone()
    finally:
        conn.close()
    if cached and cached["quiz_version"] == version:
        return {**_json.loads(cached["result"]), "cached": True}

    favourites = _user_routine(user_id)
    candidates = _candidates(profile)
    by_id = {p["id"]: p for p in candidates}
    prompt_products = [
        {"id": p["id"], "brand": p["brand"], "name": p["name"], "category": p["category"],
         "effects": (p["effects"] or "")[:150], "price": p["price"]}
        for p in candidates
    ]
    result = ask_lumi_ai(user_id, "personal_recommendations", {
        "profile": profile, "favourites": favourites, "products": prompt_products,
    })

    recommendations = []
    for item in result.get("recommendations", [])[:3]:
        if not isinstance(item, dict) or not item.get("case") or not item.get("advice"):
            continue
        products = []
        for pid in item.get("products", []):
            product = by_id.get(pid)
            if product and len(products) < 2:
                products.append({
                    "id": product["id"], "brand": product["brand"], "name": product["name"],
                    "price": product["price"], "shop_url": _shop_url(product),
                })
        recommendations.append({
            "case": str(item["case"])[:100],
            "advice": str(item["advice"])[:300],
            "products": products,
        })

    if not recommendations:
        raise HTTPException(status_code=503, detail="LUMI AI тимчасово недоступний")

    data = {"recommendations": recommendations}
    conn = get_connection()
    try:
        conn.execute(
            "INSERT OR REPLACE INTO ai_recommendations (user_id, quiz_version, result) VALUES (?, ?, ?)",
            (user_id, version, _json.dumps(data, ensure_ascii=False)),
        )
        conn.commit()
    finally:
        conn.close()
    return {**data, "cached": False}


# ---------- #183, #251: ранкова і вечірня рутина з улюблених ----------
routine_router = APIRouter(prefix="/routine", tags=["My Routine"])

NO_FAVOURITES_TEXT = "Додай продукти в улюблені, щоб LUMI склав рутину"
SPF_WORDS = ("spf", "sunscreen", "sun protect", "solar", "uv ")
EVENING_ONLY_WORDS = ("retin", "acid", "aha", "bha", "glycolic", "salicylic", "lactic", "peel")


def _init_routine_table():
    conn = get_connection()
    try:
        conn.execute('''
            CREATE TABLE IF NOT EXISTS routine_steps (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                period VARCHAR(10) NOT NULL CHECK (period IN ('morning', 'evening')),
                step_order INTEGER NOT NULL,
                product_id INTEGER NOT NULL,
                step VARCHAR(100) NOT NULL,
                tip TEXT,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
                FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
            )
        ''')
        conn.commit()
    finally:
        conn.close()


_init_routine_table()


def _favourite_products(user_id: int) -> list[dict]:
    conn = get_connection()
    try:
        rows = conn.execute('''
            SELECT p.id AS product_id, p.brand, p.name, p.category, p.ingredients, p.effects
            FROM favorite_products f JOIN products p ON p.id = f.product_id
            WHERE f.user_id = ?
        ''', (user_id,)).fetchall()
    finally:
        conn.close()
    return [dict(r) for r in rows]


def _has_word(product: dict, words) -> bool:
    text = " ".join(str(product.get(k) or "") for k in ("name", "category", "ingredients")).lower()
    return any(w in text for w in words)


def _clean_steps(raw, favourites: dict, period: str) -> list[dict]:
    """Серверна перевірка правил: лише улюблені, SPF лише вранці, кислоти/ретиноїди лише ввечері."""
    steps, used = [], set()
    for item in raw if isinstance(raw, list) else []:
        if not isinstance(item, dict):
            continue
        product = favourites.get(item.get("product_id"))
        if product is None or product["product_id"] in used:
            continue
        if period == "evening" and _has_word(product, SPF_WORDS):
            continue
        if period == "morning" and _has_word(product, EVENING_ONLY_WORDS):
            continue
        used.add(product["product_id"])
        steps.append({
            "order": len(steps) + 1,
            "product_id": product["product_id"],
            "brand": product["brand"], "name": product["name"],
            "step": str(item.get("step", ""))[:100] or (product["category"] or "Крок"),
            "tip": str(item.get("tip", ""))[:200],
        })
    return steps


def get_routine(user_id: int) -> dict:
    conn = get_connection()
    try:
        rows = conn.execute('''
            SELECT r.period, r.step_order, r.product_id, r.step, r.tip, p.brand, p.name
            FROM routine_steps r JOIN products p ON p.id = r.product_id
            WHERE r.user_id = ? ORDER BY r.period, r.step_order
        ''', (user_id,)).fetchall()
    finally:
        conn.close()
    result = {"morning": [], "evening": []}
    for r in rows:
        result[r["period"]].append({
            "order": r["step_order"], "product_id": r["product_id"],
            "brand": r["brand"], "name": r["name"], "step": r["step"], "tip": r["tip"],
        })
    return result


def build_routine(user_id: int) -> dict:
    """Генерує рутину через LUMI AI і зберігає її. Використовується і для #254."""
    profile = _checked_profile(user_id)
    favourites = _favourite_products(user_id)
    if not favourites:
        raise HTTPException(status_code=400, detail=NO_FAVOURITES_TEXT)

    prompt_favourites = [
        {"product_id": p["product_id"], "brand": p["brand"], "name": p["name"],
         "category": p["category"], "ingredients": (p["ingredients"] or "")[:300]}
        for p in favourites
    ]
    result = ask_lumi_ai(user_id, "build_routine",
                         {"profile": profile, "favourites": prompt_favourites})

    by_id = {p["product_id"]: p for p in favourites}
    morning = _clean_steps(result.get("morning"), by_id, "morning")
    evening = _clean_steps(result.get("evening"), by_id, "evening")
    if not morning and not evening:
        raise HTTPException(status_code=503, detail="LUMI AI тимчасово недоступний")

    conn = get_connection()
    try:
        conn.execute("DELETE FROM routine_steps WHERE user_id = ?", (user_id,))
        for period, steps in (("morning", morning), ("evening", evening)):
            for s in steps:
                conn.execute(
                    "INSERT INTO routine_steps (user_id, period, step_order, product_id, step, tip) "
                    "VALUES (?, ?, ?, ?, ?, ?)",
                    (user_id, period, s["order"], s["product_id"], s["step"], s["tip"]),
                )
        conn.commit()
    finally:
        conn.close()
    return {"morning": morning, "evening": evening}


def remove_product_from_routine(user_id: int, product_id: int):
    """Для #254: прибрати кроки видаленого продукту одразу, ще до відповіді ШІ."""
    conn = get_connection()
    try:
        conn.execute("DELETE FROM routine_steps WHERE user_id = ? AND product_id = ?",
                     (user_id, product_id))
        conn.commit()
    finally:
        conn.close()


@routine_router.post("/generate")
def generate_routine(user_id: int):
    return build_routine(user_id)


@routine_router.get("")
def read_routine(user_id: int):
    _ensure_user_exists(user_id)
    return get_routine(user_id)



# ---------- #184, #224: оцінка прогресу / регресу шкіри ----------
from datetime import timedelta

progress_router = APIRouter(prefix="/progress", tags=["Progress"])
TRENDS = ("progress", "stable", "regress")


def _init_assessments_table():
    conn = get_connection()
    try:
        conn.execute('''
            CREATE TABLE IF NOT EXISTS skin_assessments (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                trend VARCHAR(10) NOT NULL CHECK (trend IN ('progress', 'stable', 'regress')),
                summary TEXT NOT NULL,
                next_steps TEXT NOT NULL,
                quiz_version TEXT,
                profile_snapshot TEXT,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            )
        ''')
        conn.commit()
    finally:
        conn.close()


_init_assessments_table()


def _streak(user_id: int) -> int:
    try:
        from main import get_streak  # ендпоінт стріку (#126)
        return get_streak(user_id)["streak"]
    except Exception:
        return 0


def _adherence(user_id: int) -> dict | str:
    """Відсоток виконаних кроків рутини за 7 і 30 днів (якщо є відмітки з #99)."""
    conn = get_connection()
    try:
        total_steps = conn.execute(
            "SELECT COUNT(*) FROM routine_steps WHERE user_id = ?", (user_id,)
        ).fetchone()[0]
        if not total_steps:
            return "немає даних (рутина ще не складена)"
        result = {}
        for days in (7, 30):
            since = (date.today() - timedelta(days=days)).isoformat()
            done = conn.execute(
                'SELECT COUNT(*) FROM routine_checks WHERE user_id = ? AND "date" >= ?',
                (user_id, since),
            ).fetchone()[0]
            result[f"last_{days}_days_percent"] = min(100, round(done * 100 / (total_steps * days)))
        return result
    except Exception:
        return "немає даних (відмітки виконання ще не ведуться)"
    finally:
        conn.close()


def _rows_to_assessments(rows) -> list[dict]:
    return [{"trend": r["trend"], "summary": r["summary"],
             "next_steps": _json.loads(r["next_steps"]), "created_at": r["created_at"]}
            for r in rows]


def assess_skin(user_id: int) -> dict:
    """Нова оцінка через LUMI AI; зберігається з датою (#184)."""
    profile = _checked_profile(user_id)
    conn = get_connection()
    try:
        prev = conn.execute(
            "SELECT trend, summary, next_steps, profile_snapshot, created_at FROM skin_assessments "
            "WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 1", (user_id,)
        ).fetchone()
    finally:
        conn.close()

    result = ask_lumi_ai(user_id, "skin_progress", {
        "profile": profile,
        "previous_profile": _json.loads(prev["profile_snapshot"]) if prev and prev["profile_snapshot"] else "немає",
        "previous_assessment": {"trend": prev["trend"], "summary": prev["summary"],
                                "date": prev["created_at"]} if prev else "немає",
        "adherence": _adherence(user_id),
        "streak": _streak(user_id),
    })

    trend = result.get("trend")
    summary = str(result.get("summary", "")).strip()[:400]
    next_steps = [str(s)[:200] for s in result.get("next_steps", []) if str(s).strip()][:3]
    if trend not in TRENDS or not summary:
        raise HTTPException(status_code=503, detail="LUMI AI тимчасово недоступний")

    conn = get_connection()
    try:
        conn.execute(
            "INSERT INTO skin_assessments (user_id, trend, summary, next_steps, quiz_version, profile_snapshot) "
            "VALUES (?, ?, ?, ?, ?, ?)",
            (user_id, trend, summary, _json.dumps(next_steps, ensure_ascii=False),
             _quiz_version(user_id), _json.dumps(profile, ensure_ascii=False)),
        )
        conn.commit()
    finally:
        conn.close()
    return {"trend": trend, "summary": summary, "next_steps": next_steps}


@progress_router.get("/skin")
def skin_progress(user_id: int):
    """Остання оцінка + історія за 30 днів.
    Нова оцінка робиться автоматично, якщо сьогодні її ще не було
    або користувач повторно пройшов опитування."""
    _ensure_user_exists(user_id)
    conn = get_connection()
    try:
        last = conn.execute(
            "SELECT date(created_at) AS day, quiz_version FROM skin_assessments "
            "WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 1", (user_id,)
        ).fetchone()
    finally:
        conn.close()

    needs_new = (last is None or last["day"] != date.today().isoformat()
                 or last["quiz_version"] != _quiz_version(user_id))
    if needs_new:
        assess_skin(user_id)

    since = (date.today() - timedelta(days=30)).isoformat()
    conn = get_connection()
    try:
        rows = conn.execute(
            "SELECT trend, summary, next_steps, created_at FROM skin_assessments "
            "WHERE user_id = ? AND date(created_at) >= ? ORDER BY created_at DESC, id DESC",
            (user_id, since),
        ).fetchall()
    finally:
        conn.close()
    history = _rows_to_assessments(rows)
    return {"latest": history[0] if history else None, "history": history, "updated": needs_new}


# ---------- #187: чат-бот з історією ----------
from pydantic import BaseModel, Field

from ai_service import AIUnavailable, run_prompt

CHAT_HISTORY_LIMIT = 10


class ChatMessage(BaseModel):
    message: str = Field(min_length=1, max_length=500)


def _init_chat_table():
    conn = get_connection()
    try:
        conn.execute('''
            CREATE TABLE IF NOT EXISTS chat_messages (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                role VARCHAR(10) NOT NULL CHECK (role IN ('user', 'assistant')),
                content TEXT NOT NULL,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            )
        ''')
        conn.execute("CREATE INDEX IF NOT EXISTS idx_chat_user ON chat_messages (user_id, id)")
        conn.commit()
    finally:
        conn.close()


_init_chat_table()


def _registered_user(user_id: int):
    conn = get_connection()
    try:
        row = conn.execute("SELECT id FROM users WHERE id = ?", (user_id,)).fetchone()
    finally:
        conn.close()
    if row is None:
        raise HTTPException(status_code=401, detail="Увійди або зареєструйся, щоб писати LUMI AI")


def _chat_history(user_id: int, limit: int | None = None) -> list[dict]:
    conn = get_connection()
    try:
        if limit:
            rows = conn.execute(
                "SELECT role, content, created_at FROM chat_messages WHERE user_id = ? "
                "ORDER BY id DESC LIMIT ?", (user_id, limit)
            ).fetchall()
            rows = list(reversed(rows))
        else:
            rows = conn.execute(
                "SELECT role, content, created_at FROM chat_messages WHERE user_id = ? ORDER BY id",
                (user_id,)
            ).fetchall()
    finally:
        conn.close()
    return [dict(r) for r in rows]


def _profile_for_chat(user_id: int):
    """Профіль шкіри йде в промт лише за згоди ai_profile_sharing і пройденого опитування."""
    if not has_consent(user_id, "ai_profile_sharing"):
        return None
    profile = get_skin_profile(user_id)
    if profile is None or validate_skin_profile(profile):
        return None
    return profile


@router.post("/chat")
def chat(data: ChatMessage, user_id: int):
    """Повідомлення → відповідь LUMI AI з урахуванням профілю і останніх 10 повідомлень."""
    _registered_user(user_id)
    message = data.message.strip()
    if not message:
        raise HTTPException(status_code=422, detail={"message": "Повідомлення не може бути порожнім"})

    profile = _profile_for_chat(user_id)
    history = [{"role": m["role"], "content": m["content"]}
               for m in _chat_history(user_id, CHAT_HISTORY_LIMIT)]
    try:
        result = run_prompt("chat", {
            "profile": profile or "невідомий (немає згоди на передачу профілю або опитування не пройдене)",
            "history": history or "немає",
            "message": message,
        })
    except AIUnavailable:
        log_event(user_id, "profile_shared", "skin_profile", "error",
                  consumer=CONSUMER, reason="чат: AI недоступний")
        raise HTTPException(status_code=503, detail="LUMI AI тимчасово недоступний")

    reply = str(result.get("reply", "")).strip()[:1000]
    if not reply:
        raise HTTPException(status_code=503, detail="LUMI AI тимчасово недоступний")
    if profile is not None:
        log_event(user_id, "profile_shared", "skin_profile", "success",
                  consumer=CONSUMER, reason="чат")

    conn = get_connection()
    try:
        conn.execute("INSERT INTO chat_messages (user_id, role, content) VALUES (?, 'user', ?)",
                     (user_id, message))
        conn.execute("INSERT INTO chat_messages (user_id, role, content) VALUES (?, 'assistant', ?)",
                     (user_id, reply))
        conn.commit()
    finally:
        conn.close()
    return {"reply": reply, "profile_used": profile is not None}


@router.get("/chat/history")
def chat_history(user_id: int):
    _registered_user(user_id)
    return {"messages": _chat_history(user_id)}


@router.delete("/chat/history")
def clear_chat(user_id: int):
    """Почати новий чат."""
    _registered_user(user_id)
    conn = get_connection()
    try:
        deleted = conn.execute("DELETE FROM chat_messages WHERE user_id = ?", (user_id,)).rowcount
        conn.commit()
    finally:
        conn.close()
    return {"message": "Почато новий чат", "deleted": deleted}


# ---------- #205: порівняння двох продуктів ----------
def _split_ingredients(text: str | None) -> dict[str, str]:
    """'Aqua, Glycerin, ...' → {'aqua': 'Aqua', 'glycerin': 'Glycerin'} (порядок збережено)."""
    result = {}
    import re
    # кома між цифрами — частина назви (1,2-Hexanediol), тому по ній не ділимо
    for part in re.split(r"(?<!\d),|,(?!\d)", (text or "").replace(";", ",")):
        name = part.strip().strip(".")
        if name and name.lower() not in result:
            result[name.lower()] = name
    return result


def _safety_or_none(user_id: int, product_id: int):
    """Оцінка з #180; якщо немає згоди / опитування / AI недоступний — None з поясненням."""
    try:
        return product_safety(user_id, product_id), None
    except HTTPException as e:
        if e.status_code in (403, 404, 422, 503):
            return None, str(e.detail)
        raise


@products_router.get("/compare")
def compare_products(ids: str, user_id: int):
    """GET /products/compare?ids=<id1>,<id2>&user_id=… — обидва продукти, безпечність
    для користувача і спільні / відмінні інгредієнти."""
    try:
        id_list = [int(x) for x in ids.split(",") if x.strip()]
    except ValueError:
        raise HTTPException(status_code=422, detail="ids — це два числа через кому, наприклад ids=12,34")
    if len(id_list) != 2 or id_list[0] == id_list[1]:
        raise HTTPException(status_code=422, detail="Потрібно рівно два різні id продуктів")

    _ensure_user_exists(user_id)
    conn = get_connection()
    try:
        products = []
        for pid in id_list:
            row = conn.execute(
                "SELECT id, brand, name, category, price, ingredients, image_url, shop_url "
                "FROM products WHERE id = ?", (pid,)
            ).fetchone()
            if row is None:
                raise HTTPException(status_code=404, detail=f"Продукт {pid} не знайдено")
            products.append(dict(row))
    finally:
        conn.close()

    first, second = (_split_ingredients(p["ingredients"]) for p in products)
    common = [first[k] for k in first if k in second]
    only_first = [first[k] for k in first if k not in second]
    only_second = [second[k] for k in second if k not in first]

    result = []
    for p in products:
        safety, note = _safety_or_none(user_id, p["id"])
        result.append({**p, "shop_url": _shop_url(p), "safety": safety, "safety_note": note})

    return {
        "products": result,
        "ingredients": {
            "common": common,
            "only_first": only_first,
            "only_second": only_second,
        },
    }
