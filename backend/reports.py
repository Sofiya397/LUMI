"""Reports: статистика за місяць (#259).

Збирає виконання рутини (#221), серії днів догляду (#126) і оцінки стану шкіри від LUMI AI (#224).
Оцінки беруться з таблиці skin_assessments, якщо модуль #224 уже є; інакше список порожній.
"""
import calendar
import re
import sqlite3
from datetime import date, timedelta

from fastapi import APIRouter, HTTPException

from common import get_user_or_404
from database import get_connection
from progress import routine_adherence

router = APIRouter(prefix="/reports", tags=["Reports"])

MONTH_RE = re.compile(r"^(\d{4})-(0[1-9]|1[0-2])$")


def _month_bounds(month: str) -> tuple[date, date]:
    match = MONTH_RE.match(month)
    if not match:
        raise HTTPException(status_code=422, detail="Місяць у форматі РРРР-ММ, наприклад 2026-12")
    year, mon = int(match[1]), int(match[2])
    start = date(year, mon, 1)
    today = date.today()
    if start > today:
        raise HTTPException(status_code=422, detail="Цей місяць ще не настав")
    return start, min(date(year, mon, calendar.monthrange(year, mon)[1]), today)


def _skin_assessments(conn, user_id: int, start: date, end: date) -> list[dict]:
    try:
        rows = conn.execute(
            """
            SELECT trend, summary, created_at FROM skin_assessments
            WHERE user_id = ? AND date(created_at) BETWEEN ? AND ?
            ORDER BY created_at
            """,
            (user_id, start.isoformat(), end.isoformat()),
        ).fetchall()
    except sqlite3.OperationalError:  # таблиці ще немає (#224 не злитий)
        return []
    return [dict(row) for row in rows]


@router.get("/summary")
def monthly_summary(user_id: int, month: str):
    start, end = _month_bounds(month)
    conn = get_connection()
    try:
        get_user_or_404(conn, user_id)
        routine = routine_adherence(conn, user_id, start, end)
        assessments = _skin_assessments(conn, user_id, start, end)
    finally:
        conn.close()

    checks = routine.pop("_checks")
    active = sorted(checks)
    best, current, prev = 0, 0, None
    for day in active:
        d = date.fromisoformat(day)
        current = current + 1 if prev and d - prev == timedelta(days=1) else 1
        best = max(best, current)
        prev = d

    return {
        "month": month,
        "routine": routine,
        "active_days": len(active),
        "best_streak": best,
        "skin_assessments": assessments,
    }
