import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AiChatDrawer } from "../components/AiChatDrawer";
import * as api from "../lib/api";

vi.mock("../lib/api", () => ({
  streamAiAdvisor: vi.fn(),
}));

describe("AiChatDrawer (ohne Quick-Action-Buttons)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Element.prototype.scrollIntoView = vi.fn();
  });

  it("rendert keine veralteten Quick-Action-Buttons mehr", () => {
    render(<AiChatDrawer currentSymbol="NVDA" isOpen />);

    expect(screen.getByText("KI-Analyst (NVDA)")).toBeInTheDocument();
    expect(screen.queryByText("Fundamentale Übersicht")).not.toBeInTheDocument();
    expect(screen.queryByText("Technischer Chart-Check")).not.toBeInTheDocument();
    expect(screen.queryByText("Risiko-Assessment")).not.toBeInTheDocument();
    expect(screen.queryByText("Peer-Group & Moat")).not.toBeInTheDocument();
    expect(screen.queryByText(/Wähle oben eine Analyse/i)).not.toBeInTheDocument();
  });

  it("sendet Freitext-Rückfragen an streamAiAdvisor und stellt die Antwort dar", async () => {
    vi.mocked(api.streamAiAdvisor).mockImplementationOnce(
      async (_symbol, _question, _history, onChunk) => {
        onChunk("Das KGV reflektiert starkes Wachstum.");
      }
    );

    render(<AiChatDrawer currentSymbol="NVDA" isOpen />);

    const input = screen.getByPlaceholderText("Frage zu NVDA...");
    fireEvent.change(input, { target: { value: "Wie hoch ist das Wachstum?" } });
    fireEvent.submit(input.closest("form")!);

    await waitFor(() => {
      expect(api.streamAiAdvisor).toHaveBeenCalledWith(
        "NVDA",
        "Wie hoch ist das Wachstum?",
        [],
        expect.any(Function)
      );
      expect(
        screen.getByText("Das KGV reflektiert starkes Wachstum.")
      ).toBeInTheDocument();
    });
  });
});
