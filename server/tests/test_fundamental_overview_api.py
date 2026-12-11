from unittest.mock import AsyncMock, patch

from app.schemas.ai import FundamentalOverviewResponse


@patch("app.api.ai.generate_fundamental_overview", new_callable=AsyncMock)
def test_fundamental_overview_requires_authentication(mock_generate, client):
    response = client.get("/api/ai/fundamental-overview/AAPL")

    assert response.status_code == 401
    mock_generate.assert_not_called()


@patch("app.api.ai.generate_fundamental_overview", new_callable=AsyncMock)
def test_fundamental_overview_returns_schema_for_authenticated_user(
    mock_generate, client, auth_headers
):
    mock_generate.return_value = FundamentalOverviewResponse(
        valuation_rating="Fair",
        profitability_summary="Solide Profitabilität.",
        balance_sheet_health="Ausgewogene Bilanz.",
        key_strengths=["Stetiger Cashflow"],
        key_risks=["Konjunkturelle Abhängigkeit"],
    )

    response = client.get(
        "/api/ai/fundamental-overview/AAPL",
        headers=auth_headers,
    )

    assert response.status_code == 200
    assert response.json()["valuation_rating"] == "Fair"
    assert isinstance(response.json()["key_risks"], list)
    mock_generate.assert_awaited_once()


@patch("app.api.ai.generate_fundamental_overview", new_callable=AsyncMock)
def test_fundamental_overview_supports_versioned_route(
    mock_generate, client, auth_headers
):
    mock_generate.return_value = FundamentalOverviewResponse(
        valuation_rating="Fair",
        profitability_summary="Profitabilität ist neutral einzuschätzen.",
        balance_sheet_health="Bilanzdaten liegen vor.",
        key_strengths=["Keine Auffälligkeiten"],
        key_risks=["Begrenzte Datenhistorie"],
    )

    response = client.get(
        "/api/v1/ai/fundamental-overview/AAPL",
        headers=auth_headers,
    )

    assert response.status_code == 200
    assert response.json()["valuation_rating"] == "Fair"
    mock_generate.assert_awaited_once()


@patch("app.api.ai.generate_fundamental_overview", new_callable=AsyncMock)
def test_fundamental_overview_passes_force_refresh_flag(
    mock_generate, client, auth_headers
):
    mock_generate.return_value = FundamentalOverviewResponse(
        valuation_rating="Fair",
        profitability_summary="Profitabilität aktualisiert.",
        balance_sheet_health="Bilanzdaten aktualisiert.",
        key_strengths=["Aktualisierte Kennzahl"],
        key_risks=["Aktualisiertes Risiko"],
    )

    response = client.get(
        "/api/ai/fundamental-overview/AAPL?force_refresh=true",
        headers=auth_headers,
    )

    assert response.status_code == 200
    mock_generate.assert_awaited_once()
    assert mock_generate.await_args.kwargs["force_refresh"] is True
