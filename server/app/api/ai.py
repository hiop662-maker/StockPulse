import asyncio
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api.auth import get_current_user, get_optional_current_user
from app.db.models import User
from app.db.session import get_db
from app.schemas.ai import (
    BullBearRequest,
    BullBearAnalysis,
    FundamentalOverviewResponse,
    PeerGroupMoatResponse,
    TechnicalCheckResponse,
)
from app.services.ai_advisor import ai_service
from app.services.bull_bear_service import generate_bull_bear_analysis
from app.services.fundamental_overview_service import generate_fundamental_overview
from app.services.peer_group_moat_service import get_peer_group_moat
from app.services.technical_check_service import get_technical_check

router = APIRouter(prefix="/ai", tags=["AI Advisor"])
versioned_ai_router = APIRouter(prefix="/api/v1/ai", tags=["AI Advisor"])


def require_ai_enabled_user(
    current_user: User = Depends(get_current_user),
) -> User:
    if not current_user.ai_features_enabled:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="KI-Funktionen sind in deinen Kontoeinstellungen deaktiviert.",
        )
    return current_user


@router.get(
    "/fundamental-overview/{symbol}",
    response_model=FundamentalOverviewResponse,
)
@versioned_ai_router.get(
    "/fundamental-overview/{symbol}",
    response_model=FundamentalOverviewResponse,
)
async def get_fundamental_overview(
    symbol: str,
    force_refresh: bool = Query(default=False),
    current_user: User = Depends(require_ai_enabled_user),
    db: Session = Depends(get_db),
):
    return await generate_fundamental_overview(
        symbol,
        force_refresh=force_refresh,
        user=current_user,
        db=db,
    )


@router.get(
    "/technical-check/{symbol}",
    response_model=TechnicalCheckResponse,
)
@versioned_ai_router.get(
    "/technical-check/{symbol}",
    response_model=TechnicalCheckResponse,
)
async def get_technical_chart_check(
    symbol: str,
    force_refresh: bool = Query(default=False),
    current_user: User = Depends(require_ai_enabled_user),
    db: Session = Depends(get_db),
):
    return await get_technical_check(
        symbol,
        force_refresh=force_refresh,
        user=current_user,
        db=db,
    )


@router.get(
    "/peer-group-moat/{symbol}",
    response_model=PeerGroupMoatResponse,
)
@versioned_ai_router.get(
    "/peer-group-moat/{symbol}",
    response_model=PeerGroupMoatResponse,
)
async def get_peer_group_moat_analysis(
    symbol: str,
    force_refresh: bool = Query(default=False),
    current_user: User = Depends(require_ai_enabled_user),
    db: Session = Depends(get_db),
):
    return await get_peer_group_moat(
        symbol,
        force_refresh=force_refresh,
        user=current_user,
        db=db,
    )


class ChatMessageModel(BaseModel):
    role: str
    content: str


class AdvisorRequest(BaseModel):
    symbol: str
    question: str
    history: Optional[List[ChatMessageModel]] = []


class ChatCoPilotRequest(BaseModel):
    symbol: str = Field(..., min_length=1, description="Aktiver Aktien-Ticker")
    message: str = Field(..., min_length=1, description="Freitext-Frage an Ask Pulse")
    company_name: Optional[str] = Field(
        default=None, description="Optionaler Firmenname für den Kontext-Header"
    )
    history: Optional[List[ChatMessageModel]] = []
    stream: bool = Field(
        default=True,
        description="Bei true wird die Antwort als SSE-Stream ausgeliefert, sonst als JSON",
    )


@router.post("/chat")
@versioned_ai_router.post("/chat")
async def copilot_chat(
    req: ChatCoPilotRequest,
    current_user: Optional[User] = Depends(get_optional_current_user),
    db: Session = Depends(get_db),
):
    if current_user is not None and not current_user.ai_features_enabled:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="KI-Funktionen sind in deinen Kontoeinstellungen deaktiviert.",
        )

    clean_symbol = req.symbol.strip().upper()
    clean_message = req.message.strip()
    if not clean_message:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Die Nachricht darf nicht leer sein.",
        )

    history_dicts = [m.model_dump() for m in req.history] if req.history else []
    if not req.stream:
        reply = await asyncio.to_thread(
            ai_service.analyze_stock,
            clean_symbol,
            clean_message,
            history_dicts,
            current_user,
            db,
            req.company_name,
        )
        return {"reply": reply, "symbol": clean_symbol}

    return StreamingResponse(
        ai_service.stream_copilot_chat(
            clean_symbol,
            clean_message,
            history_dicts,
            user=current_user,
            db=db,
            company_name=req.company_name,
        ),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.post("/advisor")
async def chat_advisor(
    req: AdvisorRequest,
    current_user: Optional[User] = Depends(get_optional_current_user),
    db: Session = Depends(get_db),
):
    history_dicts = [m.model_dump() for m in req.history] if req.history else []
    reply = ai_service.analyze_stock(
        req.symbol, req.question, history_dicts, user=current_user, db=db
    )
    return {"reply": reply, "symbol": req.symbol}


@router.post("/advisor/stream")
async def chat_advisor_stream(
    req: AdvisorRequest,
    current_user: Optional[User] = Depends(get_optional_current_user),
    db: Session = Depends(get_db),
):
    history_dicts = [m.model_dump() for m in req.history] if req.history else []
    return StreamingResponse(
        ai_service.stream_stock_analysis(
            req.symbol, req.question, history_dicts, user=current_user, db=db
        ),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.post("/bull-bear", response_model=BullBearAnalysis)
@versioned_ai_router.post("/bull-bear", response_model=BullBearAnalysis)
async def get_bull_bear_case(
    payload: BullBearRequest,
    current_user: User = Depends(require_ai_enabled_user),
    db: Session = Depends(get_db),
):
    try:
        return await generate_bull_bear_analysis(
            payload.symbol,
            force_refresh=payload.force_refresh,
            user=current_user,
            db=db,
        )
    except HTTPException:
        raise
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(e))
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Fehler bei der KI-Analyse: {str(e)}",
        )