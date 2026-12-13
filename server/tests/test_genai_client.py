import logging
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi import HTTPException
from google.genai import types
from pydantic import BaseModel

from app.services.genai_client import (
    generate_structured_content,
    sanitize_log_message,
)


class _DummyResponse(BaseModel):
    status: str
    score: int


class _FakeApiError(Exception):
    def __init__(self, code: int, message: str):
        super().__init__(f"{code} {message}")
        self.code = code


@pytest.mark.asyncio
async def test_generate_structured_content_happy_path_passes_low_thinking_config():
    mock_client = MagicMock()
    mock_response = MagicMock()
    mock_response.text = _DummyResponse(status="ok", score=42).model_dump_json()
    mock_client.models.generate_content.return_value = mock_response

    result = await generate_structured_content(
        client=mock_client,
        model="gemini-4-hydrogen",
        contents="Analysiere MSFT",
        response_schema=_DummyResponse,
        system_instruction="Sachlicher Analyst",
        temperature=0.2,
        service_name="test_service",
    )

    assert result == _DummyResponse(status="ok", score=42)
    assert mock_client.models.generate_content.call_count == 1
    call_kwargs = mock_client.models.generate_content.call_args.kwargs
    assert call_kwargs["model"] == "gemini-4-hydrogen"
    assert call_kwargs["contents"] == "Analysiere MSFT"
    config = call_kwargs["config"]
    assert isinstance(config, types.GenerateContentConfig)
    assert config.response_mime_type == "application/json"
    assert config.response_schema is _DummyResponse
    assert config.thinking_config == types.ThinkingConfig(thinking_level="LOW")
    assert config.temperature == 0.2


@patch("app.services.genai_client.asyncio.sleep", new_callable=AsyncMock)
@pytest.mark.asyncio
async def test_generate_structured_content_retries_transient_503_and_recovers(
    mock_sleep,
):
    mock_client = MagicMock()
    ok_response = MagicMock()
    ok_response.text = _DummyResponse(status="recovered", score=99).model_dump_json()
    mock_client.models.generate_content.side_effect = [
        _FakeApiError(503, "UNAVAILABLE: Model overloaded"),
        _FakeApiError(503, "UNAVAILABLE: Model overloaded"),
        ok_response,
    ]

    result = await generate_structured_content(
        client=mock_client,
        model="gemini-4-hydrogen",
        contents="Prompt",
        response_schema=_DummyResponse,
        max_retries=2,
        service_name="test_service",
    )

    assert result == _DummyResponse(status="recovered", score=99)
    assert mock_client.models.generate_content.call_count == 3
    assert mock_sleep.await_count == 2
    first_delay = mock_sleep.await_args_list[0].args[0]
    second_delay = mock_sleep.await_args_list[1].args[0]
    assert 0.5 <= first_delay <= 0.75
    assert 1.0 <= second_delay <= 1.25


@patch("app.services.genai_client.asyncio.sleep", new_callable=AsyncMock)
@pytest.mark.asyncio
async def test_generate_structured_content_exhausted_503_logs_once_and_raises_502(
    mock_sleep, caplog
):
    mock_client = MagicMock()
    mock_client.models.generate_content.side_effect = _FakeApiError(
        503, "UNAVAILABLE: Still overloaded"
    )

    with caplog.at_level(logging.ERROR, logger="app.services.genai_client"):
        with pytest.raises(HTTPException) as exc_info:
            await generate_structured_content(
                client=mock_client,
                model="gemini-4-hydrogen",
                contents="Prompt",
                response_schema=_DummyResponse,
                max_retries=2,
                service_name="technical_check_service",
                error_detail="Der technische KI-Chartcheck ist vorübergehend nicht verfügbar.",
            )

    assert exc_info.value.status_code == 502
    assert mock_client.models.generate_content.call_count == 3
    assert mock_sleep.await_count == 2
    error_records = [r for r in caplog.records if r.levelno == logging.ERROR]
    assert len(error_records) == 1
    assert "service=technical_check_service" in error_records[0].message
    assert "model=gemini-4-hydrogen" in error_records[0].message
    assert "status_code=503" in error_records[0].message


@patch("app.services.genai_client.asyncio.sleep", new_callable=AsyncMock)
@pytest.mark.asyncio
async def test_generate_structured_content_does_not_retry_on_429_or_400(mock_sleep):
    mock_client_429 = MagicMock()
    mock_client_429.models.generate_content.side_effect = _FakeApiError(
        429, "RESOURCE_EXHAUSTED: Quota exceeded"
    )

    with pytest.raises(HTTPException) as exc_429:
        await generate_structured_content(
            client=mock_client_429,
            model="gemini-4-hydrogen",
            contents="Prompt",
            response_schema=_DummyResponse,
            service_name="fundamental_overview_service",
        )

    assert exc_429.value.status_code == 429
    assert mock_client_429.models.generate_content.call_count == 1
    mock_sleep.assert_not_awaited()

    mock_client_400 = MagicMock()
    mock_client_400.models.generate_content.side_effect = _FakeApiError(
        400, "INVALID_ARGUMENT: Bad schema"
    )

    with pytest.raises(HTTPException) as exc_400:
        await generate_structured_content(
            client=mock_client_400,
            model="gemini-4-hydrogen",
            contents="Prompt",
            response_schema=_DummyResponse,
            service_name="peer_group_moat_service",
        )

    assert exc_400.value.status_code == 502
    assert mock_client_400.models.generate_content.call_count == 1
    mock_sleep.assert_not_awaited()


@pytest.mark.asyncio
async def test_generate_structured_content_masks_api_keys_and_bearer_tokens_in_logs(
    caplog,
):
    secret_key = "AIzaSyDummySecretKey123"
    secret_bearer = "eySuperSecretBearerToken999"
    mock_client = MagicMock()
    mock_client.models.generate_content.side_effect = _FakeApiError(
        500,
        f"Upstream failure for key={secret_key} Authorization: Bearer {secret_bearer}",
    )

    with caplog.at_level(logging.ERROR, logger="app.services.genai_client"):
        with pytest.raises(HTTPException) as exc_info:
            await generate_structured_content(
                client=mock_client,
                model="gemini-4-hydrogen",
                contents="Prompt",
                response_schema=_DummyResponse,
                service_name="bull_bear_service",
            )

    assert exc_info.value.status_code == 502
    assert secret_key not in caplog.text
    assert secret_bearer not in caplog.text
    assert "***REDACTED***" in caplog.text
    assert sanitize_log_message(f"api_key={secret_key}") == "api_key=***REDACTED***"
