"use client";

import { useEffect, useRef, useState } from "react";
import {
  TrendingUp,
  TrendingDown,
  ShieldAlert,
  Sparkles,
  AlertCircle,
  RefreshCw,
} from "lucide-react";
import { fetchBullBearAnalysis, BullBearAnalysis } from "@/lib/api";

interface BullBearCardProps {
  symbol: string;
}

export function BullBearCard({ symbol }: BullBearCardProps) {
  const [data, setData] = useState<BullBearAnalysis | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const forceRefreshNextRequest = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    const forceRefresh = forceRefreshNextRequest.current;
    forceRefreshNextRequest.current = false;

    if (forceRefresh) {
      setIsLoading(false);
      setIsRefreshing(true);
    } else {
      setIsLoading(true);
      setIsRefreshing(false);
      setData(null);
    }
    setError(null);

    fetchBullBearAnalysis(symbol, forceRefresh, controller.signal)
      .then(setData)
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setError(
            err instanceof Error
              ? err.message
              : "Fehler beim Laden der Bull/Bear-Analyse."
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoading(false);
          setIsRefreshing(false);
        }
      });

    return () => controller.abort();
  }, [symbol, retryCount]);

  const retry = () => {
    forceRefreshNextRequest.current = false;
    setRetryCount((count) => count + 1);
  };

  const refresh = () => {
    forceRefreshNextRequest.current = true;
    setRetryCount((count) => count + 1);
  };

  if (isLoading && !data) {
    return (
      <section
        aria-label="KI Bull vs. Bear Case wird geladen"
        aria-busy="true"
        className="min-h-[220px] animate-pulse rounded-2xl border border-slate-800 bg-slate-900 p-5 space-y-4"
      >
        <div className="h-4 w-48 rounded bg-slate-800" />
        <div className="h-3 w-full rounded bg-slate-800" />
        <div className="grid gap-3 md:grid-cols-2">
          <div className="h-24 rounded-xl bg-slate-800/70" />
          <div className="h-24 rounded-xl bg-slate-800/70" />
        </div>
      </section>
    );
  }

  if (error) {
    return (
      <section
        aria-label="KI Bull vs. Bear Case"
        role="alert"
        className="flex min-h-[220px] items-center justify-between gap-4 rounded-2xl border border-slate-800 bg-slate-900 p-5 text-sm"
      >
        <div className="flex items-center gap-2 text-rose-300">
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" aria-hidden="true" />
          <span>{error}</span>
        </div>
        <button
          type="button"
          onClick={retry}
          className="shrink-0 cursor-pointer rounded-lg bg-slate-800 px-3 py-2 text-slate-200 transition hover:bg-slate-700"
        >
          Erneut versuchen
        </button>
      </section>
    );
  }

  if (!data) return null;

  const riskBadgeStyle = {
    Niedrig: "border-emerald-800 bg-emerald-950/40 text-emerald-300",
    Moderat: "border-blue-800 bg-blue-950/40 text-blue-300",
    Erhöht: "border-amber-800 bg-amber-950/40 text-amber-300",
    Hoch: "border-rose-800 bg-rose-950/40 text-rose-300",
  }[data.risk_level];

  const generatedAt = data.generated_at
    ? new Date(data.generated_at).toLocaleString("de-DE", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : null;

  return (
    <section
      aria-label={`KI Bull vs. Bear Case für ${data.symbol}`}
      className="rounded-2xl border border-slate-800 bg-slate-900 p-5 shadow-xl space-y-4"
    >
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
          <Sparkles className="h-4 w-4 text-indigo-400" aria-hidden="true" />
          <span>KI Bull vs. Bear Case</span>
          <span className="text-xs font-medium text-slate-400">({data.symbol})</span>
        </h2>

        <div className="flex flex-wrap items-center gap-2">
          {generatedAt && (
            <span
              className="text-[11px] text-slate-400"
              title="Stand der KI-Analyse"
            >
              Stand: {generatedAt}
            </span>
          )}
          <button
            type="button"
            onClick={refresh}
            disabled={isRefreshing || isLoading}
            title="Analyse neu generieren (Cache umgehen)"
            className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] text-slate-200 transition hover:bg-slate-700 hover:text-white disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3 w-3 ${isRefreshing ? "animate-spin text-indigo-400" : ""}`}
              aria-hidden="true"
            />
            Neu berechnen
          </button>
          <span
            aria-label={`Risiko: ${data.risk_level}`}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${riskBadgeStyle}`}
          >
            <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Risiko:</span>
            <span>{data.risk_level}</span>
          </span>
        </div>
      </header>

      <article className="rounded-xl border border-slate-800 bg-slate-950/40 p-4">
        <p className="text-xs leading-relaxed text-slate-300">{data.summary}</p>
      </article>

      <div className="grid gap-4 md:grid-cols-2">
        <article className="space-y-2 rounded-xl border border-emerald-900/50 bg-emerald-950/20 p-4">
          <h3 className="flex items-center gap-2 text-xs font-semibold text-emerald-400">
            <TrendingUp className="h-4 w-4" aria-hidden="true" />
            Bull Case (Chancen)
          </h3>
          <ul className="space-y-2">
            {data.bull_points.map((point, index) => (
              <li
                key={`${point}-${index}`}
                className="flex items-start gap-2 text-xs leading-relaxed text-slate-300"
              >
                <span aria-hidden="true" className="mt-0.5 font-bold text-emerald-400">
                  •
                </span>
                <span>{point}</span>
              </li>
            ))}
          </ul>
        </article>

        <article className="space-y-2 rounded-xl border border-rose-900/50 bg-rose-950/20 p-4">
          <h3 className="flex items-center gap-2 text-xs font-semibold text-rose-400">
            <TrendingDown className="h-4 w-4" aria-hidden="true" />
            Bear Case (Risiken)
          </h3>
          <ul className="space-y-2">
            {data.bear_points.map((point, index) => (
              <li
                key={`${point}-${index}`}
                className="flex items-start gap-2 text-xs leading-relaxed text-slate-300"
              >
                <span aria-hidden="true" className="mt-0.5 font-bold text-rose-400">
                  •
                </span>
                <span>{point}</span>
              </li>
            ))}
          </ul>
        </article>
      </div>

      <p className="pt-1 text-right text-[10px] italic text-slate-500">
        {data.disclaimer}
      </p>
    </section>
  );
}
