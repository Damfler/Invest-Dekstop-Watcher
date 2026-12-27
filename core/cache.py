"""
cache.py — сохранение и загрузка последних данных портфеля на диск.
При старте показываем кэш мгновенно, API загружается в фоне.
Максимальный возраст кэша — 24 часа.
"""
import json
import tempfile
import os
import sys
import logging
from datetime import datetime, timezone

log = logging.getLogger("stack.cache")

if getattr(sys, 'frozen', False):
    BASE_DIR = os.path.join(os.environ.get("APPDATA", os.path.dirname(sys.executable)), "Stack")
else:
    BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.makedirs(BASE_DIR, exist_ok=True)
CACHE_FILE    = os.path.join(BASE_DIR, "cache.json")
HISTORY_FILE  = os.path.join(BASE_DIR, "history.json")
MAX_AGE_H     = 24   # часов
MAX_HISTORY   = 5000  # макс. точек истории (~17 дней при 5-мин интервале)


def _atomic(path, payload):
    tmp = None
    try:
        with tempfile.NamedTemporaryFile("w", dir=os.path.dirname(path), delete=False,
                                         encoding="utf8") as f:
            tmp = f.name
            json.dump(payload, f, ensure_ascii=False, allow_nan=False)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, path)
        tmp = None
    finally:
        if tmp and os.path.exists(tmp):
            os.unlink(tmp)


def save_cache(portfolios: list, bond_events: list,
               bond_nkd: dict, positions_extra: list,
               bond_analytics: list = None, *, scope=None):
    """Сохраняет текущее состояние в cache.json."""
    def _dt(v):
        return v.isoformat() if isinstance(v, datetime) else v

    def _ev(e: dict) -> dict:
        return {**e, "date": _dt(e.get("date"))}

    def _ba(b: dict) -> dict:
        r = dict(b)
        if "maturity_date" in r and r["maturity_date"]:
            r["maturity_date"] = _dt(r["maturity_date"])
        return r

    payload = {
        "scope": scope,
        "saved_at":        datetime.now(timezone.utc).isoformat(),
        "portfolios":      portfolios,
        "bond_events":     [_ev(e) for e in bond_events],
        "bond_nkd":        bond_nkd,
        "positions_extra": positions_extra,
        "bond_analytics":  [_ba(b) for b in (bond_analytics or [])],
    }
    try:
        _atomic(CACHE_FILE, payload)
        log.debug("Кэш сохранён")
    except Exception as e:
        log.warning("Не удалось сохранить кэш: %s", e)


def save_history(points: list[dict]):
    """Сохраняет историю портфеля в отдельный файл (без лимита по возрасту)."""
    try:
        if not points:
            return
        # Keep a bounded history for each recent portfolio, including legacy rows.
        scope = points[-1].get("scope")
        others = [x for x in load_history() if isinstance(x, dict) and x.get("scope") != scope]
        _atomic(HISTORY_FILE, others[-4 * MAX_HISTORY:] + points[-MAX_HISTORY:])
    except Exception as e:
        log.warning("Не удалось сохранить историю: %s", e)


def load_history() -> list[dict]:
    """Загружает историю портфеля из файла."""
    if not os.path.exists(HISTORY_FILE):
        return []
    try:
        with open(HISTORY_FILE, encoding="utf-8") as f:
            rows = json.load(f)
            return rows[-5 * MAX_HISTORY:] if isinstance(rows, list) else []
    except Exception as e:
        log.warning("Ошибка чтения истории: %s", e)
        return []


def load_cache() -> dict | None:
    """
    Возвращает данные из кэша или None если кэш отсутствует / устарел.
    """
    if not os.path.exists(CACHE_FILE):
        return None
    try:
        with open(CACHE_FILE, encoding="utf-8") as f:
            data = json.load(f)

        saved_at = datetime.fromisoformat(data["saved_at"])
        age_h    = (datetime.now(timezone.utc) - saved_at).total_seconds() / 3600
        if age_h > MAX_AGE_H:
            log.info("Кэш устарел (%.1f ч > %d ч), игнорируем", age_h, MAX_AGE_H)
            return None

        # Восстанавливаем datetime в событиях и аналитике
        from utils.formatting import parse_ts
        for e in data.get("bond_events", []):
            if isinstance(e.get("date"), str):
                e["date"] = parse_ts(e["date"])
        for b in data.get("bond_analytics", []):
            if isinstance(b.get("maturity_date"), str):
                b["maturity_date"] = parse_ts(b["maturity_date"])

        log.info("Загружен кэш (возраст %.1f ч)", age_h)
        return data

    except Exception as e:
        log.warning("Ошибка чтения кэша: %s", e)
        return None
