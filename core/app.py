"""
app.py — главный класс StackTrayApp.
Координирует DataStore, MenuBuilder, иконки и фоновые потоки.
"""
import os
import sys
import threading
import time
import logging

import pystray

from utils import autostart
from version import APP_NAME
from ui.icons import (make_icon_normal, make_icon_warn, make_icon_crit)
from core.data_store import DataStore
from ui.menu import MenuBuilder
from utils.notifications import NotificationManager
from ui.window import DashboardWindow
from constants import (
    ALERT_NONE, ALERT_WARN, ALERT_CRIT,
    REFRESH_SECONDS, BOND_REFRESH_HOURS, BLINK_INTERVAL,
    WM_LBUTTONUP, WM_NOTIFY,
)

log = logging.getLogger("stack.app")


class StackTrayApp:
    def __init__(self, cfg: dict, store: DataStore):
        self._cfg        = cfg
        self._store      = store
        self._notif      = NotificationManager(cfg)
        self._refresh_lock = threading.Lock()
        self._refresh_running = False
        self._pending_calendar = False

        self._blink_state  = False
        self._blink_thread: threading.Thread | None = None

        self._icon: pystray.Icon | None = None
        self._dashboard = DashboardWindow(store, self._do_refresh, cfg)

        # MenuBuilder получает ссылки на действия приложения
        self._menu = MenuBuilder(store, {
            "toggle_mode":      self._toggle_mode,
            "refresh":          self._refresh_now,
            "quit":             self._quit,
            "toggle_autostart": self._toggle_autostart,
            "dismiss_warnings": self._dismiss_warnings,
            "toggle_bond_sort": self._toggle_bond_sort,
            "set_horizon":      self._set_horizon,
            "download_update":  self._start_update,
        }, cfg=cfg)

    # ──────────────────────────────────────────
    #  Действия из меню
    # ──────────────────────────────────────────
    def _toggle_mode(self, icon=None, item=None):
        self._store.toggle_mode()
        self._update_icon_and_tooltip()

    def _toggle_autostart(self, icon=None, item=None):
        autostart.toggle()

    def _dismiss_warnings(self, icon=None, item=None):
        self._store.dismiss_warnings()
        self._update_icon_and_tooltip()

    def _toggle_bond_sort(self, icon=None, item=None):
        self._store.toggle_bond_sort(self._cfg)

    def _set_horizon(self, days: int):
        self._store.set_horizon(days, self._cfg)
        threading.Thread(target=self._do_refresh,
                         kwargs={"force_bonds": True}, daemon=True).start()

    def _refresh_now(self, icon=None, item=None):
        threading.Thread(target=self._do_refresh, daemon=True).start()

    def _quit(self, icon=None, item=None):
        log.info("Выход...")
        self._store.save_to_cache()
        if self._icon:
            self._icon.stop()
        self._dashboard.request_quit()

    def _start_update(self, icon=None, item=None):
        threading.Thread(target=self._download_and_apply_update, daemon=True).start()

    def _download_and_apply_update(self):
        import os
        from utils.updater import download_update, apply_update
        with self._store._lock:
            info = dict(self._store.update_info)
        if not info or not info.get("available"):
            return
        log.info("Скачивание обновления v%s...", info.get("version", "?"))
        path = download_update(info["url"], info.get("asset_name", "Stack.exe"),
                               size=info.get("size"), digest=info.get("digest"))
        if path:
            log.info("Применение обновления, перезапуск...")
            self._store.save_to_cache()
            # os._exit завершает весь процесс из любого потока,
            # sys.exit работает только в главном потоке
            if apply_update(path, digest=info.get("digest")):
                os._exit(0)

    # ──────────────────────────────────────────
    #  Обновление данных
    # ──────────────────────────────────────────
    def _do_refresh(self, force_bonds: bool = False):
        with self._refresh_lock:
            if self._refresh_running:
                self._pending_calendar |= force_bonds
                return
            self._refresh_running = True
        while True:
            try:
                self._refresh_data(force_bonds)
            except Exception:
                with self._refresh_lock:
                    self._refresh_running = False
                raise
            with self._refresh_lock:
                if not self._pending_calendar:
                    self._refresh_running = False
                    return
                self._pending_calendar = False
                force_bonds = True

    def _refresh_data(self, force_bonds: bool = False):
        log.info("Обновление данных...")
        self._store.fetch_portfolio()
        log.info("Портфель обновлён: %s", self._store.last_update)

        need_bond = (
            force_bonds
            or self._store.last_bond_update is None
            or (
                __import__("datetime").datetime.now(
                    __import__("datetime").timezone.utc
                ) - self._store.last_bond_update
            ).total_seconds() > BOND_REFRESH_HOURS * 3600
        )
        if need_bond:
            self._store.fetch_bond_events()

        # Обогащение акций/ETF — после облигаций, без дублирования BondBy
        self._store._enrich_positions()

        # Обновляем уровень алерта
        al = self._store.compute_alert()
        with self._store._lock:
            self._store.alert_level = al

        # Уведомления
        s = self._store.snapshot()
        fresh = {p.get("account_id") for p in s["portfolios"] if not p.get("stale")}
        confirmed = [e for e in s["bond_events"] if not e.get("stale")
                     and (not s["error"] or e.get("account_id") in fresh)]
        if not s["error"] or confirmed:
            self._notif.fire(
                bond_events    = confirmed,
                dismissed      = s["dismissed"],
                portfolios     = [] if s["error"] else s["portfolios"],
                offer_warn_days = self._cfg.get("notify_offer_days", 2),
            )

        self._update_icon_and_tooltip()

        # Сохраняем кэш после каждого успешного обновления
        self._store.save_to_cache()

    def _refresh_loop(self):
        try:
            self._do_refresh(force_bonds=True)
        except Exception:
            log.exception("Ошибка первого обновления")
        while True:
            time.sleep(REFRESH_SECONDS)
            try:
                self._do_refresh()
            except Exception:
                log.exception("Ошибка обновления")

    # ──────────────────────────────────────────
    #  Иконка и тултип (не трогает меню!)
    # ──────────────────────────────────────────
    def _update_icon_and_tooltip(self):
        if not self._icon:
            return
        try:
            self._do_update_icon_and_tooltip()
        except Exception:
            log.debug("Ошибка обновления иконки", exc_info=True)

    def _do_update_icon_and_tooltip(self):

        s  = self._store.snapshot()
        al = s["alert_level"]
        mode = s["show_mode"]

        # Иконка
        if al == ALERT_CRIT:
            self._icon.icon = make_icon_crit(bright=True,
                                             use_custom=self._cfg.get("use_custom_icons", True))
            self._blink_state = True
            self._ensure_blink_thread()
        elif al == ALERT_WARN:
            self._icon.icon = make_icon_warn(use_custom=self._cfg.get("use_custom_icons", True))
        else:
            delta = sum(
                p["day_delta"] if mode == "day" else p["alltime_delta"]
                for p in s["portfolios"]
            ) if s["portfolios"] else 0
            self._icon.icon = make_icon_normal(
                0 if s["error"] else delta,
                use_custom=self._cfg.get("use_custom_icons", True),
            )

        # Тултип
        if s["error"]:
            tip = f"{APP_NAME} ⚠ {s['error']}"
        elif s["portfolios"]:
            from utils.formatting import fmt_total, fmt_money, fmt_date
            from utils.analytics import coupon_sum_horizon
            total = sum(p["total"] for p in s["portfolios"])
            delta = sum(
                p["day_delta"] if mode == "day" else p["alltime_delta"]
                for p in s["portfolios"]
            )
            mode_str = "сегодня" if mode == "day" else "за всё время"
            sign     = "+" if delta >= 0 else ""

            nkd_t = sum(v["nkd_total"] for v in s["bond_nkd"].values())
            nkd_tip = f"\n📎 НКД: {fmt_money(nkd_t)}" if nkd_t > 0 else ""

            coupons = [e for e in s["bond_events"] if e["type"] == "coupon"]
            coup_tip = ""
            if coupons:
                nxt = coupons[0]
                coup_tip = f"\n💰 Купон: {nxt['name']} — {fmt_date(nxt['date'])}"

            alert_tip = ""
            if al == ALERT_CRIT:
                alert_tip = "\n🚨 ОФЕРТА СЕГОДНЯ!"
            elif al == ALERT_WARN:
                alert_tip = f"\n⚠ Оферта через 1–{self._cfg.get('notify_offer_days',2)} дня!"

            tip = (f"{APP_NAME}\n{fmt_total(total)}\n"
                   f"{mode_str.capitalize()}: {sign}{delta:,.0f} ₽"
                   f"{nkd_tip}{coup_tip}{alert_tip}")
        else:
            tip = f"{APP_NAME} — загрузка…"

        self._icon.title = tip

    def _ensure_blink_thread(self):
        if self._blink_thread and self._blink_thread.is_alive():
            return
        self._blink_thread = threading.Thread(
            target=self._blink_loop, daemon=True)
        self._blink_thread.start()

    def _blink_loop(self):
        while True:
            time.sleep(BLINK_INTERVAL)
            al = self._store.compute_alert()
            if al != ALERT_CRIT:
                break
            self._blink_state = not self._blink_state
            if self._icon:
                self._icon.icon = make_icon_crit(
                    self._blink_state, self._cfg.get("use_custom_icons", True))

    # ──────────────────────────────────────────
    #  Запуск
    # ──────────────────────────────────────────
    def run(self):
        import webview as _webview
        log.info("Запуск %s Tray", APP_NAME)

        # Создаём окно дашборда ДО start() (скрытым).
        # pywebview требует минимум одно окно перед start().
        self._dashboard.create_window()

        # Иконка окна
        _icon_path = os.path.join(
            getattr(sys, '_MEIPASS', os.path.dirname(os.path.dirname(os.path.abspath(__file__)))),
            "assets", "icons", "icon.ico")
        if not os.path.exists(_icon_path):
            _icon_path = None

        # Главный поток = pywebview event loop.
        # func= запускается pywebview в фоновом потоке ПОСЛЕ старта GUI loop.
        _webview.start(func=self._background_init, icon=_icon_path)

    def _background_init(self):
        """Инициализация в фоновом потоке (вызывается pywebview после старта)."""
        log.info("_background_init вызван")
        # Создаём pystray Icon
        self._icon = pystray.Icon(
            name  = "Stack",
            icon  = make_icon_normal(0, self._cfg.get("use_custom_icons", True)),
            title = f"{APP_NAME} — загрузка…",
            menu  = pystray.Menu(self._menu),
        )

        # Monkey-patch: перехватываем ЛКМ на иконке трея.
        # pystray Win32 хранит обработчики в dict _message_handlers,
        # диспетчер вызывает их по ключу. Патчим запись в dict.
        _orig_on_notify = self._icon._message_handlers[WM_NOTIFY]
        def _patched_on_notify(wparam, lparam):
            if lparam == WM_LBUTTONUP:
                self._on_left_click()
                return 0
            return _orig_on_notify(wparam, lparam)
        self._icon._message_handlers[WM_NOTIFY] = _patched_on_notify

        # Refresh loop в отдельном потоке
        threading.Thread(target=self._refresh_loop, daemon=True).start()

        # Проверка обновлений в фоне
        if self._cfg.get("auto_update", True):
            threading.Thread(target=self._check_update, daemon=True).start()

        # pystray в своём потоке (run_detached), главный = webview
        self._icon.run_detached()
        from utils.updater import signal_ready
        signal_ready()

    def _check_update(self):
        """Проверяет обновления через GitHub Releases."""
        try:
            from utils.updater import check_for_update
            info = check_for_update()
            with self._store._lock:
                self._store.update_info = info
        except Exception as e:
            log.debug("Ошибка проверки обновлений: %s", e)
            with self._store._lock:
                self._store.update_info = {"available": False, "error": str(e)}

    def _on_left_click(self):
        self._dashboard.toggle()
