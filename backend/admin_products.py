"""Адмін: керування каталогом продуктів (#294).

POST /admin/products, PUT /admin/products/{id}, DELETE /admin/products/{id}.
Видалення прибирає продукт з улюблених, нещодавно переглянутих і рутин,
а потім у фоні перебудовує рутину тим, у кого він був (#254).
"""
import sqlite3

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from audit import log_event
from database import get_connection
from roles import require_admin

router = APIRouter(prefix="/admin/products", tags=["Admin"])

FIELDS = ("name", "brand", "category", "ingredients", "country", "effects",
          "description", "barcode", "price", "shop_url", "image_url")


class ProductIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    name: str = Field(min_length=1, max_length=200)
    brand: str = Field(min_length=1, max_length=100)
    category: str = Field(min_length=1, max_length=100)
    ingredients: str | None = None
    country: str | None = Field(default=None, max_length=100)
    effects: str | None = None
    description: str | None = None
    barcode: str | None = Field(default=None, min_length=1, max_length=20)
    price: int | None = Field(default=None, ge=0)
    shop_url: str | None = None
    image_url: str | None = None


class ProductUpdate(BaseModel):
    """Для PUT: змінюються лише передані поля; обов'язкові не можуть бути порожніми."""
    model_config = ConfigDict(str_strip_whitespace=True)

    name: str | None = Field(default=None, min_length=1, max_length=200)
    brand: str | None = Field(default=None, min_length=1, max_length=100)
    category: str | None = Field(default=None, min_length=1, max_length=100)
    ingredients: str | None = None
    country: str | None = Field(default=None, max_length=100)
    effects: str | None = None
    description: str | None = None
    barcode: str | None = Field(default=None, min_length=1, max_length=20)
    price: int | None = Field(default=None, ge=0)
    shop_url: str | None = None
    image_url: str | None = None


def _product_or_404(conn, product_id: int) -> dict:
    row = conn.execute(
        f"SELECT id, {', '.join(FIELDS)} FROM products WHERE id = ?", (product_id,)
    ).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Продукт не знайдено")
    return dict(row)


def _check_barcode(conn, barcode: str | None, exclude_id: int | None = None):
    if not barcode:
        return
    row = conn.execute(
        "SELECT id FROM products WHERE barcode = ? AND id != ?", (barcode, exclude_id or 0)
    ).fetchone()
    if row is not None:
        raise HTTPException(status_code=409, detail="Продукт з таким штрих-кодом уже існує")


@router.post("", status_code=201)
def create_product(data: ProductIn, admin_id: int = Depends(require_admin)):
    values = data.model_dump()
    conn = get_connection()
    try:
        _check_barcode(conn, values["barcode"])
        try:
            cur = conn.execute(
                f"INSERT INTO products ({', '.join(FIELDS)}) VALUES ({', '.join('?' * len(FIELDS))})",
                tuple(values[f] for f in FIELDS),
            )
        except sqlite3.IntegrityError:
            raise HTTPException(status_code=409, detail="Продукт з таким штрих-кодом уже існує")
        conn.commit()
        product = _product_or_404(conn, cur.lastrowid)
    finally:
        conn.close()
    log_event(admin_id, "product_created", "products", "success", reason=f"product_id={product['id']}")
    return {"message": "Продукт додано", "product": product}


@router.put("/{product_id}")
def update_product(product_id: int, data: ProductUpdate, admin_id: int = Depends(require_admin)):
    changes = data.model_dump(exclude_unset=True)
    for field in ("name", "brand", "category"):
        if field in changes and changes[field] is None:
            raise HTTPException(status_code=422, detail={field: "Поле не може бути порожнім"})
    conn = get_connection()
    try:
        _product_or_404(conn, product_id)
        if changes:
            _check_barcode(conn, changes.get("barcode"), exclude_id=product_id)
            try:
                conn.execute(
                    f"UPDATE products SET {', '.join(f'{f} = ?' for f in changes)} WHERE id = ?",
                    (*changes.values(), product_id),
                )
            except sqlite3.IntegrityError:
                raise HTTPException(status_code=409, detail="Продукт з таким штрих-кодом уже існує")
            conn.commit()
        product = _product_or_404(conn, product_id)
    finally:
        conn.close()
    log_event(admin_id, "product_updated", "products", "success",
              reason=f"product_id={product_id}; fields={','.join(changes) or '-'}"[:255])
    return {"message": "Продукт оновлено", "product": product}


def _rebuild_routines(user_ids: list[int]):
    """Фон: перебудова рутини через LUMI AI (#254). Помилки (немає улюблених, немає згоди,
    AI недоступний) не зупиняють решту — кроки видаленого продукту вже прибрані."""
    from lumi_ai import build_routine
    for uid in user_ids:
        try:
            build_routine(uid)
        except Exception:
            pass


@router.delete("/{product_id}")
def delete_product(product_id: int, background: BackgroundTasks,
                   admin_id: int = Depends(require_admin)):
    conn = get_connection()
    try:
        _product_or_404(conn, product_id)
        affected = [r[0] for r in conn.execute(
            "SELECT DISTINCT user_id FROM routine_steps WHERE product_id = ?", (product_id,)
        ).fetchall()]
        # явно, навіть якщо в старій базі немає ON DELETE CASCADE
        conn.execute("DELETE FROM favorite_products WHERE product_id = ?", (product_id,))
        conn.execute("DELETE FROM recent_views WHERE product_id = ?", (product_id,))
        conn.execute("DELETE FROM routine_steps WHERE product_id = ?", (product_id,))
        conn.execute("DELETE FROM products WHERE id = ?", (product_id,))
        conn.commit()
    finally:
        conn.close()
    log_event(admin_id, "product_deleted", "products", "success",
              reason=f"product_id={product_id}; routines_rebuilt={len(affected)}")
    if affected:
        background.add_task(_rebuild_routines, affected)
    return {"message": "Продукт видалено", "product_id": product_id,
            "routines_to_rebuild": len(affected)}