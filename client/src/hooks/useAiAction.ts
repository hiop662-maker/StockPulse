"use client";

import { useEffect, useRef, useState } from "react";

interface UseAiActionOptions<T> {
  symbol: string;
  fetcher: (
    symbol: string,
    signal: AbortSignal,
    forceRefresh: boolean
  ) => Promise<T>;
  fallbackErrorMessage: string;
  lazy?: boolean;
}

export function useAiAction<T>({
  symbol,
  fetcher,
  fallbackErrorMessage,
  lazy = false,
}: UseAiActionOptions<T>) {
  const [hasMounted, setHasMounted] = useState(false);
  const [isVisible, setIsVisible] = useState(!lazy);
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [retryCount, setRetryCount] = useState(0);

  const containerRef = useRef<HTMLElement | null>(null);
  const forceRefreshNextRequest = useRef(false);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  useEffect(() => {
    setHasMounted(true);
  }, []);

  // Optionales Lazy-Loading per IntersectionObserver zur Vermeidung paralleler 429-Bursts
  useEffect(() => {
    if (!lazy) {
      setIsVisible(true);
      return;
    }
    if (!hasMounted) return;

    if (typeof IntersectionObserver === "undefined") {
      setIsVisible(true);
      return;
    }

    setIsVisible(false);
    setData(null);
    setError(null);
    setIsLoading(true);

    const element = containerRef.current;
    if (!element) {
      setIsVisible(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setIsVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: "150px 0px" }
    );

    observer.observe(element);
    return () => observer.disconnect();
  }, [symbol, lazy, hasMounted]);

  useEffect(() => {
    if (!hasMounted || !isVisible) return;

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

    fetcherRef
      .current(symbol, controller.signal, forceRefresh)
      .then(setData)
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : fallbackErrorMessage);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoading(false);
          setIsRefreshing(false);
        }
      });

    return () => controller.abort();
  }, [symbol, retryCount, isVisible, hasMounted, fallbackErrorMessage]);

  const retry = () => {
    forceRefreshNextRequest.current = false;
    setIsVisible(true);
    setRetryCount((count) => count + 1);
  };

  const refresh = () => {
    forceRefreshNextRequest.current = true;
    setIsVisible(true);
    setRetryCount((count) => count + 1);
  };

  return {
    containerRef,
    hasMounted,
    data,
    error,
    isLoading,
    isRefreshing,
    retry,
    refresh,
  };
}
