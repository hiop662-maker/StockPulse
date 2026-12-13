"use client";

import { TrendingUp, TrendingDown, ShieldAlert, Sparkles } from "lucide-react";
import { fetchBullBearAnalysis, BullBearAnalysis } from "@/lib/api";
import { useAiAction } from "@/hooks/useAiAction";
import { AiWidgetShell } from "@/components/ai/AiWidgetShell";

interface BullBearCardProps {
  symbol: string;
  lazy?: boolean;
}

export function BullBearCard({ symbol, lazy = false }: BullBearCardProps) {
  const {
    containerRef,
    hasMounted,
    data,
    error,
    isLoading,
    isRefreshing,
    retry,
    refresh,
  } = useAiAction<BullBearAnalysis>({
    symbol,
    fetcher: (ticker, signal, forceRefresh) =>
      fetchBullBearAnalysis(ticker, forceRefresh, signal),
    fallbackErrorMessage: "Fehler beim Laden der Bull/Bear-Analyse.",
    lazy,
  });

  const riskBadgeStyle = data
    ? {
        Niedrig: "border-emerald-800 bg-emerald-950/40 text-emerald-300",
        Moderat: "border-blue-800 bg-blue-950/40 text-blue-300",
        Erhöht: "border-amber-800 bg-amber-950/40 text-amber-300",
        Hoch: "border-rose-800 bg-rose-950/40 text-rose-300",
      }[data.risk_level]
    : "";

  const badge = data ? (
    <span
      aria-label={`Risiko: ${data.risk_level}`}
      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${riskBadgeStyle}`}
    >
      <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
      <span>Risiko:</span>
      <span>{data.risk_level}</span>
    </span>
  ) : null;

  return (
    <AiWidgetShell
      containerRef={containerRef}
      title="KI Bull vs. Bear Case"
      symbol={symbol}
      displaySymbol={data?.symbol}
      icon={<Sparkles className="h-4 w-4 text-indigo-400" aria-hidden="true" />}
      hasMounted={hasMounted}
      isLoading={isLoading}
      isRefreshing={isRefreshing}
      hasData={Boolean(data)}
      error={error}
      generatedAt={data?.generated_at}
      badge={badge}
      onRetry={retry}
      onRefresh={refresh}
      timestampTitle="Stand der KI-Analyse"
    >
      {data && (
        <>
          <article className="rounded-xl border border-slate-800 bg-slate-950/40 p-4">
            <p className="text-xs leading-relaxed text-slate-300">
              {data.summary}
            </p>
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
                    <span
                      aria-hidden="true"
                      className="mt-0.5 font-bold text-emerald-400"
                    >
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
                    <span
                      aria-hidden="true"
                      className="mt-0.5 font-bold text-rose-400"
                    >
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
        </>
      )}
    </AiWidgetShell>
  );
}
