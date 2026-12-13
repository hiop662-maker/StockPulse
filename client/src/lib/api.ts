const BASE_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api";

export interface StockQuote {
  symbol: string;
  name?: string;
  shortName?: string;
  currency: string;
  currentPrice?: number;
  current_price?: number;
  marketCap?: number;
  market_cap?: number;
  trailingPE?: number;
  pe_trailing?: number;
  forwardPE?: number;
  pe_forward?: number;
  fiftyTwoWeekLow?: number;
  fifty_two_week_low?: number;
  fiftyTwoWeekHigh?: number;
  fifty_two_week_high?: number;
  recommendationKey?: string;
  recommendation_key?: string;
}

export interface ChartPoint {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  [key: string]: any;
}

export interface ChatMessage {
  role: "user" | "assistant" | "system";
  content: string;
}

export interface AiAdvisorResponse {
  reply: string;
  symbol: string;
}

export async function fetchStockQuote(ticker: string): Promise<StockQuote> {
  const res = await fetch(`${BASE_URL}/market/quote/${ticker}`);
  if (!res.ok) throw new Error(`Fehler beim Laden der Kursdaten für ${ticker}`);
  return res.json();
}

export async function fetchStockHistory(
  ticker: string,
  period: string = "6mo"
): Promise<ChartPoint[]> {
  const res = await fetch(`${BASE_URL}/market/history/${ticker}?period=${period}`);
  if (!res.ok) throw new Error(`Fehler beim Laden der Historie für ${ticker}`);
  return res.json();
}

export async function fetchFxRate(pair: string = "EURUSD=X"): Promise<number> {
  try {
    const res = await fetch(`${BASE_URL}/market/fx/${pair}`);
    if (!res.ok) return 1.08;
    const data = await res.json();
    return data.rate ?? 1.08;
  } catch {
    return 1.08;
  }
}

export async function askAiAdvisor(
  symbol: string,
  question: string,
  history: ChatMessage[] = []
): Promise<AiAdvisorResponse> {
  const res = await fetch(`${BASE_URL}/ai/advisor`, {
    method: "POST",
    headers: getAuthHeaders(),
    body: JSON.stringify({
      symbol: symbol.toUpperCase(),
      question,
      history,
    }),
  });

if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || `Fehler bei der KI-Anfrage: ${res.statusText}`);
  }

  return res.json();
}

export async function streamAiAdvisor(
  symbol: string,
  question: string,
  history: ChatMessage[] = [],
  onChunk: (chunk: string) => void
): Promise<void> {
  const res = await fetch(`${BASE_URL}/ai/advisor/stream`, {
    method: "POST",
    headers: getAuthHeaders(),
    body: JSON.stringify({
      symbol: symbol.toUpperCase(),
      question,
      history,
    }),
  });

if (!res.ok || !res.body) {
    throw new Error(`Fehler bei der Streaming-Anfrage: ${res.statusText}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n\n");
    buffer = lines.pop() || "";

    for (const line of lines) {
      if (line.startsWith("data: ")) {
        const data = line.replace("data: ", "");
        if (data === "[DONE]") return;
        onChunk(data);
      }
    }
  }
}

export async function sendAiChatMessage(
  symbol: string,
  message: string,
  history: ChatMessage[] = [],
  onChunk: (chunk: string) => void,
  options?: {
    companyName?: string;
    signal?: AbortSignal;
  }
): Promise<void> {
  const res = await fetch(`${BASE_URL}/ai/chat`, {
    method: "POST",
    headers: getAuthHeaders(),
    signal: options?.signal,
    body: JSON.stringify({
      symbol: symbol.trim().toUpperCase(),
      company_name: options?.companyName,
      message,
      history,
      stream: true,
    }),
  });

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(
      errorData.detail || `Fehler bei der Ask-Pulse-Anfrage: ${res.statusText}`
    );
  }

  if (!res.body) {
    throw new Error("Keine Streaming-Antwort von Ask Pulse erhalten.");
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const events = buffer.split("\n\n");
    buffer = events.pop() || "";

    for (const event of events) {
      const dataLine = event
        .split("\n")
        .find((line) => line.startsWith("data: "));
      if (!dataLine) continue;

      const raw = dataLine.slice(6);
      if (raw === "[DONE]") return;

      try {
        const parsed = JSON.parse(raw) as { chunk?: string; error?: string };
        if (parsed.error) {
          throw new Error(parsed.error);
        }
        if (parsed.chunk) {
          onChunk(parsed.chunk);
        }
      } catch (err) {
        if (err instanceof SyntaxError) {
          onChunk(raw);
        } else {
          throw err;
        }
      }
    }
  }
}

export interface User {
  id: number;
  email: string;
  username?: string;
  avatar_url?: string;
  ai_features_enabled: boolean;
  has_custom_api_key?: boolean;
  api_key_last4?: string | null;
}

export interface UserApiKeyStatus {
  has_custom_api_key: boolean;
  api_key_last4: string | null;
  message: string;
}

export async function updateUserApiKey(
  token: string,
  apiKey: string
): Promise<UserApiKeyStatus> {
  const res = await fetch(`${BASE_URL}/auth/api-key`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ api_key: apiKey.trim() }),
  });

  if (!res.ok) {
    const error = await res.json().catch(() => ({}));
    throw new Error(
      error.detail || "Ungültiger Gemini-API-Key. Bitte überprüfe deine Eingabe."
    );
  }

  return res.json();
}

export async function deleteUserApiKey(
  token: string
): Promise<UserApiKeyStatus> {
  const res = await fetch(`${BASE_URL}/auth/api-key`, {
    method: "DELETE",
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  if (!res.ok) {
    const error = await res.json().catch(() => ({}));
    throw new Error(error.detail || "Fehler beim Entfernen des API-Keys.");
  }

  return res.json();
}

export async function updateSettingsApi(
  token: string,
  settings: { ai_features_enabled: boolean }
): Promise<User> {
  // Wichtig: Einheitlicher Präfix passend zu deinen anderen Auth-Endpunkten
  const res = await fetch(`${BASE_URL}/auth/settings`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(settings),
  });

  if (!res.ok) {
    const error = await res.json().catch(() => ({}));
    throw new Error(error.detail || "Fehler beim Speichern der Einstellungen.");
  }

  return res.json();
}

export interface AuthResponse {
  access_token: string;
  token_type: string;
  user: User;
}

export async function loginApi(email: string, password: string): Promise<AuthResponse> {
  const res = await fetch(`${BASE_URL}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.detail || "Login fehlgeschlagen");
  }
  return res.json();
}

export async function registerApi(
  email: string,
  password: string,
  username?: string
): Promise<AuthResponse> {
  const res = await fetch(`${BASE_URL}/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password, username: username || undefined }),
  });
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.detail || "Registrierung fehlgeschlagen");
  }
  return res.json();
}

export async function getMeApi(token: string): Promise<User> {
  const res = await fetch(`${BASE_URL}/auth/me`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  if (!res.ok) {
    throw new Error("Sitzung abgelaufen");
  }
  return res.json();
}

export async function updateProfileApi(
  token: string,
  data: { username?: string; avatar_url?: string }
): Promise<User> {
  const res = await fetch(`${BASE_URL}/auth/profile`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Fehler beim Aktualisieren des Profils.");
  }
  return res.json();
}

export async function changePasswordApi(
  token: string,
  data: { current_password: string; new_password: string }
): Promise<{ message: string }> {
  const res = await fetch(`${BASE_URL}/auth/password`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Fehler beim Ändern des Passworts.");
  }
  return res.json();
}

export interface StockSearchResult {
  symbol: string;
  name: string;
  exchange: string;
  type_disp: string;
}

export async function searchStocksApi(query: string): Promise<StockSearchResult[]> {
  if (!query.trim()) return [];
  const res = await fetch(`${BASE_URL}/stocks/search?q=${encodeURIComponent(query)}`);
  if (!res.ok) return [];
  return res.json();
}

// --- Watchlist Interfaces & Types (#21) ---

export interface WatchlistItem {
  id: number;
  user_id: number;
  symbol: string;
  added_at: string;
}

function getAuthHeaders(): HeadersInit {
  if (typeof window === "undefined") return { "Content-Type": "application/json" };
  const token = localStorage.getItem("stockpulse_token");

  return token
    ? {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      }
    : {
        "Content-Type": "application/json",
      };
}

// --- Watchlist API Calls (#21) ---

/**
 * Ruft alle Watchlist-Einträge des eingeloggten Nutzers ab.
 */
export async function fetchWatchlist(): Promise<WatchlistItem[]> {
  try {
    const res = await fetch(`${BASE_URL}/watchlist`, {
      headers: getAuthHeaders(),
    });

    if (res.status === 401) {
      return [];
    }

    if (!res.ok) {
      throw new Error(`Fehler beim Laden der Watchlist: ${res.statusText}`);
    }

    return await res.json();
  } catch (error) {
    console.error("fetchWatchlist error:", error);
    return [];
  }
}

/**
 * Fügt einen Ticker zur Watchlist des Nutzers hinzu.
 */
export async function addToWatchlist(symbol: string): Promise<WatchlistItem> {
  const cleanSymbol = symbol.trim().toUpperCase();
  const res = await fetch(`${BASE_URL}/watchlist/${cleanSymbol}`, {
    method: "POST",
    headers: getAuthHeaders(),
  });

  if (!res.ok) {
    const errorData = await res.json().catch(() => null);
    throw new Error(
      errorData?.detail || `Fehler beim Hinzufügen von ${cleanSymbol} zur Watchlist`
    );
  }

  return await res.json();
}

/**
 * Entfernt einen Ticker aus der Watchlist des Nutzers.
 */
export async function removeFromWatchlist(symbol: string): Promise<boolean> {
  const cleanSymbol = symbol.trim().toUpperCase();
  const res = await fetch(`${BASE_URL}/watchlist/${cleanSymbol}`, {
    method: "DELETE",
    headers: getAuthHeaders(),
  });

  if (!res.ok && res.status !== 404) {
    const errorData = await res.json().catch(() => null);
    throw new Error(
      errorData?.detail || `Fehler beim Entfernen von ${cleanSymbol} aus der Watchlist`
    );
  }

  return res.ok;
}

export interface WatchlistSummaryItem {
  id: number;
  symbol: string;
  name?: string;
  currency: string;
  current_price?: number | null;
  change_percent_24h?: number | null;
  sparkline_1mo: number[];
}

/**
 * Ruft die Watchlist inklusive aggregierter 24h-Preise und 1-Monats-Sparklines ab.
 */
export async function fetchWatchlistSummary(): Promise<WatchlistSummaryItem[]> {
  try {
    const res = await fetch(`${BASE_URL}/watchlist/summary`, {
      headers: getAuthHeaders(),
    });

    if (res.status === 401) {
      return [];
    }

    if (!res.ok) {
      throw new Error(`Fehler beim Laden der Watchlist-Summary: ${res.statusText}`);
    }

    return await res.json();
  } catch (error) {
    console.error("fetchWatchlistSummary error:", error);
    return [];
  }
}

export async function requestPasswordReset(email: string): Promise<{ message: string }> {
  const res = await fetch(`${BASE_URL}/auth/forgot-password`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email }),
  });

  const contentType = res.headers.get("content-type");
  if (!contentType || !contentType.includes("application/json")) {
    throw new Error(`Serverfehler (${res.status}): Endpunkt nicht erreichbar.`);
  }

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.detail || "Fehler beim Anfordern des Reset-Links.");
  }
  return data;
}

export async function resetPassword(
  token: string,
  new_password: string
): Promise<{ message: string }> {
  const res = await fetch(`${BASE_URL}/auth/reset-password`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token, new_password }),
  });

  const contentType = res.headers.get("content-type");
  if (!contentType || !contentType.includes("application/json")) {
    throw new Error(`Serverfehler (${res.status}): Endpunkt nicht erreichbar.`);
  }

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.detail || "Fehler beim Zurücksetzen des Passworts.");
  }
  return data;
}

export interface BullBearAnalysis {
  symbol: string;
  company_name: string;
  summary: string;
  risk_level: "Niedrig" | "Moderat" | "Erhöht" | "Hoch";
  bull_points: string[];
  bear_points: string[];
  disclaimer: string;
  generated_at?: string;
}

export interface FundamentalOverviewResponse {
  valuation_rating: "Undervalued" | "Fair" | "Overvalued";
  profitability_summary: string;
  balance_sheet_health: string;
  key_strengths: string[];
  key_risks: string[];
  generated_at?: string;
}

export async function fetchFundamentalOverview(
  symbol: string,
  signal: AbortSignal,
  forceRefresh: boolean = false
): Promise<FundamentalOverviewResponse> {
  const query = forceRefresh ? "?force_refresh=true" : "";
  const res = await fetch(
    `${BASE_URL}/ai/fundamental-overview/${encodeURIComponent(symbol.trim().toUpperCase())}${query}`,
    {
      headers: getAuthHeaders(),
      signal,
    }
  );

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(
      errorData.detail || "Fundamentale Übersicht konnte nicht geladen werden."
    );
  }
  return res.json();
}

export interface TechnicalCheckResponse {
  trend: "Bullish" | "Bearish" | "Neutral";
  support_level: number | null;
  resistance_level: number | null;
  summary: string;
  indicator_signals: string[];
  generated_at?: string;
}

export async function fetchTechnicalCheck(
  symbol: string,
  signal: AbortSignal,
  forceRefresh: boolean = false
): Promise<TechnicalCheckResponse> {
  const query = forceRefresh ? "?force_refresh=true" : "";
  const res = await fetch(
    `${BASE_URL}/ai/technical-check/${encodeURIComponent(symbol.trim().toUpperCase())}${query}`,
    {
      headers: getAuthHeaders(),
      signal,
    }
  );

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(
      errorData.detail || "Technischer Chartcheck konnte nicht geladen werden."
    );
  }
  return res.json();
}

export interface PeerGroupMoatResponse {
  moat_rating: "None" | "Narrow" | "Wide";
  moat_sources: string[];
  competitive_advantage_summary: string;
  top_peers: string[];
  generated_at?: string;
}

export async function fetchPeerGroupMoat(
  symbol: string,
  signal: AbortSignal,
  forceRefresh: boolean = false
): Promise<PeerGroupMoatResponse> {
  const query = forceRefresh ? "?force_refresh=true" : "";
  const res = await fetch(
    `${BASE_URL}/ai/peer-group-moat/${encodeURIComponent(symbol.trim().toUpperCase())}${query}`,
    {
      headers: getAuthHeaders(),
      signal,
    }
  );

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(
      errorData.detail || "Peer-Group- & Moat-Analyse konnte nicht geladen werden."
    );
  }
  return res.json();
}

export async function fetchBullBearAnalysis(
  symbol: string,
  forceRefresh: boolean = false,
  signal?: AbortSignal
): Promise<BullBearAnalysis> {
  const res = await fetch(`${BASE_URL}/ai/bull-bear`, {
    method: "POST",
    headers: getAuthHeaders(),
    body: JSON.stringify({
      symbol: symbol.trim().toUpperCase(),
      force_refresh: forceRefresh,
    }),
    signal,
  });

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.detail || "Bull/Bear Analyse konnte nicht geladen werden.");
  }
  return res.json();
}