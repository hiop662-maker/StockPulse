import asyncio
import logging
import math
import time
from datetime import datetime, timezone
from typing import Any, Dict, Optional

import yfinance as yf
from fastapi import HTTPException
from google import genai
from sqlalchemy.orm import Session

from app.core.config import settings
from app.db.models import User
from app.schemas.ai import FundamentalOverviewResponse
from app.services.genai_client import generate_structured_content, get_genai_client
from app.services.ticker_info_cache import (
    clear_ticker_info_cache,
    get_or_fetch_ticker_info,
)

logger = logging.getLogger(__name__)

CACHE_TTL_SECONDS = 24 * 60 * 60
LLM_TIMEOUT_SECONDS = settings.AI_REQUEST_TIMEOUT_SECONDS
_CACHE: Dict[str, Dict[str, Any]] = {}


def _get_from_cache(symbol: str) -> Optional[FundamentalOverviewResponse]:
    entry = _CACHE.get(symbol)
    if entry and entry["expires_at"] > time.time():
        return entry["data"]
    if entry:
        del _CACHE[symbol]
    return None


def _save_to_cache(symbol: str, data: FundamentalOverviewResponse) -> None:
    _CACHE[symbol] = {
        "data": data,
        "expires_at": time.time() + CACHE_TTL_SECONDS,
    }


def clear_fundamental_overview_cache(symbol: Optional[str] = None) -> None:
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


def _fetch_fundamental_data(symbol: str) -> Dict[str, Any]:
    stock = yf.Ticker(symbol)
    info = get_or_fetch_ticker_info(symbol, lambda: stock.info or {})
    metrics = {
        "name": info.get("longName") or info.get("shortName") or symbol,
        "trailing_pe": _finite_number(info.get("trailingPE")),
        "forward_pe": _finite_number(info.get("forwardPE")),
        "price_to_sales": _finite_number(info.get("priceToSalesTrailing12Months")),
        "profit_margin": _finite_number(info.get("profitMargins")),
        "operating_margin": _finite_number(info.get("operatingMargins")),
        "free_cash_flow": _finite_number(info.get("freeCashflow")),
        "total_debt": _finite_number(info.get("totalDebt")),
        "total_cash": _finite_number(info.get("totalCash")),
        "current_ratio": _finite_number(info.get("currentRatio")),
        "debt_to_equity": _finite_number(info.get("debtToEquity")),
    }

    try:
        cashflow = stock.cashflow
        if cashflow is not None and not cashflow.empty:
            normalized_rows = {
                "".join(character.lower() for character in str(label) if character.isalnum()): label
                for label in cashflow.index
            }
            free_cash_flow_row = normalized_rows.get("freecashflow")
            operating_cash_flow_row = normalized_rows.get("operatingcashflow")
            capital_expenditure_row = normalized_rows.get("capitalexpenditure")

            if free_cash_flow_row:
                free_cash_flows = cashflow.loc[free_cash_flow_row]
            elif operating_cash_flow_row and capital_expenditure_row:
                free_cash_flows = (
                    cashflow.loc[operating_cash_flow_row]
                    + cashflow.loc[capital_expenditure_row]
                )
            else:
                free_cash_flows = None

            if free_cash_flows is not None:
                metrics["free_cash_flow_history"] = [
                    {
                        "period": (
                            period.strftime("%Y-%m-%d")
                            if hasattr(period, "strftime")
                            else str(period)
                        ),
                        "value": round(value, 2),
                    }
                    for period, raw_value in free_cash_flows.items()
                    if (value := _finite_number(raw_value)) is not None
                ]
    except Exception as exc:
        logger.warning(
            "Fundamentale Cashflow-Historie für %s nicht verfügbar: %s",
            symbol,
            type(exc).__name__,
        )
        metrics["free_cash_flow_history"] = []

    return metrics


def _neutral_fallback() -> FundamentalOverviewResponse:
    return FundamentalOverviewResponse(
        valuation_rating="Fair",
        profitability_summary="Für eine verlässliche Einschätzung liegen nicht genügend Fundamentaldaten vor.",
        balance_sheet_health="Die Bilanzqualität kann anhand der verfügbaren Daten nicht verlässlich beurteilt werden.",
        key_strengths=["Keine belastbaren fundamentalen Stärken ableitbar."],
        key_risks=["Unvollständige oder fehlende Finanzdaten begrenzen die Aussagekraft."],
    )


def _format_percentage(value: Optional[float]) -> str:
    return f"{value * 100:.1f}%" if value is not None else "nicht verfügbar"


async def generate_fundamental_overview(
    symbol: str,
    force_refresh: bool = False,
    user: Optional[User] = None,
    db: Optional[Session] = None,
) -> FundamentalOverviewResponse:
    clean_symbol = symbol.strip().upper()
    if not force_refresh:
        cached = _get_from_cache(clean_symbol)
        if cached:
            return cached

    try:
        metrics = await asyncio.to_thread(_fetch_fundamental_data, clean_symbol)
    except Exception as exc:
        logger.warning(
            "Fundamentaldaten für %s konnten nicht geladen werden: %s",
            clean_symbol,
            type(exc).__name__,
        )
        raise HTTPException(
            status_code=502,
            detail="Fundamentaldaten konnten vorübergehend nicht geladen werden.",
        ) from exc

    available_metrics = [
        metrics.get(key)
        for key in (
            "trailing_pe",
            "forward_pe",
            "price_to_sales",
            "profit_margin",
            "operating_margin",
            "free_cash_flow",
            "total_debt",
            "total_cash",
            "current_ratio",
            "debt_to_equity",
        )
    ]
    if not any(value is not None for value in available_metrics) and not metrics.get(
        "free_cash_flow_history"
    ):
        fallback = _neutral_fallback()
        _save_to_cache(clean_symbol, fallback)
        return fallback

    prompt = (
        "Erstelle eine sachliche, strukturierte Fundamentalanalyse auf Deutsch "
        "ausschließlich anhand der folgenden Daten. Erfinde keine Kennzahlen und "
        "behandle fehlende Werte ausdrücklich als nicht verfügbar. Ein negatives "
        "KGV weist auf Verluste hin und darf nicht als günstige Bewertung gedeutet "
        "werden. Bei unvollständiger Datenlage wähle eine neutrale Bewertung. "
        "Beurteile die Free-Cashflow-Entwicklung nur anhand der angegebenen Historie. "
        "Gib ausschließlich die Felder des vorgegebenen JSON-Schemas zurück.\n\n"
        f"Ticker: {clean_symbol}\n"
        f"Unternehmen: {metrics.get('name', clean_symbol)}\n"
        f"KGV (Trailing): {metrics.get('trailing_pe', 'nicht verfügbar')}\n"
        f"KGV (Forward): {metrics.get('forward_pe', 'nicht verfügbar')}\n"
        f"KUV (Trailing): {metrics.get('price_to_sales', 'nicht verfügbar')}\n"
        f"Nettomarge: {_format_percentage(metrics.get('profit_margin'))}\n"
        f"Operative Marge: {_format_percentage(metrics.get('operating_margin'))}\n"
        f"Free Cashflow (aktuell): {metrics.get('free_cash_flow', 'nicht verfügbar')}\n"
        f"Free-Cashflow-Historie: {metrics.get('free_cash_flow_history', [])}\n"
        f"Gesamtverschuldung: {metrics.get('total_debt', 'nicht verfügbar')}\n"
        f"Barmittel: {metrics.get('total_cash', 'nicht verfügbar')}\n"
        f"Current Ratio: {metrics.get('current_ratio', 'nicht verfügbar')}\n"
        f"Verschuldungsgrad: {metrics.get('debt_to_equity', 'nicht verfügbar')}"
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
            response_schema=FundamentalOverviewResponse,
            system_instruction=(
                "Du bist ein unabhängiger Finanzanalyst. Gib keine Anlageberatung "
                "und keine Kauf- oder Verkaufsempfehlung."
            ),
            temperature=0.2,
            timeout_seconds=LLM_TIMEOUT_SECONDS,
            service_name="fundamental_overview_service",
            is_custom_key=is_custom_key,
            error_detail="Die fundamentale KI-Analyse ist vorübergehend nicht verfügbar.",
        )
        result.generated_at = datetime.now(timezone.utc).isoformat()
    except (asyncio.TimeoutError, TimeoutError) as exc:
        raise HTTPException(
            status_code=504,
            detail="Die fundamentale KI-Analyse hat das Zeitlimit überschritten. Bitte versuche es erneut.",
        ) from exc

    _save_to_cache(clean_symbol, result)
    return result
