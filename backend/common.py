"""Спільні перевірки для ендпоінтів сторінок."""
from fastapi import HTTPException


def get_user_or_404(conn, user_id: int):
    row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Користувача не знайдено")
    return row
