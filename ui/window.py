"""
window.py — всплывающее окно по левому клику.

HTML-дашборд в стиле T-Bank Invest через pywebview (Edge WebView2).
HTML загружается из файла dashboard.html через url=file:// для полной
интерактивности (inline html= блокирует JS-события в EdgeChromium).
"""
import threading
from copy import deepcopy
import logging
import json
import os
import math
from datetime import datetime

import webview as _webview

log = logging.getLogger("stack.window")

# PyInstaller onefile: ресурсы в sys._MEIPASS, иначе рядом со скриптом
import sys as _sys
_BASE_DIR  = getattr(_sys, '_MEIPASS', os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
_HTML_FILE = os.path.join(_BASE_DIR, "assets", "dashboard.html")
_NOTIFICATION_KEYS = frozenset((
    "coupon_today", "coupon_tomorrow", "dividend_today", "dividend_tomorrow",
    "maturity_today", "maturity_tomorrow", "offer_warn", "offer_crit", "portfolio_move",
))


# ──────────────────────────────────────────────────────────────────────────────
#  JS API для pywebview
# ──────────────────────────────────────────────────────────────────────────────
class _DashboardAPI:
    def __init__(self, store, refresh_callback, cfg):
        self._store   = store
        self._refresh = refresh_callback
        self._cfg     = cfg
        self._config_lock = threading.RLock()

    def get_data(self) -> str:
        s = self._store.snapshot()
        from utils.analytics import compute_portfolio_ytm
        for row in s.get("bond_analytics", []):
            row["ytm"] = compute_portfolio_ytm([row]) if row.get("annual_coupon") else None
        s["theme"] = self._cfg.get("theme", "system")
        s["use_logos"] = self._cfg.get("use_logos", False)
        s["bond_horizon_days"] = self._cfg.get("bond_horizon_days", 365)
        s["app_name"] = self._cfg.get("app_name", "")
        s["show_hints"] = self._cfg.get("show_hints", False)
        s["auto_update"] = self._cfg.get("auto_update", True)
        s["notifications"] = {key: bool(self._cfg.get("notifications", {}).get(key, False))
                              for key in _NOTIFICATION_KEYS}
        s["notify_offer_days"] = self._cfg.get("notify_offer_days", 2)
        s["notify_move_pct"] = self._cfg.get("notify_move_pct", 1.0)
        s["design"] = self._cfg.get("design", "classic")
        s["primary_color"] = self._cfg.get("primary_color", "#B8F34A")
        # dev-режим = запуск из исходников (python main.py).
        # В собранном .exe (sys.frozen=True) кнопка скриншота скрыта.
        s["dev_mode"] = not getattr(_sys, "frozen", False)
        from version import APP_VERSION, APP_NAME
        s["app_version"] = APP_VERSION
        s["app_brand"]   = APP_NAME
        def _serial(obj):
            if isinstance(obj, datetime):
                return obj.isoformat()
            if isinstance(obj, set):
                return list(obj)
            raise TypeError(f"Not serializable: {type(obj)}")
        return json.dumps(s, default=_serial, ensure_ascii=False)

    def refresh(self):
        threading.Thread(target=self._refresh, daemon=True).start()

    def open_url(self, url: str):
        import webbrowser
        webbrowser.open(url)

    def export_csv(self):
        """Экспорт портфеля в CSV."""
        s = self._store.snapshot()
        positions = s.get("positions_extra", [])
        if not positions:
            return "no_data"
        import time as _t
        # Разделитель табуляция — Excel не путает с датами
        sep = "\t"
        lines = [sep.join(["Название", "Тикер", "ISIN", "Тип", "Кол-во", "Цена", "Стоимость", "P&L день", "P&L всё время", "Счёт", "Цена × количество"])]
        for p in positions:
            qty = p.get("qty", 0)
            qty_s = str(qty) if isinstance(qty, int) or qty == int(qty) else f"{qty:.2f}"
            lines.append(sep.join([
                str(p.get("name", "")),
                str(p.get("ticker", "")),
                str(p.get("isin", "")),
                str(p.get("instrumentType", "")),
                qty_s,
                f"{p.get('current_price', 0):.2f}".replace(".", ","),
                f"{p.get('current_value', 0):.2f}".replace(".", ","),
                f"{p.get('day_delta', 0):.2f}".replace(".", ","),
                f"{p.get('alltime_delta', 0):.2f}".replace(".", ","),
                str(p.get("account_name", "")),
                f"{qty * p.get('current_price', 0):.2f}".replace(".", ","),
            ]))
        fname = f"tbank_positions_{_t.strftime('%Y%m%d_%H%M%S')}.csv"
        if getattr(_sys, 'frozen', False):
            desktop = os.path.join(os.environ.get("USERPROFILE", ""), "Desktop")
        else:
            desktop = os.path.dirname(os.path.abspath(__file__))
        fpath = os.path.join(desktop, fname)
        with open(fpath, "w", encoding="utf-8-sig") as f:
            f.write("\n".join(lines))
        return fpath

    def export_xlsx(self):
        """Экспорт портфеля в настоящий Excel .xlsx с формулами."""
        from openpyxl import Workbook
        from openpyxl.styles import Font, PatternFill, numbers
        import time as _t

        s = self._store.snapshot()
        positions = s.get("positions_extra", [])
        if not positions:
            return "no_data"

        wb = Workbook()

        # ── Лист "Позиции" ───────────────────────
        ws = wb.active
        ws.title = "Позиции"

        header_font = Font(bold=True, color="FFFFFF", name="Segoe UI", size=10)
        header_fill = PatternFill(start_color="1C1C1E", end_color="1C1C1E", fill_type="solid")
        money_fmt = '#,##0.00 "₽"'

        headers = ["Название", "Тикер", "ISIN", "Тип", "Кол-во", "Цена", "Стоимость", "P&L день", "P&L всё время", "Счёт", "Цена × количество"]
        widths = [30, 15, 15, 12, 10, 12, 15, 12, 15, 20, 22]
        for i, (h, w) in enumerate(zip(headers, widths), 1):
            cell = ws.cell(row=1, column=i, value=h)
            cell.font = header_font
            cell.fill = header_fill
            ws.column_dimensions[cell.column_letter].width = w

        for r, p in enumerate(positions, 2):
            ws.cell(row=r, column=1, value=p.get("name", ""))
            ws.cell(row=r, column=2, value=p.get("ticker", ""))
            ws.cell(row=r, column=3, value=p.get("isin", ""))
            ws.cell(row=r, column=4, value=p.get("instrumentType", ""))
            ws.cell(row=r, column=5, value=p.get("qty", 0))
            c = ws.cell(row=r, column=6, value=p.get("current_price", 0))
            c.number_format = money_fmt
            # Стоимость по данным брокера
            c = ws.cell(row=r, column=7)
            c.value = p.get("current_value", 0)
            c.number_format = money_fmt
            c = ws.cell(row=r, column=8, value=p.get("day_delta", 0))
            c.number_format = money_fmt
            c = ws.cell(row=r, column=9, value=p.get("alltime_delta", 0))
            c.number_format = money_fmt
            ws.cell(row=r, column=10, value=p.get("account_name", ""))
            ws.cell(row=r, column=11, value=f"=E{r}*F{r}").number_format = money_fmt

        # Строка итого
        tr = len(positions) + 2
        ws.cell(row=tr, column=1, value="ИТОГО").font = Font(bold=True)
        for col in [5, 7, 8, 9]:
            letter = ws.cell(row=1, column=col).column_letter
            c = ws.cell(row=tr, column=col)
            c.value = f"=SUM({letter}2:{letter}{tr-1})"
            c.font = Font(bold=True)
            if col != 5:
                c.number_format = money_fmt

        # ── Лист "Счета" ─────────────────────────
        ws2 = wb.create_sheet("Счета")
        portfolios = s.get("portfolios", [])
        headers2 = ["Счёт", "Итого", "P&L день", "P&L всё время"]
        for i, h in enumerate(headers2, 1):
            cell = ws2.cell(row=1, column=i, value=h)
            cell.font = header_font
            cell.fill = header_fill
        ws2.column_dimensions["A"].width = 25
        for col in "BCD":
            ws2.column_dimensions[col].width = 18

        for r, p in enumerate(portfolios, 2):
            ws2.cell(row=r, column=1, value=p.get("name", ""))
            c = ws2.cell(row=r, column=2, value=p.get("total", 0))
            c.number_format = money_fmt
            c = ws2.cell(row=r, column=3, value=p.get("day_delta", 0))
            c.number_format = money_fmt
            c = ws2.cell(row=r, column=4, value=p.get("alltime_delta", 0))
            c.number_format = money_fmt

        tr2 = len(portfolios) + 2
        ws2.cell(row=tr2, column=1, value="ИТОГО").font = Font(bold=True)
        for col_i, col_l in [(2, "B"), (3, "C"), (4, "D")]:
            c = ws2.cell(row=tr2, column=col_i)
            c.value = f"=SUM({col_l}2:{col_l}{tr2-1})"
            c.font = Font(bold=True)
            c.number_format = money_fmt

        # Сохранение
        fname = f"tbank_portfolio_{_t.strftime('%Y%m%d_%H%M%S')}.xlsx"
        if getattr(_sys, 'frozen', False):
            desktop = os.path.join(os.environ.get("USERPROFILE", ""), "Desktop")
        else:
            desktop = os.path.dirname(os.path.abspath(__file__))
        fpath = os.path.join(desktop, fname)
        wb.save(fpath)
        return fpath

    def export_excel(self):
        """Экспорт портфеля в Excel XML с формулами."""
        s = self._store.snapshot()
        positions = s.get("positions_extra", [])
        if not positions:
            return "no_data"

        xml = '<?xml version="1.0" encoding="UTF-8"?>\n'
        xml += '<?mso-application progid="Excel.Sheet"?>\n'
        xml += '<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"\n'
        xml += ' xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">\n'

        # Styles
        xml += '<Styles>\n'
        xml += '<Style ss:ID="Default"><Font ss:FontName="Segoe UI" ss:Size="10"/></Style>\n'
        xml += '<Style ss:ID="Header"><Font ss:FontName="Segoe UI" ss:Size="10" ss:Bold="1" ss:Color="#FFFFFF"/><Interior ss:Color="#1C1C1E" ss:Pattern="Solid"/></Style>\n'
        xml += '<Style ss:ID="Money"><NumberFormat ss:Format="#,##0.00"/></Style>\n'
        xml += '</Styles>\n'

        # Sheet: Positions
        xml += '<Worksheet ss:Name="Позиции">\n<Table>\n'
        # Column widths
        for w in [200, 80, 80, 60, 80, 100, 80, 80, 60, 120]:
            xml += f'<Column ss:Width="{w}"/>\n'

        # Header
        headers = ['Название', 'Тикер', 'ISIN', 'Тип', 'Кол-во', 'Цена', 'Стоимость', 'PnL день', 'PnL всё время', 'Счёт']
        xml += '<Row ss:StyleID="Header">\n'
        for h in headers:
            xml += f'<Cell><Data ss:Type="String">{h}</Data></Cell>\n'
        xml += '</Row>\n'

        # Data rows
        for i, p in enumerate(positions):
            row_num = i + 2  # 1-based, header is row 1
            xml += '<Row>\n'
            xml += f'<Cell><Data ss:Type="String">{_xml_esc(p.get("name", ""))}</Data></Cell>\n'
            xml += f'<Cell><Data ss:Type="String">{_xml_esc(p.get("ticker", ""))}</Data></Cell>\n'
            xml += f'<Cell><Data ss:Type="String">{_xml_esc(p.get("isin", ""))}</Data></Cell>\n'
            xml += f'<Cell><Data ss:Type="String">{_xml_esc(p.get("instrumentType", ""))}</Data></Cell>\n'
            xml += f'<Cell><Data ss:Type="Number">{p.get("qty", 0)}</Data></Cell>\n'
            xml += f'<Cell ss:StyleID="Money"><Data ss:Type="Number">{p.get("current_price", 0):.2f}</Data></Cell>\n'
            xml += f'<Cell ss:StyleID="Money" ><Data ss:Type="Number">{p.get("current_value", 0):.2f}</Data></Cell>\n'
            xml += f'<Cell ss:StyleID="Money"><Data ss:Type="Number">{p.get("day_delta", 0):.2f}</Data></Cell>\n'
            xml += f'<Cell ss:StyleID="Money"><Data ss:Type="Number">{p.get("alltime_delta", 0):.2f}</Data></Cell>\n'
            xml += f'<Cell><Data ss:Type="String">{_xml_esc(p.get("account_name", ""))}</Data></Cell>\n'
            xml += '</Row>\n'

        # Totals row with formulas
        n = len(positions)
        xml += '<Row>\n'
        xml += '<Cell><Data ss:Type="String">ИТОГО</Data></Cell>\n'
        xml += '<Cell/><Cell/><Cell/>\n'
        # SUM qty
        xml += f'<Cell ss:Formula="=SUM(R2C:R{n+1}C)"><Data ss:Type="Number">0</Data></Cell>\n'
        xml += '<Cell/>\n'
        # SUM value
        xml += f'<Cell ss:StyleID="Money" ss:Formula="=SUM(R2C:R{n+1}C)"><Data ss:Type="Number">0</Data></Cell>\n'
        # SUM P&L day
        xml += f'<Cell ss:StyleID="Money" ss:Formula="=SUM(R2C:R{n+1}C)"><Data ss:Type="Number">0</Data></Cell>\n'
        # SUM P&L alltime
        xml += f'<Cell ss:StyleID="Money" ss:Formula="=SUM(R2C:R{n+1}C)"><Data ss:Type="Number">0</Data></Cell>\n'
        xml += '<Cell/>\n'
        xml += '</Row>\n'

        xml += '</Table>\n</Worksheet>\n'

        # Sheet: Summary
        portfolios = s.get("portfolios", [])
        xml += '<Worksheet ss:Name="Счета">\n<Table>\n'
        xml += '<Column ss:Width="200"/><Column ss:Width="120"/><Column ss:Width="120"/><Column ss:Width="120"/>\n'
        xml += '<Row ss:StyleID="Header">'
        for h in ['Счёт', 'Итого', 'PnL день', 'PnL всё время']:
            xml += f'<Cell><Data ss:Type="String">{h}</Data></Cell>'
        xml += '</Row>\n'
        for p in portfolios:
            xml += '<Row>'
            xml += f'<Cell><Data ss:Type="String">{_xml_esc(p.get("name", ""))}</Data></Cell>'
            xml += f'<Cell ss:StyleID="Money"><Data ss:Type="Number">{p.get("total", 0):.2f}</Data></Cell>'
            xml += f'<Cell ss:StyleID="Money"><Data ss:Type="Number">{p.get("day_delta", 0):.2f}</Data></Cell>'
            xml += f'<Cell ss:StyleID="Money"><Data ss:Type="Number">{p.get("alltime_delta", 0):.2f}</Data></Cell>'
            xml += '</Row>\n'
        # Totals
        n2 = len(portfolios)
        xml += '<Row><Cell><Data ss:Type="String">ИТОГО</Data></Cell>'
        for col in range(3):
            xml += f'<Cell ss:StyleID="Money" ss:Formula="=SUM(R2C:R{n2+1}C)"><Data ss:Type="Number">0</Data></Cell>'
        xml += '</Row>\n'
        xml += '</Table>\n</Worksheet>\n'

        xml += '</Workbook>'

        # Save
        import time as _t
        fname = f"tbank_portfolio_{_t.strftime('%Y%m%d_%H%M%S')}.xml"
        if getattr(_sys, 'frozen', False):
            # .exe — сохраняем на рабочий стол
            desktop = os.path.join(os.environ.get("USERPROFILE", ""), "Desktop")
        else:
            desktop = os.path.dirname(os.path.abspath(__file__))
        fpath = os.path.join(desktop, fname)

        with open(fpath, "w", encoding="utf-8") as f:
            f.write(xml)

        return fpath


    def _save_settings(self, **changes):
        from core.config import save_config
        with self._config_lock:
            candidate = dict(self._cfg, **changes)
            try:
                save_config(candidate)
            except (OSError, TypeError, ValueError) as e:
                log.exception("Не удалось сохранить настройки")
                raise RuntimeError("Не удалось сохранить настройки. Проверьте доступ к файлу и свободное место.") from e
            self._cfg.update(changes)

    def set_theme(self, theme: str):
        self._save_settings(theme=theme)

    def set_design(self, design: str):
        self._save_settings(design=design)

    def set_primary_color(self, color: str):
        """Меняет базовый акцент приложения (используется в dashboard.html)."""
        color = (color or "").strip()
        # Ожидаем формат #RRGGBB
        if not color.startswith("#"):
            return
        if len(color) not in (4, 7):
            return
        self._save_settings(primary_color=color)

    def set_use_logos(self, val: bool):
        self._save_settings(use_logos=val)

    def set_show_hints(self, val: bool):
        self._save_settings(show_hints=val)

    def set_app_name(self, name: str):
        self._save_settings(app_name=name)

    def set_notification(self, key: str, val: bool):
        if key not in _NOTIFICATION_KEYS or not isinstance(val, bool):
            raise ValueError("Неизвестное уведомление или неверное значение переключателя.")
        with self._config_lock:
            settings = dict(self._cfg.get("notifications", {}))
            settings[key] = val
            self._save_settings(notifications=settings)

    def set_notification_thresholds(self, offer_days, move_pct):
        if isinstance(offer_days, bool) or not isinstance(offer_days, int) or offer_days < 0:
            raise ValueError("Срок предупреждения об оферте: целое число дней от 0.")
        if (isinstance(move_pct, bool) or not isinstance(move_pct, (int, float))
                or not math.isfinite(move_pct) or move_pct < 0.1):
            raise ValueError("Порог движения портфеля: число от 0,1%.")
        self._save_settings(notify_offer_days=offer_days, notify_move_pct=move_pct)

    def check_update(self) -> dict:
        from utils.updater import check_for_update
        try:
            info = check_for_update()
        except Exception:
            log.exception("Не удалось проверить обновления")
            return {"available": False, "error": "Не удалось проверить обновления. Проверьте сеть и журнал приложения."}
        if not info.get("error"):
            with self._store._lock:
                self._store.update_info = info
        return dict(info, dev_mode=not getattr(_sys, "frozen", False))

    def apply_update(self):
        """Скачать и применить обновление. Возвращает статус для JS."""
        import os
        from utils.updater import download_update, apply_update as do_apply
        info = self._store.update_info
        if not info or not info.get("available"):
            return "no_update"
        log.info("Скачивание обновления v%s...", info.get("version", "?"))
        exe_path = download_update(info["url"], info.get("asset_name", "Stack.exe"),
                                   size=info.get("size"), digest=info.get("digest"))
        if not exe_path:
            return "download_failed"
        log.info("Применение обновления, перезапуск...")
        self._store.save_to_cache()
        if not do_apply(exe_path, digest=info.get("digest")):
            return "apply_failed"
        os._exit(0)

    def set_auto_update(self, val: bool):
        self._save_settings(auto_update=val)

    def save_screenshot(self, base64_data: str, name: str) -> str:
        """
        Сохраняет скриншот, сделанный через html2canvas в браузере.
        Используется для генерации mockup-PNG для GitHub social preview.

        Args:
            base64_data: data-URL вида "data:image/png;base64,iVBOR..."
            name: имя файла без расширения (overview / positions / bonds /
                  analytics / settings / simple)
        """
        import base64
        # Снимаем data-URL префикс если есть
        if "," in base64_data:
            base64_data = base64_data.split(",", 1)[1]
        raw = base64.b64decode(base64_data)

        # В .exe режиме MEIPASS — read-only, поэтому пишем рядом с приложением
        # (в dev-режиме это директория проекта).
        if getattr(_sys, "frozen", False):
            base_dir = os.path.dirname(_sys.executable)
        else:
            base_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        out_dir = os.path.join(base_dir, "assets", "mockups")
        os.makedirs(out_dir, exist_ok=True)

        # Безопасное имя файла
        safe = "".join(c for c in name if c.isalnum() or c in "-_") or "screenshot"
        out_path = os.path.join(out_dir, f"dashboard-{safe}.png")
        with open(out_path, "wb") as f:
            f.write(raw)

        log.info("Screenshot saved: %s (%d bytes)", out_path, len(raw))
        return out_path

    def set_horizon(self, days: int):
        if isinstance(days, bool) or not isinstance(days, int) or not 1 <= days <= 36500:
            raise ValueError("Горизонт событий: положительное целое число дней.")
        try:
            self._store.set_horizon(days, self._cfg)
        except (OSError, ValueError, TypeError) as e:
            raise RuntimeError("Не удалось сохранить горизонт событий. Проверьте права и свободное место.") from e
        threading.Thread(target=self._refresh, kwargs={"force_bonds": True}, daemon=True).start()

    # ── Управление подключениями ──────────────────────────────────────────────

    def get_connections(self) -> str:
        """Возвращает список подключений (без токенов) в JSON."""
        conns = self._cfg.get("connections", [])
        safe = [
            {
                "name":        c.get("name", ""),
                "broker":      c.get("broker", "tbank"),
                "enabled":     c.get("enabled", True),
                "use_sandbox": c.get("use_sandbox", False),
                "connection_id": c.get("connection_id"),
                "has_token":   bool(c.get("token")),
            }
            for c in conns
        ]
        return json.dumps(safe, ensure_ascii=False)

    def add_connection(self, name: str, broker: str, token: str,
                       use_sandbox: bool = False) -> dict:
        """Добавляет новое подключение. Требует перезапуска."""
        from api.factory import verify_connection
        from constants import BROKERS
        broker = (broker or "tbank").strip().lower()
        token = (token or "").strip().strip('"').strip("'")
        if not token or len(token) < 10:
            return {"ok": False, "error": "Токен слишком короткий (минимум 10 символов)"}
        try:
            verify_connection(
                broker, token,
                use_sandbox=bool(use_sandbox) and broker == "tbank",
            )
        except Exception as e:
            log.warning("add_connection verify failed [%s]: %s", broker, e)
            return {"ok": False, "error": str(e)[:160]}
        conns = deepcopy(self._cfg.get("connections", []))
        import uuid
        conns.append({
            "connection_id": uuid.uuid4().hex,
            "name":        name.strip() or BROKERS.get(broker, broker),
            "broker":      broker,
            "token":       token,
            "enabled":     True,
            "use_sandbox": bool(use_sandbox) and broker == "tbank",
        })
        try:
            self._save_settings(connections=conns)
        except RuntimeError as e:
            return {"ok": False, "error": str(e)}
        return {"ok": True}

    def remove_connection(self, index: int) -> bool:
        """Удаляет подключение по индексу. Требует перезапуска."""
        conns = deepcopy(self._cfg.get("connections", []))
        if len(conns) <= 1:
            return False  # нельзя удалить последнее
        if 0 <= index < len(conns):
            conns.pop(index)
            self._save_settings(connections=conns)
            return True
        return False

    def toggle_connection(self, index: int) -> bool:
        """Включает/выключает подключение. Требует перезапуска."""
        conns = deepcopy(self._cfg.get("connections", []))
        if 0 <= index < len(conns):
            conns[index]["enabled"] = not conns[index].get("enabled", True)
            self._save_settings(connections=conns)
            return conns[index]["enabled"]
        return False


def _xml_esc(s):
    """Escape XML special chars."""
    if not s:
        return ""
    return str(s).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace('"', "&quot;")


# ──────────────────────────────────────────────────────────────────────────────
#  Менеджер окна
# ──────────────────────────────────────────────────────────────────────────────
class DashboardWindow:
    """Дашборд через pywebview (Edge WebView2).

    HTML загружается из dashboard.html через url= для полной интерактивности.
    Окно создаётся скрытым при старте, toggle() показывает/скрывает.
    """

    def __init__(self, store, refresh_callback, cfg=None):
        self._store   = store
        self._refresh = refresh_callback
        self._visible = False
        self._cfg     = cfg or {}
        self._api     = _DashboardAPI(store, refresh_callback, self._cfg)

    def create_window(self):
        """Создать окно ДО webview.start(). Окно скрыто."""
        self._window = _webview.create_window(
            title            = "Stack",
            url              = _HTML_FILE,
            js_api           = self._api,
            width            = 960,
            height           = 720,
            resizable        = True,
            easy_drag        = False,
            text_select      = True,
            hidden           = True,
            background_color = "#1c1c1e",
        )
        # Перехватываем закрытие: прячем окно вместо уничтожения
        self._window.events.closing += self._on_closing
        return self._window

    def _on_closing(self):
        """Кнопка X → прячем окно, не уничтожаем."""
        self._window.hide()
        self._visible = False
        return False  # False → closing.set() returns True → args.Cancel = True

    def toggle(self):
        """Показать/скрыть дашборд."""
        try:
            if self._visible:
                self._window.hide()
                self._visible = False
            else:
                self._visible = True
                self._window.show()
                try:
                    # Обновляем данные И возвращаемся на главную вкладку (Обзор),
                    # чтобы при повторном открытии не показывались, например, Настройки.
                    self._window.evaluate_js(
                        "if(typeof loadData==='function')loadData();"
                        "if(typeof goOverview==='function')goOverview();"
                    )
                except Exception:
                    pass
        except Exception:
            log.exception("toggle failed")
            self._visible = False

    def request_quit(self):
        """Настоящее закрытие при выходе из приложения."""
        # Убираем обработчик closing чтобы destroy() не был отменён
        try:
            self._window.events.closing -= self._on_closing
        except Exception:
            pass
        try:
            self._window.destroy()
        except Exception:
            pass
