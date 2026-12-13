import threading
import time
from typing import Any, Callable, Dict, Optional

TICKER_INFO_TTL_SECONDS = 120
MAX_CACHE_ENTRIES = 256

_INFO_CACHE: Dict[str, Dict[str, Any]] = {}
_LOCK = threading.Lock()


def get_or_fetch_ticker_info(
    symbol: str,
    fetcher: Callable[[], Dict[str, Any]],
    ttl_seconds: int = TICKER_INFO_TTL_SECONDS,
) -> Dict[str, Any]:
    """
    Liefert gecachte yfinance-Stammdaten (Ticker.info) oder ruft sie über `fetcher` ab.
    Reduziert redundante Yahoo-Finance-Requests bei parallelen KI-Widgets für dasselbe Symbol.
    """
    clean_symbol = symbol.strip().upper()
    now = time.time()

    with _LOCK:
        entry = _INFO_CACHE.get(clean_symbol)
        if entry and entry["expires_at"] > now:
            return dict(entry["data"])

    data = fetcher() or {}
    cached_copy = dict(data)

    with _LOCK:
        if len(_INFO_CACHE) >= MAX_CACHE_ENTRIES:
            expired_keys = [
                key
                for key, item in _INFO_CACHE.items()
                if item["expires_at"] <= now
            ]
            for key in expired_keys:
                _INFO_CACHE.pop(key, None)
            if len(_INFO_CACHE) >= MAX_CACHE_ENTRIES:
                oldest_key = min(
                    _INFO_CACHE,
                    key=lambda key: _INFO_CACHE[key]["expires_at"],
                )
                _INFO_CACHE.pop(oldest_key, None)

        _INFO_CACHE[clean_symbol] = {
            "data": cached_copy,
            "expires_at": time.time() + ttl_seconds,
        }

    return dict(cached_copy)


def clear_ticker_info_cache(symbol: Optional[str] = None) -> None:
    with _LOCK:
        if symbol:
            _INFO_CACHE.pop(symbol.strip().upper(), None)
        else:
            _INFO_CACHE.clear()
