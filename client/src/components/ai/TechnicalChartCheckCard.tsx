"use client";

import {
  Activity,
  BarChart3,
  Minus,
  Shield,
  Target,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { fetchTechnicalCheck, TechnicalCheckResponse } from "@/lib/api";
import { formatCurrency, SupportedCurrency } from "@/lib/utils";
import { useAiAction } from "@/hooks/useAiAction";
import { AiWidgetShell } from "@/components/ai/AiWidgetShell";

interface TechnicalChartCheckCardProps {
  symbol: string;
  baseCurrency?: string;
  displayCurrency?: SupportedCurrency;
  fxRate?: number;
  lazy?: boolean;
}

export function TechnicalChartCheckCard({
  symbol,
  baseCurrency = "USD",
  displayCurrency = "USD",
  fxRate = 1.08,
  lazy = false,
}: TechnicalChartCheckCardProps) {
  const {
    containerRef,
    hasMounted,
    data,
    error,
    isLoading,
    isRefreshing,
    retry,
    refresh,
  } = useAiAction<TechnicalCheckResponse>({
    symbol,
    fetcher: fetchTechnicalCheck,
    fallbackErrorMessage: "Fehler beim Laden des technischen Chartchecks.",
    lazy,
  });

  const trendConfig = data
    ? {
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
      }[data.trend]
    : null;

  const badge = trendConfig ? (
    <span
      aria-label={`Trend: ${trendConfig.label}`}
      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${trendConfig.classes}`}
    >
      <trendConfig.Icon className="h-3.5 w-3.5" aria-hidden="true" />
      {trendConfig.label}
    </span>
  ) : null;

  const formattedSupport =
    data && data.support_level !== null
      ? formatCurrency(data.support_level, baseCurrency, displayCurrency, fxRate)
      : "Nicht verfügbar";

  const formattedResistance =
    data && data.resistance_level !== null
      ? formatCurrency(
          data.resistance_level,
          baseCurrency,
          displayCurrency,
          fxRate
        )
      : "Nicht verfügbar";

  return (
    <AiWidgetShell
      containerRef={containerRef}
      title="Technischer Chartcheck"
      symbol={symbol}
      icon={<Activity className="h-4 w-4 text-indigo-400" aria-hidden="true" />}
      hasMounted={hasMounted}
      isLoading={isLoading}
      isRefreshing={isRefreshing}
      hasData={Boolean(data)}
      error={error}
      generatedAt={data?.generated_at}
      badge={badge}
      onRetry={retry}
      onRefresh={refresh}
      refreshTitle="Chartcheck neu berechnen (Cache umgehen)"
      timestampTitle="Stand des technischen Chartchecks"
    >
      {data && (
        <>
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
            <p className="text-xs leading-relaxed text-slate-300">
              {data.summary}
            </p>
          </article>

          {data.indicator_signals.length > 0 && (
            <article className="rounded-xl border border-slate-800 bg-slate-950/40 p-4 space-y-2.5">
              <h3 className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                <BarChart3
                  className="h-4 w-4 text-indigo-400"
                  aria-hidden="true"
                />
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
        </>
      )}
    </AiWidgetShell>
  );
}
