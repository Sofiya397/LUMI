# LUMI

Персоналізована AI-платформа для догляду за шкірою з керованим обміном даними: ролі, згоди, JSON Schema, передача профілю в LUMI AI і журнал аудиту.

## Вимоги

| Інструмент | Версія |
|---|---|
| Python | 3.10 або новіший |
| Node.js | 20.19+ або 22.12+ |
| Git | будь-яка актуальна |

## 1. Бекенд (FastAPI + SQLite)

```bash
cd backend
python3 -m venv venv
# macOS / Linux:
source venv/bin/activate
# Windows:
venv\Scripts\activate

pip install --upgrade pip
pip install -r requirements.txt
cp .env.example .env        # Windows: copy .env.example .env
python3 import_csv.py       # створює skincode.db і завантажує каталог засобів
python3 create_admin.py     # створює демо-адміна
uvicorn main:app --reload
```

- API: http://127.0.0.1:8000
- Swagger (усі ендпоінти): http://127.0.0.1:8000/docs

> Якщо на macOS не встановлюється `cryptography`:
> `pip install --only-binary=cryptography "cryptography>=42"`, потім знову `pip install -r requirements.txt`.

## 2. Фронтенд (Vite)

У **другому** терміналі:

```bash
cd frontend
npm install
npm run dev
```

Відкрити: http://localhost:5173

## Демо-акаунти

| Роль | Email | Пароль | Як створити |
|---|---|---|---|
| Адміністратор | `admin@lumi.com` | `admin123` | `python3 create_admin.py` |
| Користувач | `test@lumi.com` | `123456` | зареєструватися на сайті або `POST /register` у Swagger |

## Як показати сценарій керованого обміну даними (методичка, 5.1)

1. **Вхід і роль.** Увійти як користувач → `/login` повертає `role: user`.
2. **Опитування.** Пройти тест → відповіді зберігаються (`POST /sendAnswers`).
3. **Спроба без згоди.** Натиснути «Аналіз від LUMI AI» → `403 «Потрібна згода»`, у журналі `denied`.
4. **Згода.** На сторінці «Мої згоди» увімкнути передачу профілю в LUMI AI (`POST /consents`).
5. **Передача.** Знову «Аналіз від LUMI AI» → профіль проходить JSON Schema, у LUMI AI йдуть лише дозволені поля (без email та імені) → `200` з оцінкою і топ-3 засобами.
6. **Журнал аудиту.** Увійти як `admin@lumi.com` → журнал показує записи `denied` і `success` з `consumer = LUMI AI`. Звичайний користувач отримує `403`.

## Основні ендпоінти

| Метод | Шлях | Призначення |
|---|---|---|
| POST | `/register`, `/login` | реєстрація і вхід |
| POST | `/auth/{google\|apple}/login`, `/register` | імітація OAuth |
| POST / PUT | `/sendAnswers?user_id=` | збереження / оновлення відповідей тесту |
| GET / POST | `/consents?user_id=` | стан згод / надати чи відкликати |
| GET | `/consents/history?user_id=` | історія змін згод |
| POST | `/ai/share-profile?user_id=` | передача профілю в LUMI AI (UC-07) |
| GET | `/admin/users?user_id=` | список користувачів (лише admin) |

## Структура бекенду

| Файл | Призначення |
|---|---|
| `main.py` | FastAPI-застосунок, реєстрація, вхід, підключення роутерів |
| `database.py` | підключення до SQLite і створення таблиць |
| `security.py` | хешування паролів (bcrypt) |
| `oauth_mock.py` | імітація входу через Google / Apple (RS256) |
| `quiz.py` | відповіді опитування |
| `roles.py` | ролі та перевірка `require_admin` |
| `consents.py` | API згод |
| `audit.py` | запис подій у `audit_log` |
| `skin_profile.py`, `schemas/` | профіль шкіри та JSON Schema |
| `lumi_ai.py` | передача профілю в LUMI AI (mock) |
| `create_admin.py` | створення демо-адміна |
| `import_csv.py` | імпорт каталогу засобів |

## Документація

- `docs/db/` — схема таблиць `consents` і `audit_log`
- `docs/diagrams/` — діаграми активностей і послідовності UC-07
- `docs/analysis/` — PEST-аналіз