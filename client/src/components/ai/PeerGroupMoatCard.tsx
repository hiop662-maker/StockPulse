"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowUpRight,
  CheckCircle2,
  Landmark,
  RefreshCw,
  Shield,
  ShieldCheck,
  ShieldOff,
  Users,
} from "lucide-react";
import { fetchPeerGroupMoat, PeerGroupMoatResponse } from "@/lib/api";

interface PeerGroupMoatCardProps {
  symbol: string;
  onSelectPeer?: (peer: string) => void;
}

export function PeerGroupMoatCard({
  symbol,
  onSelectPeer,
}: PeerGroupMoatCardProps) {
  const [hasMounted, setHasMounted] = useState(false);
  const [data, setData] = useState<PeerGroupMoatResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const forceRefreshNextRequest = useRef(false);

  useEffect(() => {
    setHasMounted(true);
  }, []);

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

    fetchPeerGroupMoat(symbol, controller.signal, forceRefresh)
      .then(setData)
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setError(
            err instanceof Error
              ? err.message
              : "Fehler beim Laden der Peer-Group- & Moat-Analyse."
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

  // Initialer Skeleton-State verhindert Hydration-Mismatches beim SSR
  if (!hasMounted || (isLoading && !data)) {
    return (
      <section
        aria-label="Peer Group & Moat Analyse wird geladen"
        aria-busy="true"
        className="min-h-[220px] animate-pulse rounded-2xl border border-slate-800 bg-slate-900 p-5 space-y-4"
      >
        <div className="h-4 w-52 rounded bg-slate-800" />
        <div className="h-3 w-full rounded bg-slate-800" />
        <div className="grid gap-3 md:grid-cols-2">
          <div className="h-20 rounded-xl bg-slate-800/70" />
          <div className="h-20 rounded-xl bg-slate-800/70" />
        </div>
      </section>
    );
  }

  if (error) {
    return (
      <section
        aria-label="Peer Group & Moat"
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

  const moatConfig = {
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
  }[data.moat_rating];

  const MoatIcon = moatConfig.Icon;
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
      aria-label={`Peer Group & Moat Analyse für ${symbol}`}
      className="rounded-2xl border border-slate-800 bg-slate-900 p-5 shadow-xl space-y-4"
    >
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
          <Landmark className="h-4 w-4 text-indigo-400" aria-hidden="true" />
          <span>Peer Group &amp; Moat</span>
          <span className="text-xs font-medium text-slate-400">({symbol})</span>
        </h2>

        <div className="flex flex-wrap items-center gap-2">
          {generatedAt && (
            <span
              className="text-[11px] text-slate-400"
              title="Stand der Peer-Group- & Moat-Analyse"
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
            aria-label={`Moat-Bewertung: ${moatConfig.label}`}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${moatConfig.classes}`}
          >
            <MoatIcon className="h-3.5 w-3.5" aria-hidden="true" />
            {moatConfig.label}
          </span>
        </div>
      </header>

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
            <div className="flex flex-wrap gap-2" role="list" aria-label="Peer-Unternehmen">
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
                  <ArrowUpRight className="h-3 w-3 text-indigo-400" aria-hidden="true" />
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
    </section>
  );
}
