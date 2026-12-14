"""My Today Routine на головній сторінці (#99).

Кроки рутини будуються з профілю шкіри так само, як на сторінці результатів тесту
(frontend/src/data/skin-profile.js). Якщо тест ще не пройдено — базова рутина для нормальної шкіри.
Відмітки зберігаються в routine_checks; streak (GET /users/{id}/streak) рахує і їх.
"""
from datetime import date

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from common import get_user_or_404
from database import get_connection
from skin_profile import get_skin_profile

router = APIRouter(prefix="/main/routine", tags=["Main"])

CLEANSER = {
    "dry": "кремова пінка або гель без сульфатів",
    "oily": "гель з цинком",
    "combination": "м’який гель",
    "normal": "м’який гель",
}
MOISTURIZER = {
    "dry": "крем з керамідами",
    "oily": "легкий гель-крем",
    "combination": "легкий гель-крем",
    "normal": "зволожувальний крем",
}
CONCERN_ACTIVES = {
    "acne": "саліцилова кислота (BHA)",
    "pores": "ніацинамід",
    "pigmentation": "вітамін C",
    "wrinkles": "ретинол",
    "dryness": "гіалуронова кислота",
    "redness": "пантенол і центела",
}


def build_routine_steps(profile) -> list[dict]:
    profile = profile or {}
    skin = profile.get("skin_type") or "normal"
    actives = [CONCERN_ACTIVES[c] for c in profile.get("concerns") or [] if c in CONCERN_ACTIVES][:2]
    morning_active = next((a for a in actives if a in ("вітамін C", "ніацинамід")), actives[0] if actives else None)
    evening_active = next((a for a in actives if a != morning_active), morning_active)
    if evening_active == "ретинол" and profile.get("sensitivity") == "high":
        evening_active = "ретинол 0,2%, двічі на тиждень"
    much_sun = profile.get("sun_exposure") in ("1h_3h", "gt_3h")

    steps = [
        ("morning_cleanse", "morning", "Очищення", CLEANSER[skin]),
        ("morning_serum", "morning", "Сироватка", morning_active),
        ("morning_moisturize", "morning", "Зволоження", MOISTURIZER[skin]),
        ("morning_spf", "morning", "Захист від сонця",
         "SPF 50, оновлювати кожні 2 години" if much_sun else "SPF 30–50 щодня"),
        ("evening_remove", "evening", "Демакіяж", "гідрофільна олія або міцелярна вода"),
        ("evening_cleanse", "evening", "Очищення", CLEANSER[skin]),
        ("evening_active", "evening", "Активний догляд", evening_active),
        ("evening_moisturize", "evening", "Зволоження", MOISTURIZER[skin]),
    ]
    return [
        {"step_id": step_id, "time": time, "step": step, "what": what}
        for step_id, time, step, what in steps
        if what
    ]


class RoutineCheck(BaseModel):
    step_id: str
    done: bool


def _today_routine(conn, user_id: int) -> dict:
    today = date.today().isoformat()
    done = {
        row["step_id"]
        for row in conn.execute(
            "SELECT step_id FROM routine_checks WHERE user_id = ? AND date = ?", (user_id, today)
        )
    }
    steps = build_routine_steps(get_skin_profile(user_id))
    for step in steps:
        step["done"] = step["step_id"] in done
    return {
        "date": today,
        "steps": steps,
        "done_count": sum(s["done"] for s in steps),
        "total": len(steps),
    }


@router.get("/today")
def get_today_routine(user_id: int):
    conn = get_connection()
    try:
        get_user_or_404(conn, user_id)
        return _today_routine(conn, user_id)
    finally:
        conn.close()


@router.post("/check")
def check_routine_step(user_id: int, data: RoutineCheck):
    conn = get_connection()
    try:
        get_user_or_404(conn, user_id)
        step_ids = {s["step_id"] for s in build_routine_steps(get_skin_profile(user_id))}
        if data.step_id not in step_ids:
            raise HTTPException(status_code=404, detail="Такого кроку немає у твоїй рутині")

        today = date.today().isoformat()
        if data.done:
            conn.execute(
                "INSERT OR IGNORE INTO routine_checks (user_id, step_id, date) VALUES (?, ?, ?)",
                (user_id, data.step_id, today),
            )
        else:
            conn.execute(
                "DELETE FROM routine_checks WHERE user_id = ? AND step_id = ? AND date = ?",
                (user_id, data.step_id, today),
            )
        conn.commit()
        return _today_routine(conn, user_id)
    finally:
        conn.close()
