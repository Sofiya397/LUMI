# Діаграма класів LUMI (задача 4.2)

Діаграма побудована за реальним кодом бекенду (`backend/*.py`) і таблицями з `backend/database.py`.
Зверху — сутності даних (таблиці БД), знизу — сервісні модулі, які з ними працюють.
Картинка для звіту: [class-diagram.png](class-diagram.png).

```mermaid
classDiagram
    direction TB

    %% ===== Сутності даних (таблиці БД) =====
    class User {
        +int id
        +str username
        +str email
        +str password_hash
        +Role role
        +datetime created_at
    }

    class QuizAnswers {
        +int id
        +int user_id
        +str answer_1 … answer_10
        +datetime created_at
        +datetime updated_at
    }

    class SkinProfile {
        <<набір даних>>
        +str schema_version
        +str age_group
        +str skin_type
        +str sensitivity
        +list~str~ concerns
        +str breakouts
        +str sun_exposure
        +str sleep
        +str routine
        +str budget
    }

    class Consent {
        <<політика доступу>>
        +int id
        +int user_id
        +ConsentType type
        +bool granted
        +datetime created_at
    }

    class AuditLog {
        <<журнал аудиту>>
        +int id
        +datetime created_at
        +int actor_id
        +AuditAction action
        +str dataset
        +str consumer
        +AuditResult result
        +str reason
    }

    class Product {
        +int id
        +str name
        +str brand
        +str category
        +str ingredients
        +str country
        +str effects
    }

    class DailyLog {
        +int id
        +int user_id
        +date log_date
        +bool morning_cleanser
        +bool morning_moisturizer
        +bool morning_spf
        +bool evening_cleanser
        +bool evening_moisturizer
        +int water_intake
    }

    class FavoriteProduct {
        +int id
        +int user_id
        +int product_id
    }

    %% ===== Перелічення =====
    class Role {
        <<enumeration>>
        user
        admin
    }
    class ConsentType {
        <<enumeration>>
        data_processing
        ai_profile_sharing
    }
    class AuditAction {
        <<enumeration>>
        register
        login
        consent_granted
        consent_revoked
        quiz_saved
        profile_shared
        audit_viewed
        user_deleted
    }
    class AuditResult {
        <<enumeration>>
        success
        denied
        invalid
        error
    }

    %% ===== Сервісні модулі =====
    class AuthService {
        <<main.py>>
        +register_user(UserCreate) dict
        +login_user(UserLogin) dict
        +get_user(user_id) dict
        +get_streak(user_id) dict
        +delete_user(user_id) dict
    }
    class AccessControl {
        <<roles.py>>
        +get_user_role(user_id) Role
        +require_admin(user_id) int
        +list_users(admin_id) list
    }
    class ConsentService {
        <<consents.py>>
        +change_consent(user_id, type, granted) dict
        +get_consents(user_id) dict
        +get_consent_history(user_id) list
        +has_consent(user_id, type) bool
    }
    class QuizService {
        <<quiz.py>>
        +save_answers(user_id, QuizAnswers) dict
        +update_answers(user_id, QuizAnswers) dict
        +get_skin_type(user_id) dict
    }
    class SkinProfileService {
        <<skin_profile.py>>
        +build_skin_profile(answers) SkinProfile
        +validate_skin_profile(profile) list~str~
        +get_skin_profile(user_id) SkinProfile
    }
    class LumiAIService {
        <<lumi_ai.py>>
        +share_profile(user_id) dict
        +build_prompt(profile) str
        +mock_lumi_ai(profile) dict
        +pick_top_products(profile) list
    }
    class AuditService {
        <<audit.py>>
        +log_event(actor_id, action, dataset, result, consumer, reason)
        +get_audit_log(admin_id, filters) dict
    }

    %% ===== Зв'язки між даними =====
    User "1" --> "0..1" QuizAnswers : проходить
    User "1" --> "0..*" Consent : надає / відкликає
    User "1" --> "0..*" DailyLog : веде трекер
    User "1" --> "0..*" FavoriteProduct : зберігає
    Product "1" --> "0..*" FavoriteProduct
    User "1" ..> "0..*" AuditLog : actor_id
    QuizAnswers ..> SkinProfile : перетворюється на
    User --> Role
    Consent --> ConsentType
    AuditLog --> AuditAction
    AuditLog --> AuditResult

    %% ===== Залежності сервісів =====
    AuthService ..> User
    AuthService ..> AuditService : log_event
    AccessControl ..> User
    ConsentService ..> Consent
    ConsentService ..> AuditService : log_event
    QuizService ..> QuizAnswers
    SkinProfileService ..> QuizAnswers
    SkinProfileService ..> SkinProfile : JSON Schema
    LumiAIService ..> ConsentService : has_consent
    LumiAIService ..> SkinProfileService : get + validate
    LumiAIService ..> Product : топ-3 засоби
    LumiAIService ..> AuditService : log_event
    AuditService ..> AuditLog
    AuditService ..> AccessControl : лише admin
```

## Як діаграма відповідає вимогам методички

| Вимога методички | Клас | Що робить |
|---|---|---|
| Набір даних | `SkinProfile` | знеособлений профіль шкіри, який передається в LUMI AI; формат задає JSON Schema `backend/schemas/skin_profile.schema.json` |
| Політика доступу | `Consent`, `Role`, `AccessControl` | згода користувача на конкретне використання даних і рольова модель доступу (RBAC: user / admin) |
| Журнал аудиту | `AuditLog`, `AuditService` | хто, коли, з якими даними і з яким результатом виконав дію |

## Пояснення до зв'язків

- `QuizAnswers` → `SkinProfile`: профіль не зберігається окремою таблицею, а будується з відповідей опитування під час передачі (функція `build_skin_profile`). У профіль не потрапляють email, ім'я, стать та id користувача.
- `User` ··> `AuditLog`: пунктир, бо `actor_id` навмисно не є зовнішнім ключем. Після видалення акаунта записи журналу зберігаються.
- `Consent`: відкликання згоди — новий запис із `granted = false`, поточний стан — останній запис для пари (`user_id`, `type`).
- `LumiAIService` використовує три інші сервіси в такому порядку: перевірка згоди → профіль і валідація за схемою → запис у журнал. Це той самий сценарій UC-07, що й на діаграмах активностей і послідовності (`docs/diagrams/`).

## Що не показано

У БД також є таблиці `skin_profiles` і `scan_history` з першої версії прототипу. Поточний прототип їх не використовує, тому на діаграмі їх немає.
