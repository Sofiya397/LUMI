"""Улюблені засоби: додати зі сторінки Scan (#211), список (#267) і видалення (#270).

Таблиця favorite_products уже є в схемі (діаграма класів), сюди додано лише added_at.
is_safe — проста перевірка засобу під профіль шкіри користувача:
True — підходить, False — є позначки, які можуть нашкодити, None — тест ще не пройдено.
"""
import sqlite3

from fastapi import APIRouter, BackgroundTasks, HTTPException
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from common import get_user_or_404
from database import get_connection
from skin_profile import get_skin_profile

router = APIRouter(prefix="/favourites", tags=["My Favourite"])


# ---------- #254: перебудова рутини з улюблених після їх зміни ----------
# Рутину з улюблених складає LUMI AI (#251, lumi_ai.build_routine). Перебудова йде у фоні,
# щоб відповідь на додавання чи видалення не чекала на ШІ. Якщо модуля #251 ще немає —
# нічого не робимо. Відмітки виконання за минулі дні (routine_checks, #99) не чіпаються.
def _routine_module():
    try:
        import lumi_ai
    except ImportError:
        return None
    return lumi_ai if hasattr(lumi_ai, "build_routine") else None


def rebuild_routine(user_id: int):
    module = _routine_module()
    if module is None:
        return
    try:
        module.build_routine(user_id)
    except Exception as error:  # немає улюблених, згоди чи LUMI AI недоступний — рутина лишається як є
        print(f"[favourites] рутину користувача {user_id} не перебудовано: {getattr(error, 'detail', error)}")


class FavouriteAdd(BaseModel):
    product_id: int


TAG_REASONS = {
    "Irritating": "може подразнювати чутливу шкіру",
    "Rosacea": "може загострити розацеа",
    "Eczema": "може загострити екзему",
    "Drying": "може пересушувати шкіру",
    "Acne Trigger": "може провокувати висипання",
    "May Worsen Oily Skin": "може посилити жирний блиск",
}


def safety_check(effects: str, profile) -> tuple[bool | None, list[str]]:
    """Порівнює позначки засобу з CSV (Irritating, Acne Trigger …) з профілем шкіри.
    Повертає (is_safe, причини). None — тест ще не пройдено."""
    if profile is None:
        return None, []
    tags = {tag.strip() for tag in (effects or "").split(",")}
    concerns = set(profile.get("concerns") or [])
    bad = set()

    if profile.get("sensitivity") == "high":
        bad |= tags & {"Irritating", "Rosacea", "Eczema"}
    if profile.get("sensitivity") == "medium" and {"Irritating", "Drying"} <= tags:
        bad |= {"Irritating", "Drying"}
    if ("acne" in concerns or profile.get("breakouts") == "daily") and "Acne Trigger" in tags:
        bad.add("Acne Trigger")
    if profile.get("skin_type") == "oily" and "May Worsen Oily Skin" in tags:
        bad.add("May Worsen Oily Skin")
    if (profile.get("skin_type") == "dry" or "dryness" in concerns) and "Drying" in tags:
        bad.add("Drying")
    return not bad, [TAG_REASONS[tag] for tag in TAG_REASONS if tag in bad]


def is_safe_for_profile(effects: str, profile) -> bool | None:
    return safety_check(effects, profile)[0]


@router.post("", status_code=201)
def add_favourite(user_id: int, data: FavouriteAdd, background: BackgroundTasks):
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
    background.add_task(rebuild_routine, user_id)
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
def delete_favourite(product_id: int, user_id: int, background: BackgroundTasks):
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
    module = _routine_module()
    if module is not None:
        # кроки видаленого продукту прибираються одразу, ще до відповіді ШІ
        module.remove_product_from_routine(user_id, product_id)
        background.add_task(rebuild_routine, user_id)
    return {"message": "Продукт видалено з улюблених", "product_id": product_id}
