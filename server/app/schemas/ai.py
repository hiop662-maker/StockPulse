from datetime import datetime, timezone
from typing import List, Literal, Optional
from pydantic import BaseModel, Field


class BullBearRequest(BaseModel):
    symbol: str = Field(..., description="Aktien-Ticker, z. B. NVDA oder AAPL")
    force_refresh: bool = Field(
        default=False,
        description="Erzwingt eine Neu-Generierung unter Umgehung des Caches",
    )


class BullBearAnalysis(BaseModel):
    symbol: str = Field(..., description="Ticker-Symbol")
    company_name: str = Field(..., description="Offizieller Unternehmensname")
    summary: str = Field(
        ...,
        description="Neutrale, 2-3 Sätze lange Markteinschätzung auf Basis der Kennzahlen.",
    )
    risk_level: Literal["Niedrig", "Moderat", "Erhöht", "Hoch"] = Field(
        ..., description="Eingeschätztes Risikoprofil"
    )
    bull_points: List[str] = Field(
        ...,
        min_length=3,
        max_length=4,
        description="3-4 prägnante, datengestützte Chancen und Wachstumstreiber.",
    )
    bear_points: List[str] = Field(
        ...,
        min_length=3,
        max_length=4,
        description="3-4 fundamentale Risiken, Gegenwinde oder Bewertungsbedenken.",
    )
    disclaimer: str = Field(
        default="Keine Anlageberatung. Dient ausschließlich Informations- und Analysezwecken.",
        description="Pflicht-Disclaimer",
    )
    generated_at: Optional[str] = Field(
        default_factory=lambda: datetime.now(timezone.utc).isoformat(),
        description="ISO-Zeitstempel der Analyse-Erstellung",
    )


class FundamentalOverviewResponse(BaseModel):
    valuation_rating: Literal["Undervalued", "Fair", "Overvalued"]
    profitability_summary: str
    balance_sheet_health: str
    key_strengths: List[str]
    key_risks: List[str]
    generated_at: Optional[str] = Field(
        default_factory=lambda: datetime.now(timezone.utc).isoformat(),
        description="ISO-Zeitstempel der Analyse-Erstellung",
    )


class TechnicalCheckResponse(BaseModel):
    trend: Literal["Bullish", "Bearish", "Neutral"]
    support_level: Optional[float] = None
    resistance_level: Optional[float] = None
    summary: str
    indicator_signals: List[str]
    generated_at: Optional[str] = Field(
        default_factory=lambda: datetime.now(timezone.utc).isoformat(),
        description="ISO-Zeitstempel der Analyse-Erstellung",
    )


class PeerGroupMoatResponse(BaseModel):
    moat_rating: Literal["None", "Narrow", "Wide"]
    moat_sources: List[str]
    competitive_advantage_summary: str
    top_peers: List[str]
    generated_at: Optional[str] = Field(
        default_factory=lambda: datetime.now(timezone.utc).isoformat(),
        description="ISO-Zeitstempel der Analyse-Erstellung",
    )