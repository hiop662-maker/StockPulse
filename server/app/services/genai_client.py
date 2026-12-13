import asyncio
import logging
import os
import random
import re
from typing import Any, Optional, TypeVar
from fastapi import HTTPException, status
from google import genai
from google.genai import types
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import decrypt_api_key
from app.db.models import User

logger = logging.getLogger(__name__)

T = TypeVar("T", bound=BaseModel)

_API_KEY_PATTERN = re.compile(r"AIza[0-9A-Za-z\-_]{10,}")
_BEARER_PATTERN = re.compile(r"(?i)(Bearer\s+)[A-Za-z0-9\-._~+/]+=*")
_QUERY_KEY_PATTERN = re.compile(r"(?i)(api_key|key)=([^&\s\"']+)")
_STATUS_CODE_PATTERN = re.compile(r"\b(400|401|403|404|429|500|502|503|504)\b")


def sanitize_log_message(message: str) -> str:
    """Maskiert sensible Credentials (Google-API-Keys, Bearer-Tokens, Key-Parameter) für Logs."""
    sanitized = _API_KEY_PATTERN.sub("***REDACTED***", message)
    sanitized = _BEARER_PATTERN.sub(r"\1***REDACTED***", sanitized)
    sanitized = _QUERY_KEY_PATTERN.sub(r"\1=***REDACTED***", sanitized)
    return sanitized


def _extract_status_code(exc: Exception) -> Optional[int]:
    for attr in ("code", "status_code"):
        value = getattr(exc, attr, None)
        if isinstance(value, int):
            return value
    match = _STATUS_CODE_PATTERN.search(str(exc))
    return int(match.group(1)) if match else None


def _is_retryable_503(exc: Exception) -> bool:
    status_code = _extract_status_code(exc)
    if status_code == 503:
        return True
    msg = str(exc).upper()
    return "503" in msg or "UNAVAILABLE" in msg


def validate_gemini_api_key(raw_key: str) -> bool:
    """Prüft einen Gemini-API-Key live gegen die Google-API (models.list)."""
    clean_key = raw_key.strip()
    if len(clean_key) < 20:
        return False
    try:
        client = genai.Client(
            api_key=clean_key,
            http_options={"timeout": 5000},  # 5 Sekunden Timeout
        )
        # Leichtgewichtiger Test-Abruf
        models_iter = client.models.list()
        next(iter(models_iter), None)
        return True
    except Exception as exc:
        # Niemals den Klartext-Key loggen!
        logger.warning("Gemini API-Key Validierung fehlgeschlagen: %s", type(exc).__name__)
        return False


def resolve_user_api_key(
    user: Optional[User] = None,
    db: Optional[Session] = None,
) -> tuple[str, bool]:
    """
    Löst den zu verwendenden API-Key auf.
    Rückgabe: (api_key, is_custom_user_key)
    """
    if user and user.encrypted_gemini_key:
        decrypted = decrypt_api_key(user.encrypted_gemini_key)
        if decrypted:
            return decrypted, True

        # Korrupter Ciphertext oder ENCRYPTION_SECRET_KEY wurde rotiert -> sauber zurücksetzen
        logger.warning("Korrupter API-Key-Ciphertext für User ID %s zurückgesetzt.", user.id)
        user.encrypted_gemini_key = None
        user.gemini_key_last4 = None
        if db is not None:
            db.commit()
            db.refresh(user)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Dein gespeicherter API-Key konnte nicht entschlüsselt werden. Bitte gib ihn in den Kontoeinstellungen erneut ein.",
        )

    fallback_key = (settings.GEMINI_API_KEY or os.getenv("GEMINI_API_KEY") or "").strip()
    if fallback_key:
        return fallback_key, False

    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Kein API-Key hinterlegt. Bitte füge deinen Gemini-API-Key in den Einstellungen hinzu.",
    )


def get_genai_client(
    user: Optional[User] = None,
    db: Optional[Session] = None,
) -> genai.Client:
    """Gibt eine konfigurierte genai.Client-Instanz für den User oder den Server-Fallback zurück."""
    api_key, _ = resolve_user_api_key(user=user, db=db)
    return genai.Client(api_key=api_key)


def handle_genai_exception(exc: Exception, is_custom_key: bool) -> None:
    """Übersetzt Upstream-Fehler des Gemini-SDKs in saubere HTTPExceptions ohne Key-Leakage."""
    msg = str(exc).upper()
    if "429" in msg or "RESOURCE_EXHAUSTED" in msg or "QUOTA" in msg:
        detail = (
            "Dein hinterlegter Gemini-API-Key ist abgelaufen, ungültig oder hat sein Kontingent erreicht. Bitte prüfe ihn in den Kontoeinstellungen."
            if is_custom_key
            else "Das globale KI-Kontingent ist vorübergehend erschöpft. Bitte hinterlege deinen eigenen Gemini-API-Key in den Kontoeinstellungen."
        )
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail=detail)

    if "401" in msg or "403" in msg or "API_KEY_INVALID" in msg or "PERMISSION_DENIED" in msg or "UNAUTHENTICATED" in msg:
        detail = (
            "Dein hinterlegter Gemini-API-Key ist abgelaufen, ungültig oder hat sein Kontingent erreicht. Bitte prüfe ihn in den Kontoeinstellungen."
            if is_custom_key
            else "Der Server-API-Key ist ungültig oder nicht autorisiert."
        )
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=detail)


async def generate_structured_content(
    *,
    client: genai.Client,
    model: str,
    contents: str | list[Any],
    response_schema: type[T],
    system_instruction: str | None = None,
    temperature: float = 0.2,
    max_retries: int = 2,
    timeout_seconds: float | None = None,
    service_name: str = "ai_service",
    is_custom_key: bool = False,
    error_detail: str = "Die KI-Analyse ist vorübergehend nicht verfügbar.",
) -> T:
    """
    Zentraler Helper für strukturierte JSON-Antworten über das Google GenAI SDK.
    - Nicht-blockierende Ausführung über asyncio.to_thread
    - ThinkingConfig(thinking_level="LOW") für niedrige Latenz
    - Automatisches Retry bei transientem 503 UNAVAILABLE (exponentieller Backoff + Jitter)
    - Sicheres Error-Logging mit Credential-Maskierung vor 502/429/401-Weiterleitung
    """
    config = types.GenerateContentConfig(
        system_instruction=system_instruction,
        response_mime_type="application/json",
        response_schema=response_schema,
        thinking_config=types.ThinkingConfig(thinking_level="LOW"),
        temperature=temperature,
    )

    async def _run_with_retries() -> T:
        for attempt in range(max_retries + 1):
            try:
                response = await asyncio.to_thread(
                    client.models.generate_content,
                    model=model,
                    contents=contents,
                    config=config,
                )
                if not response.text:
                    raise ValueError(
                        "Gemini hat keine strukturierte Antwort zurückgegeben."
                    )
                return response_schema.model_validate_json(response.text)
            except Exception as exc:
                if _is_retryable_503(exc) and attempt < max_retries:
                    delay = 0.5 * (2**attempt) + random.uniform(0.0, 0.25)
                    await asyncio.sleep(delay)
                    continue

                status_code = _extract_status_code(exc)
                safe_detail = sanitize_log_message(str(exc))
                logger.error(
                    "Gemini-Aufruf fehlgeschlagen | service=%s model=%s exception=%s status_code=%s detail=%s",
                    service_name,
                    model,
                    type(exc).__name__,
                    status_code,
                    safe_detail,
                )
                handle_genai_exception(exc, is_custom_key=is_custom_key)
                raise HTTPException(
                    status_code=status.HTTP_502_BAD_GATEWAY,
                    detail=error_detail,
                ) from exc

        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=error_detail,
        )

    if timeout_seconds is not None:
        return await asyncio.wait_for(_run_with_retries(), timeout=timeout_seconds)
    return await _run_with_retries()
