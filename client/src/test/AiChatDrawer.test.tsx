import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AiChatDrawer, SUGGESTED_PROMPTS } from "../components/AiChatDrawer";
import * as api from "../lib/api";

vi.mock("../lib/api", () => ({
  sendAiChatMessage: vi.fn(),
}));

describe("AiChatDrawer (Ask Pulse)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Element.prototype.scrollIntoView = vi.fn();
  });

  it("zeigt Kontext-Header mit Symbol & Firmenname, Suggested Prompt Chips und keine alten Quick-Actions", () => {
    const onClose = vi.fn();
    render(
      <AiChatDrawer
        currentSymbol="NVDA"
        companyName="NVIDIA Corp."
        isOpen
        onClose={onClose}
      />
    );

    expect(
      screen.getByText("Ask Pulse – NVDA (NVIDIA Corp.)")
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Ask Pulse schließen" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Chatverlauf zurücksetzen" })
    ).toBeDisabled();

    for (const prompt of SUGGESTED_PROMPTS) {
      expect(screen.getByRole("button", { name: prompt })).toBeInTheDocument();
    }

    // Alte Quick-Action-Buttons dürfen nicht existieren
    expect(screen.queryByText("Fundamentale Übersicht")).not.toBeInTheDocument();
    expect(screen.queryByText("Technischer Chart-Check")).not.toBeInTheDocument();
    expect(screen.queryByText("Risiko-Assessment")).not.toBeInTheDocument();
    expect(screen.queryByText("Peer-Group & Moat")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Ask Pulse schließen" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("sendet beim Klick auf einen Suggested Prompt Chip den Kontext an sendAiChatMessage", async () => {
    vi.mocked(api.sendAiChatMessage).mockImplementationOnce(
      async (_symbol, _message, _history, onChunk) => {
        onChunk("Das KGV spiegelt starkes Wachstum wider.");
      }
    );

    render(
      <AiChatDrawer
        currentSymbol="NVDA"
        companyName="NVIDIA Corp."
        isOpen
        onClose={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: SUGGESTED_PROMPTS[0] }));

    await waitFor(() => {
      expect(api.sendAiChatMessage).toHaveBeenCalledWith(
        "NVDA",
        SUGGESTED_PROMPTS[0],
        [],
        expect.any(Function),
        expect.objectContaining({
          companyName: "NVIDIA Corp.",
          signal: expect.any(AbortSignal),
        })
      );
      expect(
        screen.getByText("Das KGV spiegelt starkes Wachstum wider.")
      ).toBeInTheDocument();
    });

    // Reset-Button setzt den Chatverlauf sauber zurück
    const resetBtn = screen.getByRole("button", {
      name: "Chatverlauf zurücksetzen",
    });
    expect(resetBtn).not.toBeDisabled();
    fireEvent.click(resetBtn);
    expect(
      screen.queryByText("Das KGV spiegelt starkes Wachstum wider.")
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: SUGGESTED_PROMPTS[0] })
    ).toBeInTheDocument();
  });

  it("unterstützt Enter zum Absenden und Shift+Enter für Zeilenumbrüche", async () => {
    vi.mocked(api.sendAiChatMessage).mockImplementationOnce(
      async (_symbol, _message, _history, onChunk) => {
        onChunk("Antwort auf mehrzeilige Frage.");
      }
    );

    render(<AiChatDrawer currentSymbol="NVDA" isOpen />);

    const textarea = screen.getByLabelText("Frage zu NVDA");
    fireEvent.change(textarea, { target: { value: "Erste Zeile" } });

    // Shift+Enter darf NICHT absenden
    fireEvent.keyDown(textarea, { key: "Enter", shiftKey: true });
    expect(api.sendAiChatMessage).not.toHaveBeenCalled();

    // Enter ohne Shift sendet ab
    fireEvent.keyDown(textarea, { key: "Enter", shiftKey: false });

    await waitFor(() => {
      expect(api.sendAiChatMessage).toHaveBeenCalledTimes(1);
      expect(
        screen.getByText("Antwort auf mehrzeilige Frage.")
      ).toBeInTheDocument();
    });
  });

  it("sperrt die Eingabe während der Generierung und bricht beim Symbolwechsel sauber ab", async () => {
    let capturedSignal: AbortSignal | undefined;
    vi.mocked(api.sendAiChatMessage).mockImplementationOnce(
      (_symbol, _message, _history, _onChunk, options) => {
        capturedSignal = options?.signal;
        return new Promise(() => {});
      }
    );

    const { rerender } = render(
      <AiChatDrawer currentSymbol="NVDA" companyName="NVIDIA Corp." isOpen />
    );

    const textarea = screen.getByLabelText("Frage zu NVDA");
    fireEvent.change(textarea, { target: { value: "Margen-Analyse?" } });
    fireEvent.keyDown(textarea, { key: "Enter", shiftKey: false });

    expect(await screen.findByRole("status")).toHaveTextContent(
      "Ask Pulse analysiert NVDA"
    );
    expect(textarea).toBeDisabled();

    // Symbolwechsel bricht laufenden Stream ab und setzt Verlauf zurück
    rerender(
      <AiChatDrawer currentSymbol="MSFT" companyName="Microsoft" isOpen />
    );

    expect(capturedSignal?.aborted).toBe(true);
    expect(
      screen.getByText("Ask Pulse – MSFT (Microsoft)")
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Frage zu MSFT")).not.toBeDisabled();
  });
});
