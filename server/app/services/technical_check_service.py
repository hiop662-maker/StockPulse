import asyncio
import logging
import math
import time
from datetime import datetime, timezone
from typing import Any, Dict, List, Literal, Optional, Tuple

import pandas as pd
import yfinance as yf
from fastapi import HTTPException
from google import genai
from google.genai import types
from sqlalchemy.orm import Session

from app.core.config import settings
from app.db.models import User
from app.schemas.ai import TechnicalCheckResponse
from app.services.genai_client import get_genai_client, handle_genai_exception

logger = logging.getLogger(__name__)

CACHE_TTL_SECONDS = 4 * 60 * 60
LLM_TIMEOUT_SECONDS = 12.0
MIN_HISTORY_DAYS = 50
_CACHE: Dict[str, Dict[str, Any]] = {}


def _get_from_cache(symbol: str) -> Optional[TechnicalCheckResponse]:
    entry = _CACHE.get(symbol)
    if entry and entry["expires_at"] > time.time():
        return entry["data"]
    if entry:
        del _CACHE[symbol]
    return None


def _save_to_cache(symbol: str, data: TechnicalCheckResponse) -> None:
    _CACHE[symbol] = {
        "data": data,
        "expires_at": time.time() + CACHE_TTL_SECONDS,
    }


def clear_technical_check_cache(symbol: Optional[str] = None) -> None:
    if symbol:
        _CACHE.pop(symbol.strip().upper(), None)
    else:
        _CACHE.clear()


def _finite_number(value: Any) -> Optional[float]:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if math.isfinite(number) else None


def _fetch_price_history(symbol: str) -> pd.DataFrame:
    stock = yf.Ticker(symbol)
    df = stock.history(period="1y", interval="1d")
    if df is None:
        return pd.DataFrame()
    return df


def _calculate_sma(prices: List[float], window: int) -> Optional[float]:
    if len(prices) < window:
        return None
    return round(sum(prices[-window:]) / window, 2)


def _calculate_rsi(prices: List[float], period: int = 14) -> Optional[float]:
    if len(prices) <= period:
        return None

    changes = [prices[i] - prices[i - 1] for i in range(1, len(prices))]
    gains = sum(change for change in changes[:period] if change > 0)
    losses = sum(abs(change) for change in changes[:period] if change < 0)

    avg_gain = gains / period
    avg_loss = losses / period

    for change in changes[period:]:
        gain = change if change > 0 else 0.0
        loss = abs(change) if change < 0 else 0.0
        avg_gain = (avg_gain * (period - 1) + gain) / period
        avg_loss = (avg_loss * (period - 1) + loss) / period

    if avg_loss == 0:
        return 100.0
    rs = avg_gain / avg_loss
    return round(100.0 - (100.0 / (1.0 + rs)), 2)


def _calculate_support_resistance(
    lows: List[float],
    highs: List[float],
    current_price: float,
    lookback: int = 60,
) -> Tuple[Optional[float], Optional[float]]:
    recent_lows = lows[-lookback:]
    recent_highs = highs[-lookback:]
    if not recent_lows or not recent_highs:
        return None, None

    swing_lows: List[float] = []
    swing_highs: List[float] = []
    n = len(recent_lows)

    for i in range(2, n - 2):
        low_window = recent_lows[i - 2 : i + 3]
        if recent_lows[i] == min(low_window) and recent_lows[i] <= current_price:
            swing_lows.append(recent_lows[i])

        high_window = recent_highs[i - 2 : i + 3]
        if recent_highs[i] == max(high_window) and recent_highs[i] >= current_price:
            swing_highs.append(recent_highs[i])

    support = max(swing_lows) if swing_lows else min(recent_lows)
    resistance = min(swing_highs) if swing_highs else max(recent_highs)
    return round(support, 2), round(resistance, 2)


def _classify_rsi_zone(rsi: Optional[float]) -> str:
    if rsi is None:
        return "nicht verfügbar"
    if rsi >= 70:
        return "überkauft"
    if rsi <= 30:
        return "überverkauft"
    return "neutral"


def _determine_trend(
    current_price: float,
    sma_50: Optional[float],
    sma_200: Optional[float],
    rsi_14: Optional[float],
) -> Literal["Bullish", "Bearish", "Neutral"]:
    score = 0
    if sma_50 is not None:
        if current_price > sma_50 * 1.005:
            score += 1
        elif current_price < sma_50 * 0.995:
            score -= 1

    if sma_200 is not None:
        if current_price > sma_200 * 1.005:
            score += 1
        elif current_price < sma_200 * 0.995:
            score -= 1

        if sma_50 is not None:
            if sma_50 > sma_200 * 1.005:
                score += 1
            elif sma_50 < sma_200 * 0.995:
                score -= 1

    if rsi_14 is not None:
        if 55 <= rsi_14 < 75:
            score += 1
        elif 25 < rsi_14 <= 45:
            score -= 1

    threshold = 2 if sma_200 is not None else 1
    if score >= threshold:
        return "Bullish"
    if score <= -threshold:
        return "Bearish"
    return "Neutral"


def _build_indicator_signals(metrics: Dict[str, Any]) -> List[str]:
    signals: List[str] = []
    current_price = metrics["current_price"]
    sma_50 = metrics["sma_50"]
    sma_200 = metrics["sma_200"]
    rsi_14 = metrics["rsi_14"]
    rsi_zone = metrics["rsi_zone"]
    change_20d_pct = metrics["change_20d_pct"]

    if sma_50 is not None:
        relation = "über" if current_price >= sma_50 else "unter"
        signals.append(f"Kurs ({current_price:.2f}) notiert {relation} SMA 50 ({sma_50:.2f})")

    if sma_200 is not None and sma_50 is not None:
        structure = (
            "Golden-Cross-Struktur (SMA 50 über SMA 200)"
            if sma_50 >= sma_200
            else "Death-Cross-Struktur (SMA 50 unter SMA 200)"
        )
        signals.append(f"{structure}: SMA 200 bei {sma_200:.2f}")
    elif sma_200 is None:
        signals.append("SMA 200 noch nicht verfügbar (weniger als 200 Handelstage)")

    if rsi_14 is not None:
        signals.append(f"RSI (14): {rsi_14:.1f} ({rsi_zone})")

    if change_20d_pct is not None:
        signals.append(f"20-Tage-Momentum: {change_20d_pct:+.1f}%")

    return signals


def _compute_technical_metrics(df: pd.DataFrame) -> Dict[str, Any]:
    if df.empty or "Close" not in df.columns:
        return {"trading_days": 0}

    closes: List[float] = []
    highs: List[float] = []
    lows: List[float] = []

    has_high = "High" in df.columns
    has_low = "Low" in df.columns

    for _, row in df.iterrows():
        close_val = _finite_number(row["Close"])
        if close_val is None or close_val <= 0:
            continue
        high_val = _finite_number(row["High"]) if has_high else close_val
        low_val = _finite_number(row["Low"]) if has_low else close_val
        closes.append(close_val)
        highs.append(high_val if high_val is not None else close_val)
        lows.append(low_val if low_val is not None else close_val)

    trading_days = len(closes)
    if trading_days < MIN_HISTORY_DAYS:
        return {"trading_days": trading_days}

    current_price = round(closes[-1], 2)
    sma_50 = _calculate_sma(closes, 50)
    sma_200 = _calculate_sma(closes, 200)
    rsi_14 = _calculate_rsi(closes, 14)
    rsi_zone = _classify_rsi_zone(rsi_14)
    support_level, resistance_level = _calculate_support_resistance(
        lows=lows,
        highs=highs,
        current_price=current_price,
    )
    ref_20d = closes[-21] if trading_days >= 21 else closes[0]
    change_20d_pct = round(((current_price - ref_20d) / ref_20d) * 100, 2) if ref_20d else None

    trend = _determine_trend(
        current_price=current_price,
        sma_50=sma_50,
        sma_200=sma_200,
        rsi_14=rsi_14,
    )

    metrics: Dict[str, Any] = {
        "trading_days": trading_days,
        "current_price": current_price,
        "sma_50": sma_50,
        "sma_200": sma_200,
        "rsi_14": rsi_14,
        "rsi_zone": rsi_zone,
        "support_level": support_level,
        "resistance_level": resistance_level,
        "change_20d_pct": change_20d_pct,
        "trend": trend,
    }
    metrics["indicator_signals"] = _build_indicator_signals(metrics)
    return metrics


def _insufficient_history_response(trading_days: int) -> TechnicalCheckResponse:
    return TechnicalCheckResponse(
        trend="Neutral",
        support_level=None,
        resistance_level=None,
        summary=(
            f"Für eine belastbare technische Chartanalyse liegt nur eine begrenzte "
            f"Datenhistorie vor ({trading_days} von mindestens {MIN_HISTORY_DAYS} Handelstagen). "
            "Der Trendstatus wird daher neutral eingestuft."
        ),
        indicator_signals=[
            f"Begrenzte Datenhistorie: nur {trading_days} Handelstage verfügbar (mindestens {MIN_HISTORY_DAYS} erforderlich)",
            "SMA 50 und SMA 200 können noch nicht verlässlich berechnet werden",
        ],
        generated_at=datetime.now(timezone.utc).isoformat(),
    )


def _timeout_fallback_response(metrics: Dict[str, Any]) -> TechnicalCheckResponse:
    trend_label = {
        "Bullish": "bullische",
        "Bearish": "bärische",
        "Neutral": "neutrale",
    }[metrics["trend"]]
    return TechnicalCheckResponse(
        trend=metrics["trend"],
        support_level=metrics["support_level"],
        resistance_level=metrics["resistance_level"],
        summary=(
            f"KI-Zusammenfassung nach Zeitüberschreitung im Fallback-Modus: "
            f"Die deterministische Auswertung der Kurshistorie zeigt aktuell eine {trend_label} "
            f"Trendstruktur beim Kurs von {metrics['current_price']:.2f}."
        ),
        indicator_signals=list(metrics["indicator_signals"]),
        generated_at=datetime.now(timezone.utc).isoformat(),
    )


async def get_technical_check(
    symbol: str,
    force_refresh: bool = False,
    user: Optional[User] = None,
    db: Optional[Session] = None,
) -> TechnicalCheckResponse:
    clean_symbol = symbol.strip().upper()
    if not force_refresh:
        cached = _get_from_cache(clean_symbol)
        if cached:
            return cached

    try:
        df = await asyncio.to_thread(_fetch_price_history, clean_symbol)
    except Exception as exc:
        logger.warning(
            "Kurshistorie für technischen Chartcheck (%s) konnte nicht geladen werden: %s",
            clean_symbol,
            type(exc).__name__,
        )
        raise HTTPException(
            status_code=502,
            detail="Kurshistorie für den technischen Chartcheck konnte vorübergehend nicht geladen werden.",
        ) from exc

    metrics = _compute_technical_metrics(df)
    if metrics["trading_days"] < MIN_HISTORY_DAYS:
        insufficient = _insufficient_history_response(metrics["trading_days"])
        _save_to_cache(clean_symbol, insufficient)
        return insufficient

    prompt = (
        "Erstelle einen prägnanten, sachlichen technischen Chartcheck auf Deutsch "
        "ausschließlich auf Basis der folgenden deterministisch berechneten OHLCV-Metriken. "
        "Erfinde keine Kennzahlen, übernimm die berechneten Support- und Resistance-Level "
        "unverändert und formuliere keine Kauf- oder Verkaufsempfehlung. "
        "Gib ausschließlich die Felder des vorgegebenen JSON-Schemas zurück.\n\n"
        f"Ticker: {clean_symbol}\n"
        f"Verfügbare Handelstage: {metrics['trading_days']}\n"
        f"Aktueller Schlusskurs: {metrics['current_price']}\n"
        f"SMA 50: {metrics['sma_50']}\n"
        f"SMA 200: {metrics['sma_200'] if metrics['sma_200'] is not None else 'nicht verfügbar (< 200 Handelstage)'}\n"
        f"RSI (14): {metrics['rsi_14']} ({metrics['rsi_zone']})\n"
        f"20-Tage-Veränderung: {metrics['change_20d_pct']}%\n"
        f"Ermitteltes Support-Level: {metrics['support_level']}\n"
        f"Ermitteltes Resistance-Level: {metrics['resistance_level']}\n"
        f"Deterministische Trend-Indikation: {metrics['trend']}\n"
        f"Berechnete Indikator-Signale: {metrics['indicator_signals']}"
    )

    is_custom_key = bool(user and user.encrypted_gemini_key)
    client = (
        get_genai_client(user=user, db=db)
        if user
        else genai.Client(api_key=settings.GEMINI_API_KEY)
    )

    try:
        response = await asyncio.wait_for(
            asyncio.to_thread(
                client.models.generate_content,
                model=getattr(settings, "GEMINI_MODEL", "gemini-3.6-flash"),
                contents=prompt,
                config=types.GenerateContentConfig(
                    system_instruction=(
                        "Du bist ein technischer Marktanalyst für StockPulse. "
                        "Analysiere Trendstrukturen, gleitende Durchschnitte (SMA 50/200), "
                        "RSI-Zonen sowie Support- und Resistance-Level objektiv ohne Anlageberatung."
                    ),
                    response_mime_type="application/json",
                    response_schema=TechnicalCheckResponse,
                    temperature=0.2,
                ),
            ),
            timeout=LLM_TIMEOUT_SECONDS,
        )
        if not response.text:
            raise ValueError("Gemini hat keinen technischen Chartcheck zurückgegeben.")

        result = TechnicalCheckResponse.model_validate_json(response.text)
        if result.support_level is None:
            result.support_level = metrics["support_level"]
        if result.resistance_level is None:
            result.resistance_level = metrics["resistance_level"]
        if not result.indicator_signals:
            result.indicator_signals = list(metrics["indicator_signals"])
        result.generated_at = datetime.now(timezone.utc).isoformat()
    except (asyncio.TimeoutError, TimeoutError):
        logger.warning(
            "LLM-Timeout nach %.1fs beim technischen Chartcheck für %s – nutze deterministischen Fallback.",
            LLM_TIMEOUT_SECONDS,
            clean_symbol,
        )
        return _timeout_fallback_response(metrics)
    except HTTPException:
        raise
    except Exception as exc:
        handle_genai_exception(exc, is_custom_key=is_custom_key)
        raise HTTPException(
            status_code=502,
            detail="Der technische KI-Chartcheck ist vorübergehend nicht verfügbar.",
        ) from exc

    _save_to_cache(clean_symbol, result)
    return result
