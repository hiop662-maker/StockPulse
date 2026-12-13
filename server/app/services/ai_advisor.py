import asyncio
import json
import logging
import math
import os
from pathlib import Path
from typing import Any, Dict, Optional
from dotenv import load_dotenv
from fastapi import HTTPException
from google import genai
from google.genai import types
from sqlalchemy.orm import Session
import yfinance as yf

from app.core.config import settings
from app.db.models import User
from app.services.genai_client import (
    get_genai_client,
    handle_genai_exception,
    sanitize_log_message,
)
from app.services.ticker_info_cache import get_or_fetch_ticker_info

logger = logging.getLogger(__name__)

env_path = Path(__file__).resolve().parents[2] / ".env"
load_dotenv(dotenv_path=env_path)


def _finite_number(value: Any) -> Optional[float]:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if math.isfinite(number) else None


def _format_pct(value: Optional[float]) -> str:
    return f"{value * 100:.1f}%" if value is not None else "nicht verfügbar"


def _format_large_number(value: Optional[float]) -> str:
    if value is None:
        return "nicht verfügbar"
    abs_val = abs(value)
    if abs_val >= 1e12:
        return f"{value / 1e12:.2f} Bio."
    if abs_val >= 1e9:
        return f"{value / 1e9:.2f} Mrd."
    if abs_val >= 1e6:
        return f"{value / 1e6:.2f} Mio."
    return f"{value:.2f}"


class AiAdvisorService:
    def __init__(self):
        self.api_key = os.getenv("GEMINI_API_KEY")
        self.client = genai.Client(api_key=self.api_key) if self.api_key else None

    def _fetch_ticker_context(self, symbol: str) -> Dict[str, Any]:
        clean_symbol = symbol.strip().upper()
        try:
            info = get_or_fetch_ticker_info(
                clean_symbol,
                lambda: yf.Ticker(clean_symbol).info or {},
            )
        except Exception as exc:
            logger.warning(
                "Ticker-Kontext für Ask Pulse (%s) konnte nicht geladen werden: %s",
                clean_symbol,
                type(exc).__name__,
            )
            info = {}

        current_price = (
            _finite_number(info.get("currentPrice"))
            or _finite_number(info.get("regularMarketPrice"))
            or _finite_number(info.get("previousClose"))
        )
        return {
            "symbol": clean_symbol,
            "name": info.get("longName") or info.get("shortName") or clean_symbol,
            "sector": info.get("sector"),
            "industry": info.get("industry"),
            "currency": info.get("currency") or "USD",
            "current_price": round(current_price, 2) if current_price is not None else None,
            "market_cap": _finite_number(info.get("marketCap")),
            "trailing_pe": _finite_number(info.get("trailingPE")),
            "forward_pe": _finite_number(info.get("forwardPE")),
            "price_to_sales": _finite_number(info.get("priceToSalesTrailing12Months")),
            "fifty_two_week_low": _finite_number(info.get("fiftyTwoWeekLow")),
            "fifty_two_week_high": _finite_number(info.get("fiftyTwoWeekHigh")),
            "profit_margin": _finite_number(info.get("profitMargins")),
            "operating_margin": _finite_number(info.get("operatingMargins")),
            "revenue_growth": _finite_number(info.get("revenueGrowth")),
            "recommendation_key": info.get("recommendationKey"),
        }

    def _build_system_instruction(
        self,
        symbol: str,
        ticker_context: Optional[Dict[str, Any]] = None,
        company_name: Optional[str] = None,
    ) -> str:
        clean_symbol = symbol.strip().upper()
        ctx = ticker_context or {}
        resolved_name = ctx.get("name") or company_name or clean_symbol
        currency = ctx.get("currency") or "USD"

        price_str = (
            f"{ctx['current_price']} {currency}"
            if ctx.get("current_price") is not None
            else "nicht verfügbar"
        )
        range_52w = (
            f"{ctx['fifty_two_week_low']:.2f} – {ctx['fifty_two_week_high']:.2f} {currency}"
            if ctx.get("fifty_two_week_low") is not None
            and ctx.get("fifty_two_week_high") is not None
            else "nicht verfügbar"
        )
        trailing_pe = (
            f"{ctx['trailing_pe']:.2f}"
            if ctx.get("trailing_pe") is not None
            else "nicht verfügbar"
        )
        forward_pe = (
            f"{ctx['forward_pe']:.2f}"
            if ctx.get("forward_pe") is not None
            else "nicht verfügbar"
        )
        price_to_sales = (
            f"{ctx['price_to_sales']:.2f}"
            if ctx.get("price_to_sales") is not None
            else "nicht verfügbar"
        )

        return (
            f"Du bist Ask Pulse – der sachliche, datengestützte Finanzanalyst von StockPulse "
            f"für das aktuell geöffnete Wertpapier {resolved_name} ({clean_symbol}).\n"
            "Antworte präzise, strukturiert und auf Deutsch. Nutze klare Markdown-Aufzählungen "
            "für gute Lesbarkeit. Beziehe dich bevorzugt auf die folgenden realen Kennzahlen, "
            "erfinde keine fehlenden Zahlenwerte und gib keine persönliche Anlageberatung "
            "(keine Kauf- oder Verkaufsempfehlung).\n\n"
            "Aktueller Ticker-Kontext:\n"
            f"- Symbol: {clean_symbol}\n"
            f"- Unternehmen: {resolved_name}\n"
            f"- Sektor / Branche: {ctx.get('sector') or 'nicht verfügbar'} / {ctx.get('industry') or 'nicht verfügbar'}\n"
            f"- Aktueller Kurs: {price_str}\n"
            f"- Marktkapitalisierung: {_format_large_number(ctx.get('market_cap'))} {currency}\n"
            f"- KGV (Trailing / Forward): {trailing_pe} / {forward_pe}\n"
            f"- KUV (Trailing): {price_to_sales}\n"
            f"- 52-Wochen-Spanne: {range_52w}\n"
            f"- Nettomarge / Operative Marge: {_format_pct(ctx.get('profit_margin'))} / {_format_pct(ctx.get('operating_margin'))}\n"
            f"- Umsatzwachstum (YoY): {_format_pct(ctx.get('revenue_growth'))}\n"
            f"- Analysten-Konsens: {ctx.get('recommendation_key') or 'nicht verfügbar'}"
        )

    def _get_chat_setup(
        self,
        symbol: str,
        history: Optional[list[dict]] = None,
        user: Optional[User] = None,
        db: Optional[Session] = None,
        ticker_context: Optional[Dict[str, Any]] = None,
        company_name: Optional[str] = None,
    ):
        client = None
        if user is not None:
            client = get_genai_client(user=user, db=db)
        else:
            if not self.client:
                self.api_key = os.getenv("GEMINI_API_KEY")
                if self.api_key:
                    self.client = genai.Client(api_key=self.api_key)
            client = self.client

        if not client:
            return None, None

        context = (
            ticker_context
            if ticker_context is not None
            else self._fetch_ticker_context(symbol)
        )
        system_instruction = self._build_system_instruction(
            symbol=symbol,
            ticker_context=context,
            company_name=company_name,
        )

        chat_history = []
        if history:
            for msg in history:
                role = "user" if msg.get("role") == "user" else "model"
                chat_history.append(
                    types.Content(
                        role=role,
                        parts=[types.Part.from_text(text=msg.get("content", ""))],
                    )
                )

        chat = client.chats.create(
            model=settings.GEMINI_MODEL,
            history=chat_history,
            config=types.GenerateContentConfig(
                system_instruction=system_instruction,
                temperature=0.4,
            ),
        )
        return chat, None

    def analyze_stock(
        self,
        symbol: str,
        question: str,
        history: Optional[list[dict]] = None,
        user: Optional[User] = None,
        db: Optional[Session] = None,
        company_name: Optional[str] = None,
    ) -> str:
        is_custom_key = bool(user and user.encrypted_gemini_key)
        chat, _ = self._get_chat_setup(
            symbol,
            history,
            user=user,
            db=db,
            company_name=company_name,
        )
        if not chat:
            return "Fehler: Kein GEMINI_API_KEY hinterlegt."

        try:
            response = chat.send_message(question)
            return response.text or "Keine Antwort erhalten."
        except HTTPException:
            raise
        except Exception as e:
            handle_genai_exception(e, is_custom_key=is_custom_key)
            safe_err = sanitize_log_message(str(e))
            logger.error("Ask Pulse Fehler (%s): %s", symbol, safe_err)
            return "Fehler bei der KI-Generierung. Bitte versuche es erneut."

    async def stream_stock_analysis(
        self,
        symbol: str,
        question: str,
        history: Optional[list[dict]] = None,
        user: Optional[User] = None,
        db: Optional[Session] = None,
        company_name: Optional[str] = None,
    ):
        is_custom_key = bool(user and user.encrypted_gemini_key)
        ticker_context = await asyncio.to_thread(self._fetch_ticker_context, symbol)
        try:
            chat, _ = self._get_chat_setup(
                symbol,
                history,
                user=user,
                db=db,
                ticker_context=ticker_context,
                company_name=company_name,
            )
        except HTTPException as exc:
            yield f"data: Fehler: {exc.detail}\n\n"
            yield "data: [DONE]\n\n"
            return

        if not chat:
            yield "data: Fehler: Kein GEMINI_API_KEY hinterlegt.\n\n"
            yield "data: [DONE]\n\n"
            return

        try:
            response_stream = chat.send_message_stream(question)
            for chunk in response_stream:
                if chunk.text:
                    safe_text = chunk.text.replace("\r", "")
                    yield f"data: {safe_text}\n\n"
        except Exception as e:
            try:
                handle_genai_exception(e, is_custom_key=is_custom_key)
            except HTTPException as http_exc:
                yield f"data: Fehler: {http_exc.detail}\n\n"
                return
            safe_err = sanitize_log_message(str(e))
            logger.error("Streaming-Fehler (%s): %s", symbol, safe_err)
            yield "data: Fehler beim Streaming der KI-Antwort.\n\n"
        finally:
            yield "data: [DONE]\n\n"

    async def stream_copilot_chat(
        self,
        symbol: str,
        message: str,
        history: Optional[list[dict]] = None,
        user: Optional[User] = None,
        db: Optional[Session] = None,
        company_name: Optional[str] = None,
    ):
        """Streamt Ask-Pulse-Antworten als JSON-SSE-Events (erhält Markdown-Zeilenumbrüche)."""
        is_custom_key = bool(user and user.encrypted_gemini_key)
        ticker_context = await asyncio.to_thread(self._fetch_ticker_context, symbol)

        try:
            chat, _ = self._get_chat_setup(
                symbol,
                history,
                user=user,
                db=db,
                ticker_context=ticker_context,
                company_name=company_name,
            )
        except HTTPException as exc:
            yield f"data: {json.dumps({'error': exc.detail})}\n\n"
            yield "data: [DONE]\n\n"
            return

        if not chat:
            yield f"data: {json.dumps({'error': 'Kein GEMINI_API_KEY hinterlegt.'})}\n\n"
            yield "data: [DONE]\n\n"
            return

        try:
            response_stream = await asyncio.to_thread(chat.send_message_stream, message)
            for chunk in response_stream:
                if chunk.text:
                    yield f"data: {json.dumps({'chunk': chunk.text})}\n\n"
                    await asyncio.sleep(0)
        except Exception as e:
            try:
                handle_genai_exception(e, is_custom_key=is_custom_key)
            except HTTPException as http_exc:
                yield f"data: {json.dumps({'error': http_exc.detail})}\n\n"
                return
            safe_err = sanitize_log_message(str(e))
            logger.error("Ask Pulse Streaming-Fehler (%s): %s", symbol, safe_err)
            yield f"data: {json.dumps({'error': 'Fehler beim Laden der Ask-Pulse-Antwort. Bitte versuche es erneut.'})}\n\n"
        finally:
            yield "data: [DONE]\n\n"


ai_service = AiAdvisorService()
