"""Головна сторінка: виконання рутини за сьогодні (#97) і нагадування (#91).

Обидва беруть кроки My Today Routine (#99) і сьогоднішні відмітки — ті самі,
що бачить користувач у чек-листі, тому відсоток і нагадування з ним збігаються.
"""
from datetime import datetime
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, HTTPException

from common import get_user_or_404
from database import get_connection
from progress import _percent
from routine import _today_routine
from settings import _read_settings
from skin_profile import get_skin_profile

router = APIRouter(prefix="/main", tags=["Main"])

DEFAULT_TZ = "Europe/Kyiv"
MOTIVATION = [
    "Шкіра любить сталість — навіть два кроки щодня дають результат ✨",
    "Сьогоднішня рутина виконана. Так тримати! 🌸",
]


def _today_counts(user_id: int) -> dict:
    conn = get_connection()
    try:
        get_user_or_404(conn, user_id)
        routine = _today_routine(conn, user_id)
        settings = _read_settings(conn, user_id)
    finally:
        conn.close()
    return {"routine": routine, "settings": settings}


@router.get("/completeness")
def today_completeness(user_id: int):
    routine = _today_counts(user_id)["routine"]
    done, total = routine["done_count"], routine["total"]
    return {"date": routine["date"], "done": done, "total": total, "percent": _percent(done, total)}


def _now(tz: str) -> datetime:
    return datetime.now(ZoneInfo(tz))


def _minutes(hhmm: str) -> int:
    h, m = hhmm.split(":")
    return int(h) * 60 + int(m)


def _steps_text(steps: list[dict]) -> str:
    names = [s["step"].lower() for s in steps]
    return ", ".join(names[:-1]) + " і " + names[-1] if len(names) > 1 else names[0]


@router.get("/reminder")
def today_reminder(user_id: int, tz: str = DEFAULT_TZ):
    try:
        ZoneInfo(tz)
    except (ZoneInfoNotFoundError, ValueError):
        raise HTTPException(status_code=422, detail="Невідомий часовий пояс, наприклад Europe/Kyiv")
    now = _now(tz)

    data = _today_counts(user_id)
    if get_skin_profile(user_id) is None:
        return {
            "type": "no_routine",
            "text": "У тебе ще немає рутини. Пройди тест шкіри — і LUMI складе її для тебе.",
            "link": "#routine",
            "undone": [],
        }

    settings, steps = data["settings"], data["routine"]["steps"]
    minute = now.hour * 60 + now.minute
    reminders_on = settings["reminders_enabled"]

    period = None
    if reminders_on and 5 * 60 <= minute < 12 * 60 and minute >= _minutes(settings["morning_time"]):
        period = "morning"
    elif reminders_on and (minute >= 18 * 60 or minute < 5 * 60) and (
        minute >= _minutes(settings["evening_time"]) or minute < 5 * 60
    ):
        period = "evening"

    if period:
        undone = [s for s in steps if s["time"] == period and not s["done"]]
        if undone:
            label = "Ранкова" if period == "morning" else "Вечірня"
            return {
                "type": period,
                "text": f"{label} рутина ще не завершена: {_steps_text(undone)}.",
                "link": "#routine",
                "undone": [s["step_id"] for s in undone],
            }

    all_done = steps and all(s["done"] for s in steps)
    return {
        "type": "motivation",
        "text": MOTIVATION[1] if all_done else MOTIVATION[0],
        "link": None,
        "undone": [],
    }
