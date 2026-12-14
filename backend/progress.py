"""Progress: відсоток виконання рутини (#221) і виконання по днях (daily).

Рахує відмітки My Today Routine (#99) відносно кроків рутини користувача.
Дні до того, як у користувача з'явилася рутина (пройдено тест; без тесту — реєстрація), не враховуються.
"""
from datetime import date, timedelta
from fastapi import APIRouter, HTTPException, Query

from common import get_user_or_404
from database import get_connection
from routine import build_routine_steps
from skin_profile import get_skin_profile

router = APIRouter(prefix="/progress", tags=["Progress"])

TIME_LABEL = {"morning": "Ранок", "evening": "Вечір"}


def _percent(done: int, total: int) -> int:
    # 12,5 → 13, як Math.round на фронтенді (round() у Python дав би 12)
    return int(done * 100 / total + 0.5) if total else 0


def routine_start(conn, user_id: int) -> date:
    row = conn.execute(
        "SELECT date(created_at) AS d FROM quiz_answers WHERE user_id = ?", (user_id,)
    ).fetchone()
    if row is None or row["d"] is None:
        row = conn.execute("SELECT date(created_at) AS d FROM users WHERE id = ?", (user_id,)).fetchone()
    return date.fromisoformat(row["d"]) if row and row["d"] else date.today()


def routine_adherence(conn, user_id: int, start: date, end: date) -> dict:
    """Відсотки виконання за [start, end]; спільне для Progress (#221) і Reports (#259)."""
    start = max(start, routine_start(conn, user_id))
    steps = build_routine_steps(get_skin_profile(user_id))
    step_ids = {s["step_id"] for s in steps}
    days = max((end - start).days + 1, 0)

    checks: dict[str, set[str]] = {}
    if days:
        for row in conn.execute(
            "SELECT step_id, date FROM routine_checks WHERE user_id = ? AND date BETWEEN ? AND ?",
            (user_id, start.isoformat(), end.isoformat()),
        ):
            if row["step_id"] in step_ids:
                checks.setdefault(str(row["date"]), set()).add(row["step_id"])

    def done_of(ids) -> int:
        return sum(len(day & ids) for day in checks.values())

    daily = []
    for i in range(days):
        day = (start + timedelta(days=i)).isoformat()
        done = len(checks.get(day, set()))
        daily.append({"date": day, "done": done, "total": len(step_ids),
                      "percent": _percent(done, len(step_ids))})

    morning = {s["step_id"] for s in steps if s["time"] == "morning"}
    evening = {s["step_id"] for s in steps if s["time"] == "evening"}
    return {
        "from": start.isoformat() if days else None,
        "to": end.isoformat() if days else None,
        "counted_days": days,
        "morning_percent": _percent(done_of(morning), len(morning) * days),
        "evening_percent": _percent(done_of(evening), len(evening) * days),
        "total_percent": _percent(done_of(step_ids), len(step_ids) * days),
        "habits": [
            {
                "step_id": s["step_id"],
                "name": f"{TIME_LABEL[s['time']]}: {s['step'].lower()}",
                "percent": _percent(sum(s["step_id"] in day for day in checks.values()), days),
            }
            for s in steps
        ],
        "daily": daily,  # по днях — для графіка і календаря на сторінці Progress
        "_checks": checks,
    }


@router.get("/routine")
def get_routine_adherence(user_id: int, period: int = Query(7)):
    if period not in (7, 30):
        raise HTTPException(status_code=422, detail="Період: 7 або 30 днів")
    conn = get_connection()
    try:
        get_user_or_404(conn, user_id)
        today = date.today()
        result = routine_adherence(conn, user_id, today - timedelta(days=period - 1), today)
    finally:
        conn.close()
    result.pop("_checks")
    return {"period": period, **result}
