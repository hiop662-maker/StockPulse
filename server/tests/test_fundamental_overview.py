from unittest.mock import MagicMock, patch

import pandas as pd
import pytest

from app.schemas.ai import FundamentalOverviewResponse
from app.services.fundamental_overview_service import (
    _CACHE,
    clear_fundamental_overview_cache,
    generate_fundamental_overview,
)


def _ticker(info, cashflow=None):
    ticker = MagicMock()
    ticker.info = info
    ticker.cashflow = cashflow
    return ticker


def setup_function():
    clear_fundamental_overview_cache()


def teardown_function():
    clear_fundamental_overview_cache()


@patch("app.services.fundamental_overview_service.yf.Ticker")
@patch("app.services.fundamental_overview_service.genai.Client")
@pytest.mark.asyncio
async def test_fundamental_overview_generates_and_caches(mock_client, mock_ticker):
    import time

    started_at = time.time()
    mock_ticker.return_value = _ticker({"trailingPE": -2.5, "profitMargins": 0.12})
    response = MagicMock()
    response.text = FundamentalOverviewResponse(
        valuation_rating="Fair",
        profitability_summary="Die Profitabilität bleibt solide.",
        balance_sheet_health="Die Bilanz ist ausreichend aufgestellt.",
        key_strengths=["Solide Marge"],
        key_risks=["Negatives KGV"],
    ).model_dump_json()
    mock_client.return_value.models.generate_content.return_value = response

    first = await generate_fundamental_overview("aapl")
    second = await generate_fundamental_overview("AAPL")

    assert first == second
    assert first.valuation_rating == "Fair"
    assert mock_client.return_value.models.generate_content.call_count == 1
    prompt = mock_client.return_value.models.generate_content.call_args.kwargs["contents"]
    assert "KGV (Trailing): -2.5" in prompt
    assert _CACHE["AAPL"]["expires_at"] >= started_at + 24 * 60 * 60

    await generate_fundamental_overview("AAPL", force_refresh=True)
    assert mock_client.return_value.models.generate_content.call_count == 2


@patch("app.services.fundamental_overview_service.yf.Ticker")
@pytest.mark.asyncio
async def test_fundamental_overview_uses_neutral_result_when_metrics_are_missing(
    mock_ticker,
):
    mock_ticker.return_value = _ticker({})

    result = await generate_fundamental_overview("NOHISTORY")

    assert result.valuation_rating == "Fair"
    assert "nicht genügend" in result.profitability_summary


@patch("app.services.fundamental_overview_service.yf.Ticker")
@patch("app.services.fundamental_overview_service.genai.Client")
@pytest.mark.asyncio
async def test_fundamental_overview_includes_cashflow_history(mock_client, mock_ticker):
    cashflow = pd.DataFrame(
        [[100, 80], [-20, -10]],
        index=["Operating Cash Flow", "Capital Expenditure"],
        columns=pd.to_datetime(["2024-12-31", "2023-12-31"]),
    )
    mock_ticker.return_value = _ticker({}, cashflow)
    response = MagicMock()
    response.text = FundamentalOverviewResponse(
        valuation_rating="Fair",
        profitability_summary="Der freie Cashflow ist positiv.",
        balance_sheet_health="Keine weiteren Bilanzdaten verfügbar.",
        key_strengths=["Positiver freier Cashflow"],
        key_risks=["Begrenzte Bilanzdaten"],
    ).model_dump_json()
    mock_client.return_value.models.generate_content.return_value = response

    await generate_fundamental_overview("CASH")

    prompt = mock_client.return_value.models.generate_content.call_args.kwargs["contents"]
    assert "2024-12-31" in prompt
    assert "'value': 80.0" in prompt
