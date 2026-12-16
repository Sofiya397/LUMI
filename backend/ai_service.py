"""Спільний сервіс LUMI AI (#177): усі запити до LLM проходять тут.

- ключ береться лише з .env (GEMINI_API_KEY), у відповідь і в репозиторій не потрапляє;
- шаблони промтів лежать у backend/prompts/<назва>.txt, змінні — $назва;
- перед запитом перевіряється згода ai_profile_sharing (403);
- таймаут / порожня / невалідна відповідь → 503 «LUMI AI тимчасово недоступний»;
- кожен запит пишеться в audit_log.
"""
import json
import os
from pathlib import Path
from string import Template

from dotenv import load_dotenv
from fastapi import HTTPException
from google import genai
from google.genai import types

from audit import log_event
from consents import has_consent

BASE_DIR = Path(__file__).resolve().parent
PROMPTS_DIR = BASE_DIR / "prompts"
load_dotenv(BASE_DIR / ".env")

MODEL = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite")
TIMEOUT_MS = 30_000
CONSUMER = "LUMI AI"

_client = None


class AIUnavailable(Exception):
    """LLM не відповів або повернув щось непридатне."""


def _get_client():
    global _client
    if _client is None:
        api_key = os.getenv("GEMINI_API_KEY")
        if not api_key:
            raise AIUnavailable("GEMINI_API_KEY не задано")
        # На безкоштовному PythonAnywhere інтернет доступний лише через їхній проксі
        # (GEMINI_PROXY=http://proxy.server:3128 у .env). Локально змінна не потрібна.
        proxy = os.getenv("GEMINI_PROXY") or os.getenv("HTTPS_PROXY") or os.getenv("https_proxy")
        options = types.HttpOptions(timeout=TIMEOUT_MS)
        if proxy:
            options = types.HttpOptions(timeout=TIMEOUT_MS, client_args={"proxy": proxy})
        _client = genai.Client(api_key=api_key, http_options=options)
    return _client


def render_prompt(name: str, data: dict) -> str:
    """Підставляє дані в шаблон prompts/<name>.txt."""
    path = PROMPTS_DIR / f"{name}.txt"
    if not path.exists():
        raise ValueError(f"Немає шаблону промту: {name}")
    values = {k: v if isinstance(v, str) else json.dumps(v, ensure_ascii=False)
              for k, v in data.items()}
    return Template(path.read_text(encoding="utf-8")).substitute(values)


def run_prompt(name: str, data: dict, image: bytes | None = None,
               mime_type: str | None = None) -> dict:
    """Надсилає промт (і за потреби зображення) у LLM і повертає відповідь як dict (JSON)."""
    prompt = render_prompt(name, data)
    contents = prompt
    if image is not None:
        contents = [prompt, types.Part.from_bytes(data=image, mime_type=mime_type)]
    try:
        response = _get_client().models.generate_content(
            model=MODEL,
            contents=contents,
            config=types.GenerateContentConfig(
                response_mime_type="application/json",
                temperature=0.4,
            ),
        )
        text = (response.text or "").strip()
        if not text:
            raise AIUnavailable("порожня відповідь")
        result = json.loads(text)
        if not isinstance(result, dict):
            raise AIUnavailable("відповідь не є JSON-об'єктом")
        return result
    except AIUnavailable:
        raise
    except Exception as error:  # таймаут, мережа, невалідний JSON, ліміти
        raise AIUnavailable(str(error)[:200]) from error


def ask_lumi_ai(user_id: int, prompt_name: str, data: dict,
                dataset: str = "skin_profile", image: bytes | None = None,
                mime_type: str | None = None) -> dict:
    """Головна точка входу для ендпоінтів: згода → LLM → журнал.

    У data передавати лише поля профілю, без email та імені.
    """
    if not has_consent(user_id, "ai_profile_sharing"):
        log_event(user_id, "profile_shared", dataset, "denied",
                  consumer=CONSUMER, reason="немає згоди ai_profile_sharing")
        raise HTTPException(
            status_code=403,
            detail='Потрібна згода на передачу профілю в LUMI AI. Надайте її: POST /consents з {"type": "ai_profile_sharing", "granted": true} або при реєстрації consent_ai_profile_sharing: true',
        )

    try:
        result = run_prompt(prompt_name, data, image=image, mime_type=mime_type)
    except AIUnavailable as error:
        log_event(user_id, "profile_shared", dataset, "error",
                  consumer=CONSUMER, reason=f"LUMI AI: {error}"[:255])
        raise HTTPException(status_code=503, detail="LUMI AI тимчасово недоступний")

    log_event(user_id, "profile_shared", dataset, "success", consumer=CONSUMER)
    return result