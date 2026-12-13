import time
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi import HTTPException

from app.core.config import settings
from app.services import (
    bull_bear_service,
    fundamental_overview_service,
    peer_group_moat_service,
)
from app.services.ticker_info_cache import (
    clear_ticker_info_cache,
    get_or_fetch_ticker_info,
)


def setup_function():
    clear_ticker_info_cache()
    fundamental_overview_service.clear_fundamental_overview_cache()
    peer_group_moat_service.clear_peer_group_moat_cache()
    bull_bear_service.clear_bull_bear_cache()


def teardown_function():
    clear_ticker_info_cache()
    fundamental_overview_service.clear_fundamental_overview_cache()
    peer_group_moat_service.clear_peer_group_moat_cache()
    bull_bear_service.clear_bull_bear_cache()


def test_settings_declares_gemini_model_and_timeout():
    assert "GEMINI_MODEL" in type(settings).model_fields
    assert type(settings).model_fields["GEMINI_MODEL"].default == "gemini-4-hydrogen"
    assert settings.GEMINI_MODEL
    assert settings.AI_REQUEST_TIMEOUT_SECONDS > 0


def test_ticker_info_cache_deduplicates_calls_within_ttl():
    fetcher = MagicMock(return_value={"longName": "Microsoft Corporation", "sector": "Technology"})

    first = get_or_fetch_ticker_info("msft", fetcher, ttl_seconds=60)
    second = get_or_fetch_ticker_info("MSFT", fetcher, ttl_seconds=60)

    assert first == second
    assert first["longName"] == "Microsoft Corporation"
    assert fetcher.call_count == 1


def test_disabled_ai_features_returns_403_on_all_ai_action_endpoints(
    client, db_session, test_user, auth_headers
):
    test_user.ai_features_enabled = False
    db_session.commit()

    endpoints = [
        ("GET", "/api/v1/ai/fundamental-overview/MSFT", None),
        ("GET", "/api/v1/ai/technical-check/MSFT", None),
        ("GET", "/api/v1/ai/peer-group-moat/MSFT", None),
        ("POST", "/api/v1/ai/bull-bear", {"symbol": "MSFT"}),
    ]

    for method, url, payload in endpoints:
        if method == "GET":
            res = client.get(url, headers=auth_headers)
        else:
            res = client.post(url, json=payload, headers=auth_headers)
        assert res.status_code == 403, f"Expected 403 for {method} {url}, got {res.status_code}"
        assert "deaktiviert" in res.json()["detail"].lower()


@patch("app.services.fundamental_overview_service.yf.Ticker")
@patch("app.services.fundamental_overview_service.genai.Client")
@pytest.mark.asyncio
async def test_fundamental_overview_timeout_returns_504(
    mock_client, mock_ticker, monkeypatch
):
    ticker = MagicMock()
    ticker.info = {"trailingPE": 25.0, "profitMargins": 0.2}
    ticker.cashflow = None
    mock_ticker.return_value = ticker
    mock_client.return_value.models.generate_content.side_effect = lambda *a, **kw: time.sleep(0.2)
    monkeypatch.setattr(fundamental_overview_service, "LLM_TIMEOUT_SECONDS", 0.05)

    with pytest.raises(HTTPException) as exc_info:
        await fundamental_overview_service.generate_fundamental_overview("MSFT")

    assert exc_info.value.status_code == 504


@patch("app.services.peer_group_moat_service.yf.Ticker")
@patch("app.services.peer_group_moat_service.genai.Client")
@pytest.mark.asyncio
async def test_peer_group_moat_timeout_returns_504(
    mock_client, mock_ticker, monkeypatch
):
    ticker = MagicMock()
    ticker.info = {"longName": "ASML", "sector": "Technology", "industry": "Semiconductors"}
    mock_ticker.return_value = ticker
    mock_client.return_value.models.generate_content.side_effect = lambda *a, **kw: time.sleep(0.2)
    monkeypatch.setattr(peer_group_moat_service, "LLM_TIMEOUT_SECONDS", 0.05)

    with pytest.raises(HTTPException) as exc_info:
        await peer_group_moat_service.get_peer_group_moat("ASML")

    assert exc_info.value.status_code == 504


@patch("app.services.bull_bear_service.get_stock_quote", new_callable=AsyncMock)
@patch("app.services.bull_bear_service.genai.Client")
@pytest.mark.asyncio
async def test_bull_bear_timeout_returns_504(
    mock_client, mock_quote, monkeypatch
):
    quote = MagicMock()
    quote.name = "NVIDIA"
    quote.shortName = "NVIDIA"
    quote.currentPrice = 130.0
    quote.currency = "USD"
    quote.trailingPE = 45.0
    quote.forwardPE = 35.0
    quote.fiftyTwoWeekLow = 80.0
    quote.fiftyTwoWeekHigh = 150.0
    quote.marketCap = 3_000_000_000_000
    quote.recommendationKey = "buy"
    mock_quote.return_value = quote

    mock_client.return_value.models.generate_content.side_effect = lambda *a, **kw: time.sleep(0.2)
    monkeypatch.setattr(bull_bear_service, "LLM_TIMEOUT_SECONDS", 0.05)

    with pytest.raises(HTTPException) as exc_info:
        await bull_bear_service.generate_bull_bear_analysis("NVDA")

    assert exc_info.value.status_code == 504
