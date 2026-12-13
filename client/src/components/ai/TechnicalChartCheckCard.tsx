"use client";

import { useEffect, useRef, useState } from "react";
import {
  Activity,
  AlertCircle,
  BarChart3,
  Minus,
  RefreshCw,
  Shield,
  Target,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { fetchTechnicalCheck, TechnicalCheckResponse } from "@/lib/api";
import { formatCurrency, SupportedCurrency } from "@/lib/utils";

interface TechnicalChartCheckCardProps {
  symbol: string;
  baseCurrency?: string;
  displayCurrency?: SupportedCurrency;
  fxRate?: number;
}

export function TechnicalChartCheckCard({
  symbol,
  baseCurrency = "USD",
  displayCurrency = "USD",
  fxRate = 1.08,
}: TechnicalChartCheckCardProps) {
  const [data, setData] = useState<TechnicalCheckResponse | null>(null);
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

    fetchTechnicalCheck(symbol, controller.signal, forceRefresh)
      .then(setData)
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setError(
            err instanceof Error
              ? err.message
              : "Fehler beim Laden des technischen Chartchecks."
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
        aria-label="Technischer Chartcheck wird geladen"
        aria-busy="true"
        className="min-h-[220px] animate-pulse rounded-2xl border border-slate-800 bg-slate-900 p-5 space-y-4"
      >
        <div className="h-4 w-52 rounded bg-slate-800" />
        <div className="grid gap-3 md:grid-cols-2">
          <div className="h-16 rounded-xl bg-slate-800/70" />
          <div className="h-16 rounded-xl bg-slate-800/70" />
        </div>
        <div className="h-3 w-full rounded bg-slate-800" />
        <div className="h-3 w-2/3 rounded bg-slate-800" />
      </section>
    );
  }

  if (error) {
    return (
      <section
        aria-label="Technischer Chartcheck"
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

  const trendConfig = {
    Bullish: {
      classes: "border-emerald-800 bg-emerald-950/40 text-emerald-300",
      label: "Bullish",
      Icon: TrendingUp,
    },
    Bearish: {
      classes: "border-rose-800 bg-rose-950/40 text-rose-300",
      label: "Bearish",
      Icon: TrendingDown,
    },
    Neutral: {
      classes: "border-slate-700 bg-slate-800/70 text-slate-300",
      label: "Neutral",
      Icon: Minus,
    },
  }[data.trend];

  const TrendIcon = trendConfig.Icon;
  const generatedAt = data.generated_at
    ? new Date(data.generated_at).toLocaleString("de-DE", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : null;

  const formattedSupport =
    data.support_level !== null
      ? formatCurrency(data.support_level, baseCurrency, displayCurrency, fxRate)
      : "Nicht verfügbar";

  const formattedResistance =
    data.resistance_level !== null
      ? formatCurrency(data.resistance_level, baseCurrency, displayCurrency, fxRate)
      : "Nicht verfügbar";

  return (
    <section
      aria-label={`Technischer Chartcheck für ${symbol}`}
      className="rounded-2xl border border-slate-800 bg-slate-900 p-5 shadow-xl space-y-4"
    >
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
          <Activity className="h-4 w-4 text-indigo-400" aria-hidden="true" />
          Technischer Chartcheck
          <span className="text-xs font-medium text-slate-400">({symbol})</span>
        </h2>

        <div className="flex flex-wrap items-center gap-2">
          {generatedAt && (
            <span
              className="text-[11px] text-slate-400"
              title="Stand des technischen Chartchecks"
            >
              Stand: {generatedAt}
            </span>
          )}
          <button
            type="button"
            onClick={refresh}
            disabled={isRefreshing || isLoading}
            title="Chartcheck neu berechnen (Cache umgehen)"
            className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] text-slate-200 transition hover:bg-slate-700 hover:text-white disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3 w-3 ${isRefreshing ? "animate-spin text-indigo-400" : ""}`}
              aria-hidden="true"
            />
            Neu berechnen
          </button>
          <span
            aria-label={`Trend: ${trendConfig.label}`}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${trendConfig.classes}`}
          >
            <TrendIcon className="h-3.5 w-3.5" aria-hidden="true" />
            {trendConfig.label}
          </span>
        </div>
      </header>

      <div className="grid gap-4 md:grid-cols-2">
        <article className="rounded-xl border border-emerald-900/40 bg-emerald-950/15 p-4">
          <div className="flex items-center gap-2 text-xs font-medium text-emerald-300">
            <Shield className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Unterstützung (Support)</span>
          </div>
          <p className="mt-1.5 text-lg font-bold tabular-nums text-white">
            {formattedSupport}
          </p>
        </article>

        <article className="rounded-xl border border-rose-900/40 bg-rose-950/15 p-4">
          <div className="flex items-center gap-2 text-xs font-medium text-rose-300">
            <Target className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Widerstand (Resistance)</span>
          </div>
          <p className="mt-1.5 text-lg font-bold tabular-nums text-white">
            {formattedResistance}
          </p>
        </article>
      </div>

      <article className="rounded-xl border border-slate-800 bg-slate-950/40 p-4 space-y-1.5">
        <h3 className="text-xs font-semibold text-slate-200">
          Technische Einordnung
        </h3>
        <p className="text-xs leading-relaxed text-slate-300">{data.summary}</p>
      </article>

      {data.indicator_signals.length > 0 && (
        <article className="rounded-xl border border-slate-800 bg-slate-950/40 p-4 space-y-2.5">
          <h3 className="flex items-center gap-2 text-xs font-semibold text-slate-200">
            <BarChart3 className="h-4 w-4 text-indigo-400" aria-hidden="true" />
            Indikator-Signale
          </h3>
          <ul className="grid gap-2 md:grid-cols-2">
            {data.indicator_signals.map((signalText, index) => (
              <li
                key={`${signalText}-${index}`}
                className="flex items-start gap-2 rounded-lg border border-slate-800/80 bg-slate-900/70 px-3 py-2 text-xs leading-relaxed text-slate-200"
              >
                <span
                  aria-hidden="true"
                  className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-indigo-400"
                />
                <span>{signalText}</span>
              </li>
            ))}
          </ul>
        </article>
      )}
    </section>
  );
}
