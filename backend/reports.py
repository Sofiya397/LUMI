"""Reports: статистика за місяць (#259) і PDF-звіт (#262).

Збирає виконання рутини (#221), серії днів догляду (#126) і оцінки стану шкіри від LUMI AI (#224).
Оцінки беруться з таблиці skin_assessments, якщо модуль #224 уже є; інакше список порожній.
"""
import calendar
import re
import sqlite3
from datetime import date, timedelta

from fastapi import APIRouter, HTTPException
from fastapi.responses import Response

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
    return build_summary(user_id, month)


def build_summary(user_id: int, month: str) -> dict:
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


# ---------- #262: PDF-звіт ----------
MONTHS_UA = ["січень", "лютий", "березень", "квітень", "травень", "червень", "липень",
             "серпень", "вересень", "жовтень", "листопад", "грудень"]
TREND_UA = {"progress": "покращення", "stable": "стабільно", "regress": "погіршення"}


def render_pdf(summary: dict, username: str) -> bytes:
    """PDF на основі /reports/summary. Шрифт DejaVu Sans — для кирилиці (backend/fonts)."""
    from io import BytesIO
    from pathlib import Path

    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.lib.units import cm
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont
    from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

    fonts = Path(__file__).resolve().parent / "fonts"
    if "DejaVu" not in pdfmetrics.getRegisteredFontNames():
        pdfmetrics.registerFont(TTFont("DejaVu", str(fonts / "DejaVuSans.ttf")))
        pdfmetrics.registerFont(TTFont("DejaVu-Bold", str(fonts / "DejaVuSans-Bold.ttf")))

    pink = colors.HexColor("#b4386a")
    h1 = ParagraphStyle("h1", fontName="DejaVu-Bold", fontSize=18, leading=22, textColor=pink, spaceAfter=4)
    h2 = ParagraphStyle("h2", fontName="DejaVu-Bold", fontSize=13, leading=17, spaceBefore=12, spaceAfter=6)
    body = ParagraphStyle("body", fontName="DejaVu", fontSize=10.5, leading=14)
    small = ParagraphStyle("small", parent=body, fontSize=8.5, textColor=colors.grey)

    year, mon = summary["month"].split("-")
    routine = summary["routine"]
    story = [
        Paragraph(f"LUMI — звіт за {MONTHS_UA[int(mon) - 1]} {year}", h1),
        Paragraph(f"Користувач: {username}", body),
        Spacer(1, 8),
        Paragraph("Виконання рутини", h2),
    ]

    def table(rows, widths):
        t = Table(rows, colWidths=widths, hAlign="LEFT")
        t.setStyle(TableStyle([
            ("FONT", (0, 0), (-1, -1), "DejaVu", 10),
            ("FONT", (0, 0), (-1, 0), "DejaVu-Bold", 10),
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#fbe3ee")),
            ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#e8b9cf")),
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ]))
        return t

    story.append(table([
        ["Показник", "Значення"],
        ["Ранкова рутина", f"{routine['morning_percent']}%"],
        ["Вечірня рутина", f"{routine['evening_percent']}%"],
        ["Загалом", f"{routine['total_percent']}%"],
        ["Днів з відмітками", f"{summary['active_days']} з {routine['counted_days']}"],
        ["Найдовша серія", f"{summary['best_streak']} дн."],
    ], [9 * cm, 6 * cm]))

    story += [Paragraph("Виконання по кроках", h2)]
    story.append(table([["Крок", "Виконано"]] + [[h["name"], f"{h['percent']}%"] for h in routine["habits"]],
                       [9 * cm, 6 * cm]))

    story.append(Paragraph("Стан шкіри від LUMI AI", h2))
    if summary["skin_assessments"]:
        for a in summary["skin_assessments"]:
            trend = TREND_UA.get(a.get("trend"), a.get("trend") or "")
            story.append(Paragraph(f"{str(a['created_at'])[:10]} — {trend}. {a.get('summary') or ''}", body))
    else:
        story.append(Paragraph("За цей місяць оцінок стану шкіри ще немає.", body))

    story += [Spacer(1, 16), Paragraph(
        "Поради LUMI не замінюють консультацію дерматолога. Звіт сформовано автоматично.", small)]

    buffer = BytesIO()
    SimpleDocTemplate(buffer, pagesize=A4, leftMargin=2 * cm, rightMargin=2 * cm,
                      topMargin=2 * cm, bottomMargin=2 * cm,
                      title=f"LUMI — звіт за {summary['month']}").build(story)
    return buffer.getvalue()


@router.get("/pdf")
def monthly_pdf(user_id: int, month: str, download: bool = False):
    summary = build_summary(user_id, month)
    conn = get_connection()
    try:
        username = get_user_or_404(conn, user_id)["username"]
    finally:
        conn.close()
    filename = f"lumi-report-{summary['month']}.pdf"
    disposition = "attachment" if download else "inline"
    return Response(
        content=render_pdf(summary, username),
        media_type="application/pdf",
        headers={"Content-Disposition": f'{disposition}; filename="{filename}"'},
    )
