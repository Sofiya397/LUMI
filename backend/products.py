"""Scan: пошук (#193), штрих-код (#196), картка продукту (#202), нещодавно переглянуті (#208).

Маршрут /products/recent оголошено перед /products/{product_id}, інакше FastAPI сприйняв би
«recent» як id. POST /products/recognize (#199) — у lumi_ai.py.
"""
from typing import Optional

from fastapi import APIRouter, HTTPException, Query

from common import get_user_or_404
from database import get_connection
from favourites import safety_check
from skin_profile import get_skin_profile

router = APIRouter(prefix="/products", tags=["Scan"])

LIST_FIELDS = "id, brand, name, price, image_url"
RECENT_LIMIT = 10


def _product_or_404(conn, column: str, value):
    row = conn.execute(f"SELECT * FROM products WHERE {column} = ?", (value,)).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Продукт не знайдено")
    return dict(row)


def _ai_safety(user_id: int, product_id: int):
    """Оцінка від LUMI AI (#180), якщо модуль уже є в main; інакше None."""
    try:
        from lumi_ai import product_safety
    except ImportError:
        return None
    try:
        return product_safety(user_id, product_id)
    except Exception as error:  # LLM недоступна чи немає ключа — картка все одно має відкритися
        print(f"[products] LUMI AI не оцінив продукт {product_id}: {error}")
        return None


@router.get("")
def search_products(search: str = Query(..., min_length=2), limit: int = Query(20, ge=1, le=50)):
    text = search.strip().lower()
    conn = get_connection()
    try:
        rows = conn.execute(
            f"""
            SELECT {LIST_FIELDS} FROM products
            WHERE lower(name) LIKE ? OR lower(brand) LIKE ?
            ORDER BY (lower(brand) LIKE ? OR lower(name) LIKE ?) DESC, brand, name
            LIMIT ?
            """,
            (f"%{text}%", f"%{text}%", f"{text}%", f"{text}%", limit),
        ).fetchall()
    finally:
        conn.close()
    return [dict(row) for row in rows]


@router.get("/barcode/{code}")
def product_by_barcode(code: str):
    conn = get_connection()
    try:
        return _product_or_404(conn, "barcode", code.strip())
    finally:
        conn.close()


@router.get("/recent")
def recent_products(user_id: int):
    conn = get_connection()
    try:
        get_user_or_404(conn, user_id)
        rows = conn.execute(
            f"""
            SELECT p.id, p.brand, p.name, p.price, p.image_url, r.viewed_at
            FROM recent_views r JOIN products p ON p.id = r.product_id
            WHERE r.user_id = ?
            ORDER BY r.viewed_at DESC
            LIMIT {RECENT_LIMIT}
            """,
            (user_id,),
        ).fetchall()
    finally:
        conn.close()
    return [dict(row) for row in rows]


@router.get("/{product_id}")
def product_details(product_id: int, user_id: Optional[int] = None):
    conn = get_connection()
    try:
        product = _product_or_404(conn, "id", product_id)
        if user_id is None:  # гість бачить картку без оцінки
            return product
        get_user_or_404(conn, user_id)
        conn.execute(
            """
            INSERT INTO recent_views (user_id, product_id, viewed_at)
            VALUES (?, ?, strftime('%Y-%m-%d %H:%M:%f', 'now'))
            ON CONFLICT(user_id, product_id) DO UPDATE SET viewed_at = excluded.viewed_at
            """,
            (user_id, product_id),
        )
        conn.commit()
    finally:
        conn.close()

    ai = _ai_safety(user_id, product_id)
    if ai:
        product.update({k: ai.get(k) for k in ("is_safe", "reasons", "usage")})
    else:
        is_safe, reasons = safety_check(product["effects"], get_skin_profile(user_id), product.get("ingredients") or "")
        product.update({"is_safe": is_safe, "reasons": reasons, "usage": None})
    return product
