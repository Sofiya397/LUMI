"""Улюблені засоби: додати зі сторінки Scan (#211), список (#267) і видалення (#270).

Таблиця favorite_products уже є в схемі (діаграма класів), сюди додано лише added_at.
is_safe — проста перевірка засобу під профіль шкіри користувача:
True — підходить, False — є позначки, які можуть нашкодити, None — тест ще не пройдено.
"""
import sqlite3

from fastapi import APIRouter, HTTPException
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from common import get_user_or_404
from database import get_connection
from skin_profile import get_skin_profile

router = APIRouter(prefix="/favourites", tags=["My Favourite"])


class FavouriteAdd(BaseModel):
    product_id: int


def is_safe_for_profile(effects: str, profile) -> bool | None:
    """Порівнює позначки засобу з CSV (Irritating, Acne Trigger …) з профілем шкіри."""
    if profile is None:
        return None
    tags = {tag.strip() for tag in (effects or "").split(",")}
    concerns = set(profile.get("concerns") or [])

    if profile.get("sensitivity") == "high" and tags & {"Irritating", "Rosacea", "Eczema"}:
        return False
    if profile.get("sensitivity") == "medium" and {"Irritating", "Drying"} <= tags:
        return False
    if ("acne" in concerns or profile.get("breakouts") == "daily") and "Acne Trigger" in tags:
        return False
    if profile.get("skin_type") == "oily" and "May Worsen Oily Skin" in tags:
        return False
    if (profile.get("skin_type") == "dry" or "dryness" in concerns) and "Drying" in tags:
        return False
    return True


@router.post("", status_code=201)
def add_favourite(user_id: int, data: FavouriteAdd):
    conn = get_connection()
    try:
        get_user_or_404(conn, user_id)
        if conn.execute("SELECT id FROM products WHERE id = ?", (data.product_id,)).fetchone() is None:
            raise HTTPException(status_code=404, detail="Продукт не знайдено")
        try:
            conn.execute(
                "INSERT INTO favorite_products (user_id, product_id, added_at) "
                "VALUES (?, ?, CURRENT_TIMESTAMP)",
                (user_id, data.product_id),
            )
            conn.commit()
        except sqlite3.IntegrityError:
            raise HTTPException(status_code=409, detail="Продукт уже в улюблених")
    finally:
        conn.close()
    return {"message": "Продукт додано в улюблені", "product_id": data.product_id}


@router.get("")
def list_favourites(user_id: int):
    conn = get_connection()
    try:
        get_user_or_404(conn, user_id)
        rows = conn.execute(
            """
            SELECT p.id, p.brand, p.name, p.image_url, p.effects
            FROM favorite_products f JOIN products p ON p.id = f.product_id
            WHERE f.user_id = ?
            ORDER BY f.added_at DESC, f.id DESC
            """,
            (user_id,),
        ).fetchall()
    finally:
        conn.close()

    profile = get_skin_profile(user_id)
    return [
        {
            "id": row["id"],
            "brand": row["brand"],
            "name": row["name"],
            "image_url": row["image_url"],
            "is_safe": is_safe_for_profile(row["effects"], profile),
        }
        for row in rows
    ]


@router.delete("/{product_id}")
def delete_favourite(product_id: int, user_id: int):
    conn = get_connection()
    try:
        get_user_or_404(conn, user_id)
        cursor = conn.execute(
            "DELETE FROM favorite_products WHERE user_id = ? AND product_id = ?",
            (user_id, product_id),
        )
        conn.commit()
    finally:
        conn.close()
    if cursor.rowcount == 0:
        raise HTTPException(status_code=404, detail="Продукту немає в улюблених")
    # Перебудову рутини після зміни улюблених робить #254 (My Routine).
    return {"message": "Продукт видалено з улюблених", "product_id": product_id}
