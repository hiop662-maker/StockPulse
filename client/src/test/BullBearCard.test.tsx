import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { BullBearCard } from "../components/BullBearCard";
import * as api from "../lib/api";

vi.mock("../lib/api", () => ({
  fetchBullBearAnalysis: vi.fn(),
}));

const mockData: api.BullBearAnalysis = {
  symbol: "MSFT",
  company_name: "Microsoft Corporation",
  summary: "Cloud-Wachstum bleibt der primäre Treiber.",
  risk_level: "Moderat",
  bull_points: [
    "Starkes Azure-Wachstum",
    "Führende Position bei generativer KI",
    "Diversifizierte Einnahmen",
  ],
  bear_points: [
    "Hohe Investitionsausgaben (CapEx)",
    "Intensiver Wettbewerb im Cloud-Bereich",
    "Makro-Gegenwinde",
  ],
  disclaimer: "Keine Anlageberatung. Dient ausschließlich Informations- und Analysezwecken.",
  generated_at: "2026-12-13T11:30:00+00:00",
};

describe("BullBearCard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rendert den Ladezustand (Skeleton) mit reservierter Höhe zu Beginn", () => {
    vi.mocked(api.fetchBullBearAnalysis).mockImplementation(() => new Promise(() => {}));
    const { container } = render(<BullBearCard symbol="MSFT" />);

    expect(container.querySelector(".animate-pulse")).toBeInTheDocument();
    expect(container.querySelector(".min-h-\\[220px\\]")).toBeInTheDocument();
  });

  it("rendert Daten nach erfolgreichem Laden korrekt", async () => {
    vi.mocked(api.fetchBullBearAnalysis).mockResolvedValueOnce(mockData);
    render(<BullBearCard symbol="MSFT" />);

    await waitFor(() => {
      expect(screen.getByText("KI Bull vs. Bear Case")).toBeInTheDocument();
      expect(screen.getByText("(MSFT)")).toBeInTheDocument();
      expect(screen.getByText("Moderat")).toBeInTheDocument();
      expect(screen.getByText("Cloud-Wachstum bleibt der primäre Treiber.")).toBeInTheDocument();
      expect(screen.getByText("Starkes Azure-Wachstum")).toBeInTheDocument();
      expect(screen.getByText("Hohe Investitionsausgaben (CapEx)")).toBeInTheDocument();
      expect(screen.getByText(/Stand:/)).toBeInTheDocument();
    });
  });

  it("zeigt einheitliche Fehlermeldung mit Erneut-versuchen-Button und Retry-Funktion an", async () => {
    vi.mocked(api.fetchBullBearAnalysis)
      .mockRejectedValueOnce(new Error("API Limit erreicht"))
      .mockResolvedValueOnce(mockData);
    render(<BullBearCard symbol="MSFT" />);

    const alertRegion = await screen.findByRole("alert");
    expect(alertRegion).toHaveTextContent("API Limit erreicht");

    fireEvent.click(screen.getByRole("button", { name: "Erneut versuchen" }));

    await waitFor(() => {
      expect(
        screen.getByText("Cloud-Wachstum bleibt der primäre Treiber.")
      ).toBeInTheDocument();
    });
  });

  it("bricht den vorherigen Request beim Symbolwechsel via AbortController ab", () => {
    let firstSignal: AbortSignal | undefined;
    vi.mocked(api.fetchBullBearAnalysis)
      .mockImplementationOnce((_symbol, _forceRefresh, signal) => {
        firstSignal = signal;
        return new Promise(() => {});
      })
      .mockImplementation(() => new Promise(() => {}));

    const { rerender } = render(<BullBearCard symbol="MSFT" />);
    rerender(<BullBearCard symbol="NVDA" />);

    expect(firstSignal?.aborted).toBe(true);
  });
});
