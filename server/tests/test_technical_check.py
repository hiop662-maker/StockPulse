import time
from unittest.mock import MagicMock, patch

import pandas as pd
import pytest

from app.schemas.ai import TechnicalCheckResponse
from app.services import technical_check_service
from app.services.technical_check_service import (
    _CACHE,
    CACHE_TTL_SECONDS,
    LLM_TIMEOUT_SECONDS,
    _compute_technical_metrics,
    clear_technical_check_cache,
    get_technical_check,
)


def _make_history_df(days: int, start_price: float = 350.0, step: float = 0.4) -> pd.DataFrame:
    dates = pd.date_range("2025-01-01", periods=days, freq="B")
    rows = []
    for idx in range(days):
        # Leichte Wellenbewegung für realistische Swing-Tiefs/-Hochs
        wave = ((idx % 10) - 5) * 0.6
        close = max(5.0, start_price + idx * step + wave)
        rows.append(
            {
                "Open": close - 0.5,
                "High": close + 2.5,
                "Low": max(1.0, close - 2.5),
                "Close": close,
                "Volume": 1_000_000 + idx * 1_000,
            }
        )
    return pd.DataFrame(rows, index=dates)


def _ticker(history_df: pd.DataFrame):
    ticker = MagicMock()
    ticker.history.return_value = history_df
    return ticker


def setup_function():
    clear_technical_check_cache()


def teardown_function():
    clear_technical_check_cache()


def test_technical_check_constants_match_acceptance_criteria():
    assert CACHE_TTL_SECONDS >= 4 * 60 * 60
    assert LLM_TIMEOUT_SECONDS == 12.0


def test_compute_technical_metrics_detects_bearish_structure():
    df = _make_history_df(days=220, start_price=280.0, step=-0.5)
    metrics = _compute_technical_metrics(df)

    assert metrics["trading_days"] == 220
    assert metrics["trend"] == "Bearish"
    assert metrics["sma_50"] is not None
    assert metrics["sma_200"] is not None
    assert metrics["sma_50"] < metrics["sma_200"]
    assert metrics["support_level"] is not None
    assert metrics["resistance_level"] is not None
    assert metrics["support_level"] <= metrics["resistance_level"]


@patch("app.services.technical_check_service.yf.Ticker")
@patch("app.services.technical_check_service.genai.Client")
@pytest.mark.asyncio
async def test_technical_check_happy_path_and_4h_caching(mock_client, mock_ticker):
    started_at = time.time()
    mock_ticker.return_value = _ticker(_make_history_df(days=220, start_price=350.0, step=0.45))
    response = MagicMock()
    response.text = TechnicalCheckResponse(
        trend="Bullish",
        support_level=420.5,
        resistance_level=455.0,
        summary="MSFT befindet sich in einem intakten Aufwärtstrend oberhalb von SMA 50 und SMA 200.",
        indicator_signals=[
            "Kurs notiert über SMA 50",
            "Golden-Cross-Struktur aktiv",
            "RSI (14) im neutral-positiven Bereich",
        ],
    ).model_dump_json()
    mock_client.return_value.models.generate_content.return_value = response

    first = await get_technical_check("msft")
    second = await get_technical_check("MSFT")

    assert first == second
    assert first.trend == "Bullish"
    assert first.support_level == 420.5
    assert first.resistance_level == 455.0
    assert first.generated_at is not None
    assert mock_client.return_value.models.generate_content.call_count == 1
    prompt = mock_client.return_value.models.generate_content.call_args.kwargs["contents"]
    assert "Ticker: MSFT" in prompt
    assert "SMA 50:" in prompt
    assert "SMA 200:" in prompt
    assert "RSI (14):" in prompt
    assert _CACHE["MSFT"]["expires_at"] >= started_at + 4 * 60 * 60

    await get_technical_check("MSFT", force_refresh=True)
    assert mock_client.return_value.models.generate_content.call_count == 2


@patch("app.services.technical_check_service.yf.Ticker")
@patch("app.services.technical_check_service.genai.Client")
@pytest.mark.asyncio
async def test_technical_check_insufficient_history_returns_neutral_status(
    mock_client, mock_ticker
):
    mock_ticker.return_value = _ticker(_make_history_df(days=30, start_price=50.0, step=0.5))

    result = await get_technical_check("NEWIPO")

    assert result.trend == "Neutral"
    assert result.support_level is None
    assert result.resistance_level is None
    assert "begrenzte" in result.summary.lower()
    assert "datenhistorie" in result.summary.lower()
    assert any("30" in signal for signal in result.indicator_signals)
    mock_client.assert_not_called()


@patch("app.services.technical_check_service.yf.Ticker")
@patch("app.services.technical_check_service.genai.Client")
@pytest.mark.asyncio
async def test_technical_check_timeout_triggers_deterministic_fallback(
    mock_client, mock_ticker, monkeypatch
):
    mock_ticker.return_value = _ticker(_make_history_df(days=220, start_price=350.0, step=0.45))

    def slow_generate_content(*args, **kwargs):
        time.sleep(0.2)
        return MagicMock(text="{}")

    mock_client.return_value.models.generate_content.side_effect = slow_generate_content
    monkeypatch.setattr(technical_check_service, "LLM_TIMEOUT_SECONDS", 0.05)

    result = await get_technical_check("MSFT")

    assert result.trend == "Bullish"
    assert result.support_level is not None
    assert result.resistance_level is not None
    assert "fallback" in result.summary.lower() or "zeitüberschreitung" in result.summary.lower()
    assert len(result.indicator_signals) >= 3
    # Timeout-Fallback darf nicht langfristig im Cache landen
    assert "MSFT" not in _CACHE
