"""Settings: зміна профілю і пароля (#237), налаштування теми, мови й нагадувань (#242).

Акаунти Google / Apple не мають власного пароля в LUMI, а email у них береться
від провайдера, тому змінити email чи пароль можна лише в акаунтах, створених через email.
Зміни профілю і пароля записуються в audit_log.
"""
import re
import sqlite3
from typing import Literal, Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

from audit import log_event
from common import get_user_or_404
from database import get_connection
from security import hash_password, verify_password

router = APIRouter(prefix="/users/me", tags=["Settings"])

OAUTH_FORBIDDEN = "Для акаунтів Google і Apple email та пароль змінюються у самого провайдера"
TIME_RE = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")
DEFAULT_SETTINGS = {
    "theme": "system",
    "language": "uk",
    "reminders_enabled": False,
    "morning_time": "08:00",
    "evening_time": "21:00",
}


class ProfileUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    username: Optional[str] = Field(None, min_length=1, max_length=50)
    email: Optional[EmailStr] = None


class PasswordUpdate(BaseModel):
    current_password: str
    new_password: str = Field(min_length=6)  # ті самі правила, що й при реєстрації (#21)

    @field_validator("new_password")
    @classmethod
    def password_fits_bcrypt(cls, value: str) -> str:
        if len(value.encode("utf-8")) > 72:
            raise ValueError("Пароль занадто довгий")
        return value


class SettingsUpdate(BaseModel):
    theme: Optional[Literal["light", "dark", "system"]] = None
    language: Optional[Literal["uk", "en"]] = None
    reminders_enabled: Optional[bool] = None
    morning_time: Optional[str] = None
    evening_time: Optional[str] = None

    @field_validator("morning_time", "evening_time")
    @classmethod
    def time_format(cls, value):
        if value is not None and not TIME_RE.match(value):
            raise ValueError("Час у форматі ГГ:ХХ, наприклад 08:30")
        return value


@router.put("")
def update_profile(user_id: int, data: ProfileUpdate):
    conn = get_connection()
    try:
        user = get_user_or_404(conn, user_id)
        new_email = str(data.email) if data.email else None
        if new_email and new_email != user["email"] and user["auth_provider"] != "email":
            log_event(user_id, "profile_updated", "account", "denied", reason="email акаунта OAuth", conn=conn)
            conn.commit()
            raise HTTPException(status_code=403, detail=OAUTH_FORBIDDEN)

        username = data.username or user["username"]
        email = new_email or user["email"]
        try:
            conn.execute("UPDATE users SET username = ?, email = ? WHERE id = ?", (username, email, user_id))
        except sqlite3.IntegrityError:
            raise HTTPException(status_code=400, detail="Користувач з таким email вже існує")
        log_event(user_id, "profile_updated", "account", "success", conn=conn)
        conn.commit()
    finally:
        conn.close()
    return {"message": "Профіль оновлено", "username": username, "email": email}


@router.put("/password")
def update_password(user_id: int, data: PasswordUpdate):
    conn = get_connection()
    try:
        user = get_user_or_404(conn, user_id)
        if user["auth_provider"] != "email":
            log_event(user_id, "password_changed", "account", "denied", reason="пароль акаунта OAuth", conn=conn)
            conn.commit()
            raise HTTPException(status_code=403, detail=OAUTH_FORBIDDEN)
        if not verify_password(data.current_password, user["password_hash"]):
            log_event(user_id, "password_changed", "account", "denied", reason="невірний поточний пароль", conn=conn)
            conn.commit()
            raise HTTPException(status_code=400, detail="Невірний поточний пароль")

        conn.execute(
            "UPDATE users SET password_hash = ? WHERE id = ?", (hash_password(data.new_password), user_id)
        )
        log_event(user_id, "password_changed", "account", "success", conn=conn)
        conn.commit()
    finally:
        conn.close()
    return {"message": "Пароль змінено"}


def _read_settings(conn, user_id: int) -> dict:
    row = conn.execute(
        "SELECT theme, language, reminders_enabled, morning_time, evening_time "
        "FROM user_settings WHERE user_id = ?",
        (user_id,),
    ).fetchone()
    if row is None:
        return dict(DEFAULT_SETTINGS)
    result = dict(row)
    result["reminders_enabled"] = bool(result["reminders_enabled"])
    return result


@router.get("/settings")
def get_settings(user_id: int):
    conn = get_connection()
    try:
        get_user_or_404(conn, user_id)
        return _read_settings(conn, user_id)
    finally:
        conn.close()


@router.put("/settings")
def update_settings(user_id: int, data: SettingsUpdate):
    conn = get_connection()
    try:
        get_user_or_404(conn, user_id)
        merged = {**_read_settings(conn, user_id), **data.model_dump(exclude_none=True)}
        conn.execute(
            """
            INSERT INTO user_settings (user_id, theme, language, reminders_enabled, morning_time, evening_time)
            VALUES (:user_id, :theme, :language, :reminders_enabled, :morning_time, :evening_time)
            ON CONFLICT(user_id) DO UPDATE SET
                theme = excluded.theme, language = excluded.language,
                reminders_enabled = excluded.reminders_enabled,
                morning_time = excluded.morning_time, evening_time = excluded.evening_time
            """,
            {"user_id": user_id, **merged},
        )
        conn.commit()
        return merged
    finally:
        conn.close()
