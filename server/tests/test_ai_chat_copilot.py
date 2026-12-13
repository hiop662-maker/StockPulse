import json
from unittest.mock import MagicMock, patch

from app.services.ai_advisor import AiAdvisorService
from app.services.ticker_info_cache import clear_ticker_info_cache


def setup_function():
    clear_ticker_info_cache()


def teardown_function():
    clear_ticker_info_cache()


@patch("app.services.ai_advisor.yf.Ticker")
def test_copilot_system_prompt_injects_ticker_metadata_and_metrics(mock_ticker):
    ticker_mock = MagicMock()
    ticker_mock.info = {
        "longName": "NVIDIA Corporation",
        "sector": "Technology",
        "industry": "Semiconductors",
        "currency": "USD",
        "currentPrice": 135.4,
        "marketCap": 3_300_000_000_000,
        "trailingPE": 51.2,
        "forwardPE": 34.8,
        "priceToSalesTrailing12Months": 28.4,
        "fiftyTwoWeekLow": 86.5,
        "fiftyTwoWeekHigh": 149.7,
        "profitMargins": 0.55,
        "operatingMargins": 0.62,
        "revenueGrowth": 0.94,
        "recommendationKey": "strong_buy",
    }
    mock_ticker.return_value = ticker_mock

    service = AiAdvisorService()
    mock_client = MagicMock()
    mock_chat = MagicMock()
    mock_chat.send_message.return_value = MagicMock(text="Bewertung ist wachstumsgetrieben.")
    mock_client.chats.create.return_value = mock_chat
    service.client = mock_client

    reply = service.analyze_stock("nvda", "Wie beurteilst du das KGV?")

    assert reply == "Bewertung ist wachstumsgetrieben."
    config = mock_client.chats.create.call_args.kwargs["config"]
    system_instruction = config.system_instruction
    assert "NVIDIA Corporation (NVDA)" in system_instruction
    assert "135.4 USD" in system_instruction
    assert "51.20 / 34.80" in system_instruction
    assert "28.40" in system_instruction
    assert "Semiconductors" in system_instruction


@patch("app.api.ai.ai_service.stream_copilot_chat")
def test_copilot_chat_endpoint_streams_json_sse_chunks_on_v1_route(
    mock_stream, client, auth_headers
):
    async def fake_stream(*args, **kwargs):
        yield f"data: {json.dumps({'chunk': 'Erster Teil '})}\n\n"
        yield f"data: {json.dumps({'chunk': 'Zweiter Teil'})}\n\n"
        yield "data: [DONE]\n\n"

    mock_stream.side_effect = fake_stream

    response = client.post(
        "/api/v1/ai/chat",
        json={
            "symbol": "nvda",
            "company_name": "NVIDIA Corp.",
            "message": "Erkläre das KGV.",
            "history": [],
            "stream": True,
        },
        headers=auth_headers,
    )

    assert response.status_code == 200
    assert "text/event-stream" in response.headers["content-type"]
    assert '"chunk": "Erster Teil "' in response.text
    assert '"chunk": "Zweiter Teil"' in response.text
    assert "data: [DONE]" in response.text
    mock_stream.assert_called_once()
    assert mock_stream.call_args.args[0] == "NVDA"
    assert mock_stream.call_args.kwargs["company_name"] == "NVIDIA Corp."


@patch("app.api.ai.ai_service.analyze_stock")
def test_copilot_chat_endpoint_supports_non_streaming_json_mode(
    mock_analyze, client, auth_headers
):
    mock_analyze.return_value = "Kompakte Einschätzung zu MSFT."

    response = client.post(
        "/api/ai/chat",
        json={
            "symbol": "msft",
            "message": "Wie wirkt sich Zinsanstieg aus?",
            "stream": False,
        },
        headers=auth_headers,
    )

    assert response.status_code == 200
    assert response.json() == {
        "reply": "Kompakte Einschätzung zu MSFT.",
        "symbol": "MSFT",
    }


def test_copilot_chat_rejects_user_with_disabled_ai_features(
    client, db_session, test_user, auth_headers
):
    test_user.ai_features_enabled = False
    db_session.commit()

    response = client.post(
        "/api/v1/ai/chat",
        json={"symbol": "NVDA", "message": "Frage"},
        headers=auth_headers,
    )

    assert response.status_code == 403
    assert "deaktiviert" in response.json()["detail"].lower()
