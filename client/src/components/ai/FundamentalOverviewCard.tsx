"use client";

import {
  CheckCircle2,
  Scale,
  Shield,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import {
  fetchFundamentalOverview,
  FundamentalOverviewResponse,
} from "@/lib/api";
import { useAiAction } from "@/hooks/useAiAction";
import { AiWidgetShell } from "@/components/ai/AiWidgetShell";

interface FundamentalOverviewCardProps {
  symbol: string;
  lazy?: boolean;
}

export function FundamentalOverviewCard({
  symbol,
  lazy = false,
}: FundamentalOverviewCardProps) {
  const {
    containerRef,
    hasMounted,
    data,
    error,
    isLoading,
    isRefreshing,
    retry,
    refresh,
  } = useAiAction<FundamentalOverviewResponse>({
    symbol,
    fetcher: fetchFundamentalOverview,
    fallbackErrorMessage: "Fehler beim Laden der fundamentalen Übersicht.",
    lazy,
  });

  const valuationStyle = data
    ? {
        Undervalued: "border-emerald-800 bg-emerald-950/40 text-emerald-300",
        Fair: "border-blue-800 bg-blue-950/40 text-blue-300",
        Overvalued: "border-amber-800 bg-amber-950/40 text-amber-300",
      }[data.valuation_rating]
    : "";

  const badge = data ? (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${valuationStyle}`}
    >
      <Scale className="h-3.5 w-3.5" aria-hidden="true" />
      {data.valuation_rating === "Undervalued"
        ? "Unterbewertet"
        : data.valuation_rating === "Overvalued"
          ? "Überbewertet"
          : "Fair bewertet"}
    </span>
  ) : null;

  return (
    <AiWidgetShell
      containerRef={containerRef}
      title="Fundamentale Übersicht"
      symbol={symbol}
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
      timestampTitle="Stand der fundamentalen Analyse"
    >
      {data && (
        <>
          <div className="grid gap-4 md:grid-cols-2">
            <article className="rounded-xl border border-slate-800 bg-slate-950/40 p-4">
              <h3 className="mb-2 flex items-center gap-2 text-xs font-semibold text-slate-200">
                <TrendingUp
                  className="h-4 w-4 text-emerald-400"
                  aria-hidden="true"
                />
                Profitabilität
              </h3>
              <p className="text-xs leading-relaxed text-slate-300">
                {data.profitability_summary}
              </p>
            </article>
            <article className="rounded-xl border border-slate-800 bg-slate-950/40 p-4">
              <h3 className="mb-2 flex items-center gap-2 text-xs font-semibold text-slate-200">
                <Shield className="h-4 w-4 text-blue-400" aria-hidden="true" />
                Bilanzgesundheit
              </h3>
              <p className="text-xs leading-relaxed text-slate-300">
                {data.balance_sheet_health}
              </p>
            </article>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <article className="space-y-2 rounded-xl border border-emerald-900/50 bg-emerald-950/20 p-4">
              <h3 className="flex items-center gap-2 text-xs font-semibold text-emerald-400">
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                Stärken
              </h3>
              <ul className="space-y-2">
                {data.key_strengths.map((strength, index) => (
                  <li
                    key={`${strength}-${index}`}
                    className="text-xs leading-relaxed text-slate-300"
                  >
                    {strength}
                  </li>
                ))}
              </ul>
            </article>
            <article className="space-y-2 rounded-xl border border-rose-900/50 bg-rose-950/20 p-4">
              <h3 className="flex items-center gap-2 text-xs font-semibold text-rose-400">
                <TrendingDown className="h-4 w-4" aria-hidden="true" />
                Risiken
              </h3>
              <ul className="space-y-2">
                {data.key_risks.map((risk, index) => (
                  <li
                    key={`${risk}-${index}`}
                    className="text-xs leading-relaxed text-slate-300"
                  >
                    {risk}
                  </li>
                ))}
              </ul>
            </article>
          </div>
        </>
      )}
    </AiWidgetShell>
  );
}
