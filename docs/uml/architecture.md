# Схема архітектури LUMI (для презентації і звіту)

Спрощена схема компонентів: хто з ким обмінюється даними. Рожевим виділено механізми керування даними (Data Governance).

![Архітектура](architecture.png)

```mermaid
flowchart LR
    U(["👤 Користувач / адмін<br/>браузер"])
    subgraph FE["Frontend · Vite + JavaScript"]
        P["Сторінки: тест, результати,<br/>профіль, згоди, журнал"]
    end
    subgraph BE["Backend · FastAPI (Python)"]
        AUTH["Вхід і ролі<br/>RBAC"]
        CONS["Згоди"]
        PROF["Профіль +<br/>JSON Schema"]
        AUD["Журнал аудиту"]
    end
    DB[("SQLite<br/>users · quiz_answers<br/>consents · audit_log<br/>products")]
    AI["🤖 LUMI AI<br/>споживач даних"]

    U --> P
    P -- "REST / JSON" --> AUTH
    AUTH --> CONS --> PROF
    PROF -- "лише знеособлений профіль<br/>за згодою" --> AI
    AI -- "аналіз + топ-3 засоби" --> PROF
    AUTH & CONS & PROF -. "кожна дія" .-> AUD
    BE <--> DB

    classDef gov fill:#fde7ef,stroke:#c2185b,color:#000
    class CONS,PROF,AUD gov
```
