"""Ролі користувачів і перевірка доступу (RBAC)."""
from fastapi import APIRouter, Depends, HTTPException

from database import get_connection

ROLES = ("user", "admin")

router = APIRouter(prefix="/admin", tags=["Admin"])


def get_user_role(user_id: int) -> str:
    conn = get_connection()
    try:
        row = conn.execute("SELECT role FROM users WHERE id = ?", (user_id,)).fetchone()
    finally:
        conn.close()
    if row is None:
        raise HTTPException(status_code=404, detail="Користувача не знайдено")
    return row["role"]


def require_admin(user_id: int) -> int:
    """Спільна перевірка для всіх адмін-ендпоінтів."""
    if get_user_role(user_id) != "admin":
        raise HTTPException(status_code=403, detail="Доступ лише для адміністратора")
    return user_id


@router.get("/users")
def list_users(admin_id: int = Depends(require_admin)):
    conn = get_connection()
    try:
        rows = conn.execute(
            "SELECT id, username, email, role, created_at FROM users ORDER BY id"
        ).fetchall()
    finally:
        conn.close()
    return [dict(r) for r in rows]


# ---------- #303: зміна email підтримки (тільки admin) ----------
from pydantic import BaseModel, EmailStr


class SupportEmailUpdate(BaseModel):
    email: EmailStr


@router.put("/settings/support-email")
def update_support_email(data: SupportEmailUpdate, admin_id: int = Depends(require_admin)):
    """Оновлює support_email в app_settings (#303). Невірний email → 422."""
    from audit import log_event
    from contact import set_app_setting

    email = data.email.lower()
    conn = get_connection()
    try:
        set_app_setting(conn, "support_email", email)
        conn.commit()
    finally:
        conn.close()
    log_event(admin_id, "settings_updated", "app_settings", "success", reason="support_email")
    return {"message": "Email підтримки оновлено", "support_email": email}


# ---------- #300: блокування користувачів, видалення постів і користувачів (тільки admin) ----------
class BlockUpdate(BaseModel):
    blocked: bool


def _get_user_row(conn, target_id: int):
    row = conn.execute("SELECT id, role FROM users WHERE id = ?", (target_id,)).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Користувача не знайдено")
    return row


@router.patch("/users/{target_id}/block")
def block_user(target_id: int, data: BlockUpdate, admin_id: int = Depends(require_admin)):
    """Блокує / розблоковує користувача. Заблокований отримує 403 при вході."""
    from audit import log_event

    conn = get_connection()
    try:
        row = _get_user_row(conn, target_id)
        if row["role"] == "admin":
            raise HTTPException(status_code=400, detail="Не можна заблокувати адміністратора")
        conn.execute("UPDATE users SET is_blocked = ? WHERE id = ?", (int(data.blocked), target_id))
        conn.commit()
    finally:
        conn.close()
    log_event(admin_id, "user_blocked" if data.blocked else "user_unblocked", "account", "success",
              reason=f"user_id={target_id}")
    return {"user_id": target_id, "is_blocked": data.blocked}


@router.delete("/users/{target_id}")
def admin_delete_user(target_id: int, admin_id: int = Depends(require_admin)):
    """Видалення користувача з усіма даними (#50), доступне тільки адміну."""
    from audit import log_event

    conn = get_connection()
    try:
        row = _get_user_row(conn, target_id)
        if row["role"] == "admin":
            raise HTTPException(status_code=400, detail="Не можна видалити адміністратора")
        conn.execute("DELETE FROM users WHERE id = ?", (target_id,))
        conn.commit()
    finally:
        conn.close()
    log_event(admin_id, "user_deleted", "account", "success", reason=f"user_id={target_id}")
    return {"message": "Користувача видалено", "user_id": target_id}


@router.delete("/posts/{post_id}")
def admin_delete_post(post_id: int, admin_id: int = Depends(require_admin)):
    """Позначає пост як видалений (is_deleted = 1); фото й запис лишаються для аудиту."""
    from audit import log_event

    conn = get_connection()
    try:
        cur = conn.execute(
            "UPDATE posts SET is_deleted = 1 WHERE id = ? AND is_deleted = 0", (post_id,)
        )
        conn.commit()
    finally:
        conn.close()
    if cur.rowcount == 0:
        raise HTTPException(status_code=404, detail="Пост не знайдено")
    log_event(admin_id, "post_deleted", "posts", "success", reason=f"post_id={post_id}")
    return {"message": "Пост видалено", "post_id": post_id}
