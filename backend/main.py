import sqlite3
from datetime import date, timedelta

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

from database import get_connection, init_db
from security import hash_password, verify_password
from audit import log_event
from audit import router as audit_router
from oauth_mock import router as oauth_router
from quiz import router as quiz_router
from roles import router as roles_router
from consents import router as consents_router
from lumi_ai import router as lumi_ai_router, main_router as lumi_main_router, products_router as lumi_products_router, recommendations_router as lumi_recommendations_router, routine_router as lumi_routine_router, progress_router as lumi_progress_router
from favourites import router as favourites_router
from routine import router as routine_router
from posts import UPLOAD_DIR, router as posts_router
from settings import router as settings_router
from contact import router as contact_router
from ratings import admin_router as ratings_admin_router, router as ratings_router
from products import router as products_router
from progress import router as progress_router
from reports import router as reports_router
from admin_products import router as admin_products_router
from main_page import router as main_page_router

app = FastAPI(title="LUMI API", description="Backend для платформи догляду за шкірою LUMI")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173", "https://lumi-zi9u.onrender.com"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

init_db()
app.include_router(oauth_router)
app.include_router(quiz_router)
app.include_router(roles_router)
app.include_router(consents_router)
app.include_router(audit_router)
app.include_router(lumi_ai_router)
app.include_router(lumi_main_router)
app.include_router(lumi_products_router)
app.include_router(lumi_recommendations_router)
app.include_router(lumi_routine_router)
app.include_router(lumi_progress_router)
app.include_router(favourites_router)
app.include_router(routine_router)
app.include_router(posts_router)
app.include_router(settings_router)
app.include_router(contact_router)
app.include_router(ratings_router)
app.include_router(ratings_admin_router)
app.include_router(products_router)
app.include_router(progress_router)
app.include_router(reports_router)
app.include_router(admin_products_router)
app.include_router(main_page_router)

# фото постів Share Profile
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
app.mount("/uploads/posts", StaticFiles(directory=UPLOAD_DIR), name="post_photos")

# Тексти помилок для полів реєстрації
REGISTER_FIELD_ERRORS = {
    "username": "Введи своє ім'я",
    "email": "Введи коректний email",
    "password": "Пароль — мінімум 6 символів",
}

# Тексти помилок для полів сторінок Settings, Contact Us, Rate Us
PAGE_FIELD_ERRORS = {
    "new_password": "Пароль — мінімум 6 символів",
    "theme": "Тема: light, dark або system",
    "language": "Мова: uk або en",
    "morning_time": "Час у форматі ГГ:ХХ, наприклад 08:30",
    "evening_time": "Час у форматі ГГ:ХХ, наприклад 21:00",
    "subject": "Тема — від 1 до 30 символів",
    "message": "Повідомлення — від 1 до 100 символів",
    "stars": "Оцінка — від 1 до 5 зірок",
    "review": "Відгук — до 30 символів",
    "search": "Введи щонайменше 2 символи",
}


class UserCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    username: str = Field(min_length=1, max_length=50)
    email: EmailStr
    password: str = Field(min_length=6)
    consent_data_processing: bool = True
    consent_ai_profile_sharing: bool = False

    @field_validator("password")
    @classmethod
    def password_fits_bcrypt(cls, value: str) -> str:
        if len(value.encode("utf-8")) > 72:
            raise ValueError("Пароль занадто довгий")
        return value
  
class UserLogin(BaseModel):
    email: EmailStr
    password: str


@app.exception_handler(RequestValidationError)
async def validation_error_handler(request: Request, exc: RequestValidationError):
    errors = {}
    for error in exc.errors():
        field = str(error["loc"][-1])
        if field in errors:
            continue
        if field in ("password", "new_password") and "занадто довгий" in error.get("msg", ""):
            errors[field] = "Пароль занадто довгий"
        else:
            errors[field] = REGISTER_FIELD_ERRORS.get(field) or PAGE_FIELD_ERRORS.get(field, "Некоректне значення")
    return JSONResponse(status_code=422, content={"detail": errors})


@app.get("/")
def read_root():
    return {"message": "Welcome to LUMI API!"}


@app.post("/register")
def register_user(user: UserCreate):
    if not user.consent_data_processing:
        raise HTTPException(status_code=400, detail="Потрібна згода на обробку персональних даних")

    conn = get_connection()
    cursor = conn.cursor()

    try:
        cursor.execute('''
            INSERT INTO users (username, email, password_hash)
            VALUES (?, ?, ?)
        ''', (user.username, user.email.lower(), hash_password(user.password)))
        user_id = cursor.lastrowid
        cursor.execute(
            "INSERT INTO consents (user_id, type, granted) VALUES (?, 'data_processing', 1)",
            (user_id,),
        )
        if user.consent_ai_profile_sharing:
            cursor.execute(
                "INSERT INTO consents (user_id, type, granted) VALUES (?, 'ai_profile_sharing', 1)",
                (user_id,),
            )
        conn.commit()
    except sqlite3.IntegrityError:
        raise HTTPException(status_code=400, detail="Користувач з таким email вже існує")

    finally:
        conn.close()

    log_event(user_id, "register", "account", "success")
    log_event(user_id, "consent_granted", "consents", "success")
    if user.consent_ai_profile_sharing:
        log_event(user_id, "consent_granted", "consents", "success")
    return {"message": "Користувача успішно створено!", "user_id": user_id}

@app.post("/login")
def login_user(data: UserLogin):
    conn = get_connection()
    cursor = conn.cursor()
    try:
        cursor.execute(
        "SELECT id, username, password_hash, role, is_blocked FROM users WHERE email = ?",
            (data.email.lower(),),
        )
        row = cursor.fetchone()

        if row is None or not verify_password(data.password, row[2]):
            log_event(row[0] if row else None, "login", "account", "denied",
                      reason="неправильний логін або пароль", conn=conn)
            raise HTTPException(status_code=401, detail="Неправильний логін або пароль")
        
        if row[4]:
            log_event(row[0], "login", "account", "denied",
                      reason="акаунт заблоковано", conn=conn)
            raise HTTPException(status_code=403, detail="Твій акаунт заблоковано")

        log_event(row[0], "login", "account", "success", conn=conn)

        return {
            "message": "Користувача знайдено",
            "user_id": row[0],
            "username": row[1],
            "role": row[3],
        }
    finally:
        conn.close()

@app.get("/users/{user_id}")
def get_user(user_id: int):
    conn = get_connection()
    cursor = conn.cursor()

    try:
        cursor.execute("SELECT id, username, email FROM users WHERE id = ?", (user_id,))
        row = cursor.fetchone()

        if row is None:
            raise HTTPException(status_code=404, detail="Користувача не знайдено")

        return {"id": row[0], "username": row[1], "email": row[2]}

    finally:
        conn.close()


@app.get("/users/{user_id}/streak")
def get_streak(user_id: int):
    conn = get_connection()
    cursor = conn.cursor()

    try:
        cursor.execute("SELECT id FROM users WHERE id = ?", (user_id,))
        if cursor.fetchone() is None:
            raise HTTPException(status_code=404, detail="Користувача не знайдено")

        # дні, коли користувач відмітив хоча б один крок догляду
        # (старі відмітки daily_logs і відмітки My Today Routine з routine_checks, #99)
        cursor.execute('''
            SELECT log_date FROM daily_logs
            WHERE user_id = ? AND (
                morning_cleanser = 1 OR morning_moisturizer = 1 OR morning_spf = 1 OR
                evening_cleanser = 1 OR evening_moisturizer = 1
            )
            UNION
            SELECT date FROM routine_checks WHERE user_id = ?
            ORDER BY 1 DESC
        ''', (user_id, user_id))
        days = [date.fromisoformat(row[0]) for row in cursor.fetchall()]
    finally:
        conn.close()

    # серія рахується від сьогодні; якщо сьогодні ще немає відміток — від учора
    streak = 0
    if days:
        current = date.today()
        if days[0] < current:
            current -= timedelta(days=1)
        for day in days:
            if day == current:
                streak += 1
                current -= timedelta(days=1)
            elif day < current:
                break

    return {
        "user_id": user_id,
        "streak": streak,
        "last_active_date": days[0].isoformat() if days else None,
    }

@app.delete("/users/{user_id}")
def delete_user(user_id: int):
    conn = get_connection()
    cursor = conn.cursor()

    try:
        cursor.execute("DELETE FROM users WHERE id = ?", (user_id,))
        conn.commit()

        if cursor.rowcount == 0:
            raise HTTPException(status_code=404, detail="Користувача не знайдено")

        return {"message": "Користувача видалено", "user_id": user_id}
    finally:
        conn.close()


if __name__ == '__main__':
    import uvicorn
    uvicorn.run(app, host="127.0.0.1", port=8000)
