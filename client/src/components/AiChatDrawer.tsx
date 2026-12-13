"use client";

import { useState, useRef, useEffect, type KeyboardEvent } from "react";
import ReactMarkdown from "react-markdown";
import {
  Send,
  Sparkles,
  Bot,
  User,
  X,
  RotateCcw,
  MessageSquareText,
} from "lucide-react";
import { sendAiChatMessage, ChatMessage } from "@/lib/api";

export const SUGGESTED_PROMPTS = [
  "Wie beurteilst du das aktuelle Bewertungsniveau (KGV/KUV)?",
  "Welche Risiken drohen dem Geschäftsmodell bei steigenden Zinsen?",
  "Fasse die wesentlichen Treiber des letzten Quartalsberichts zusammen.",
] as const;

interface AiChatDrawerProps {
  currentSymbol: string;
  companyName?: string;
  isOpen: boolean;
  onClose?: () => void;
}

export function AiChatDrawer({
  currentSymbol,
  companyName,
  isOpen,
  onClose,
}: AiChatDrawerProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const normalizedSymbol = currentSymbol.trim().toUpperCase();
  const cleanCompanyName = companyName?.trim();
  const showCompanyName =
    Boolean(cleanCompanyName) &&
    cleanCompanyName!.toUpperCase() !== normalizedSymbol;
  const headerTitle = showCompanyName
    ? `Ask Pulse – ${normalizedSymbol} (${cleanCompanyName})`
    : `Ask Pulse – ${normalizedSymbol}`;

  // Bei Symbolwechsel laufenden Stream abbrechen und Kontext sauber zurücksetzen
  useEffect(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setMessages([]);
    setInput("");
    setIsLoading(false);
  }, [normalizedSymbol]);

  // Cleanup beim Unmount
  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  // Escape schließt den Drawer
  useEffect(() => {
    if (!isOpen || !onClose) return;
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  // Automatisches Scrollen zu neuen Nachrichten
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isLoading]);

  // Automatische Höhenanpassung der Textarea
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  }, [input]);

  const handleReset = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setMessages([]);
    setInput("");
    setIsLoading(false);
  };

  const handleSend = async (promptOverride?: string) => {
    const textToSend = (promptOverride ?? input).trim();
    if (!textToSend || isLoading) return;

    const userMsg: ChatMessage = { role: "user", content: textToSend };
    const chatHistory = messages.map((m) => ({
      role: m.role,
      content: m.content,
    }));

    const controller = new AbortController();
    abortControllerRef.current?.abort();
    abortControllerRef.current = controller;

    setMessages((prev) => [
      ...prev,
      userMsg,
      { role: "assistant", content: "" },
    ]);
    if (promptOverride === undefined) {
      setInput("");
    }
    setIsLoading(true);

    try {
      await sendAiChatMessage(
        normalizedSymbol,
        textToSend,
        chatHistory,
        (chunk: string) => {
          if (controller.signal.aborted) return;
          setMessages((prev) => {
            const updated = [...prev];
            const lastIdx = updated.length - 1;
            if (lastIdx >= 0 && updated[lastIdx].role === "assistant") {
              updated[lastIdx] = {
                ...updated[lastIdx],
                content: updated[lastIdx].content + chunk,
              };
            }
            return updated;
          });
        },
        {
          companyName: cleanCompanyName,
          signal: controller.signal,
        }
      );
    } catch (err: unknown) {
      if (controller.signal.aborted) return;
      const errorMessage =
        err instanceof Error && err.message
          ? err.message
          : "Entschuldigung, beim Laden der Antwort ist ein Fehler aufgetreten.";
      setMessages((prev) => {
        const updated = [...prev];
        const lastIdx = updated.length - 1;
        if (lastIdx >= 0 && updated[lastIdx].role === "assistant") {
          updated[lastIdx] = {
            ...updated[lastIdx],
            content: errorMessage,
          };
        }
        return updated;
      });
    } finally {
      if (!controller.signal.aborted) {
        setIsLoading(false);
        abortControllerRef.current = null;
      }
    }
  };

  const handleTextareaKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      handleSend();
    }
  };

  if (!isOpen) return null;

  return (
    <aside
      aria-label={headerTitle}
      className="fixed right-0 top-[57px] bottom-0 z-40 flex w-full flex-col border-l border-slate-800 bg-slate-900 shadow-2xl transition-transform duration-300 sm:w-[420px]"
    >
      {/* Kontext-Header */}
      <header className="flex items-center justify-between gap-2 border-b border-slate-800 bg-slate-950/70 px-4 py-3.5">
        <div className="flex min-w-0 items-center gap-2">
          <Sparkles
            className={`h-4 w-4 shrink-0 text-indigo-400 ${
              isLoading ? "animate-pulse" : ""
            }`}
            aria-hidden="true"
          />
          <h2
            title={headerTitle}
            className="truncate text-sm font-semibold text-slate-100"
          >
            {headerTitle}
          </h2>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={handleReset}
            disabled={messages.length === 0 && !isLoading}
            aria-label="Chatverlauf zurücksetzen"
            title="Chatverlauf zurücksetzen"
            className="cursor-pointer rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Ask Pulse schließen"
              title="Schließen"
              className="cursor-pointer rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-white"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </header>

      {/* Chat Messages & Suggested Prompt Chips */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {messages.length === 0 && (
          <div className="space-y-5 py-4">
            <div className="space-y-2 text-center text-slate-400">
              <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full border border-indigo-800/50 bg-indigo-950/60 text-indigo-400">
                <Bot className="h-5 w-5" aria-hidden="true" />
              </div>
              <p className="mx-auto max-w-[300px] text-xs leading-relaxed text-slate-300">
                Stelle spezifische Rückfragen zu{" "}
                <span className="font-semibold text-white">
                  {showCompanyName
                    ? `${cleanCompanyName} (${normalizedSymbol})`
                    : normalizedSymbol}
                </span>
                , prüfe Hypothesen oder lass dir Kennzahlen erklären.
              </p>
            </div>

            <div className="space-y-2">
              <p className="flex items-center gap-1.5 text-[11px] font-medium text-slate-400">
                <MessageSquareText className="h-3.5 w-3.5 text-indigo-400" aria-hidden="true" />
                Einstiegsfragen
              </p>
              <div className="flex flex-col gap-2">
                {SUGGESTED_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    disabled={isLoading}
                    onClick={() => handleSend(prompt)}
                    className="w-full cursor-pointer rounded-xl border border-slate-800 bg-slate-950/70 px-3.5 py-2.5 text-left text-xs leading-relaxed text-slate-200 transition hover:border-indigo-500/60 hover:bg-indigo-950/30 hover:text-white disabled:opacity-50"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {messages.map((msg, index) => (
          <div
            key={index}
            className={`flex gap-2.5 text-sm ${
              msg.role === "user" ? "justify-end" : "justify-start"
            }`}
          >
            {msg.role === "assistant" && (
              <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-indigo-500/30 bg-indigo-600/20 text-indigo-400">
                <Bot className="h-3.5 w-3.5" aria-hidden="true" />
              </div>
            )}
            <div
              className={`max-w-[85%] rounded-xl p-3 text-xs leading-relaxed ${
                msg.role === "user"
                  ? "whitespace-pre-wrap rounded-br-none bg-indigo-600 text-white"
                  : "rounded-bl-none border border-slate-800 bg-slate-950 text-slate-200"
              }`}
            >
              {msg.role === "assistant" && !msg.content ? (
                <div
                  aria-label="Ask Pulse generiert Antwort"
                  className="flex items-center gap-1.5 py-0.5"
                >
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-indigo-400" />
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-indigo-400 [animation-delay:0.2s]" />
                  <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-indigo-400 [animation-delay:0.4s]" />
                </div>
              ) : msg.role === "assistant" ? (
                <div className="space-y-1.5 break-words [&_ol]:list-decimal [&_ol]:pl-4 [&_strong]:font-semibold [&_strong]:text-white [&_ul]:list-disc [&_ul]:pl-4">
                  <ReactMarkdown>{msg.content}</ReactMarkdown>
                </div>
              ) : (
                msg.content
              )}
            </div>
            {msg.role === "user" && (
              <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-slate-700 bg-slate-800 text-slate-300">
                <User className="h-3.5 w-3.5" aria-hidden="true" />
              </div>
            )}
          </div>
        ))}
        <div ref={messagesEndRef} />
      </div>

      {/* Eingabebereich mit Auto-Resize-Textarea & Shortcuts */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          handleSend();
        }}
        className="space-y-2 border-t border-slate-800 bg-slate-950/80 p-3"
      >
        {isLoading && (
          <div
            role="status"
            aria-live="polite"
            className="flex items-center gap-1.5 px-1 text-[11px] text-indigo-300"
          >
            <Sparkles className="h-3 w-3 animate-pulse" aria-hidden="true" />
            <span>Ask Pulse analysiert {normalizedSymbol} …</span>
          </div>
        )}

        <div className="flex items-end gap-2">
          <textarea
            ref={textareaRef}
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleTextareaKeyDown}
            placeholder={`Frage zu ${normalizedSymbol} stellen...`}
            disabled={isLoading}
            aria-label={`Frage zu ${normalizedSymbol}`}
            className="max-h-[120px] flex-1 resize-none rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-xs leading-relaxed text-slate-200 placeholder-slate-500 focus:border-indigo-500 focus:outline-none disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={isLoading || !input.trim()}
            aria-label="Nachricht senden"
            title="Senden (Enter)"
            className="shrink-0 cursor-pointer rounded-lg bg-indigo-600 p-2 text-white transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Send className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <p className="px-1 text-[10px] text-slate-500">
          Enter zum Senden · Shift+Enter für Zeilenumbruch
        </p>
      </form>
    </aside>
  );
}
