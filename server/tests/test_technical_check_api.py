from unittest.mock import AsyncMock, patch

from app.schemas.ai import TechnicalCheckResponse


@patch("app.api.ai.get_technical_check", new_callable=AsyncMock)
def test_technical_check_requires_authentication(mock_get_check, client):
    response = client.get("/api/ai/technical-check/MSFT")
    versioned_response = client.get("/api/v1/ai/technical-check/MSFT")

    assert response.status_code == 401
    assert versioned_response.status_code == 401
    mock_get_check.assert_not_called()


@patch("app.api.ai.get_technical_check", new_callable=AsyncMock)
def test_technical_check_returns_schema_for_authenticated_user(
    mock_get_check, client, auth_headers
):
    mock_get_check.return_value = TechnicalCheckResponse(
        trend="Bullish",
        support_level=412.5,
        resistance_level=448.0,
        summary="Stabiler Aufwärtstrend oberhalb der relevanten gleitenden Durchschnitte.",
        indicator_signals=[
            "Kurs über SMA 50",
            "RSI (14): 61.2 (neutral)",
        ],
    )

    response = client.get(
        "/api/ai/technical-check/MSFT",
        headers=auth_headers,
    )

    assert response.status_code == 200
    payload = response.json()
    assert payload["trend"] == "Bullish"
    assert payload["support_level"] == 412.5
    assert payload["resistance_level"] == 448.0
    assert isinstance(payload["indicator_signals"], list)
    assert payload["generated_at"] is not None
    mock_get_check.assert_awaited_once()


@patch("app.api.ai.get_technical_check", new_callable=AsyncMock)
def test_technical_check_supports_versioned_route(
    mock_get_check, client, auth_headers
):
    mock_get_check.return_value = TechnicalCheckResponse(
        trend="Neutral",
        support_level=None,
        resistance_level=None,
        summary="Begrenzte Datenhistorie für eine technische Einordnung.",
        indicator_signals=["Weniger als 50 Handelstage verfügbar"],
    )

    response = client.get(
        "/api/v1/ai/technical-check/NEWIPO",
        headers=auth_headers,
    )

    assert response.status_code == 200
    payload = response.json()
    assert payload["trend"] == "Neutral"
    assert payload["support_level"] is None
    assert payload["resistance_level"] is None
    mock_get_check.assert_awaited_once()


@patch("app.api.ai.get_technical_check", new_callable=AsyncMock)
def test_technical_check_passes_force_refresh_flag(
    mock_get_check, client, auth_headers
):
    mock_get_check.return_value = TechnicalCheckResponse(
        trend="Bearish",
        support_level=95.0,
        resistance_level=112.0,
        summary="Abwärtstrend mit negativem Momentum.",
        indicator_signals=["Kurs unter SMA 50"],
    )

    response = client.get(
        "/api/v1/ai/technical-check/MSFT?force_refresh=true",
        headers=auth_headers,
    )

    assert response.status_code == 200
    mock_get_check.assert_awaited_once()
    assert mock_get_check.await_args.kwargs["force_refresh"] is True
