import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TechnicalChartCheckCard } from "../components/ai/TechnicalChartCheckCard";
import * as api from "../lib/api";

vi.mock("../lib/api", () => ({
  fetchTechnicalCheck: vi.fn(),
}));

const bullishData: api.TechnicalCheckResponse = {
  trend: "Bullish",
  support_level: 412.5,
  resistance_level: 448.0,
  summary: "MSFT zeigt eine stabile Aufwärtsstruktur über SMA 50 und SMA 200.",
  indicator_signals: [
    "Kurs (435.20) notiert über SMA 50 (421.10)",
    "RSI (14): 61.4 (neutral)",
  ],
  generated_at: "2026-12-13T11:30:00+00:00",
};

describe("TechnicalChartCheckCard", () => {
  beforeEach(() => vi.clearAllMocks());

  it("lädt den Chartcheck automatisch und zeigt Trend, Support/Resistance und Signale", async () => {
    vi.mocked(api.fetchTechnicalCheck).mockResolvedValueOnce(bullishData);

    render(<TechnicalChartCheckCard symbol="MSFT" />);

    expect(api.fetchTechnicalCheck).toHaveBeenCalledWith(
      "MSFT",
      expect.any(AbortSignal),
      false
    );
    expect(
      await screen.findByText(
        "MSFT zeigt eine stabile Aufwärtsstruktur über SMA 50 und SMA 200."
      )
    ).toBeInTheDocument();

    const badge = screen.getByLabelText("Trend: Bullish");
    expect(badge).toBeInTheDocument();
    expect(badge.className).toContain("text-emerald-300");

    expect(screen.getByText("$412.50")).toBeInTheDocument();
    expect(screen.getByText("$448.00")).toBeInTheDocument();
    expect(
      screen.getByText("Kurs (435.20) notiert über SMA 50 (421.10)")
    ).toBeInTheDocument();
    expect(screen.getByText(/Stand:/)).toBeInTheDocument();
  });

  it("stellt Bearish- und Neutral-Zustände inkl. fehlender Level barrierearm dar", async () => {
    vi.mocked(api.fetchTechnicalCheck)
      .mockResolvedValueOnce({
        ...bullishData,
        trend: "Bearish",
      })
      .mockResolvedValueOnce({
        trend: "Neutral",
        support_level: null,
        resistance_level: null,
        summary: "Begrenzte Datenhistorie (< 50 Handelstage).",
        indicator_signals: ["Weniger als 50 Handelstage verfügbar"],
      });

    const { rerender } = render(<TechnicalChartCheckCard symbol="INTC" />);
    const bearishBadge = await screen.findByLabelText("Trend: Bearish");
    expect(bearishBadge.className).toContain("text-rose-300");

    rerender(<TechnicalChartCheckCard symbol="NEWIPO" />);
    const neutralBadge = await screen.findByLabelText("Trend: Neutral");
    expect(neutralBadge.className).toContain("text-slate-300");
    expect(screen.getAllByText("Nicht verfügbar")).toHaveLength(2);
  });

  it("reserviert Platz beim Laden und bietet bei Fehlern einen isolierten Retry-Zustand", async () => {
    vi.mocked(api.fetchTechnicalCheck)
      .mockRejectedValueOnce(new Error("Technischer Chartcheck nicht erreichbar"))
      .mockResolvedValueOnce(bullishData);

    const { container } = render(<TechnicalChartCheckCard symbol="MSFT" />);
    expect(container.querySelector(".min-h-\\[220px\\]")).toBeInTheDocument();

    const alertRegion = await screen.findByRole("alert");
    expect(alertRegion).toHaveTextContent("Technischer Chartcheck nicht erreichbar");

    fireEvent.click(screen.getByRole("button", { name: "Erneut versuchen" }));

    await waitFor(() => {
      expect(
        screen.getByText(
          "MSFT zeigt eine stabile Aufwärtsstruktur über SMA 50 und SMA 200."
        )
      ).toBeInTheDocument();
    });
  });

  it("bricht den vorherigen Request beim Symbolwechsel sauber via AbortController ab", () => {
    let firstSignal: AbortSignal | undefined;
    vi.mocked(api.fetchTechnicalCheck)
      .mockImplementationOnce((_symbol, signal) => {
        firstSignal = signal;
        return new Promise(() => {});
      })
      .mockImplementation(() => new Promise(() => {}));

    const { rerender } = render(<TechnicalChartCheckCard symbol="MSFT" />);
    rerender(<TechnicalChartCheckCard symbol="NVDA" />);

    expect(firstSignal?.aborted).toBe(true);
  });

  it("stößt über Neu berechnen eine Cache-Umgehung an", async () => {
    vi.mocked(api.fetchTechnicalCheck)
      .mockResolvedValueOnce(bullishData)
      .mockResolvedValueOnce({
        ...bullishData,
        summary: "Aktualisierte technische Einschätzung.",
      });

    render(<TechnicalChartCheckCard symbol="MSFT" />);
    await screen.findByText(
      "MSFT zeigt eine stabile Aufwärtsstruktur über SMA 50 und SMA 200."
    );

    fireEvent.click(screen.getByRole("button", { name: "Neu berechnen" }));

    await screen.findByText("Aktualisierte technische Einschätzung.");
    expect(api.fetchTechnicalCheck).toHaveBeenLastCalledWith(
      "MSFT",
      expect.any(AbortSignal),
      true
    );
  });
});
