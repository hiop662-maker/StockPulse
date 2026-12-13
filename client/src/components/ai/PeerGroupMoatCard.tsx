"use client";

import {
  ArrowUpRight,
  CheckCircle2,
  Landmark,
  Shield,
  ShieldCheck,
  ShieldOff,
  Users,
} from "lucide-react";
import { fetchPeerGroupMoat, PeerGroupMoatResponse } from "@/lib/api";
import { useAiAction } from "@/hooks/useAiAction";
import { AiWidgetShell } from "@/components/ai/AiWidgetShell";

interface PeerGroupMoatCardProps {
  symbol: string;
  onSelectPeer?: (peer: string) => void;
  lazy?: boolean;
}

export function PeerGroupMoatCard({
  symbol,
  onSelectPeer,
  lazy = false,
}: PeerGroupMoatCardProps) {
  const {
    containerRef,
    hasMounted,
    data,
    error,
    isLoading,
    isRefreshing,
    retry,
    refresh,
  } = useAiAction<PeerGroupMoatResponse>({
    symbol,
    fetcher: fetchPeerGroupMoat,
    fallbackErrorMessage:
      "Fehler beim Laden der Peer-Group- & Moat-Analyse.",
    lazy,
  });

  const moatConfig = data
    ? {
        Wide: {
          classes: "border-emerald-800 bg-emerald-950/40 text-emerald-300",
          label: "Wide Moat",
          Icon: ShieldCheck,
        },
        Narrow: {
          classes: "border-blue-800 bg-blue-950/40 text-blue-300",
          label: "Narrow Moat",
          Icon: Shield,
        },
        None: {
          classes: "border-slate-700 bg-slate-800/70 text-slate-300",
          label: "Kein Moat",
          Icon: ShieldOff,
        },
      }[data.moat_rating]
    : null;

  const badge = moatConfig ? (
    <span
      aria-label={`Moat-Bewertung: ${moatConfig.label}`}
      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${moatConfig.classes}`}
    >
      <moatConfig.Icon className="h-3.5 w-3.5" aria-hidden="true" />
      {moatConfig.label}
    </span>
  ) : null;

  return (
    <AiWidgetShell
      containerRef={containerRef}
      title="Peer Group & Moat"
      symbol={symbol}
      icon={<Landmark className="h-4 w-4 text-indigo-400" aria-hidden="true" />}
      hasMounted={hasMounted}
      isLoading={isLoading}
      isRefreshing={isRefreshing}
      hasData={Boolean(data)}
      error={error}
      generatedAt={data?.generated_at}
      badge={badge}
      onRetry={retry}
      onRefresh={refresh}
      timestampTitle="Stand der Peer-Group- & Moat-Analyse"
    >
      {data && (
        <>
          <article className="rounded-xl border border-slate-800 bg-slate-950/40 p-4 space-y-1.5">
            <h3 className="text-xs font-semibold text-slate-200">
              Wettbewerbsposition &amp; Burggraben
            </h3>
            <p className="text-xs leading-relaxed text-slate-300">
              {data.competitive_advantage_summary}
            </p>
          </article>

          <div className="grid gap-4 md:grid-cols-2">
            <article className="space-y-2.5 rounded-xl border border-slate-800 bg-slate-950/40 p-4">
              <h3 className="flex items-center gap-2 text-xs font-semibold text-emerald-400">
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                Moat-Quellen
              </h3>
              {data.moat_sources.length > 0 ? (
                <ul className="space-y-2">
                  {data.moat_sources.map((source, index) => (
                    <li
                      key={`${source}-${index}`}
                      className="flex items-start gap-2 text-xs leading-relaxed text-slate-300"
                    >
                      <span
                        aria-hidden="true"
                        className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400"
                      />
                      <span>{source}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-slate-400">
                  Keine nachhaltigen Burggraben-Quellen identifiziert.
                </p>
              )}
            </article>

            <article className="space-y-2.5 rounded-xl border border-slate-800 bg-slate-950/40 p-4">
              <h3 className="flex items-center gap-2 text-xs font-semibold text-indigo-400">
                <Users className="h-4 w-4" aria-hidden="true" />
                Direkte Wettbewerber (Peer Group)
              </h3>
              {data.top_peers.length > 0 ? (
                <div
                  className="flex flex-wrap gap-2"
                  role="list"
                  aria-label="Peer-Unternehmen"
                >
                  {data.top_peers.map((peer, index) => (
                    <button
                      key={`${peer}-${index}`}
                      type="button"
                      role="listitem"
                      onClick={() => onSelectPeer?.(peer)}
                      aria-label={`Wettbewerber ${peer} auswählen`}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-indigo-500/70 hover:bg-indigo-950/50 hover:text-white"
                    >
                      <span>{peer}</span>
                      <ArrowUpRight
                        className="h-3 w-3 text-indigo-400"
                        aria-hidden="true"
                      />
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-400">
                  Keine eindeutigen direkten Wettbewerber identifiziert.
                </p>
              )}
            </article>
          </div>
        </>
      )}
    </AiWidgetShell>
  );
}
