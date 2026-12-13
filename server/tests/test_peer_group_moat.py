import time
from unittest.mock import MagicMock, patch

import pytest

from app.schemas.ai import PeerGroupMoatResponse
from app.services.peer_group_moat_service import (
    _CACHE,
    CACHE_TTL_SECONDS,
    _sanitize_peers,
    clear_peer_group_moat_cache,
    get_peer_group_moat,
)


def _ticker(info):
    ticker = MagicMock()
    ticker.info = info
    return ticker


def setup_function():
    clear_peer_group_moat_cache()


def teardown_function():
    clear_peer_group_moat_cache()


def test_peer_group_moat_cache_ttl_is_7_days():
    assert CACHE_TTL_SECONDS == 7 * 24 * 60 * 60


def test_sanitize_peers_removes_placeholders_duplicates_and_own_symbol():
    raw_peers = [
        "ASML",
        "ASML Holding (ASML)",
        "Applied Materials (AMAT)",
        "applied materials (AMAT)",
        "N/A",
        "Keine",
        "Lam Research (LRCX)",
        "",
    ]
    cleaned = _sanitize_peers(raw_peers, own_symbol="ASML")
    assert cleaned == ["Applied Materials (AMAT)", "Lam Research (LRCX)"]


@patch("app.services.peer_group_moat_service.yf.Ticker")
@patch("app.services.peer_group_moat_service.genai.Client")
@pytest.mark.asyncio
async def test_peer_group_moat_happy_path_wide_moat_and_7d_caching(
    mock_client, mock_ticker
):
    started_at = time.time()
    mock_ticker.return_value = _ticker(
        {
            "longName": "ASML Holding N.V.",
            "sector": "Technology",
            "industry": "Semiconductor Equipment & Materials",
            "marketCap": 320_000_000_000,
            "grossMargins": 0.51,
            "operatingMargins": 0.32,
            "longBusinessSummary": "ASML entwickelt und fertigt EUV-Lithographiesysteme für die Halbleiterindustrie.",
        }
    )
    response = MagicMock()
    response.text = PeerGroupMoatResponse(
        moat_rating="Wide",
        moat_sources=[
            "De-facto-Monopol bei EUV-Lithographiesystemen (immaterielle Vermögenswerte)",
            "Hohe Wechselkosten durch tief integrierte Fertigungsprozesse bei Kunden",
        ],
        competitive_advantage_summary=(
            "ASML verfügt dank technologischer Alleinstellung bei EUV-Lithographie und "
            "jahrzehntelangem Patentvorsprung über einen außergewöhnlich breiten Burggraben."
        ),
        top_peers=[
            "Applied Materials (AMAT)",
            "Lam Research (LRCX)",
            "Tokyo Electron (8035.T)",
        ],
    ).model_dump_json()
    mock_client.return_value.models.generate_content.return_value = response

    first = await get_peer_group_moat("asml")
    second = await get_peer_group_moat("ASML")

    assert first == second
    assert first.moat_rating == "Wide"
    assert len(first.moat_sources) == 2
    assert first.top_peers == [
        "Applied Materials (AMAT)",
        "Lam Research (LRCX)",
        "Tokyo Electron (8035.T)",
    ]
    assert first.generated_at is not None
    assert mock_client.return_value.models.generate_content.call_count == 1
    prompt = mock_client.return_value.models.generate_content.call_args.kwargs["contents"]
    assert "Ticker: ASML" in prompt
    assert "Semiconductor Equipment & Materials" in prompt
    assert _CACHE["ASML"]["expires_at"] >= started_at + 7 * 24 * 60 * 60

    await get_peer_group_moat("ASML", force_refresh=True)
    assert mock_client.return_value.models.generate_content.call_count == 2


@patch("app.services.peer_group_moat_service.yf.Ticker")
@patch("app.services.peer_group_moat_service.genai.Client")
@pytest.mark.asyncio
async def test_peer_group_moat_micro_cap_niche_returns_empty_peers(
    mock_client, mock_ticker
):
    mock_ticker.return_value = _ticker(
        {
            "longName": "Tiny Niche Diagnostics AG",
            "sector": "Healthcare",
            "industry": "Specialized Diagnostics",
            "marketCap": 18_000_000,
            "longBusinessSummary": "Kleiner Nischenanbieter für hochspezialisierte Labor-Reagenzien.",
        }
    )
    response = MagicMock()
    response.text = PeerGroupMoatResponse(
        moat_rating="None",
        moat_sources=[],
        competitive_advantage_summary=(
            "Als kleiner Nischenanbieter verfügt das Unternehmen über keinen klar "
            "belastbaren wirtschaftlichen Burggraben; direkt vergleichbare börsennotierte Peers fehlen."
        ),
        top_peers=[],
    ).model_dump_json()
    mock_client.return_value.models.generate_content.return_value = response

    result = await get_peer_group_moat("TINY")

    assert result.moat_rating == "None"
    assert result.top_peers == []
    prompt = mock_client.return_value.models.generate_content.call_args.kwargs["contents"]
    assert "leere Liste []" in prompt


@patch("app.services.peer_group_moat_service.yf.Ticker")
@patch("app.services.peer_group_moat_service.genai.Client")
@pytest.mark.asyncio
async def test_peer_group_moat_missing_profile_uses_fallback_without_llm(
    mock_client, mock_ticker
):
    mock_ticker.return_value = _ticker({})

    result = await get_peer_group_moat("UNKNOWN")

    assert result.moat_rating == "None"
    assert result.top_peers == []
    assert result.moat_sources == []
    assert "nicht genügend Unternehmensdaten" in result.competitive_advantage_summary
    mock_client.assert_not_called()
