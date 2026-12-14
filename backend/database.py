import sqlite3
import re
from pathlib import Path

DB_PATH = Path(__file__).resolve().parent / "skincode.db"


def get_connection():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def init_db():
    conn = get_connection()
    cursor = conn.cursor()

    # 1. Користувачі
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username VARCHAR(50) NOT NULL,
            email VARCHAR(100) UNIQUE NOT NULL,
            password_hash VARCHAR(255) NOT NULL,
            role VARCHAR(20) NOT NULL DEFAULT 'user',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )
    ''')
        # 8. Журнал аудиту 
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS audit_log (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            actor_id INTEGER,
            action VARCHAR(50) NOT NULL
                CHECK (action IN ('register', 'login', 'consent_granted', 'consent_revoked',
                                  'quiz_saved', 'profile_shared', 'audit_viewed', 'user_deleted',
                                  'profile_updated', 'password_changed', 'settings_updated',
                                  'product_created', 'product_updated', 'product_deleted',
                                  'user_blocked', 'user_unblocked', 'post_deleted')),
            dataset VARCHAR(50) NOT NULL
                CHECK (dataset IN ('account', 'quiz_answers', 'skin_profile', 'consents', 'audit_log',
                                   'app_settings', 'products', 'posts')),
            consumer VARCHAR(50),
            result VARCHAR(20) NOT NULL
                CHECK (result IN ('success', 'denied', 'invalid', 'error')),
            reason VARCHAR(255)
        )
    ''')
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log (created_at)")

    # 2. Профіль шкіри (результати опитування)
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS skin_profiles (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL UNIQUE,

            -- Базова інформація
            age_group VARCHAR(20),
            gender VARCHAR(30),

            -- Тип та стан шкіри
            skin_type VARCHAR(50),
            combo_details TEXT,
            is_sensitive BOOLEAN,
            sensitivity_details TEXT,
            morning_state VARCHAR(100),
            after_wash_state VARCHAR(100),

            -- Проблематика
            main_concern VARCHAR(100),
            dermatologist_diagnosis TEXT,
            breakouts_frequency VARCHAR(50),
            breakout_triggers TEXT,
            wrinkles_level VARCHAR(50),
            elasticity VARCHAR(50),
            has_pigmentation BOOLEAN,

            -- Спосіб життя та здоров'я
            sugar_intake VARCHAR(50),
            sleep_quality VARCHAR(50),
            health_issues TEXT,
            supplements TEXT,

            -- Специфічні жіночі питання (NULL, якщо не застосовно)
            menstrual_cycle_stage VARCHAR(50),
            pregnancy_status VARCHAR(50),
            lactation_status VARCHAR(50),

            -- Специфічні чоловічі питання (NULL, якщо не застосовно)
            shave_frequency VARCHAR(50),
            shave_reaction VARCHAR(100),
            has_beard VARCHAR(50),
            care_preference VARCHAR(100),

            -- Догляд та бюджет
            current_routine TEXT,
            cosmetologist_visits VARCHAR(100),
            budget_expectation VARCHAR(50),
            additional_info TEXT,

            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        )
    ''')

    # 3. Каталог засобів 
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS products (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name VARCHAR(200) NOT NULL,
            brand VARCHAR(100),
            category VARCHAR(100),
            ingredients TEXT,
            country VARCHAR(100),
            effects TEXT
        )
    ''')

    # 4. Історія перевірок складу
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS scan_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            product_name TEXT,
            ingredients_text TEXT NOT NULL,
            analysis_result TEXT,
            scan_date DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        )
    ''')

    # 5. Щоденні відмітки догляду
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS daily_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            log_date DATE NOT NULL,

            morning_cleanser BOOLEAN DEFAULT 0,
            morning_moisturizer BOOLEAN DEFAULT 0,
            morning_spf BOOLEAN DEFAULT 0,

            evening_cleanser BOOLEAN DEFAULT 0,
            evening_moisturizer BOOLEAN DEFAULT 0,

            water_intake INTEGER DEFAULT 0,  -- у мілілітрах

            UNIQUE(user_id, log_date),
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        )
    ''')

    # 6. Засоби, збережені у профілі користувача
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS favorite_products (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            product_id INTEGER NOT NULL,

            UNIQUE(user_id, product_id),
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
            FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
        )
    ''')


    # 7. Відповіді на опитування (10 питань квізу)
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS quiz_answers (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL UNIQUE,
            answer_1 TEXT NOT NULL,
            answer_2 TEXT NOT NULL,
            answer_3 TEXT NOT NULL,
            answer_4 TEXT NOT NULL,
            answer_5 TEXT NOT NULL,
            answer_6 TEXT NOT NULL,
            answer_7 TEXT NOT NULL,
            answer_8 TEXT NOT NULL,
            answer_9 TEXT NOT NULL,
            answer_10 TEXT NOT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        )
    ''')
    

        # 8. Згоди на обробку даних (задача 5.2, схема #128)
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS consents (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            type VARCHAR(50) NOT NULL
                CHECK (type IN ('data_processing', 'ai_profile_sharing')),
            granted BOOLEAN NOT NULL CHECK (granted IN (0, 1)),
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        )
    ''')
    cursor.execute('''
        CREATE INDEX IF NOT EXISTS idx_consents_user_type
            ON consents (user_id, type, created_at)
    ''')

    migrate(cursor)

    conn.commit()
    conn.close()


def _columns(cursor, table):
    return {row[1] for row in cursor.execute(f"PRAGMA table_info({table})")}


def _add_column(cursor, table, column, definition):
    """Додає колонку в наявну таблицю, якщо її ще немає (щоб не перестворювати чужі бази)."""
    if column not in _columns(cursor, table):
        cursor.execute(f"ALTER TABLE {table} ADD COLUMN {column} {definition}")


def migrate(cursor):
    """Зміни схеми для вже створених баз. Кожен крок можна запускати повторно."""
    # #188: поля продукту для сторінок Scan, My Favourite, My Routine і адмін-панелі
    _add_column(cursor, "products", "description", "TEXT")
    _add_column(cursor, "products", "barcode", "VARCHAR(20)")
    _add_column(cursor, "products", "price", "INTEGER")
    _add_column(cursor, "products", "shop_url", "TEXT")
    _add_column(cursor, "products", "image_url", "TEXT")
    cursor.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS idx_products_barcode ON products (barcode)"
    )

    # #211, #267: коли засіб додано в улюблені (для сортування від нових)
    _add_column(cursor, "favorite_products", "added_at", "DATETIME")

    # #99: відмітки кроків рутини на сьогодні
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS routine_checks (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            step_id VARCHAR(50) NOT NULL,
            date DATE NOT NULL,
            UNIQUE(user_id, step_id, date),
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        )
    ''')

    # #232: блокування користувача адміном (#300) і пости Share Profile
    _add_column(cursor, "users", "is_blocked", "BOOLEAN NOT NULL DEFAULT 0")
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS posts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            image_url TEXT NOT NULL,
            description VARCHAR(500),
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            is_deleted BOOLEAN NOT NULL DEFAULT 0,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        )
    ''')
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_posts_created ON posts (created_at)")

    # #237: як створено акаунт (email / google / apple) і нові дії журналу аудиту
    _add_column(cursor, "users", "auth_provider", "VARCHAR(20) NOT NULL DEFAULT 'email'")
    _rebuild_audit_log_if_old(cursor)
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS user_settings (
            user_id INTEGER PRIMARY KEY,
            theme VARCHAR(10) NOT NULL DEFAULT 'system' CHECK (theme IN ('light', 'dark', 'system')),
            language VARCHAR(5) NOT NULL DEFAULT 'uk' CHECK (language IN ('uk', 'en')),
            reminders_enabled BOOLEAN NOT NULL DEFAULT 0,
            morning_time VARCHAR(5) NOT NULL DEFAULT '08:00',
            evening_time VARCHAR(5) NOT NULL DEFAULT '21:00',
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        )
    ''')

    # #275, #278: звернення в підтримку і загальні налаштування застосунку
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS support_messages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER,
            email VARCHAR(100) NOT NULL,
            subject VARCHAR(30) NOT NULL,
            message VARCHAR(100) NOT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
        )
    ''')
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS app_settings (
            key VARCHAR(50) PRIMARY KEY,
            value TEXT NOT NULL
        )
    ''')
    cursor.execute(
        "INSERT OR IGNORE INTO app_settings (key, value) VALUES ('support_email', ?)",
        ("hanna.yarych.oi.2024@lpnu.ua",),
    )

    # #283: оцінки застосунку (одна на користувача)
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS ratings (
            user_id INTEGER PRIMARY KEY,
            stars INTEGER NOT NULL CHECK (stars BETWEEN 1 AND 5),
            review VARCHAR(30),
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        )
    ''')

    # #208: нещодавно переглянуті продукти (повторний перегляд оновлює viewed_at)
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS recent_views (
            user_id INTEGER NOT NULL,
            product_id INTEGER NOT NULL,
            viewed_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (user_id, product_id),
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
            FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
        )
    ''')


AUDIT_ACTIONS = ("register", "login", "consent_granted", "consent_revoked", "quiz_saved",
                 "profile_shared", "audit_viewed", "user_deleted", "profile_updated",
                 "password_changed", "settings_updated", "product_created", "product_updated",
                 "product_deleted", "user_blocked", "user_unblocked", "post_deleted")
AUDIT_DATASETS = ("account", "quiz_answers", "skin_profile", "consents", "audit_log",
                  "app_settings", "products", "posts")


def _sql_list(values) -> str:
    return ", ".join(f"'{v}'" for v in values)


def _rebuild_audit_log_if_old(cursor):
    """У старих базах CHECK для action/dataset не знає нових дій (адмін-задачі #294, #300, #303).
    SQLite не змінює CHECK через ALTER, тому таблицю перестворюємо з тими самими записами."""
    sql = cursor.execute(
        "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'audit_log'"
    ).fetchone()[0]
    if "'post_deleted'" in sql and "'app_settings'" in sql:
        return
    new_sql = re.sub(r"CHECK \(action IN \([^)]*\)\)",
                     f"CHECK (action IN ({_sql_list(AUDIT_ACTIONS)}))", sql)
    new_sql = re.sub(r"CHECK \(dataset IN \([^)]*\)\)",
                     f"CHECK (dataset IN ({_sql_list(AUDIT_DATASETS)}))", new_sql)
        # після попереднього RENAME SQLite зберігає назву в лапках: CREATE TABLE "audit_log"
    new_sql = re.sub(r'^CREATE TABLE\s+["`]?audit_log["`]?', "CREATE TABLE audit_log_new", new_sql, count=1)
    cursor.execute(new_sql)
    cursor.execute("INSERT INTO audit_log_new SELECT * FROM audit_log")
    cursor.execute("DROP TABLE audit_log")
    cursor.execute("ALTER TABLE audit_log_new RENAME TO audit_log")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log (created_at)")


if __name__ == '__main__':
    init_db()
    print(f"База даних успішно ініціалізована: {DB_PATH}")
