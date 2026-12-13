import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PeerGroupMoatCard } from "../components/ai/PeerGroupMoatCard";
import * as api from "../lib/api";

vi.mock("../lib/api", () => ({
  fetchPeerGroupMoat: vi.fn(),
}));

const wideMoatData: api.PeerGroupMoatResponse = {
  moat_rating: "Wide",
  moat_sources: [
    "Technologisches EUV-Monopol",
    "Hohe Wechselkosten in der Halbleiterfertigung",
  ],
  competitive_advantage_summary:
    "ASML verfügt durch exklusive EUV-Lithographie über einen breiten wirtschaftlichen Burggraben.",
  top_peers: ["Applied Materials (AMAT)", "Lam Research (LRCX)"],
  generated_at: "2026-12-13T12:00:00+00:00",
};

describe("PeerGroupMoatCard", () => {
  beforeEach(() => vi.clearAllMocks());

  it("lädt Wide-Moat-Daten und rendert anklickbare Peer-Chips", async () => {
    const onSelectPeer = vi.fn();
    vi.mocked(api.fetchPeerGroupMoat).mockResolvedValueOnce(wideMoatData);

    render(<PeerGroupMoatCard symbol="ASML" onSelectPeer={onSelectPeer} />);

    expect(api.fetchPeerGroupMoat).toHaveBeenCalledWith(
      "ASML",
      expect.any(AbortSignal),
      false
    );
    expect(
      await screen.findByText(
        "ASML verfügt durch exklusive EUV-Lithographie über einen breiten wirtschaftlichen Burggraben."
      )
    ).toBeInTheDocument();

    const badge = screen.getByLabelText("Moat-Bewertung: Wide Moat");
    expect(badge.className).toContain("text-emerald-300");
    expect(screen.getByText("Technologisches EUV-Monopol")).toBeInTheDocument();
    expect(screen.getByText(/Stand:/)).toBeInTheDocument();

    const peerChip = screen.getByRole("listitem", {
      name: "Wettbewerber Applied Materials (AMAT) auswählen",
    });
    fireEvent.click(peerChip);
    expect(onSelectPeer).toHaveBeenCalledWith("Applied Materials (AMAT)");
  });

  it("stellt Narrow/None-Bewertung und leere Peer-Liste bei Nischen-Aktien sauber dar", async () => {
    vi.mocked(api.fetchPeerGroupMoat)
      .mockResolvedValueOnce({
        ...wideMoatData,
        moat_rating: "Narrow",
      })
      .mockResolvedValueOnce({
        moat_rating: "None",
        moat_sources: [],
        competitive_advantage_summary: "Kleiner Nischenanbieter ohne klare Peers.",
        top_peers: [],
      });

    const { rerender } = render(<PeerGroupMoatCard symbol="NARROW" />);
    const narrowBadge = await screen.findByLabelText("Moat-Bewertung: Narrow Moat");
    expect(narrowBadge.className).toContain("text-blue-300");

    rerender(<PeerGroupMoatCard symbol="MICRO" />);
    const noneBadge = await screen.findByLabelText("Moat-Bewertung: Kein Moat");
    expect(noneBadge.className).toContain("text-slate-300");
    expect(
      screen.getByText("Keine nachhaltigen Burggraben-Quellen identifiziert.")
    ).toBeInTheDocument();
    expect(
      screen.getByText("Keine eindeutigen direkten Wettbewerber identifiziert.")
    ).toBeInTheDocument();
  });

  it("reserviert Platz via Skeleton und degradiert bei API-Fehlern mit Retry", async () => {
    vi.mocked(api.fetchPeerGroupMoat)
      .mockRejectedValueOnce(new Error("Peer-Group- & Moat-Analyse nicht erreichbar"))
      .mockResolvedValueOnce(wideMoatData);

    const { container } = render(<PeerGroupMoatCard symbol="ASML" />);
    expect(container.querySelector(".min-h-\\[220px\\]")).toBeInTheDocument();

    const alertRegion = await screen.findByRole("alert");
    expect(alertRegion).toHaveTextContent(
      "Peer-Group- & Moat-Analyse nicht erreichbar"
    );

    fireEvent.click(screen.getByRole("button", { name: "Erneut versuchen" }));

    await waitFor(() => {
      expect(
        screen.getByText(
          "ASML verfügt durch exklusive EUV-Lithographie über einen breiten wirtschaftlichen Burggraben."
        )
      ).toBeInTheDocument();
    });
  });

  it("bricht laufende Requests beim Symbolwechsel über AbortController ab", () => {
    let firstSignal: AbortSignal | undefined;
    vi.mocked(api.fetchPeerGroupMoat)
      .mockImplementationOnce((_symbol, signal) => {
        firstSignal = signal;
        return new Promise(() => {});
      })
      .mockImplementation(() => new Promise(() => {}));

    const { rerender } = render(<PeerGroupMoatCard symbol="ASML" />);
    rerender(<PeerGroupMoatCard symbol="GOOGL" />);

    expect(firstSignal?.aborted).toBe(true);
  });

  it("umgeht über Neu berechnen den 7-Tage-Cache", async () => {
    vi.mocked(api.fetchPeerGroupMoat)
      .mockResolvedValueOnce(wideMoatData)
      .mockResolvedValueOnce({
        ...wideMoatData,
        competitive_advantage_summary: "Aktualisierte Burggraben-Einschätzung.",
      });

    render(<PeerGroupMoatCard symbol="ASML" />);
    await screen.findByText(
      "ASML verfügt durch exklusive EUV-Lithographie über einen breiten wirtschaftlichen Burggraben."
    );

    fireEvent.click(screen.getByRole("button", { name: "Neu berechnen" }));

    await screen.findByText("Aktualisierte Burggraben-Einschätzung.");
    expect(api.fetchPeerGroupMoat).toHaveBeenLastCalledWith(
      "ASML",
      expect.any(AbortSignal),
      true
    );
  });
});
