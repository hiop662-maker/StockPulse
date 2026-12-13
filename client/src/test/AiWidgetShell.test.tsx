import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TechnicalChartCheckCard } from "../components/ai/TechnicalChartCheckCard";
import * as api from "../lib/api";

vi.mock("../lib/api", () => ({
  fetchTechnicalCheck: vi.fn(),
}));

describe("AiWidgetShell & useAiAction Lazy Loading", () => {
  const originalIntersectionObserver = globalThis.IntersectionObserver;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    globalThis.IntersectionObserver = originalIntersectionObserver;
  });

  it("zeigt den Kartentitel und das Symbol auch im Fehlerzustand an", async () => {
    vi.mocked(api.fetchTechnicalCheck).mockRejectedValueOnce(
      new Error("Kontingent erreicht")
    );

    render(<TechnicalChartCheckCard symbol="NVDA" />);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Kontingent erreicht"
    );
    expect(screen.getByText("Technischer Chartcheck")).toBeInTheDocument();
    expect(screen.getByText("(NVDA)")).toBeInTheDocument();
  });

  it("verzögert den API-Abruf bei lazy=true bis die Karte in den Viewport kommt", async () => {
    let observerCallback: IntersectionObserverCallback | undefined;
    const observeMock = vi.fn();
    const disconnectMock = vi.fn();

    class MockIntersectionObserver implements IntersectionObserver {
      readonly root = null;
      readonly rootMargin = "";
      readonly thresholds: ReadonlyArray<number> = [];

      constructor(cb: IntersectionObserverCallback) {
        observerCallback = cb;
      }
      observe = observeMock;
      unobserve = vi.fn();
      disconnect = disconnectMock;
      takeRecords = () => [];
    }

    globalThis.IntersectionObserver =
      MockIntersectionObserver as unknown as typeof IntersectionObserver;

    vi.mocked(api.fetchTechnicalCheck).mockResolvedValueOnce({
      trend: "Bullish",
      support_level: 110,
      resistance_level: 145,
      summary: "Aufwärtstrend nach Lazy-Load geladen.",
      indicator_signals: ["Kurs über SMA 50"],
    });

    render(<TechnicalChartCheckCard symbol="NVDA" lazy />);

    expect(observeMock).toHaveBeenCalledTimes(1);
    expect(api.fetchTechnicalCheck).not.toHaveBeenCalled();

    act(() => {
      observerCallback?.(
        [{ isIntersecting: true } as IntersectionObserverEntry],
        {} as IntersectionObserver
      );
    });

    expect(
      await screen.findByText("Aufwärtstrend nach Lazy-Load geladen.")
    ).toBeInTheDocument();
    expect(api.fetchTechnicalCheck).toHaveBeenCalledTimes(1);
    expect(disconnectMock).toHaveBeenCalled();
  });
});
