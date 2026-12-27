"""Normalize broker rows once. A quote currency never identifies the holding."""
from datetime import datetime, timezone
from utils.formatting import money_value


def is_metal(pos):
    code = (pos.get("ticker") or "").upper()
    name = (pos.get("name") or "").lower().strip()
    figi = (pos.get("figi") or "").upper().split(":")[-1]
    return (any(x.startswith(("GLDRUB", "SLVRUB", "PLTRUB", "PLDRUB", "XAU", "XAG", "XPT", "XPD"))
                or x in {"GLD", "GOLD", "SILVER"} for x in (code, figi))
            or name.startswith(("золото", "серебро", "платина", "палладий", "gold", "silver")))


_RUB_ALIASES = {"RUB", "SUR", "RUR", "РУБ", "RUB000UTSTOM"}


def _is_rub_currency(pos: dict) -> bool:
    """True если позиция — рублёвый остаток (T-Bank RUB000UTSTOM, БКС RUB и т.п.)."""
    if (pos.get("instrumentType") or "").lower() != "currency":
        return False
    if is_metal(pos):
        return False
    for f in ("ticker", "figi", "isin"):
        v = (pos.get(f) or "").upper()
        if v in _RUB_ALIASES:
            return True
    name = (pos.get("name") or "").strip().lower()
    if name in ("rub", "рубль", "рубли", "российский рубль"):
        return True
    return False


def _portfolio_available(portfolio: dict) -> float:
    """Доступные РУБЛЁВЫЕ средства на счёте (₽).

    В отличие от totalAmountCurrencies (сумма ВСЕХ валют в ₽), берём только RUB —
    чтобы блок «Свободно на счетах» не смешивал USD/EUR/CNY.
    """
    amount = 0.0
    for pos in portfolio.get("positions", []):
        if not _is_rub_currency(pos):
            continue
        value = money_value(pos.get("currentValue"))
        if pos.get("currentValue") is None:
            qty = money_value(pos.get("quantity"))
            price = money_value(pos.get("currentPrice")) or 1.0
            value = qty * price
        amount += value
    return amount


def normalize(p, account, source, label):
    if not isinstance(p, dict) or not ("totalAmountPortfolio" in p or "positions" in p):
        raise ValueError("Нет данных портфеля")
    key = source + ":" + str(account["id"])
    name = account.get("name") or account.get("type") or "Счёт"
    common = dict(account_id=key, connection_id=source, connection_name=label)
    rows = []
    for pos in p.get("positions", []):
        kind = (pos.get("instrumentType") or "").lower()
        if kind in ("currency", "metal", "commodity", "money", "") and is_metal(pos):
            kind = "metal"
        qty = money_value(pos.get("quantity"))
        price = money_value(pos.get("currentPrice"))
        if _is_rub_currency(pos) and not price:
            price = 1.0
        value = (money_value(pos["currentValue"]) if pos.get("currentValue") is not None
                 else qty * price)
        figi = pos.get("figi", "")
        isin = pos.get("isin", "")
        rows.append(dict(common, instrumentType=kind, figi=figi, isin=isin,
                         name=pos.get("name") or isin or figi, ticker=pos.get("ticker", ""),
                         account_name=name, qty=qty, current_price=price, current_value=value,
                         day_delta=money_value(pos.get("dailyYield")),
                         alltime_delta=money_value(pos.get("expectedYield")),
                         nkd=money_value(pos.get("currentNkd")), logo_url=pos.get("logo_url") or ""))
    port = dict(common, name=name, total=money_value(p.get("totalAmountPortfolio")),
                available=_portfolio_available(p), day_delta=money_value(p.get("dailyYield")),
                alltime_delta=sum(r["alltime_delta"] for r in rows),
                updated_at=datetime.now(timezone.utc).isoformat(), stale=False)
    return port, rows


def bonds(rows):
    holdings, accrued = {}, {}
    for row in rows:
        if row["instrumentType"] != "bond" or not row["figi"] or row["qty"] <= 0:
            continue
        key = row["account_id"] + "|" + row["figi"]
        info = holdings.setdefault(key, dict(row, qty=0))
        info["qty"] += row["qty"]
        item = accrued.setdefault(key, dict(name=row["name"], isin=row["isin"], qty=0,
            account_id=row["account_id"], figi=row["figi"], nkd_per=row["nkd"],
            nkd_total=0, clean_price=row["current_price"]))
        item["qty"] += row["qty"]
        item["nkd_total"] += row["nkd"] * row["qty"]
    return holdings, accrued
