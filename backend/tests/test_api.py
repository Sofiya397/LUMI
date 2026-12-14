"""Автотести API LUMI за основними прецедентами (UC) і сценарієм обміну даними."""
import sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
import uuid
from fastapi.testclient import TestClient
from main import app

c = TestClient(app)
ANSWERS = {
    "answer_1": "18–24", "answer_2": "Жіноча",
    "answer_3": "Блищить лише Т-зона (лоб, ніс, підборіддя)",
    "answer_4": "Іноді реагує на окремі засоби",
    "answer_5": "Висипання та акне, Розширені пори",
    "answer_6": "Кілька разів на місяць", "answer_7": "30 хвилин – 1 година",
    "answer_8": "6–7 годин", "answer_9": "Вмивання і крем", "answer_10": "300–700 грн",
}

def new_user():
    email = f"t{uuid.uuid4().hex[:8]}@lumi.com"
    r = c.post("/register", json={"username": "Тест", "email": email, "password": "secret1"})
    assert r.status_code == 200
    return r.json()["user_id"], email

def admin_id():
    return c.post("/login", json={"email": "admin@lumi.com", "password": "admin123"}).json()["user_id"]

# UC-01 Реєстрація
def test_uc01_register_ok():
    uid, _ = new_user()
    assert uid > 0

def test_uc01_register_duplicate_email():
    _, email = new_user()
    r = c.post("/register", json={"username": "Тест", "email": email, "password": "secret1"})
    assert r.status_code == 400

def test_uc01_register_empty_fields():
    r = c.post("/register", json={"username": "", "email": "", "password": ""})
    assert r.status_code == 422

# UC-02 Вхід
def test_uc02_login_ok():
    _, email = new_user()
    r = c.post("/login", json={"email": email, "password": "secret1"})
    assert r.status_code == 200 and r.json()["role"] == "user"

def test_uc02_login_wrong_password():
    _, email = new_user()
    assert c.post("/login", json={"email": email, "password": "wrong11"}).status_code == 401

# UC-03 Тест шкіри
def test_uc03_quiz_ok_and_skin_type():
    uid, _ = new_user()
    assert c.post(f"/sendAnswers?user_id={uid}", json=ANSWERS).status_code == 200
    r = c.get(f"/users/{uid}/skin-type")
    assert r.status_code == 200

def test_uc03_quiz_empty_answer():
    uid, _ = new_user()
    bad = dict(ANSWERS, answer_1="")
    assert c.post(f"/sendAnswers?user_id={uid}", json=bad).status_code == 422

# UC-06 Згоди
def test_uc06_consent_grant_and_history():
    uid, _ = new_user()
    c.post(f"/consents?user_id={uid}", json={"type": "ai_profile_sharing", "granted": True})
    c.post(f"/consents?user_id={uid}", json={"type": "ai_profile_sharing", "granted": False})
    cur = c.get(f"/consents?user_id={uid}").json()
    assert cur["ai_profile_sharing"]["granted"] is False
    history = c.get(f"/consents/history?user_id={uid}").json()
    assert [h["granted"] for h in history if h["type"] == "ai_profile_sharing"] == [False, True]
    # DG-03 (#160): згоду на обробку даних записано ще під час реєстрації
    assert cur["data_processing"]["granted"] is True

def test_uc06_consent_unknown_type():
    uid, _ = new_user()
    r = c.post(f"/consents?user_id={uid}", json={"type": "marketing", "granted": True})
    assert r.status_code == 422

# UC-07 Передача профілю в LUMI AI
def test_uc07_share_without_consent_denied():
    uid, _ = new_user()
    c.post(f"/sendAnswers?user_id={uid}", json=ANSWERS)
    assert c.post(f"/ai/share-profile?user_id={uid}").status_code == 403

def test_uc07_share_without_quiz():
    uid, _ = new_user()
    c.post(f"/consents?user_id={uid}", json={"type": "ai_profile_sharing", "granted": True})
    assert c.post(f"/ai/share-profile?user_id={uid}").status_code == 404

def test_uc07_share_ok_top3():
    uid, _ = new_user()
    c.post(f"/sendAnswers?user_id={uid}", json=ANSWERS)
    c.post(f"/consents?user_id={uid}", json={"type": "ai_profile_sharing", "granted": True})
    r = c.post(f"/ai/share-profile?user_id={uid}")
    assert r.status_code == 200
    body = r.json()
    # після #313 (LUMI AI на Gemini) top_products лежить на верхньому рівні відповіді
    top = body.get("top_products") or body["analysis"]["top_products"]
    assert len(top) == 3
    assert "password_hash" not in body["shared_fields"] and "email" not in body["shared_fields"]

# UC-09 Журнал аудиту
def test_uc09_audit_user_forbidden():
    uid, _ = new_user()
    assert c.get(f"/admin/audit?user_id={uid}").status_code == 403

def test_uc09_audit_admin_sees_share_events():
    uid, _ = new_user()
    c.post(f"/ai/share-profile?user_id={uid}")  # без згоди -> denied
    r = c.get(f"/admin/audit?user_id={admin_id()}&action=profile_shared&actor_id={uid}")
    assert r.status_code == 200
    items = r.json()["items"]
    assert items and items[0]["result"] == "denied" and items[0]["consumer"] == "LUMI AI"

# UC-10 Видалення акаунта
def test_uc10_delete_user():
    uid, _ = new_user()
    assert c.delete(f"/users/{uid}").status_code == 200
    assert c.get(f"/users/{uid}").status_code == 404
