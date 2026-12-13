"use client";

import type { ReactNode, RefObject } from "react";
import { AlertCircle, RefreshCw } from "lucide-react";

interface AiWidgetShellProps {
  containerRef?: RefObject<HTMLElement | null>;
  title: string;
  symbol: string;
  displaySymbol?: string;
  icon: ReactNode;
  hasMounted: boolean;
  isLoading: boolean;
  isRefreshing: boolean;
  hasData: boolean;
  error: string | null;
  generatedAt?: string;
  badge?: ReactNode;
  onRetry: () => void;
  onRefresh: () => void;
  refreshTitle?: string;
  timestampTitle?: string;
  children?: ReactNode;
}

export function AiWidgetShell({
  containerRef,
  title,
  symbol,
  displaySymbol,
  icon,
  hasMounted,
  isLoading,
  isRefreshing,
  hasData,
  error,
  generatedAt,
  badge,
  onRetry,
  onRefresh,
  refreshTitle = "Analyse neu generieren (Cache umgehen)",
  timestampTitle = "Stand der KI-Analyse",
  children,
}: AiWidgetShellProps) {
  const shownSymbol = displaySymbol || symbol;

  if (!hasMounted || (isLoading && !hasData)) {
    return (
      <section
        ref={containerRef}
        aria-label={`${title} wird geladen`}
        aria-busy="true"
        className="min-h-[220px] rounded-2xl border border-slate-800 bg-slate-900 p-5 shadow-xl space-y-4"
      >
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
            {icon}
            <span>{title}</span>
            <span className="text-xs font-medium text-slate-400">
              ({shownSymbol})
            </span>
          </h2>
        </header>
        <div className="animate-pulse space-y-3">
          <div className="h-3 w-3/4 rounded bg-slate-800" />
          <div className="h-3 w-full rounded bg-slate-800" />
          <div className="grid gap-3 pt-1 md:grid-cols-2">
            <div className="h-16 rounded-xl bg-slate-800/70" />
            <div className="h-16 rounded-xl bg-slate-800/70" />
          </div>
        </div>
      </section>
    );
  }

  if (error) {
    return (
      <section
        ref={containerRef}
        aria-label={title}
        className="flex min-h-[220px] flex-col rounded-2xl border border-slate-800 bg-slate-900 p-5 shadow-xl"
      >
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
            {icon}
            <span>{title}</span>
            <span className="text-xs font-medium text-slate-400">
              ({shownSymbol})
            </span>
          </h2>
        </header>
        <div
          role="alert"
          className="flex flex-1 items-center justify-between gap-4 pt-4 text-sm"
        >
          <div className="flex items-center gap-2 text-rose-300">
            <AlertCircle
              className="h-4 w-4 shrink-0 text-rose-400"
              aria-hidden="true"
            />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={onRetry}
            className="shrink-0 cursor-pointer rounded-lg bg-slate-800 px-3 py-2 text-slate-200 transition hover:bg-slate-700"
          >
            Erneut versuchen
          </button>
        </div>
      </section>
    );
  }

  if (!hasData) return null;

  const formattedDate = generatedAt
    ? new Date(generatedAt).toLocaleString("de-DE", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : null;

  return (
    <section
      ref={containerRef}
      aria-label={`${title} für ${shownSymbol}`}
      className="rounded-2xl border border-slate-800 bg-slate-900 p-5 shadow-xl space-y-4"
    >
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
          {icon}
          <span>{title}</span>
          <span className="text-xs font-medium text-slate-400">
            ({shownSymbol})
          </span>
        </h2>

        <div className="flex flex-wrap items-center gap-2">
          {formattedDate && (
            <span className="text-[11px] text-slate-400" title={timestampTitle}>
              Stand: {formattedDate}
            </span>
          )}
          <button
            type="button"
            onClick={onRefresh}
            disabled={isRefreshing || isLoading}
            title={refreshTitle}
            className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] text-slate-200 transition hover:bg-slate-700 hover:text-white disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3 w-3 ${isRefreshing ? "animate-spin text-indigo-400" : ""}`}
              aria-hidden="true"
            />
            Neu berechnen
          </button>
          {badge}
        </div>
      </header>

      {children}
    </section>
  );
}
