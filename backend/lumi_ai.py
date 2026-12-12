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
            detail="Потрібна згода на передачу профілю в LUMI AI. Надайте її: "
                   "POST /consents з {\"type\": \"ai_profile_sharing\", \"granted\": true}",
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
    result = ask_lumi_ai(user_id, "quiz_analysis",
                         {"profile": profile, "products": prompt_products})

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
        raise HTTPException(status_code=503, detail="LUMI AI тимчасово недоступний")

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

    result = ask_lumi_ai(user_id, "daily_advice", {
        "profile": profile,
        "routine": _user_routine(user_id),
        "time_of_day": _time_of_day(),
        "date": today,
    })
    title = str(result.get("title", "")).strip()[:60]
    text = str(result.get("text", "")).strip()[:300]
    if not title or not text:
        raise HTTPException(status_code=503, detail="LUMI AI тимчасово недоступний")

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