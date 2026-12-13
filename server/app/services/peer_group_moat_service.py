import asyncio
import logging
import math
import re
import time
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

import yfinance as yf
from fastapi import HTTPException
from google import genai
from sqlalchemy.orm import Session

from app.core.config import settings
from app.db.models import User
from app.schemas.ai import PeerGroupMoatResponse
from app.services.genai_client import generate_structured_content, get_genai_client
from app.services.ticker_info_cache import (
    clear_ticker_info_cache,
    get_or_fetch_ticker_info,
)

logger = logging.getLogger(__name__)

# 7 Tage TTL (Wettbewerbsstrukturen ändern sich selten kurzfristig)
CACHE_TTL_SECONDS = 7 * 24 * 60 * 60
LLM_TIMEOUT_SECONDS = settings.AI_REQUEST_TIMEOUT_SECONDS
_CACHE: Dict[str, Dict[str, Any]] = {}

_INVALID_PEER_TOKENS = {
    "",
    "-",
    "n/a",
    "na",
    "none",
    "null",
    "keine",
    "kein",
    "keine direkten wettbewerber",
    "unbekannt",
    "unknown",
}


def _get_from_cache(symbol: str) -> Optional[PeerGroupMoatResponse]:
    entry = _CACHE.get(symbol)
    if entry and entry["expires_at"] > time.time():
        return entry["data"]
    if entry:
        del _CACHE[symbol]
    return None


def _save_to_cache(symbol: str, data: PeerGroupMoatResponse) -> None:
    _CACHE[symbol] = {
        "data": data,
        "expires_at": time.time() + CACHE_TTL_SECONDS,
    }


def clear_peer_group_moat_cache(symbol: Optional[str] = None) -> None:
    if symbol:
        _CACHE.pop(symbol.strip().upper(), None)
        clear_ticker_info_cache(symbol)
    else:
        _CACHE.clear()
        clear_ticker_info_cache()


def _finite_number(value: Any) -> Optional[float]:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if math.isfinite(number) else None


def _format_percentage(value: Optional[float]) -> str:
    return f"{value * 100:.1f}%" if value is not None else "nicht verfügbar"


def _fetch_company_profile(symbol: str) -> Dict[str, Any]:
    info = get_or_fetch_ticker_info(symbol, lambda: yf.Ticker(symbol).info or {})
    summary = info.get("longBusinessSummary") or ""
    if isinstance(summary, str):
        summary = summary.strip()[:900]
    else:
        summary = ""

    return {
        "name": info.get("longName") or info.get("shortName") or symbol,
        "sector": info.get("sector"),
        "industry": info.get("industry"),
        "country": info.get("country"),
        "market_cap": _finite_number(info.get("marketCap")),
        "gross_margins": _finite_number(info.get("grossMargins")),
        "operating_margins": _finite_number(info.get("operatingMargins")),
        "return_on_equity": _finite_number(info.get("returnOnEquity")),
        "business_summary": summary,
    }


def _sanitize_peers(peers: List[str], own_symbol: str) -> List[str]:
    clean_own = own_symbol.strip().upper()
    seen: set[str] = set()
    cleaned: List[str] = []

    for raw in peers:
        if not isinstance(raw, str):
            continue
        item = raw.strip()
        lowered = item.lower()
        if lowered in _INVALID_PEER_TOKENS:
            continue

        # Eigene Aktie nicht als Peer aufführen
        ticker_match = re.search(r"\(([A-Z0-9.\-]{1,12})\)\s*$", item.upper())
        extracted_ticker = ticker_match.group(1) if ticker_match else item.upper()
        if extracted_ticker == clean_own:
            continue

        dedupe_key = extracted_ticker if ticker_match else lowered
        if dedupe_key in seen:
            continue
        seen.add(dedupe_key)
        cleaned.append(item)

    return cleaned[:5]


def _sanitize_moat_sources(sources: List[str]) -> List[str]:
    seen: set[str] = set()
    cleaned: List[str] = []
    for raw in sources:
        if not isinstance(raw, str):
            continue
        item = raw.strip()
        if not item or item.lower() in _INVALID_PEER_TOKENS:
            continue
        key = item.lower()
        if key in seen:
            continue
        seen.add(key)
        cleaned.append(item)
    return cleaned


def _insufficient_profile_fallback() -> PeerGroupMoatResponse:
    return PeerGroupMoatResponse(
        moat_rating="None",
        moat_sources=[],
        competitive_advantage_summary=(
            "Für eine belastbare Bewertung von wirtschaftlichem Burggraben und Peer Group "
            "liegen aktuell nicht genügend Unternehmensdaten vor."
        ),
        top_peers=[],
        generated_at=datetime.now(timezone.utc).isoformat(),
    )


async def get_peer_group_moat(
    symbol: str,
    force_refresh: bool = False,
    user: Optional[User] = None,
    db: Optional[Session] = None,
) -> PeerGroupMoatResponse:
    clean_symbol = symbol.strip().upper()
    if not force_refresh:
        cached = _get_from_cache(clean_symbol)
        if cached:
            return cached

    try:
        profile = await asyncio.to_thread(_fetch_company_profile, clean_symbol)
    except Exception as exc:
        logger.warning(
            "Unternehmensprofil für Peer-Group- & Moat-Analyse (%s) konnte nicht geladen werden: %s",
            clean_symbol,
            type(exc).__name__,
        )
        raise HTTPException(
            status_code=502,
            detail="Unternehmensdaten für die Peer-Group- & Moat-Analyse konnten vorübergehend nicht geladen werden.",
        ) from exc

    has_profile_context = any(
        bool(profile.get(key))
        for key in ("sector", "industry", "business_summary", "market_cap")
    )
    if not has_profile_context:
        fallback = _insufficient_profile_fallback()
        _save_to_cache(clean_symbol, fallback)
        return fallback

    prompt = (
        "Erstelle eine sachliche, strukturierte Peer-Group- und Economic-Moat-Analyse "
        "auf Deutsch auf Basis des folgenden Unternehmensprofils.\n"
        "Regeln:\n"
        "- Bewerte den Burggraben (moat_rating) strikt als 'None', 'Narrow' oder 'Wide' "
        "anhand etablierter Kriterien (Netzwerkeffekte, Markenwert, Wechselkosten, "
        "Kostenvorteile, immaterielle Vermögenswerte/Patente, effiziente Skalierung).\n"
        "- Liste in moat_sources konkrete, nachvollziehbare Burggraben-Quellen auf "
        "(bei 'None' darf die Liste leer sein oder kurze sachliche Begründungen enthalten).\n"
        "- Nenne in top_peers maximal 5 direkte, börsennotierte Wettbewerber aus derselben "
        "Branche, vorzugsweise mit Börsenticker in Klammern (z. B. 'Microsoft (MSFT)' oder 'AMAT').\n"
        "- WICHTIG für Nischenunternehmen und Micro-Caps: Falls keine eindeutigen direkten "
        "börsennotierten Wettbewerber existieren, gib in top_peers zwingend eine leere Liste [] "
        "zurück – halluziniere niemals generische Großkonzerne oder Platzhalter.\n"
        "- Gib keine Anlageberatung und keine Kauf- oder Verkaufsempfehlung.\n"
        "- Gib ausschließlich die Felder des vorgegebenen JSON-Schemas zurück.\n\n"
        f"Ticker: {clean_symbol}\n"
        f"Unternehmen: {profile.get('name', clean_symbol)}\n"
        f"Sektor: {profile.get('sector') or 'nicht verfügbar'}\n"
        f"Branche: {profile.get('industry') or 'nicht verfügbar'}\n"
        f"Land: {profile.get('country') or 'nicht verfügbar'}\n"
        f"Marktkapitalisierung: {profile.get('market_cap') if profile.get('market_cap') is not None else 'nicht verfügbar'}\n"
        f"Bruttomarge: {_format_percentage(profile.get('gross_margins'))}\n"
        f"Operative Marge: {_format_percentage(profile.get('operating_margins'))}\n"
        f"Eigenkapitalrendite (ROE): {_format_percentage(profile.get('return_on_equity'))}\n"
        f"Geschäftsbeschreibung: {profile.get('business_summary') or 'nicht verfügbar'}"
    )

    is_custom_key = bool(user and user.encrypted_gemini_key)
    client = (
        get_genai_client(user=user, db=db)
        if user
        else genai.Client(api_key=settings.GEMINI_API_KEY)
    )

    try:
        result = await generate_structured_content(
            client=client,
            model=settings.GEMINI_MODEL,
            contents=prompt,
            response_schema=PeerGroupMoatResponse,
            system_instruction=(
                "Du bist ein unabhängiger Aktienanalyst für Marktstruktur und "
                "Wettbewerbsvorteile (Economic Moat). Formuliere objektiv ohne Anlageberatung."
            ),
            temperature=0.2,
            timeout_seconds=LLM_TIMEOUT_SECONDS,
            service_name="peer_group_moat_service",
            is_custom_key=is_custom_key,
            error_detail="Die Peer-Group- & Moat-Analyse ist vorübergehend nicht verfügbar.",
        )
        result.top_peers = _sanitize_peers(result.top_peers, own_symbol=clean_symbol)
        result.moat_sources = _sanitize_moat_sources(result.moat_sources)
        result.generated_at = datetime.now(timezone.utc).isoformat()
    except (asyncio.TimeoutError, TimeoutError) as exc:
        raise HTTPException(
            status_code=504,
            detail="Die Peer-Group- & Moat-Analyse hat das Zeitlimit überschritten. Bitte versuche es erneut.",
        ) from exc

    _save_to_cache(clean_symbol, result)
    return result
