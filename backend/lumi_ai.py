"""Передача профілю шкіри в LUMI AI (задачі 5.7 / UC-07 і #106).

Порядок кроків:
користувач → згода → профіль (з опитування) → JSON Schema → LUMI AI (mock) → журнал.
У LUMI AI йде лише профіль зі схеми: без email, імені, статі та id.
LUMI AI повертає оцінку, рекомендації і топ-3 засоби з каталогу з посиланнями на магазини.
"""
from urllib.parse import quote_plus

from fastapi import APIRouter, HTTPException

from audit import log_event
from consents import has_consent
from database import get_connection
from skin_profile import get_skin_profile, validate_skin_profile

CONSUMER = "LUMI AI"

router = APIRouter(prefix="/ai", tags=["LUMI AI"])

SKIN_TYPE_ADVICE = {
    "dry": "Шкіра суха: потрібне м'яке очищення, зволожувальна сироватка і живильний крем з керамідами.",
    "oily": "Шкіра жирна: легке гелеве очищення, засоби з ніацинамідом і некомедогенний крем.",
    "combination": "Шкіра комбінована: матувальні засоби на Т-зону і зволоження для щік.",
    "normal": "Шкіра нормальна: базовий догляд — очищення, зволоження і щоденний SPF.",
}
CONCERN_ADVICE = {
    "acne": "проти висипань — засоби з BHA (саліциловою кислотою)",
    "pores": "для пор — ніацинамід",
    "pigmentation": "проти пігментації — вітамін C і обов'язковий SPF",
    "wrinkles": "проти зморшок — ретиноїди ввечері",
    "dryness": "проти сухості — гіалуронова кислота",
    "redness": "проти почервоніння — заспокійливі засоби з центелою",
}

# Ключові слова для підбору засобів з каталогу (укр. та англ.)
SKIN_TYPE_KEYWORDS = {
    "dry": ["зволож", "сух", "керамід", "гіалурон", "hydrat", "dry", "ceramide", "hyaluron"],
    "oily": ["жирн", "матув", "себум", "ніацинамід", "oily", "matt", "sebum", "niacinamide"],
    "combination": ["комбін", "матув", "зволож", "ніацинамід", "combination", "niacinamide", "hydrat"],
    "normal": ["нормальн", "зволож", "spf", "normal", "hydrat"],
}
CONCERN_KEYWORDS = {
    "acne": ["акне", "висип", "саліцил", "acne", "salicylic", "bha"],
    "pores": ["пор", "ніацинамід", "pore", "niacinamide"],
    "pigmentation": ["пігмент", "освітл", "вітамін c", "pigment", "brighten", "vitamin c"],
    "wrinkles": ["зморш", "ретин", "пептид", "wrinkle", "retin", "peptide", "anti-aging"],
    "dryness": ["сух", "зволож", "гіалурон", "hydrat", "hyaluron"],
    "redness": ["почервон", "заспок", "центел", "redness", "sooth", "centella"],
}


def build_prompt(profile: dict) -> str:
    """Промт, який отримує LUMI AI. Містить лише поля профілю, без персональних даних."""
    concerns = ", ".join(profile.get("concerns", [])) or "немає"
    return (
        "Ти косметолог-консультант LUMI. Оціни стан шкіри і дай рекомендації.\n"
        f"Тип шкіри: {profile['skin_type']}; чутливість: {profile['sensitivity']}; "
        f"проблеми: {concerns}; висипання: {profile['breakouts']}; сон: {profile['sleep']}; "
        f"сонце: {profile['sun_exposure']}; поточний догляд: {profile['routine']}; "
        f"бюджет: {profile['budget']}; вік: {profile['age_group']}.\n"
        "Поверни: коротку оцінку, поради і топ-3 засоби з каталогу."
    )


def pick_top_products(profile: dict, limit: int = 3) -> list[dict]:
    """Топ-3 засоби з каталогу products за збігом з типом шкіри і проблемами."""
    keywords = list(SKIN_TYPE_KEYWORDS.get(profile["skin_type"], []))
    for concern in profile.get("concerns", []):
        keywords += CONCERN_KEYWORDS.get(concern, [])

    conn = get_connection()
    try:
        rows = conn.execute(
            "SELECT id, name, brand, category, ingredients, effects FROM products"
        ).fetchall()
    finally:
        conn.close()

    scored = []
    for row in rows:
        text = " ".join(str(row[k] or "") for k in ("name", "category", "ingredients", "effects")).lower()
        score = sum(1 for word in keywords if word in text)
        scored.append((score, row["id"], row))
    scored.sort(key=lambda item: (-item[0], item[1]))

    top = []
    for score, _, row in scored[:limit]:
        title = f"{row['brand'] or ''} {row['name']}".strip()
        top.append({
            "id": row["id"],
            "name": row["name"],
            "brand": row["brand"],
            "category": row["category"],
            "match_score": score,
            "shop_url": "https://www.google.com/search?q=" + quote_plus(f"{title} купити"),
        })
    return top


def mock_lumi_ai(profile: dict) -> dict:
    """Імітує відповідь LUMI AI на промт. Отримує лише профіль зі схеми."""
    tips = [CONCERN_ADVICE[c] for c in profile.get("concerns", []) if c in CONCERN_ADVICE]
    return {
        "skin_type": profile["skin_type"],
        "summary": SKIN_TYPE_ADVICE.get(profile["skin_type"], "Базовий догляд."),
        "tips": tips,
        "top_products": pick_top_products(profile),
    }


def _ensure_user_exists(user_id: int):
    conn = get_connection()
    try:
        row = conn.execute("SELECT id FROM users WHERE id = ?", (user_id,)).fetchone()
    finally:
        conn.close()
    if row is None:
        raise HTTPException(status_code=404, detail="Користувача не знайдено")


@router.post("/share-profile")
def share_profile(user_id: int):
    # 1. Користувач
    _ensure_user_exists(user_id)

    # 2. Згода на передачу профілю в LUMI AI
    if not has_consent(user_id, "ai_profile_sharing"):
        log_event(user_id, "profile_shared", "skin_profile", "denied",
                  consumer=CONSUMER, reason="немає згоди ai_profile_sharing")
        raise HTTPException(status_code=403, detail="Потрібна згода на передачу профілю в LUMI AI. Надайте її: POST /consents з {\"type\": \"ai_profile_sharing\", \"granted\": true} або при реєстрації consent_ai_profile_sharing: true",)

    # 3. Профіль з відповідей опитування
    profile = get_skin_profile(user_id)
    if profile is None:
        log_event(user_id, "profile_shared", "skin_profile", "denied",
                  consumer=CONSUMER, reason="опитування не пройдене")
        raise HTTPException(status_code=404, detail="Спершу пройдіть опитування")

    # 4. Валідація за JSON Schema
    errors = validate_skin_profile(profile)
    if errors:
        log_event(user_id, "profile_shared", "skin_profile", "invalid",
                  consumer=CONSUMER, reason=errors[0][:255])
        raise HTTPException(status_code=422,
                            detail={"message": "Профіль не пройшов перевірку", "errors": errors})

    # 5. Запит до LUMI AI промтом (імітація)
    try:
        prompt = build_prompt(profile)
        analysis = mock_lumi_ai(profile)
    except Exception:
        log_event(user_id, "profile_shared", "skin_profile", "error",
                  consumer=CONSUMER, reason="LUMI AI не відповів")
        raise HTTPException(status_code=502, detail="LUMI AI тимчасово недоступний")

    # 6. Журнал
    log_event(user_id, "profile_shared", "skin_profile", "success", consumer=CONSUMER)

    return {
        "message": "Профіль передано в LUMI AI",
        "shared_fields": sorted(profile.keys()),
        "prompt": prompt,
        "analysis": analysis,
    }