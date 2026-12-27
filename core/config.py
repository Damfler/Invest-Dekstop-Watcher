"""
config.py — загрузка и сохранение конфигурации.
Токен берётся из .env (для разработки) или config.json (для пользователя).
"""
import math
import uuid
import json
from core.secrets_win import seal, unseal
from copy import deepcopy
import tempfile
import os
import sys

from constants import TOKEN_STUB

# Пользовательские файлы в %APPDATA%/Stack/ (для .exe)
# или рядом со скриптом (для разработки)
if getattr(sys, 'frozen', False):
    BASE_DIR = os.path.join(os.environ.get("APPDATA", os.path.dirname(sys.executable)), "Stack")
else:
    BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.makedirs(BASE_DIR, exist_ok=True)
CONFIG_FILE    = os.path.join(BASE_DIR, "config.json")
DISMISSED_FILE = os.path.join(BASE_DIR, "dismissed.json")

DEFAULT_CONFIG: dict = {
    # Подключения к брокерам. Список объектов:
    # {"name": str, "broker": str, "token": str, "enabled": bool, "use_sandbox": bool}
    # Каждое подключение — отдельный аккаунт/брокер.
    "connections": [
        {
            "name":        "Т-Банк",
            "broker":      "tbank",
            "token":       TOKEN_STUB,
            "enabled":     True,
            "use_sandbox": False,
        }
    ],

    # Использовать готовые PNG из assets/icons/ (positive/negative/...).
    # False — рисовать программно (Pillow-fallback).
    "use_custom_icons": True,

    # Горизонт событий облигаций (дни). Переключается в меню.
    "bond_horizon_days": 365,

    # Сортировка событий: "date" | "amount"
    "bond_sort": "date",

    # Максимальное количество событий облигаций в меню
    "max_bond_events": 50,

    # Тема дашборда: "dark" | "light" | "system"
    "theme": "system",

    # Дизайн дашборда: "classic" | "simple" (моноширинный, плотный)
    "design": "classic",

    # Основной цвет (используется как --accent в dashboard.html)
    "primary_color": "#B8F34A",

    # Показывать логотипы инструментов (True) или иконки (False)
    "use_logos": False,

    # Пользовательское название приложения
    "app_name": "",

    # Показывать подсказки (концентрация и т.д.)
    "show_hints": False,

    # Автообновление через GitHub Releases
    "auto_update": True,

    "notifications": {
        "offer_warn":       True,
        "offer_crit":       True,
        "coupon_tomorrow":  True,
        "coupon_today": True,
        "dividend_tomorrow": True,
        "dividend_today": True,
        "maturity_tomorrow": True,
        "maturity_today": True,
        "portfolio_move":   True,
    },

    # Настраиваемые пороги
    "notify_move_pct":   1.0,   # % изменения портфеля для уведомления
    "notify_offer_days": 2,     # за сколько дней предупреждать об оферте
}


class InvalidConfig(ValueError):
    pass


def _context(c):
    return f"Stack/{c['broker']}/{c['connection_id']}/{bool(c.get('use_sandbox'))}"


def _number(cfg, key, convert, minimum, maximum):
    try:
        value = cfg.get(key)
        number = convert(value)
        if not isinstance(value, bool) and math.isfinite(number) and minimum <= number <= maximum:
            return number
    except (TypeError, ValueError, OverflowError):
        pass
    return DEFAULT_CONFIG[key]


def load_config() -> dict:
    if not os.path.exists(CONFIG_FILE):
        _write_default()

    raw = ""
    try:
        with open(CONFIG_FILE, encoding="utf-8") as f:
            raw = f.read()
        cfg = json.loads(raw)

    except (ValueError, UnicodeError):
        raise InvalidConfig("Не удалось прочитать config.json") from None
    if not isinstance(cfg, dict):
        raise InvalidConfig("Неверный формат config.json")

    migrate = "token" in cfg
    # Миграция старого формата: {broker, token} → connections[0]
    if "connections" not in cfg and "token" in cfg:
        if "broker" not in cfg and cfg.get("token") not in (None, "", TOKEN_STUB):
            raise InvalidConfig("Укажите брокера для старого подключения")
        old_broker  = cfg.pop("broker", "tbank")
        old_token   = cfg.pop("token", TOKEN_STUB)
        old_sandbox = cfg.pop("use_sandbox", False)
        cfg["connections"] = [
            {
                "name":        "Т-Банк",
                "broker":      old_broker,
                "token":       old_token,
                "enabled":     True,
                "use_sandbox": old_sandbox,
            }
        ]

    # Мягкое слияние: добавляем новые ключи не ломая старый конфиг
    def _merge(dst: dict, src: dict):
        for k, v in src.items():
            if k == "connections":
                continue   # connections не мёрджим, только мигрируем
            if k not in dst:
                dst[k] = deepcopy(v)
            elif isinstance(v, dict) and isinstance(dst.get(k), dict):
                _merge(dst[k], v)

    _merge(cfg, DEFAULT_CONFIG)

    if not isinstance(cfg.get("notifications"), dict):
        cfg["notifications"] = deepcopy(DEFAULT_CONFIG["notifications"])
    cfg["notify_move_pct"] = _number(cfg, "notify_move_pct", float, 0.1, 100000)
    cfg["notify_offer_days"] = _number(cfg, "notify_offer_days", int, 0, 36500)
    cfg["bond_horizon_days"] = _number(cfg, "bond_horizon_days", int, 1, 36500)
    if cfg.get("bond_sort") not in ("date", "amount"):
        cfg["bond_sort"] = "date"

    cfg.setdefault("connections", [])
    if not isinstance(cfg.get("connections"), list):
        raise InvalidConfig("Нет списка подключений")
    ids = set()
    for c in cfg["connections"]:
        if not isinstance(c, dict) or c.get("broker") not in ("tbank", "bcs"):
            raise InvalidConfig("Проверьте брокера")
        c.pop("_env", None)
        if not c.get("connection_id"):
            c["connection_id"] = uuid.uuid4().hex
            migrate = True
        key = c["connection_id"]
        if not isinstance(key, str) or key in ids:
            raise InvalidConfig("Проверьте идентификаторы подключений")
        ids.add(key)
        if c.get("protected_token"):
            if "token" in c:
                migrate = True
            try:
                c["token"] = unseal(c["protected_token"], _context(c))
            except (OSError, ValueError, TypeError):
                raise InvalidConfig("Не удалось открыть сохранённое подключение") from None
        elif c.get("token") not in (None, "", TOKEN_STUB):
            if not isinstance(c["token"], str):
                raise InvalidConfig("Неверный формат подключения")
            migrate = True
    if migrate:
        save_config(cfg)
        return load_config()

    # .env — обновляет подключение соответствующего брокера (для разработки)
    _env_file = os.path.join(BASE_DIR, ".env")
    if os.path.exists(_env_file):
        try:
            with open(_env_file, encoding="utf-8") as f:
                for line in f:
                    line = line.strip()
                    if line and not line.startswith("#") and "=" in line:
                        key, val = line.split("=", 1)
                        if key.strip() == "TBANK_TOKEN" and val.strip():
                            _apply_env_token(cfg, val.strip(), broker="tbank")
                        elif key.strip() == "BCS_REFRESH_TOKEN" and val.strip():
                            _apply_env_token(cfg, val.strip(), broker="bcs")
        except Exception:
            pass

    return cfg


def _apply_env_token(cfg: dict, token: str, broker: str = "tbank"):
    """Обновляет токен брокера или добавляет отдельное подключение."""
    from constants import BROKERS
    conns = cfg.setdefault("connections", [])
    for c in conns:
        if c.get("broker") == broker:
            c["_env"] = True
            c["token"] = token
            return
    conns.append({
        "name": BROKERS.get(broker, broker), "broker": broker, "token": token,
        "_env": True, "connection_id": uuid.uuid5(uuid.NAMESPACE_URL, "Stack/env/"+broker).hex,
        "enabled": True, "use_sandbox": False,
    })


def _write_default():
    save_config(deepcopy(DEFAULT_CONFIG))


def _persistent(cfg):
    data = deepcopy(cfg)
    data.pop("token", None)
    for c in data.get("connections", []):
        c.setdefault("connection_id", uuid.uuid4().hex)
        token = c.pop("token", None)
        if c.pop("_env", False):
            continue
        if token and token != TOKEN_STUB:
            c["protected_token"] = seal(token, _context(c))
        elif token == TOKEN_STUB:
            c.pop("protected_token", None)
            c["token"] = TOKEN_STUB
    return data


def save_config(cfg: dict):
    """Атомарно сохраняет конфиг; ошибка записи передаётся вызывающему коду."""
    temp_path = None
    try:
        with tempfile.NamedTemporaryFile(
            mode="w", encoding="utf-8", dir=os.path.dirname(CONFIG_FILE),
            prefix=".config-", suffix=".tmp", delete=False,
        ) as f:
            temp_path = f.name
            json.dump(_persistent(cfg), f, indent=2, ensure_ascii=False)
            f.flush()
            os.fsync(f.fileno())
        os.replace(temp_path, CONFIG_FILE)
    finally:
        if temp_path and os.path.exists(temp_path):
            os.remove(temp_path)


def load_dismissed() -> set:
    try:
        with open(DISMISSED_FILE, encoding="utf-8") as f:
            return set(json.load(f))
    except Exception:
        return set()


def save_dismissed(keys: set):
    try:
        with open(DISMISSED_FILE, "w", encoding="utf-8") as f:
            json.dump(list(keys), f)
    except Exception:
        pass
