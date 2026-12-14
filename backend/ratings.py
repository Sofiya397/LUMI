"""Rate Us: оцінка застосунку (#283) і статистика оцінок для адміна (#297).
Один користувач — одна оцінка, яку можна змінити."""
from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field

from common import get_user_or_404
from database import get_connection
from roles import require_admin

router = APIRouter(prefix="/ratings", tags=["Rate Us"])


class RatingIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    stars: int = Field(ge=1, le=5)
    review: str = Field("", max_length=30)


@router.post("")
def save_rating(user_id: int, data: RatingIn, response: Response):
    conn = get_connection()
    try:
        get_user_or_404(conn, user_id)
        existed = conn.execute("SELECT 1 FROM ratings WHERE user_id = ?", (user_id,)).fetchone()
        conn.execute(
            """
            INSERT INTO ratings (user_id, stars, review, updated_at)
            VALUES (?, ?, ?, CURRENT_TIMESTAMP)
            ON CONFLICT(user_id) DO UPDATE SET
                stars = excluded.stars, review = excluded.review, updated_at = CURRENT_TIMESTAMP
            """,
            (user_id, data.stars, data.review),
        )
        conn.commit()
    finally:
        conn.close()

    response.status_code = 200 if existed else 201
    return {
        "message": "Оцінку оновлено" if existed else "Дякуємо за оцінку!",
        "stars": data.stars,
        "review": data.review,
    }


@router.get("/me")
def get_my_rating(user_id: int):
    conn = get_connection()
    try:
        get_user_or_404(conn, user_id)
        row = conn.execute(
            "SELECT stars, review, updated_at FROM ratings WHERE user_id = ?", (user_id,)
        ).fetchone()
    finally:
        conn.close()
    if row is None:
        raise HTTPException(status_code=404, detail="Ти ще не оцінив(-ла) LUMI")
    return dict(row)


# ---------- #297: статистика оцінок для адмін-панелі ----------
admin_router = APIRouter(prefix="/admin/ratings", tags=["Admin"])


@admin_router.get("/stats")
def ratings_stats(admin_id: int = Depends(require_admin)):
    conn = get_connection()
    try:
        rows = conn.execute(
            """
            SELECT r.stars, r.review, r.updated_at, u.id AS user_id, u.username
            FROM ratings r JOIN users u ON u.id = r.user_id
            ORDER BY r.updated_at DESC
            """
        ).fetchall()
    finally:
        conn.close()

    count = len(rows)
    distribution = {str(star): 0 for star in range(1, 6)}
    for row in rows:
        distribution[str(row["stars"])] += 1
    return {
        "average": round(sum(r["stars"] for r in rows) / count, 2) if count else None,
        "count": count,
        "distribution": distribution,
        "reviews": [
            {"user_id": r["user_id"], "username": r["username"], "stars": r["stars"],
             "review": r["review"], "updated_at": r["updated_at"]}
            for r in rows if r["review"]
        ],
    }
