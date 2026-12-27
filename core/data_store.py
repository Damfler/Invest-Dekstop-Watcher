"""
data_store.py — загрузка данных из API и хранение в памяти.
Вся работа с API происходит здесь; menu.py только читает.
"""
import logging
import threading
from datetime import datetime, timezone, timedelta

from api.endpoints import LOGO_CDN
from utils.formatting import money_value, parse_ts, days_until, alert_key
from utils.api_dump import dump_call as _dump_call, enabled as _dump_enabled
import time as _time
from core.cache import save_cache, load_cache, save_history, load_history
from core.config import load_dismissed, save_dismissed
from constants import ALERT_NONE, ALERT_WARN, ALERT_CRIT, API_BOND_PAUSE_SEC

log = logging.getLogger("tbank.data")


def _annual_coupon_from_bond(bond: dict) -> float:
    """Годовой купонный доход на 1 облигацию (₽)."""
    per_year = float(bond.get("couponQuantityPerYear", 0) or 0)
    per_coupon = money_value(bond.get("coupon"))
    if per_coupon > 0 and per_year > 0:
        return per_coupon * per_year
    nominal = money_value(bond.get("nominal")) or money_value(bond.get("initialNominal"))
    rate = bond.get("couponRate")
    if nominal > 0 and rate is not None:
        r = money_value(rate) if isinstance(rate, dict) else float(rate)
        return nominal * r / 100.0
    return 0.0


def _event_on_or_after_today(dt: datetime) -> bool:
    """Событие сегодня или в будущем (локальный календарь, как days_until)."""
    return days_until(dt) >= 0


def _calendar_holdings(positions: list[dict]) -> dict:
    holdings = {}
    for pos in positions:
        if pos.get("instrumentType") in ("bond", "share") and pos.get("figi"):
            key = (pos.get("account_id") or pos.get("connection_name", ""), pos["instrumentType"], pos["figi"])
            holdings[key] = holdings.get(key, 0) + pos.get("qty", 0)
    return holdings


from core.portfolio import normalize, bonds, _is_rub_currency, _portfolio_available
from core.cache import MAX_HISTORY
import hashlib


class DataStore:
    """
    Хранит все данные приложения и обновляет их в фоне.
    Потокобезопасен: все поля защищены _lock.
    menu.py берёт снапшот через snapshot() и работает с копией.
    """

    def __init__(self, apis: list, cfg: dict):
        # apis: list of (connection_id, api_instance)
        self._apis = apis
        self._api_by_id = {name: api for name, api in apis}
        connections = {c.get("connection_id"): c for c in cfg.get("connections", [])}
        self._labels = {k: connections.get(k, {}).get("name", k) for k, _ in apis}
        # Token changes (including .env overrides) invalidate prior account data.
        scope = sorted((k, c.get("broker"), bool(c.get("use_sandbox")), c.get("token"))
                       for k, _ in apis for c in [connections.get(k, {})])
        self._scope = hashlib.sha256(repr(scope).encode()).hexdigest()
        self.calendar_error = False
        self._cfg  = cfg
        self._lock = threading.Lock()

        # ── Данные портфеля
        self.portfolios:       list[dict] = []
        self.positions_extra:  list[dict] = []  # для аллокации и топ-муверов
        self.bond_positions:   dict       = {}   # figi → {name,isin,qty}
        self.bond_nkd:         dict       = {}   # figi → {nkd_per,nkd_total,qty,name,isin}
        self.bond_events:      list[dict] = []   # отсортированы по дате
        self.bond_analytics:   list[dict] = []   # для YTM

        # ── Статус
        self.last_update:      str              = "—"
        self.last_bond_update: datetime | None  = None
        self.error:            str | None       = None
        self.dismissed:        set              = load_dismissed()

        # ── Настройки меню
        self.show_mode:        str  = "day"      # "day" | "alltime"
        self.bond_horizon:     int  = cfg.get("bond_horizon_days", 365)
        self.bond_sort:        str  = cfg.get("bond_sort", "date")  # "date" | "amount"
        self.alert_level:      int  = ALERT_NONE

        # ── История портфеля
        self.portfolio_history: list[dict] = [x for x in load_history() if isinstance(x, dict) and x.get("scope") == self._scope and "ts" in x and "value" in x][-MAX_HISTORY:]
        self._last_history_ts: float = 0

        # ── Кэш данных инструментов (figi → {isin, name, ticker, logo_url})
        self._instrument_cache: dict = {}

        # ── Информация об обновлении
        self.update_info: dict = {}

        # Загружаем кэш при старте для мгновенного отображения
        self._load_from_cache()

    # ──────────────────────────────────────────
    #  Кэш
    # ──────────────────────────────────────────
    def _load_from_cache(self):
        data = load_cache()
        if not data or data.get("scope") != self._scope:
            return
        with self._lock:
            self.portfolios = [dict(p, stale=True) for p in data.get("portfolios", [])]
            self.bond_events = [dict(e, stale=True) for e in data.get("bond_events", []) if e.get("date")]
            self.bond_nkd        = data.get("bond_nkd", {})
            self.positions_extra = data.get("positions_extra", [])
            self.bond_positions, self.bond_nkd = bonds(self.positions_extra)
            self.bond_analytics  = data.get("bond_analytics", [])
            self.last_update     = "из кэша"
            # Пересчёт `available` по новой формуле (только RUB) из
            # positions_extra — старый кэш мог хранить сумму ВСЕХ валют.
            # Так пользователь не увидит USD/EUR в блоке «Доступно» до
            # первого свежего refresh.
            by_acc: dict[str, float] = {}
            for pos in self.positions_extra:
                if _is_rub_currency(pos):
                    acc = pos.get("account_id")
                    if acc:
                        by_acc[acc] = by_acc.get(acc, 0.0) + (pos.get("current_value") or 0.0)
            for port in self.portfolios:
                acc = port.get("account_id")
                if acc in by_acc:
                    port["available"] = by_acc[acc]
                elif self.positions_extra:
                    # Нашли какие-то позиции, но нет RUB на этом счёте — точно 0.
                    port["available"] = 0.0
                # если positions_extra пуст (совсем старый кэш) — не трогаем.
        log.info("Данные загружены из кэша")

    def save_to_cache(self):
        with self._lock:
            p   = list(self.portfolios)
            be  = list(self.bond_events)
            bn  = dict(self.bond_nkd)
            pe  = list(self.positions_extra)
            ba  = list(self.bond_analytics)
            ph  = list(self.portfolio_history)
            error = self.error
        if not error:
            save_cache(p, be, bn, pe, ba, scope=self._scope)
        save_history(ph)

    # ──────────────────────────────────────────
    #  Снапшот для menu.py (не держим lock)
    # ──────────────────────────────────────────
    def snapshot(self) -> dict:
        with self._lock:
            analytics = [dict(b, current_price=self.bond_nkd.get(b.get("key"), {}).get(
                "clean_price", b.get("current_price", 0))) for b in self.bond_analytics]
            return {
                "portfolios":      list(self.portfolios),
                "bond_events":     list(self.bond_events),
                "bond_nkd":        dict(self.bond_nkd),
                "positions_extra": list(self.positions_extra),
                "bond_analytics":  analytics,
                "last_update":     self.last_update,
                "error":           self.error,
                "calendar_error": self.calendar_error,
                "show_mode":       self.show_mode,
                "bond_horizon":    self.bond_horizon,
                "bond_sort":       self.bond_sort,
                "alert_level":     self.alert_level,
                "dismissed":       set(self.dismissed),
                "portfolio_history": [{"ts": x["ts"], "value": x["value"]} for x in self.portfolio_history],
                "update_info":       dict(self.update_info) if self.update_info else {},
            }

    # ──────────────────────────────────────────
    #  Загрузка портфеля
    # ──────────────────────────────────────────
    def fetch_portfolio(self):
        previous = self.snapshot()
        result, positions_all, errors = [], [], []

        def retain(source, exc, account=None):
            label = self._labels[source]
            errors.append(f"{label} · {account or 'все счета'} · {type(exc).__name__}")
            log.warning("Портфель %s недоступен (%s)", label, type(exc).__name__)
            key = source + ":" + str(account) if account is not None else None
            for port in previous["portfolios"]:
                if port.get("connection_id") != source or (key and port["account_id"] != key):
                    continue
                result.append(dict(port, stale=True))
                positions_all.extend(dict(row) for row in previous["positions_extra"]
                                     if row["account_id"] == port["account_id"])

        for source, api in self._apis:
            label = self._labels[source]
            try:
                accounts = api.get_accounts()
                if not isinstance(accounts, list) or not all(isinstance(a, dict) and a.get("id") for a in accounts):
                    raise ValueError("Неверный список счетов")
                if _dump_enabled():
                    _dump_call(broker=type(api).__name__, connection=label,
                               op="get_accounts", body=accounts)
            except Exception as exc:
                retain(source, exc)
                continue
            for account in accounts:
                try:
                    raw = api.get_portfolio(account["id"])
                    if _dump_enabled():
                        _dump_call(broker=type(api).__name__, connection=label,
                                   op="get_portfolio", body=raw)
                    port, rows = normalize(raw, account, source, label)
                except Exception as exc:
                    retain(source, exc, account.get("id", ""))
                    continue
                result.append(port)
                positions_all.extend(rows)

        for pos in positions_all:
            cached = self._instrument_cache.get((pos["connection_id"], pos["figi"]))
            if cached:
                for field in ("isin", "ticker", "logo_url"):
                    pos[field] = pos[field] or cached.get(field, "")
                if pos["name"] == pos["figi"]:
                    pos["name"] = cached.get("name", pos["name"])
        bond_pos, bond_nkd = bonds(positions_all)
        with self._lock:
            if _calendar_holdings(self.positions_extra) != _calendar_holdings(positions_all):
                self.last_bond_update = None
            self.portfolios = result
            self.bond_positions = bond_pos
            self.bond_nkd = bond_nkd
            self.positions_extra = positions_all
            if not errors:
                self.last_update = datetime.now().strftime("%H:%M:%S")
            self.error = "; ".join(errors) if errors else None

            # Записываем точку истории (раз в 5 минут)
            total_val = sum(p["total"] for p in result)
            now_ts = _time.time()
            if not errors and total_val > 0 and now_ts - self._last_history_ts >= 300:
                self.portfolio_history.append({
                    "ts": datetime.now(timezone.utc).isoformat(),
                    "value": total_val, "scope": self._scope,
                })
                del self.portfolio_history[:-MAX_HISTORY]
                self._last_history_ts = now_ts

    def _enrich_positions(self):
        """Обогащает акции/ETF/валюту (ISIN, тикер, логотип).
        Облигации — только в fetch_bond_events (один BondBy на бумагу)."""
        with self._lock:
            positions = [dict(p) for p in self.positions_extra]

        changed = False
        for pos in positions:
            figi = pos.get("figi", "")
            if not figi:
                continue
            cache_key = (pos.get("connection_id"), figi)
            with self._lock:
                if cache_key in self._instrument_cache:
                    continue
            # Обогащаем, если не хватает любого из: ISIN, имени, logo_url.
            # use_logos тут НЕ участвует — URL логотипа достаём всегда (один раз,
            # кэшируется), а покажет его JS или нет — решает фронт по своему флагу.
            needs = (
                not pos.get("isin")
                or pos.get("name") == figi
                or not pos.get("logo_url")
            )
            if not needs:
                continue

            itype = pos.get("instrumentType", "")
            if itype == "bond":
                continue

            conn_name = pos.get("connection_id") or pos.get("connection_name", "")
            api = self._api_by_id.get(conn_name) or self._apis[0][1]

            info = None
            try:
                info = api.get_instrument_by_figi(figi)
            except Exception:
                continue
            if not info:
                continue

            if not pos.get("isin"):
                pos["isin"] = info.get("isin", "")
            if not pos.get("ticker"):
                pos["ticker"] = info.get("ticker", "")
            if pos.get("name") == figi:
                pos["name"] = info.get("name", figi)
            logo_url = ""
            brand = info.get("brand", {})
            logo = brand.get("logoName", "") if brand else ""
            if logo:
                logo_id = logo.replace(".png", "").replace(".jpg", "")
                logo_url = LOGO_CDN.format(logo_id=logo_id)
                pos["logo_url"] = logo_url

            with self._lock:
                self._instrument_cache[cache_key] = {
                    "isin": pos.get("isin", ""), "name": pos.get("name", ""),
                    "ticker": pos.get("ticker", ""), "logo_url": logo_url,
                }
            changed = True

        if changed:
            with self._lock:
                self.positions_extra = positions

    # ──────────────────────────────────────────
    #  Загрузка событий облигаций
    # ──────────────────────────────────────────
    def fetch_bond_events(self):
        with self._lock:
            bond_pos = dict(self.bond_positions)
            bond_nkd = dict(self.bond_nkd)
            horizon  = self.bond_horizon

        now = datetime.now(timezone.utc)
        # Начало текущего дня (чтобы не пропустить сегодняшние купоны)
        today_start = now.replace(hour=0, minute=0, second=0, microsecond=0)
        horizon_dt = now + timedelta(days=horizon)
        events: list[dict] = []
        analytics: list[dict] = []

        from core.calendar_service import CalendarBatch
        batch = CalendarBatch(self.bond_events, today_start, horizon_dt)
        for i, (key, info) in enumerate(bond_pos.items()):
            figi = info.get("figi", key)
            account = info.get("account_id")
            name = info["name"]
            qty  = info["qty"]
            isin = info.get("isin", "")

            if i > 0:
                _time.sleep(API_BOND_PAUSE_SEC)

            conn_name = info.get("connection_name", "")
            api = self._api_by_id.get(info.get("connection_id", conn_name)) or self._apis[0][1]

            with self._lock:
                cache_key = (info.get("connection_id"), figi)
                cached = self._instrument_cache.get(cache_key)
            bond = batch.read(api.get_bond_by_figi, account, figi, qty, ("offer", "call", "maturity"))
            if bond:
                # Всегда берём настоящее имя и ticker из API
                real_name = bond.get("name") or name
                bond_ticker = bond.get("ticker", "")
                isin = bond.get("isin", "") or isin

                # Сохраняем в кэш
                logo_url = ""
                brand = bond.get("brand", {})
                logo = brand.get("logoName", "") if brand else ""
                if logo:
                    logo_id = logo.replace(".png", "").replace(".jpg", "")
                    logo_url = LOGO_CDN.format(logo_id=logo_id)
                with self._lock:
                    self._instrument_cache[cache_key] = {
                        "isin": isin, "name": real_name,
                        "ticker": bond_ticker, "logo_url": logo_url,
                    }
                name = real_name

                # Для YTM
                face_val = money_value(bond.get("nominal"))
                mat_ts   = parse_ts(bond.get("maturityDate"))
                ann_coupon = _annual_coupon_from_bond(bond)

                nkd_data = bond_nkd.get(key, {})
                cur_price = nkd_data.get("clean_price", 0)

                analytics.append({
                    "account_id": account, "key": key,
                    "name":           name,
                    "figi":           figi,
                    "isin":           isin,
                    "ticker":         bond_ticker,
                    "qty":            qty,
                    "face_value":     face_val,
                    "maturity_date":  mat_ts,
                    "annual_coupon":  ann_coupon,
                    "current_price":  cur_price,
                })
            elif cached:
                # Данные из кэша если API не ответил
                name = cached.get("name", name)
                bond_ticker = cached.get("ticker", "")
                isin = cached.get("isin", isin)
            else:
                bond_ticker = ""

            if bond:
                for ev_type, field in [("maturity", "maturityDate"),
                                       ("offer",    "putDate"),
                                       ("call",     "callDate")]:
                    dt = parse_ts(bond.get(field))
                    if dt and _event_on_or_after_today(dt) and dt <= horizon_dt:
                        events.append({
                            "account_id": account, "key": key, "type": ev_type, "name": name,
                            "connection_name": conn_name,
                            "isin": isin, "figi": figi,
                            "ticker": bond_ticker,
                            "date": dt,
                            "amount": (face_val or None) if ev_type == "maturity" else None,
                            "currency": (bond.get("nominal") or {}).get("currency", ""),
                            "amount_est": None, "qty": qty,
                        })

            coupons_raw = batch.read(api.get_bond_coupons, account, figi, qty,
                                     ("coupon", "amortization"), today_start, horizon_dt) or []
            for c in coupons_raw:
                dt = parse_ts(c.get("couponDate"))
                if not dt or not _event_on_or_after_today(dt) or dt > horizon_dt:
                    continue
                amount = money_value(c.get("payOneBond"))
                kind = c.get("kind", "coupon")
                events.append({
                    "type": kind, "account_id": account, "key": key,
                    "connection_name": conn_name,
                    "name":       name,
                    "isin":       isin,
                    "figi":       figi,
                    "ticker":     bond_ticker,
                    "date":       dt,
                    "amount":     amount or None,
                    "currency":   (c.get("payOneBond") or {}).get("currency", ""),
                    "amount_est": None,
                    "qty":        qty,
                })

        # ── Дивиденды по акциям ──────────────────────────
        with self._lock:
            share_positions = [p for p in self.positions_extra
                               if p.get("instrumentType") == "share" and p.get("figi")]

        shares = {}
        for pos in share_positions:
            key = (pos.get("account_id") or pos.get("connection_name", ""), pos["figi"])
            if key in shares:
                shares[key]["qty"] += pos.get("qty", 0)
            else:
                shares[key] = dict(pos)
        for (_, figi), pos in shares.items():
            conn_name = pos.get("connection_name", "")
            _time.sleep(0.2)
            if not self._apis:
                break
            api = self._api_by_id.get(pos.get("connection_id", conn_name)) or self._apis[0][1]
            try:
                divs = batch.read(api.get_dividends, pos.get("account_id"), figi,
                                  pos.get("qty", 0), ("dividend",), today_start, horizon_dt) or []
                for d in divs:
                    dt = parse_ts(d.get("paymentDate"))
                    if dt and _event_on_or_after_today(dt):
                        amount = money_value(d.get("dividendNet"))
                        events.append({
                            "type": "dividend", "account_id": pos.get("account_id"),
                            "connection_name": conn_name,
                            "name":       pos.get("name", figi),
                            "isin":       pos.get("isin", ""),
                            "figi":       figi,
                            "ticker":     pos.get("ticker", ""),
                            "date":       dt,
                            "amount":     amount,
                            "currency":   (d.get("dividendNet") or {}).get("currency", ""),
                            "amount_est": None,
                            "qty":        pos.get("qty", 0),
                        })
            except Exception as e:
                batch.failed = True
                log.debug("get_dividends(%s): %s", figi, e)

        # A redemption may also appear in the amortization schedule.
        redemptions = {(e.get("key"), e["date"].date()) for e in events + batch.retained
                       if e["type"] == "maturity"}
        events.extend(batch.retained)
        events = [e for e in events if e["type"] != "amortization" or
                  (e.get("key"), e["date"].date()) not in redemptions]
        events.sort(key=lambda e: e["date"])

        with self._lock:
            if horizon != self.bond_horizon:
                self.last_bond_update = None
                return
            self.calendar_error = batch.failed
            self.bond_events      = events
            self.bond_analytics   = analytics
            self.last_bond_update = None if batch.failed else datetime.now(timezone.utc)
            # Обновляем ISIN и имена в bond_positions и positions_extra
            # (GetPortfolio не возвращает ISIN/name, BondBy — возвращает)
            isin_map = {}  # figi → {isin, name}
            for a in analytics:
                if a["figi"] and a["isin"]:
                    isin_map[a["figi"]] = {"isin": a["isin"], "name": a["name"]}
                if a["key"] in self.bond_positions and a["isin"]:
                    self.bond_positions[a["key"]]["isin"] = a["isin"]

            for pos in self.positions_extra:
                info = isin_map.get(pos.get("figi"))
                if info:
                    if not pos["isin"]:
                        pos["isin"] = info["isin"]
                    if pos["name"] == pos["figi"]:
                        pos["name"] = info["name"]

    # ──────────────────────────────────────────
    #  Уровень алерта
    # ──────────────────────────────────────────
    def compute_alert(self) -> int:
        with self._lock:
            events    = list(self.bond_events)
            dismissed = set(self.dismissed)
            warn_days = self._cfg.get("notify_offer_days", 2)

        level = ALERT_NONE
        for e in events:
            if e.get("stale") or e["type"] not in ("offer", "call"):
                continue
            d   = days_until(e["date"])
            key = alert_key(e)
            if d == 0:
                return ALERT_CRIT
            if 1 <= d <= warn_days and key not in dismissed:
                level = ALERT_WARN
        return level

    # ──────────────────────────────────────────
    #  Действия пользователя
    # ──────────────────────────────────────────
    def toggle_mode(self):
        with self._lock:
            self.show_mode = "alltime" if self.show_mode == "day" else "day"

    def set_horizon(self, days: int, cfg: dict):
        from core.config import save_config
        save_config({**cfg, "bond_horizon_days": days})
        cfg["bond_horizon_days"] = days
        with self._lock:
            self.bond_horizon = days
            self.last_bond_update = None

    def toggle_bond_sort(self, cfg: dict):
        with self._lock:
            new_sort = "amount" if self.bond_sort == "date" else "date"
        from core.config import save_config
        save_config({**cfg, "bond_sort": new_sort})
        cfg["bond_sort"] = new_sort
        with self._lock:
            self.bond_sort = new_sort

    def dismiss_warnings(self):
        with self._lock:
            events    = list(self.bond_events)
            dismissed = self.dismissed
            warn_days = self._cfg.get("notify_offer_days", 2)
        for e in events:
            if e["type"] in ("offer", "call"):
                d = days_until(e["date"])
                if 1 <= d <= warn_days:
                    dismissed.add(alert_key(e))
        with self._lock:
            self.dismissed = dismissed
        save_dismissed(dismissed)
