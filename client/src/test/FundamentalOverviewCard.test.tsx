import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FundamentalOverviewCard } from "../components/ai/FundamentalOverviewCard";
import * as api from "../lib/api";

vi.mock("../lib/api", () => ({
  fetchFundamentalOverview: vi.fn(),
}));

const mockData: api.FundamentalOverviewResponse = {
  valuation_rating: "Fair",
  profitability_summary: "Solide Margen und stabiler Cashflow.",
  balance_sheet_health: "Die Verschuldung ist tragbar.",
  key_strengths: ["Stetige Cashflows"],
  key_risks: ["Negatives Gewinnwachstum"],
  generated_at: "2026-12-11T21:00:00+00:00",
};

describe("FundamentalOverviewCard", () => {
  beforeEach(() => vi.clearAllMocks());

  it("lädt die Übersicht automatisch und zeigt das Ergebnis", async () => {
    vi.mocked(api.fetchFundamentalOverview).mockResolvedValueOnce(mockData);

    render(<FundamentalOverviewCard symbol="AAPL" />);

    expect(api.fetchFundamentalOverview).toHaveBeenCalledWith(
      "AAPL",
      expect.any(AbortSignal),
      false
    );
    expect(await screen.findByText("Solide Margen und stabiler Cashflow.")).toBeInTheDocument();
    expect(screen.getByText("Stetige Cashflows")).toBeInTheDocument();
    expect(screen.getByText(/Stand:/)).toBeInTheDocument();
  });

  it("reserviert Platz beim Laden und bietet bei Fehlern Retry an", async () => {
    vi.mocked(api.fetchFundamentalOverview)
      .mockRejectedValueOnce(new Error("Quota erreicht"))
      .mockResolvedValueOnce(mockData);

    const { container } = render(<FundamentalOverviewCard symbol="AAPL" />);
    expect(container.querySelector(".min-h-\\[220px\\]")).toBeInTheDocument();

    await screen.findByText("Quota erreicht");
    screen.getByRole("button", { name: "Erneut versuchen" }).click();

    await waitFor(() => {
      expect(screen.getByText("Solide Margen und stabiler Cashflow.")).toBeInTheDocument();
    });
  });

  it("bricht den vorherigen Request beim Symbolwechsel ab", () => {
    let firstSignal: AbortSignal | undefined;
    vi.mocked(api.fetchFundamentalOverview)
      .mockImplementationOnce((_symbol, signal) => {
        firstSignal = signal;
        return new Promise(() => {});
      })
      .mockImplementation(() => new Promise(() => {}));

    const { rerender } = render(<FundamentalOverviewCard symbol="AAPL" />);
    rerender(<FundamentalOverviewCard symbol="MSFT" />);

    expect(firstSignal?.aborted).toBe(true);
  });

  it("stößt über Neu berechnen eine Cache-Umgehung an", async () => {
    vi.mocked(api.fetchFundamentalOverview)
      .mockResolvedValueOnce(mockData)
      .mockResolvedValueOnce({
        ...mockData,
        profitability_summary: "Die Profitabilität wurde aktualisiert.",
      });

    render(<FundamentalOverviewCard symbol="AAPL" />);
    await screen.findByText("Solide Margen und stabiler Cashflow.");
    screen.getByRole("button", { name: "Neu berechnen" }).click();

    await screen.findByText("Die Profitabilität wurde aktualisiert.");
    expect(api.fetchFundamentalOverview).toHaveBeenLastCalledWith(
      "AAPL",
      expect.any(AbortSignal),
      true
    );
  });
});
