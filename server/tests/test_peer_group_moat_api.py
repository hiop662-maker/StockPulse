from unittest.mock import AsyncMock, patch

from app.schemas.ai import PeerGroupMoatResponse


@patch("app.api.ai.get_peer_group_moat", new_callable=AsyncMock)
def test_peer_group_moat_requires_authentication(mock_get_moat, client):
    response = client.get("/api/ai/peer-group-moat/GOOGL")
    versioned_response = client.get("/api/v1/ai/peer-group-moat/GOOGL")

    assert response.status_code == 401
    assert versioned_response.status_code == 401
    mock_get_moat.assert_not_called()


@patch("app.api.ai.get_peer_group_moat", new_callable=AsyncMock)
def test_peer_group_moat_returns_schema_for_authenticated_user(
    mock_get_moat, client, auth_headers
):
    mock_get_moat.return_value = PeerGroupMoatResponse(
        moat_rating="Wide",
        moat_sources=["Netzwerkeffekte", "Starker Markenwert"],
        competitive_advantage_summary="Alphabet dominiert globale Suche und digitales Ökosystem.",
        top_peers=["Microsoft (MSFT)", "Meta Platforms (META)", "Amazon (AMZN)"],
    )

    response = client.get(
        "/api/ai/peer-group-moat/GOOGL",
        headers=auth_headers,
    )

    assert response.status_code == 200
    payload = response.json()
    assert payload["moat_rating"] == "Wide"
    assert payload["moat_sources"] == ["Netzwerkeffekte", "Starker Markenwert"]
    assert payload["top_peers"] == ["Microsoft (MSFT)", "Meta Platforms (META)", "Amazon (AMZN)"]
    assert payload["generated_at"] is not None
    mock_get_moat.assert_awaited_once()


@patch("app.api.ai.get_peer_group_moat", new_callable=AsyncMock)
def test_peer_group_moat_supports_versioned_route(
    mock_get_moat, client, auth_headers
):
    mock_get_moat.return_value = PeerGroupMoatResponse(
        moat_rating="None",
        moat_sources=[],
        competitive_advantage_summary="Reines Nischenunternehmen ohne klare Peers.",
        top_peers=[],
    )

    response = client.get(
        "/api/v1/ai/peer-group-moat/MICRO",
        headers=auth_headers,
    )

    assert response.status_code == 200
    payload = response.json()
    assert payload["moat_rating"] == "None"
    assert payload["top_peers"] == []
    mock_get_moat.assert_awaited_once()


@patch("app.api.ai.get_peer_group_moat", new_callable=AsyncMock)
def test_peer_group_moat_passes_force_refresh_flag(
    mock_get_moat, client, auth_headers
):
    mock_get_moat.return_value = PeerGroupMoatResponse(
        moat_rating="Narrow",
        moat_sources=["Wechselkosten"],
        competitive_advantage_summary="Solide Marktposition mit moderaten Wechselkosten.",
        top_peers=["Peer A (PA)"],
    )

    response = client.get(
        "/api/v1/ai/peer-group-moat/ASML?force_refresh=true",
        headers=auth_headers,
    )

    assert response.status_code == 200
    mock_get_moat.assert_awaited_once()
    assert mock_get_moat.await_args.kwargs["force_refresh"] is True
