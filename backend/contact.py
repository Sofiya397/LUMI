"""Contact Us: звернення в підтримку (#275) і email підтримки (#278).

Email підтримки зберігається в app_settings (ключ support_email), змінює його адмін (#303).
Звернення завжди зберігається в support_messages. Якщо в .env задано SMTP_HOST,
воно ще й пересилається на email підтримки; без SMTP (локальний запуск) лише зберігається.
"""
import os
import smtplib
from email.message import EmailMessage
from typing import Optional

from dotenv import load_dotenv
from fastapi import APIRouter
from pydantic import BaseModel, ConfigDict, EmailStr, Field

from common import get_user_or_404
from database import get_connection

load_dotenv()

router = APIRouter(tags=["Contact Us"])

DEFAULT_SUPPORT_EMAIL = "hanna.yarych.oi.2024@lpnu.ua"


class SupportMessage(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    email: EmailStr
    subject: str = Field(min_length=1, max_length=30)
    message: str = Field(min_length=1, max_length=100)


def get_app_setting(conn, key: str, default: str) -> str:
    row = conn.execute("SELECT value FROM app_settings WHERE key = ?", (key,)).fetchone()
    return row["value"] if row else default


def set_app_setting(conn, key: str, value: str):
    """Для адмін-ендпоінта зміни email підтримки (#303)."""
    conn.execute(
        "INSERT INTO app_settings (key, value) VALUES (?, ?) "
        "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        (key, value),
    )


def _forward_to_support(support_email: str, data: SupportMessage) -> bool:
    host = os.getenv("SMTP_HOST")
    if not host:
        return False
    mail = EmailMessage()
    mail["From"] = os.getenv("SMTP_FROM", os.getenv("SMTP_USER", "lumi@localhost"))
    mail["To"] = support_email
    mail["Reply-To"] = str(data.email)
    mail["Subject"] = f"[LUMI] {data.subject}"
    mail.set_content(f"Від: {data.email}\n\n{data.message}")
    try:
        with smtplib.SMTP(host, int(os.getenv("SMTP_PORT", "587")), timeout=10) as smtp:
            smtp.starttls()
            if os.getenv("SMTP_USER"):
                smtp.login(os.getenv("SMTP_USER"), os.getenv("SMTP_PASSWORD", ""))
            smtp.send_message(mail)
        return True
    except (OSError, smtplib.SMTPException) as error:
        print(f"[contact] Не вдалося переслати звернення: {error}")
        return False


@router.post("/contact", status_code=201)
def send_support_message(data: SupportMessage, user_id: Optional[int] = None):
    conn = get_connection()
    try:
        if user_id is not None:
            get_user_or_404(conn, user_id)
        cursor = conn.execute(
            "INSERT INTO support_messages (user_id, email, subject, message) VALUES (?, ?, ?, ?)",
            (user_id, str(data.email), data.subject, data.message),
        )
        conn.commit()
        support_email = get_app_setting(conn, "support_email", DEFAULT_SUPPORT_EMAIL)
    finally:
        conn.close()

    forwarded = _forward_to_support(support_email, data)
    return {"message": "Звернення надіслано", "id": cursor.lastrowid, "forwarded": forwarded}


@router.get("/settings/support-email")
def get_support_email():
    conn = get_connection()
    try:
        return {"support_email": get_app_setting(conn, "support_email", DEFAULT_SUPPORT_EMAIL)}
    finally:
        conn.close()
