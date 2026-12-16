"""Тести ендпоінтів сторінок Main, Scan / My Favourite, Share Profile, Settings, Contact Us, Rate Us."""
import uuid

import pytest

ANSWERS = {
    "answer_1": "18–24", "answer_2": "Жіноча",
    "answer_3": "Блищить по всьому обличчю",
    "answer_4": "Часто червоніє, пече або свербить",
    "answer_5": "Висипання та акне, Розширені пори",
    "answer_6": "Майже щодня", "answer_7": "1–3 години",
    "answer_8": "6–7 годин", "answer_9": "Вмивання і крем", "answer_10": "300–700 грн",
}
PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64


@pytest.fixture
def user(client):
    email = f"p{uuid.uuid4().hex[:8]}@lumi.com"
    r = client.post("/register", json={"username": "Тест", "email": email, "password": "secret1"})
    assert r.status_code == 200
    return {"id": r.json()["user_id"], "email": email}


# ---------- #188 Products ----------
def test_products_seeded_with_details():
    from database import get_connection
    conn = get_connection()
    rows = conn.execute("SELECT category, COUNT(*) n, MIN(price) lo, MAX(price) hi FROM products GROUP BY category").fetchall()
    dupes = conn.execute("SELECT COUNT(*) - COUNT(DISTINCT barcode) FROM products").fetchone()[0]
    conn.close()
    cats = {r["category"] for r in rows}
    assert {"очищення", "тонер", "сироватка", "крем", "SPF", "маска"} <= cats
    assert sum(r["n"] for r in rows) >= 50 and dupes == 0
    assert min(r["lo"] for r in rows) < 300 and max(r["hi"] for r in rows) > 1500


# ---------- #211 #267 #270 Favourites ----------
def test_favourites_flow(client, user):
    uid = user["id"]
    r = client.post(f"/favourites?user_id={uid}", json={"product_id": 1})
    assert r.status_code == 201 and r.json()["message"] == "Продукт додано в улюблені"
    assert client.post(f"/favourites?user_id={uid}", json={"product_id": 1}).status_code == 409
    assert client.post(f"/favourites?user_id={uid}", json={"product_id": 999999}).status_code == 404
    client.post(f"/favourites?user_id={uid}", json={"product_id": 2})

    items = client.get(f"/favourites?user_id={uid}").json()
    assert [i["id"] for i in items] == [2, 1]
    assert set(items[0]) == {"id", "brand", "name", "image_url", "is_safe"}
    assert items[0]["is_safe"] is None  # тест ще не пройдено

    r = client.delete(f"/favourites/1?user_id={uid}")
    assert r.status_code == 200 and r.json()["message"] == "Продукт видалено з улюблених"
    assert client.delete(f"/favourites/1?user_id={uid}").status_code == 404


def test_favourites_is_safe_after_quiz(client, user):
    uid = user["id"]
    client.post(f"/sendAnswers?user_id={uid}", json=ANSWERS)
    client.post(f"/favourites?user_id={uid}", json={"product_id": 1})  # Irritating, Acne Trigger
    assert client.get(f"/favourites?user_id={uid}").json()[0]["is_safe"] is False


# ---------- #99 My Today Routine ----------
def test_today_routine_check_and_streak(client, user):
    uid = user["id"]
    client.post(f"/sendAnswers?user_id={uid}", json=ANSWERS)
    routine = client.get(f"/main/routine/today?user_id={uid}").json()
    ids = [s["step_id"] for s in routine["steps"]]
    assert "morning_spf" in ids and routine["done_count"] == 0

    r = client.post(f"/main/routine/check?user_id={uid}", json={"step_id": "morning_spf", "done": True})
    assert r.status_code == 200 and r.json()["done_count"] == 1
    assert client.get(f"/users/{uid}/streak").json()["streak"] == 1

    r = client.post(f"/main/routine/check?user_id={uid}", json={"step_id": "morning_spf", "done": False})
    assert r.json()["done_count"] == 0
    assert client.post(f"/main/routine/check?user_id={uid}", json={"step_id": "dance", "done": True}).status_code == 404


def test_today_routine_uses_ai_routine_from_favourites(client, user):
    """#472: у чек-лист підставляються засоби з рутини LUMI AI, slot-id не змінюються."""
    from database import get_connection
    uid = user["id"]
    client.post(f"/sendAnswers?user_id={uid}", json=ANSWERS)
    conn = get_connection()
    try:
        p1, p2 = [r["id"] for r in conn.execute("SELECT id FROM products ORDER BY id LIMIT 2")]
        conn.execute("DELETE FROM routine_steps WHERE user_id = ?", (uid,))
        conn.execute("INSERT INTO routine_steps (user_id, period, step_order, product_id, step, tip) "
                     "VALUES (?, 'morning', 1, ?, 'SPF', '')", (uid, p1))
        conn.execute("INSERT INTO routine_steps (user_id, period, step_order, product_id, step, tip) "
                     "VALUES (?, 'evening', 1, ?, 'Маска', '')", (uid, p2))
        conn.execute("INSERT INTO routine_steps (user_id, period, step_order, product_id, step, tip) "
                     "VALUES (?, 'evening', 2, ?, 'SPF', '')", (uid, p1))
        conn.commit()
    finally:
        conn.close()

    data = client.get(f"/main/routine/today?user_id={uid}").json()
    by_id = {s["step_id"]: s for s in data["steps"]}
    assert data["from_favourites"] is True
    assert by_id["morning_spf"]["product_id"] == p1          # SPF став конкретним засобом
    evening = [s for s in data["steps"] if s["time"] == "evening" and s.get("product_id") == p2]
    assert any(s["time"] == "evening" and s.get("product_id") == p1 for s in data["steps"])  # той самий засіб і ввечері
    assert len(evening) == 1                                  # засіб у вечірньому чек-листі (у слоті або окремо)
    r = client.post(f"/main/routine/check?user_id={uid}", json={"step_id": evening[0]["step_id"], "done": True})
    assert r.status_code == 200 and r.json()["done_count"] == 1
    assert client.get(f"/progress/routine?user_id={uid}&period=7").status_code == 200


# ---------- #229 #232 Share Profile ----------
def test_posts_create_feed_delete(client, user):
    uid = user["id"]
    r = client.post(f"/posts?user_id={uid}", files={"photo": ("a.png", PNG, "image/png")},
                    data={"description": "Мій догляд"})
    assert r.status_code == 201
    post_id = r.json()["post_id"]

    feed = client.get("/posts?page=1&limit=10").json()
    assert feed["posts"][0]["id"] == post_id
    assert feed["posts"][0]["author"] == {"id": uid, "name": "Тест", "icon": "Т"}

    other = client.post("/register", json={"username": "Інша", "email": f"o{uuid.uuid4().hex[:8]}@lumi.com",
                                           "password": "secret1"}).json()["user_id"]
    assert client.delete(f"/posts/{post_id}?user_id={other}").status_code == 403
    assert client.delete(f"/posts/{post_id}?user_id={uid}").status_code == 200
    assert all(p["id"] != post_id for p in client.get("/posts").json()["posts"])


@pytest.mark.parametrize("files,data", [
    (None, {"description": "без фото"}),
    ({"photo": ("a.png", PNG, "image/png")}, {"description": "x" * 501}),
    ({"photo": ("a.txt", b"hello", "text/plain")}, {"description": ""}),
])
def test_posts_invalid(client, user, files, data):
    assert client.post(f"/posts?user_id={user['id']}", files=files, data=data).status_code == 422


def test_posts_blocked_user(client, user):
    from database import get_connection
    conn = get_connection()
    conn.execute("UPDATE users SET is_blocked = 1 WHERE id = ?", (user["id"],))
    conn.commit()
    conn.close()
    r = client.post(f"/posts?user_id={user['id']}", files={"photo": ("a.png", PNG, "image/png")})
    assert r.status_code == 403 and r.json()["detail"] == "Твій акаунт заблоковано"


# ---------- #237 #242 Settings ----------
def test_update_profile_and_password(client, user):
    uid = user["id"]
    r = client.put(f"/users/me?user_id={uid}", json={"username": "Нове ім'я"})
    assert r.status_code == 200 and r.json()["username"] == "Нове ім'я"
    r = client.put(f"/users/me?user_id={uid}", json={"email": "admin@lumi.com"})
    assert r.status_code == 400 and r.json()["detail"] == "Користувач з таким email вже існує"

    r = client.put(f"/users/me/password?user_id={uid}", json={"current_password": "wrong11", "new_password": "newpass1"})
    assert r.status_code == 400 and r.json()["detail"] == "Невірний поточний пароль"
    r = client.put(f"/users/me/password?user_id={uid}", json={"current_password": "secret1", "new_password": "newpass1"})
    assert r.status_code == 200
    assert client.post("/login", json={"email": user["email"], "password": "newpass1"}).status_code == 200

    admin = client.post("/login", json={"email": "admin@lumi.com", "password": "admin123"}).json()["user_id"]
    actions = [i["action"] for i in client.get(f"/admin/audit?user_id={admin}&actor_id={uid}").json()["items"]]
    assert "profile_updated" in actions and "password_changed" in actions


def test_oauth_account_cannot_change_email_or_password(client, user):
    from database import get_connection
    conn = get_connection()
    conn.execute("UPDATE users SET auth_provider = 'google' WHERE id = ?", (user["id"],))
    conn.commit()
    conn.close()
    uid = user["id"]
    assert client.put(f"/users/me?user_id={uid}", json={"email": f"n{uuid.uuid4().hex[:6]}@lumi.com"}).status_code == 403
    assert client.put(f"/users/me/password?user_id={uid}",
                      json={"current_password": "secret1", "new_password": "newpass1"}).status_code == 403
    assert client.put(f"/users/me?user_id={uid}", json={"username": "Можна"}).status_code == 200


def test_user_settings(client, user):
    uid = user["id"]
    assert client.get(f"/users/me/settings?user_id={uid}").json() == {
        "theme": "system", "language": "uk", "reminders_enabled": False,
        "morning_time": "08:00", "evening_time": "21:00"}
    r = client.put(f"/users/me/settings?user_id={uid}", json={"theme": "dark", "reminders_enabled": True, "morning_time": "07:30"})
    assert r.status_code == 200
    assert client.get(f"/users/me/settings?user_id={uid}").json()["morning_time"] == "07:30"
    assert client.put(f"/users/me/settings?user_id={uid}", json={"theme": "pink"}).status_code == 422
    assert client.put(f"/users/me/settings?user_id={uid}", json={"language": "pl"}).status_code == 422
    assert client.put(f"/users/me/settings?user_id={uid}", json={"evening_time": "25:00"}).status_code == 422


# ---------- #275 #278 Contact Us ----------
def test_contact(client, user):
    assert client.get("/settings/support-email").json() == {"support_email": "hanna.yarych.oi.2024@lpnu.ua"}
    ok = {"email": user["email"], "subject": "Питання", "message": "Як змінити тип шкіри?"}
    r = client.post(f"/contact?user_id={user['id']}", json=ok)
    assert r.status_code == 201 and r.json()["forwarded"] is False  # без SMTP лише зберігається
    for bad in ({**ok, "subject": ""}, {**ok, "subject": "x" * 31}, {**ok, "message": "x" * 101}, {**ok, "email": ""}):
        assert client.post("/contact", json=bad).status_code == 422


# ---------- #283 Rate Us ----------
def test_ratings(client, user):
    uid = user["id"]
    assert client.get(f"/ratings/me?user_id={uid}").status_code == 404
    assert client.post(f"/ratings?user_id={uid}", json={"stars": 5, "review": "Супер"}).status_code == 201
    assert client.post(f"/ratings?user_id={uid}", json={"stars": 4}).status_code == 200
    assert client.get(f"/ratings/me?user_id={uid}").json()["stars"] == 4
    assert client.post(f"/ratings?user_id={uid}", json={"stars": 6}).status_code == 422
    assert client.post(f"/ratings?user_id={uid}", json={"stars": 3, "review": "x" * 31}).status_code == 422


# ---------- #193 #196 #202 #208 Scan ----------
def test_product_search(client):
    items = client.get("/products?search=cera&limit=5").json()
    assert 0 < len(items) <= 5
    assert set(items[0]) == {"id", "brand", "name", "price", "image_url"}
    assert all("cera" in (i["brand"] + i["name"]).lower() for i in items)
    assert client.get("/products?search=c").status_code == 422


def test_product_by_barcode_and_details(client, user):
    product = client.get("/products/1").json()
    assert product["id"] == 1 and "ingredients" in product and "is_safe" not in product  # гість
    assert client.get(f"/products/barcode/{product['barcode']}").json()["id"] == 1
    assert client.get("/products/barcode/0000000000000").status_code == 404
    assert client.get("/products/999999").status_code == 404

    uid = user["id"]
    client.post(f"/sendAnswers?user_id={uid}", json=ANSWERS)
    card = client.get(f"/products/1?user_id={uid}").json()
    assert card["is_safe"] is False and card["reasons"]


def test_recently_viewed(client, user):
    uid = user["id"]
    for pid in (3, 4, 3):  # повторний перегляд піднімає продукт нагору
        client.get(f"/products/{pid}?user_id={uid}")
    recent = client.get(f"/products/recent?user_id={uid}").json()
    assert [p["id"] for p in recent] == [3, 4]


# ---------- #221 Progress ----------
def test_routine_adherence(client, user):
    uid = user["id"]
    client.post(f"/sendAnswers?user_id={uid}", json=ANSWERS)
    client.post(f"/main/routine/check?user_id={uid}", json={"step_id": "morning_spf", "done": True})
    r = client.get(f"/progress/routine?user_id={uid}&period=7").json()
    # тест пройдено сьогодні, тож рахується лише один день
    assert r["counted_days"] == 1 and r["morning_percent"] == 25 and r["total_percent"] > 0
    spf = next(h for h in r["habits"] if h["step_id"] == "morning_spf")
    assert spf["percent"] == 100 and spf["name"] == "Ранок: захист від сонця"
    assert r["daily"] == [{"date": r["to"], "done": 1, "total": 8, "percent": 13}]
    assert client.get(f"/progress/routine?user_id={uid}&period=30").status_code == 200
    assert client.get(f"/progress/routine?user_id={uid}&period=14").status_code == 422


# ---------- #259 Reports ----------
def test_monthly_summary(client, user):
    from datetime import date
    uid = user["id"]
    client.post(f"/sendAnswers?user_id={uid}", json=ANSWERS)
    client.post(f"/main/routine/check?user_id={uid}", json={"step_id": "evening_cleanse", "done": True})
    month = date.today().strftime("%Y-%m")
    r = client.get(f"/reports/summary?user_id={uid}&month={month}").json()
    assert r["active_days"] == 1 and r["best_streak"] == 1 and r["routine"]["evening_percent"] > 0
    assert r["skin_assessments"] == []
    assert client.get(f"/reports/summary?user_id={uid}&month=2026-13").status_code == 422
    assert client.get(f"/reports/summary?user_id={uid}&month=2099-01").status_code == 422


# ---------- #97 #91 Main ----------
def test_completeness(client, user):
    uid = user["id"]
    client.post(f"/sendAnswers?user_id={uid}", json=ANSWERS)
    assert client.get(f"/main/completeness?user_id={uid}").json()["done"] == 0
    client.post(f"/main/routine/check?user_id={uid}", json={"step_id": "morning_spf", "done": True})
    r = client.get(f"/main/completeness?user_id={uid}").json()
    assert (r["done"], r["total"], r["percent"]) == (1, 8, 13)


def _at(monkeypatch, hour, minute=0):
    from datetime import datetime
    import main_page
    monkeypatch.setattr(main_page, "_now", lambda tz: datetime(2026, 12, 14, hour, minute))


def test_reminder(client, user, monkeypatch):
    uid = user["id"]
    assert client.get(f"/main/reminder?user_id={uid}").json()["type"] == "no_routine"
    client.post(f"/sendAnswers?user_id={uid}", json=ANSWERS)

    _at(monkeypatch, 9)  # нагадування вимкнені за замовчуванням → мотивація
    assert client.get(f"/main/reminder?user_id={uid}").json()["type"] == "motivation"

    client.put(f"/users/me/settings?user_id={uid}", json={"reminders_enabled": True})
    r = client.get(f"/main/reminder?user_id={uid}").json()
    assert r["type"] == "morning" and "morning_spf" in r["undone"]

    _at(monkeypatch, 7)  # ще до часу ранкової рутини (08:00)
    assert client.get(f"/main/reminder?user_id={uid}").json()["type"] == "motivation"

    _at(monkeypatch, 22)
    assert client.get(f"/main/reminder?user_id={uid}").json()["type"] == "evening"
    _at(monkeypatch, 15)
    assert client.get(f"/main/reminder?user_id={uid}").json()["type"] == "motivation"
    assert client.get(f"/main/reminder?user_id={uid}&tz=Mars/Base").status_code == 422


# ---------- #297 Admin: статистика оцінок ----------
def test_ratings_stats(client, user):
    admin = client.post("/login", json={"email": "admin@lumi.com", "password": "admin123"}).json()["user_id"]
    before = client.get(f"/admin/ratings/stats?user_id={admin}").json()
    client.post(f"/ratings?user_id={user['id']}", json={"stars": 5, "review": "Топ"})
    r = client.get(f"/admin/ratings/stats?user_id={admin}").json()
    assert r["count"] == before["count"] + 1
    assert r["distribution"]["5"] == before["distribution"]["5"] + 1
    assert 1 <= r["average"] <= 5
    assert r["reviews"][0]["review"] == "Топ" and r["reviews"][0]["username"] == "Тест"
    assert client.get(f"/admin/ratings/stats?user_id={user['id']}").status_code == 403


# ---------- #262 Reports: PDF ----------
def test_monthly_pdf(client, user):
    from datetime import date
    uid = user["id"]
    client.post(f"/sendAnswers?user_id={uid}", json=ANSWERS)
    client.post(f"/main/routine/check?user_id={uid}", json={"step_id": "morning_spf", "done": True})
    month = date.today().strftime("%Y-%m")
    r = client.get(f"/reports/pdf?user_id={uid}&month={month}")
    assert r.status_code == 200 and r.headers["content-type"] == "application/pdf"
    assert r.content.startswith(b"%PDF") and r.headers["content-disposition"].startswith("inline")
    r = client.get(f"/reports/pdf?user_id={uid}&month={month}&download=true")
    assert r.headers["content-disposition"] == f'attachment; filename="lumi-report-{month}.pdf"'
    assert client.get(f"/reports/pdf?user_id={uid}&month=2026-13").status_code == 422


# ---------- #254 перебудова рутини після зміни улюблених ----------
def test_routine_rebuild_on_favourites_change(client, user, monkeypatch):
    import lumi_ai
    calls = []
    monkeypatch.setattr(lumi_ai, "build_routine", lambda uid: calls.append(("build", uid)), raising=False)
    monkeypatch.setattr(lumi_ai, "remove_product_from_routine",
                        lambda uid, pid: calls.append(("remove", uid, pid)), raising=False)
    uid = user["id"]
    client.post(f"/favourites?user_id={uid}", json={"product_id": 5})
    assert calls == [("build", uid)]
    client.delete(f"/favourites/5?user_id={uid}")
    assert calls[1:] == [("remove", uid, 5), ("build", uid)]  # спершу прибрати, потім перебудувати


def test_safety_check_needs_ingredient_not_only_tag():
    from favourites import safety_check
    dry = {"skin_type": "dry", "sensitivity": "medium", "concerns": ["dryness"]}
    # позначки «Drying, Irritating» є, але в складі лише зволожувальні компоненти — підходить
    ok, reasons = safety_check("Drying,Irritating", dry, "Water,Glycerin,Ceramide NP,Sodium Hyaluronate")
    assert ok is True and reasons == []
    # спирт у складі — причина з назвою інгредієнта
    ok, reasons = safety_check("Drying,Irritating", dry, "Water,Alcohol Denat.,Parfum")
    assert ok is False and any("спирт" in r for r in reasons)
