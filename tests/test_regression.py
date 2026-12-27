import json
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import Mock, patch

from api.bcs_client import BCSAPI
from api.client import TBankAPIError
from core import config, cache
from core.data_store import DataStore
from core.portfolio import normalize, _portfolio_available
from ui.window import _DashboardAPI
from ui.wizard import needs_wizard
from utils import analytics, moex_iss, updater


def money(n, currency="rub"):
    return dict(units=n, nano=0, currency=currency)


def cash(ticker, qty, price):
    return dict(instrumentType="currency", ticker=ticker, quantity=money(qty),
                currentPrice=money(price), figi=ticker)


def client(*rows):
    api = Mock()
    api.get_accounts.return_value = [dict(id="bcs-main")]
    api.get_portfolio.return_value = dict(totalAmountPortfolio=money(12000), positions=list(rows))
    return api


class Regression(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.path = self.root / "config.json"
        patch.multiple(config, BASE_DIR=str(self.root), CONFIG_FILE=str(self.path),
                       DISMISSED_FILE=str(self.root/"dismissed")).start()
        patch.multiple(cache, CACHE_FILE=str(self.root/"cache"),
                       HISTORY_FILE=str(self.root/"history")).start()
        patch("core.data_store._dump_enabled", return_value=False).start()
        self.addCleanup(patch.stopall)
        self.tomorrow = datetime.now(timezone.utc) + timedelta(days=1)

    def test_damaged_bcs_config_is_untouched(self):
        raw = '{"connections":[{"broker":"bcs","token":"synthetic_bcs_123"}] x}'
        self.path.write_text(raw)
        with self.assertRaises(config.InvalidConfig), patch("builtins.print") as out:
            config.load_config()
        out.assert_not_called()
        self.assertEqual(self.path.read_text(), raw)

    def test_env_not_persisted_and_disabled_recovery(self):
        (self.root/".env").write_text("TBANK_TOKEN=synthetic_env_only")
        cfg = config.load_config()
        ui = _DashboardAPI(Mock(), Mock(), cfg)
        ui.set_theme("light")
        self.assertNotIn("synthetic_env_only", self.path.read_text(encoding="utf8"))
        ui.toggle_connection(0)
        self.assertTrue(needs_wizard(config.load_config()))

    def test_secret_migration_and_broker_binding(self):
        self.path.write_text('{"connections":[{"broker":"bcs","token":"synthetic_original"}]}')
        settings = config.load_config()
        self.assertEqual(settings["connections"][0]["token"], "synthetic_original")
        raw = self.path.read_text(encoding="utf8")
        self.assertNotIn("synthetic_original", raw)
        self.assertIn("protected_token", raw)
        env = self.root/".env"
        env.write_text("BCS_REFRESH_TOKEN=synthetic_override")
        config.save_config(config.load_config())
        env.unlink()
        self.assertEqual(config.load_config()["connections"][0]["token"], "synthetic_original")
        self.path.write_text(raw.replace('"bcs"', '"tbank"'), encoding="utf8")
        with self.assertRaises(config.InvalidConfig):
            config.load_config()

    def test_failed_encryption_preserves_file(self):
        config.load_config()
        original = self.path.read_bytes()
        with patch.object(config, "seal", side_effect=OSError()), self.assertRaises(OSError):
            config.save_config(dict(connections=[dict(broker="bcs", token="demo")]))
        self.assertEqual(self.path.read_bytes(), original)

    def test_invalid_numbers(self):
        self.path.write_text('{"connections":[],"notify_offer_days":"bad","bond_horizon_days":null}')
        self.assertEqual(config.load_config()["bond_horizon_days"], 365)

    def test_gold_and_fx_are_never_ruble_cash_even_after_restart(self):
        for ticker in ("GLDRUB_TOM", "XAU", "GLDRUB_TOD", "SLVRUB_TOM", "GOLD"):
            with self.subTest(ticker=ticker):
                api = client(cash("CNY", 100, 12), cash(ticker, 2, 5000), cash("RUB000UTSTOM", 800, 1))
                store = DataStore([("a",api)], {})
                store.fetch_portfolio()
                store.save_to_cache()
                for obj in (store, DataStore([("a",api)], {})):
                    self.assertEqual(obj.portfolios[0]["available"], 800)
                    self.assertEqual(obj.positions_extra[1]["instrumentType"], "metal")
                    self.assertEqual(obj.positions_extra[1]["current_value"], 10000)
                    self.assertEqual(obj.portfolios[0]["total"], 12000)

    def test_bcs_aggregate_cash_is_not_a_ruble_balance(self):
        api = BCSAPI.__new__(BCSAPI)
        api._resolve_instrument = Mock(return_value=None)
        raw = dict(summary=dict(totalValue=10100, cash=10100), positions=[
            dict(ticker="GLDRUB_TOM", quantity=2, marketValue=10000, instrumentType="CURRENCY")])
        api._get = Mock(side_effect=[raw, dict(moneyLimits=[
            dict(currency="RUB", quantity=100), dict(currency="XAU", quantity=2)])])
        result = api.get_portfolio("bcs-main")
        self.assertEqual(_portfolio_available(result), 100)
        self.assertEqual(normalize(result, dict(id="1"), "A", "B")[1][0]["instrumentType"], "metal")

    def test_two_bcs_connections_isolated_and_scope_invalidated(self):
        apis = [("a",client(cash("RUB",100,1))), ("b",client(cash("RUB",200,1)))]
        cfg = dict(connections=[dict(connection_id=k,name="same") for k,_ in apis])
        store = DataStore(apis, cfg)
        store.fetch_portfolio()
        store.save_to_cache()
        ports = DataStore(apis, cfg).portfolios
        self.assertEqual([p["available"] for p in ports], [100,200])
        self.assertNotEqual(ports[0]["account_id"], ports[1]["account_id"])
        one = DataStore(apis[:1], cfg)
        self.assertFalse(one.portfolios)
        self.assertFalse(one.portfolio_history)

    def test_partial_and_full_outage_then_empty(self):
        api = client()
        api.get_accounts.return_value = [dict(id=str(n)) for n in range(3)]
        store = DataStore([("demo",api)], {})
        store.fetch_portfolio()
        store.save_to_cache()
        api.get_portfolio.reset_mock()
        p = dict(totalAmountPortfolio=money(10))
        api.get_portfolio.side_effect = [p, TBankAPIError("offline"), p]
        store.fetch_portfolio()
        self.assertEqual(api.get_portfolio.call_count,3)
        self.assertEqual([p["stale"] for p in store.portfolios], [False, True, False])
        api.get_accounts.side_effect = TBankAPIError("offline")
        store.fetch_portfolio()
        self.assertEqual(len(store.portfolios),3)
        self.assertTrue(all(x["stale"] for x in store.portfolios))
        api.get_accounts.side_effect = None
        api.get_accounts.return_value = []
        store.fetch_portfolio()
        self.assertFalse(store.portfolios)

    def test_expired_offer(self):
        s = DataStore([], {})
        s.bond_events = [dict(type="offer", isin="X", date=self.tomorrow-timedelta(days=3))]
        self.assertEqual(s.compute_alert(), 0)

    def test_no_fake_ytm_and_calendar_retry(self):
        api = client()
        api.get_bond_by_figi.return_value = dict(nominal=money(1000), maturityDate=self.tomorrow.isoformat())
        api.get_bond_coupons.return_value = [dict(couponDate=self.tomorrow.isoformat(),payOneBond=money(10))]
        s = DataStore([("a",api)], {})
        s.bond_positions = {"X":dict(name="X",qty=1)}
        s.bond_nkd = {"X":dict(clean_price=0,nkd_per=7)}
        s.fetch_bond_events()
        self.assertEqual(s.bond_analytics[0]["current_price"],0)
        api.get_bond_coupons.side_effect = OSError()
        s.fetch_bond_events()
        self.assertTrue(s.calendar_error)
        self.assertIsNone(s.last_bond_update)
        self.assertTrue(any(e.get("stale") for e in s.bond_events))
        api.get_bond_coupons.side_effect = None
        api.get_bond_coupons.return_value = []
        s.fetch_bond_events()
        self.assertFalse(s.calendar_error)
        self.assertEqual([e["type"] for e in s.bond_events], ["maturity"])

    def test_mixed_currency(self):
        events = [dict(type="coupon",date=self.tomorrow,amount=n,qty=2,currency=c)
                  for n,c in [(100,"RUR"), (5,"usd"),(9,"")]]
        self.assertEqual(analytics.coupon_totals(events,30), {"RUB":200,"USD":10,"?":18})
        self.assertEqual(analytics.coupon_sum_horizon(events,30),200)

    def test_amortization_not_coupon(self):
        d = self.tomorrow.date().isoformat()
        raw = dict(coupons=dict(columns=["coupondate","value"],data=[[d,20]]),
                   amortizations=dict(columns=["amortdate","value"],data=[[d,500]]))
        with patch.object(moex_iss,"_get",return_value=raw):
            values = moex_iss.bond_coupons("X",from_dt=datetime.now(),to_dt=self.tomorrow)
        api = client()
        api.get_bond_by_figi.return_value = {"name":"demo"}
        api.get_bond_coupons.return_value = values
        store = DataStore([("a",api)],{})
        store.bond_positions = {"X":dict(name="X",qty=1)}
        store.fetch_bond_events()
        self.assertEqual({e["type"]:e["amount"] for e in store.bond_events},
                         {"coupon":20,"amortization":500})

    def test_calendar_months(self):
        with patch("utils.analytics.datetime") as clock:
            clock.now.return_value = datetime(2026,1,31,tzinfo=timezone.utc)
            self.assertEqual(len(set(analytics.monthly_coupon_flow([],12))),12)

    def test_digest_required(self):
        with patch.object(updater.requests,"get") as get:
            self.assertIsNone(updater.download_update("https://example.test/Stack.exe"))
            get.assert_not_called()

    def test_atomic_history(self):
        cache.save_history([dict(value=5)])
        with patch.object(cache.os,"replace",side_effect=OSError()):
            cache.save_history([])
        self.assertEqual(cache.load_history(),[dict(value=5)])

    def test_xlsx_uses_broker_valuation(self):
        from openpyxl import load_workbook
        store = Mock()
        store.snapshot.return_value = dict(positions_extra=[dict(qty=2,current_price=10,current_value=21)])
        with patch("ui.window.__file__", str(self.root/"window.py")):
            path = _DashboardAPI(store,Mock(),{}).export_xlsx()
        book = load_workbook(path)
        self.assertEqual(book.active["G2"].value,21)
        self.assertEqual(book.active["K2"].value,"=E2*F2")
        book.close()

    def test_matching_history_survives_other_connection(self):
        a,b = client(),client()
        for key, api in [("a",a),("b",b)]:
            s = DataStore([(key,api)],{})
            s.fetch_portfolio()
            s.save_to_cache()
        self.assertEqual(len(DataStore([("a",a)],{}).portfolio_history),1)

    def test_calendar_separates_same_named_connections(self):
        pos = dict(instrumentType="bond",figi="X",quantity=money(2),currentPrice=money(900))
        apis = [("a",client(pos)),("b",client(pos))]
        for i,(_,api) in enumerate(apis):
            api.get_bond_by_figi.return_value = dict(name="demo",nominal=money(1000))
            api.get_bond_coupons.return_value = [dict(couponDate=self.tomorrow.isoformat(),
                                                    payOneBond=money(i+1))]
        cfg = dict(connections=[dict(connection_id=k,name="same") for k,_ in apis])
        s = DataStore(apis,cfg)
        s.fetch_portfolio()
        with patch("core.data_store._time.sleep"):
            s.fetch_bond_events()
        self.assertEqual({e["account_id"]:e["amount"] for e in s.bond_events},
                         {"a:bcs-main":1,"b:bcs-main":2})

    def test_unsigned_download_requires_matching_release_digest(self):
        import hashlib
        data = b"MZtest"
        reply = Mock()
        url = "https://example.test/Stack.exe"
        digest = "sha256:" + hashlib.sha256(data).hexdigest()
        with patch.object(updater.sys, "frozen", True, create=True), \
                patch.object(updater, "_UPDATE_DIR", str(self.root)), \
                patch.object(updater.requests, "get", return_value=reply):
            reply.iter_content.return_value = [b"MZfake"]
            self.assertIsNone(updater.download_update(url, size=len(data), digest=digest))
            self.assertFalse(list(self.root.glob("*.exe")))
            reply.iter_content.return_value = [data]
            path = updater.download_update(url, size=len(data), digest=digest)
            self.assertEqual(Path(path).read_bytes(), data)
