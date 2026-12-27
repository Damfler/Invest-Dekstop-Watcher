<div align="center">

<img src="assets/icons/icon.png" alt="Stack" width="120" height="120" />

# Stack

**Windows tray widget for tracking your investment portfolio**

[![Python](https://img.shields.io/badge/Python-3.13+-3776AB?logo=python&logoColor=white)](https://www.python.org/)
[![Windows](https://img.shields.io/badge/Windows-10%2F11-0078D6?logo=windows&logoColor=white)](https://www.microsoft.com/windows)
[![Release](https://img.shields.io/github/v/release/Damfler/Invest-Dekstop-Watcher?color=B8F34A&label=release)](https://github.com/Damfler/Invest-Dekstop-Watcher/releases/latest)
[![License](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

<p>
  <a href="#english"><img src="https://img.shields.io/badge/Readme-English-B8F34A?style=for-the-badge&labelColor=0B0D0E&color=0B0D0E" alt="English" /></a>
  &nbsp;
  <a href="#russian"><img src="https://img.shields.io/badge/Readme-Русский-FF2D55?style=for-the-badge&labelColor=0B0D0E&color=0B0D0E" alt="Русский" /></a>
</p>

<sub>Click a badge to jump · expand a section below to read</sub>

</div>

---

<a id="english"></a>

<details open>
<summary><strong>🇬🇧 English</strong></summary>

<div align="center">

<a href="https://github.com/Damfler/Invest-Dekstop-Watcher/releases/latest">
  <img src="https://img.shields.io/badge/Download-Stack.exe-B8F34A?style=for-the-badge&logo=windows&logoColor=0B0D0E&labelColor=0B0D0E" alt="Download" />
</a>

<br><br>

<img src="assets/github-social-preview-en.png" alt="Stack — Investment Tracker" width="100%" />

</div>

## What is Stack?

**Stack** lives in the Windows system tray and shows your investment portfolio in near real time. The tray icon reflects current P&L; a left click opens an HTML dashboard with positions, bonds, events (coupons / offers / maturities), charts, and per-account filters.

**T-Bank Invest API** is supported today. The architecture is ready for more brokers.

## Features

| | |
|---|---|
| 🟢 **Tray icon** | Color reflects P&L: green / red / gray. Offer soon → orange; offer today → blinking red |
| 📊 **HTML dashboard** | 5 tabs: Overview, Positions, Bonds, Analytics, Settings. Dark / light / system theme |
| 📅 **Event calendar** | Coupons, offers, maturities with color coding and pop-up details |
| 🥧 **Allocation** | Doughnut charts by asset type and by instrument, currency exposure |
| 💰 **Coupon flow** | 12-month bar chart of expected coupons |
| 🏦 **Multi-account** | Compare accounts, filter, per-account totals |
| 🔍 **Search & filters** | Position search, 6 sort modes, filters by instrument type |
| 📤 **Export** | Excel (.xlsx with formulas) and XML, 2 sheets |
| 🔔 **Notifications** | Windows toasts: coupons, dividends, maturities, offers and portfolio moves; grouped reminders with persistent deduplication |
| 🔄 **Auto-update** | GitHub Releases, signed builds only |
| 🎬 **Streamer mode** | Blur balances with one click |
| ⌨️ **Hotkeys** | `Ctrl+R` refresh, `Esc` close, `1-4` switch tabs |
| 💿 **Compact mode** | Mono table layout — minimal chrome for daily use |

## Installation

### 🚀 Pre-built `.exe` — recommended

1. [Download Stack.exe](https://github.com/Damfler/Invest-Dekstop-Watcher/releases/latest) from the latest release
2. Run it — the first-run wizard opens
3. Create a token in **T-Invest → Settings → API → Create token** (read-only)
4. Paste the token in the wizard; optionally enable “Run with Windows”

User data is stored in `%APPDATA%\Stack` (config, cache, logs). The app itself is a single `Stack.exe` (~50–80 MB), no extra runtime required.

### 🛠 From source

```bash
git clone https://github.com/Damfler/Invest-Dekstop-Watcher.git
cd Invest-Dekstop-Watcher
pip install -r requirements.txt
python main.py
```

For development, put your token in `.env`:

```
TBANK_TOKEN=t.your_token_here
```

## Configuration

`config.json` is created automatically in `%APPDATA%\Stack` (`.exe`) or next to the script (dev). Most options are available in the dashboard — **Settings** (gear in the header).

| Parameter | Description |
|----------|----------|
| `theme` | Dashboard theme: `system` / `dark` / `light` |
| `design` | Layout: `classic` / `simple` (compact mono) / `glass` (frosted-glass theme) |
| `bond_horizon_days` | Bond event horizon (30–365 days) |
| `notify_offer_days` | Days before an offer to warn |
| `notify_move_pct` | Portfolio move threshold (%) for notifications |
| `auto_update` | Check for updates on startup |
| `use_logos` | Instrument logos from T-Bank CDN |

Notifications describe **scheduled** events reported by the broker, not confirmed credits. Coupon, dividend and maturity reminders are available for today and tomorrow; each reminder includes the date, quantity and expected amount where known. Estimated amounts are marked `≈`; missing amounts or currencies are stated explicitly. Several events are grouped into one digest; full details remain in the dashboard. Dividends depend on eligibility at the record date, and actual payment dates may differ.

The `notifications` object controls `coupon_today`, `coupon_tomorrow`, `dividend_today`, `dividend_tomorrow`, `maturity_today`, `maturity_tomorrow`, `offer_warn`, `offer_crit` and `portfolio_move`. Portfolio movement alerts fire at most once per direction per day. `notifications.json` remembers delivered reminders across restarts (90 days, up to 1,000 entries); deleting it resets that history.

## Updates

Version 2.9.2 migrates saved API tokens to Windows user-scoped DPAPI. Environment overrides stay in memory. An invalid configuration requires explicit recovery. The backup may contain plaintext from older releases. Keep a way to reissue tokens before changing Windows profiles or downgrading.

Automatic installation requires a SHA-256 digest and valid Authenticode signatures on both executables with the same signing certificate. Unsigned builds require a manual upgrade. The included build workflow does not sign executables.

Updates work in the packaged `.exe` only. A GitHub Release must contain `Stack.exe` and have a version greater than the installed version. Commits pushed to the repository, or replacing an asset on the same version, do not trigger an update. Use **Settings → Check for updates** to check manually; the startup check follows `auto_update`.

Keep `Stack.exe` in a folder your Windows account can write to. The updater validates the download, replaces the executable and restarts the app. Diagnostics are written to `%APPDATA%\Stack\update\update.log`; the previous executable is kept beside `Stack.exe` as `Stack.exe.bak` after a successful update. If manual recovery is needed, close Stack and restore that backup.

## Architecture

<details>
<summary>Project structure</summary>

```text
├── main.py              # Entry point, wizard, init
├── version.py           # APP_VERSION, APP_NAME
├── constants.py         # Timers, alerts, broker list
├── core/
│   ├── app.py           # StackTrayApp — pystray + pywebview
│   ├── data_store.py    # Thread-safe store with snapshot()
│   ├── config.py        # Load/save config.json
│   └── cache.py         # Data cache + portfolio history
├── api/
│   ├── client.py        # T-Bank REST client (retry, rate-limit)
│   └── endpoints.py     # Endpoint URLs
├── ui/
│   ├── window.py        # pywebview window + JS API
│   ├── menu.py          # Callable pystray menu
│   ├── wizard.py        # First-run wizard
│   └── icons.py         # Tray icons (Pillow + PNG from assets/)
├── utils/
│   ├── formatting.py    # Number/date formatting
│   ├── analytics.py     # YTM, allocation, top-movers, cashflow
│   ├── notifications.py # Toast notifications (plyer)
│   ├── autostart.py     # Windows autostart registry
│   └── updater.py       # GitHub Releases auto-update
├── assets/
│   ├── dashboard.html   # HTML dashboard (Chart.js + Lucide)
│   └── icons/           # Logo, tray state icons
└── tools/
    ├── gen_icons.py             # Icon generator from logo.svg
    └── gen_social_preview.py    # GitHub Social Preview
```

</details>

<details>
<summary>Tech stack</summary>

- **Python 3.13+** — core runtime
- **pystray** + **Pillow** — tray icon, sprite generation
- **pywebview** (Edge WebView2) — dashboard window
- **requests** — T-Bank REST client
- **plyer** — native Windows toast notifications
- **openpyxl** — Excel export with formulas
- **Chart.js** + **Lucide** + **html2canvas** — frontend (CDN)
- **resvg-py** — SVG icon rendering (build-time)
- **PyInstaller** — single-file `.exe` build

</details>

## Build `.exe`

```bash
build.bat
# or directly:
python -m PyInstaller stack.spec --noconfirm --clean
```

Output: `dist/Stack.exe`. Resources (HTML, icons) are bundled inside.

## Icons

All tray state icons (`positive.png` / `negative.png` / `neutral.png` / `warn.png` / `crit.png`) are generated from one `assets/icons/logo.svg`:

```bash
python tools/gen_icons.py             # all: PNG icons + .ico
python tools/gen_icons.py --states    # tray states only
python tools/gen_icons.py --brand     # icon.png + icon.ico only
```

Icons are rendered with `resvg-py` (native Rust renderer, no cairo), recolored via alpha channel on a squircle background. Custom colors: edit `PRESETS` in `tools/gen_icons.py`.

## GitHub Social Preview

Repository share image (1280×640). Uses real app screenshots from `assets/mockups/` when present; otherwise draws a mockup with Pillow.

```bash
python tools/gen_social_preview.py            # en (default)
python tools/gen_social_preview.py --locale ru
python tools/gen_social_preview.py --all      # both locales
```

Capture screenshots from the app: enable **Dev mode** in Settings → click 📷 in the header on the screen you need.

**Upload to GitHub:** `Settings → Options → Social preview → Edit → Upload image` (use `assets/github-social-preview-en.png`).

## Supported brokers

| Broker | Status |
|--------|--------|
| 🟢 **T-Bank (T-Invest)** | Ready |
| 🟡 Sber Invest | Planned |
| 🟡 VTB My Investments | Planned |
| 🟡 Alfa Investments | Planned |
| 🟡 BCS World of Investments | Planned |

Broker list lives in `constants.BROKERS` + `wizard.py`. To add one: implement an `api/client.py`-compatible class and add `elif broker == "xxx"` in `main.py`.

## Author

**Dmitry Gashuk**

<a href="https://pay.cloudtips.ru/p/789f174f">
  <img src="https://img.shields.io/badge/❤-Support%20the%20project-FF2D55?style=for-the-badge" alt="Donate" />
</a>

<div align="center">
<sub>Made with ❤ · 2026</sub>
</div>

</details>

---

<a id="russian"></a>

<details>
<summary><strong>🇷🇺 Русский</strong></summary>

<div align="center">

<a href="https://github.com/Damfler/Invest-Dekstop-Watcher/releases/latest">
  <img src="https://img.shields.io/badge/Скачать-Stack.exe-B8F34A?style=for-the-badge&logo=windows&logoColor=0B0D0E&labelColor=0B0D0E" alt="Скачать" />
</a>

<br><br>

<img src="assets/github-social-preview-ru.png" alt="Stack — трекер инвестиций" width="100%" />

</div>

## Что это

**Stack** живёт в системном трее Windows и показывает состояние инвестиционного портфеля в реальном времени. Иконка меняет цвет в зависимости от текущего P&L, по левому клику открывается HTML-дашборд: позиции, облигации, события (купоны / оферты / погашения), графики и фильтры по счетам.

Сейчас поддерживается **T-Bank Invest API**. Архитектура подготовлена для других брокеров.

## Возможности

| | |
|---|---|
| 🟢 **Трей-иконка** | Цвет отражает P&L: зелёный / красный / серый. При оферте — оранжевая, при оферте сегодня — мигающая красная |
| 📊 **HTML-дашборд** | 5 вкладок: Обзор, Позиции, Облигации, Аналитика, Настройки. Тёмная / светлая / системная тема |
| 📅 **Календарь событий** | Купоны, оферты, погашения с цветовой подсветкой и popup-деталями |
| 🥧 **Аллокация** | Doughnut-чарт по типам и по бумагам, валютная экспозиция |
| 💰 **Купонный поток** | Бар-чарт по месяцам на 12 месяцев вперёд |
| 🏦 **Мультисчета** | Сравнение, фильтрация, итоги по каждому счёту |
| 🔍 **Поиск и фильтры** | Поиск позиций, сортировка по 6 критериям, фильтры по типу |
| 📤 **Экспорт** | Excel (.xlsx с формулами) и XML, 2 листа |
| 🔔 **Уведомления** | Toast: купоны, дивиденды, погашения, оферты и движения портфеля; группировка событий и защита от повторов после перезапуска |
| 🔄 **Автообновление** | Через GitHub Releases для подписанных сборок |
| 🎬 **Режим стримера** | Размытие балансов одним кликом |
| ⌨️ **Горячие клавиши** | `Ctrl+R` обновить, `Esc` закрыть, `1-4` табы |
| 💿 **Компактный режим** | Mono-таблица без лишних элементов — для повседневного использования |

## Установка

### 🚀 Готовый `.exe` — рекомендуется

1. [Скачай Stack.exe](https://github.com/Damfler/Invest-Dekstop-Watcher/releases/latest) из последнего релиза
2. Запусти — откроется мастер первого запуска
3. Создай токен в **Т-Инвестиции → Настройки → API → Создать токен** (только чтение)
4. Вставь токен в мастер, поставь галку «Запускать с Windows»

Пользовательские данные хранятся в `%APPDATA%\Stack` (config, cache, logs). Само приложение — один `Stack.exe` ~50–80 МБ, без зависимостей.

### 🛠 Из исходников

```bash
git clone https://github.com/Damfler/Invest-Dekstop-Watcher.git
cd Invest-Dekstop-Watcher
pip install -r requirements.txt
python main.py
```

Для разработки положи токен в `.env`:

```
TBANK_TOKEN=t.твой_токен
```

## Конфигурация

`config.json` создаётся автоматически в `%APPDATA%\Stack` (`.exe`) или рядом со скриптом (dev). Большинство параметров переключаются из дашборда — раздел «Настройки» (шестерёнка в шапке).

| Параметр | Описание |
|----------|----------|
| `theme` | Тема дашборда: `system` / `dark` / `light` |
| `design` | Дизайн: `classic` / `simple` (компактный mono) / `glass` (стеклянный) |
| `bond_horizon_days` | Горизонт событий облигаций (30–365 дней) |
| `notify_offer_days` | За сколько дней до оферты предупреждать |
| `notify_move_pct` | Порог % движения портфеля для уведомления |
| `auto_update` | Проверять обновления при старте |
| `use_logos` | Логотипы бумаг из CDN T-Bank |

Уведомления показывают **плановые** события по данным брокера, а не подтверждают зачисление денег. Напоминания о купонах, дивидендах и погашениях доступны на сегодня и завтра: дата, количество бумаг и ожидаемая сумма, если известна. Расчётные суммы отмечены `≈`; отсутствие суммы или валюты указано явно. Несколько событий объединяются в дайджест, подробности остаются в дашборде. Право на дивиденды зависит от владения на дату реестра; фактическая дата выплаты может отличаться.

Объект `notifications` управляет переключателями `coupon_today`, `coupon_tomorrow`, `dividend_today`, `dividend_tomorrow`, `maturity_today`, `maturity_tomorrow`, `offer_warn`, `offer_crit` и `portfolio_move`. Уведомление о движении портфеля приходит максимум один раз на направление в день. `notifications.json` сохраняет историю напоминаний между перезапусками (90 дней, до 1 000 записей); удаление файла сбрасывает историю.

## Обновления

Начиная с 2.9.2 при первом запуске Stack переносит сохранённые токены под защиту Windows DPAPI текущего пользователя. Значения из .env действуют только в памяти. Повреждённый конфиг сохраняется отдельно после подтверждения в диалоге. Старые резервные копии могут содержать открытые токены. При переходе на другой компьютер, смене профиля Windows или возврате к старой версии может потребоваться повторный ввод токенов.

Для автоматической установки обязательны SHA-256 из метаданных релиза и действительные подписи Authenticode одним сертификатом у обоих EXE. Текущий процесс сборки выпускает неподписанные файлы. Их устанавливают вручную.

Рублёвый остаток учитывает только явные позиции RUB. Металлы и валютные позиции входят в портфель отдельно. При отсутствии информации о блокировках остаток может отличаться от доступной для вывода суммы. Амортизация отделена от купонов. Оценка YTM приближённая. История общая для активного набора подключений, при смене токена начинается отдельная серия.

Обновление работает только в готовом `.exe`. В GitHub Releases должен быть опубликован `Stack.exe` с версией выше установленной. Коммиты в репозитории и замена файла в релизе с прежним номером не запускают обновление. Ручная проверка доступна в **Настройки → Проверить обновления**; проверка при старте зависит от `auto_update`.

Храни `Stack.exe` в папке, доступной твоей учётной записи Windows для записи. Обновление проверяет скачанный файл, заменяет приложение и перезапускает его. Диагностика сохраняется в `%APPDATA%\Stack\update\update.log`; после успешного обновления предыдущая версия лежит рядом с `Stack.exe` в файле `Stack.exe.bak`. Для ручного восстановления закрой Stack и восстанови этот файл.

## Архитектура

<details>
<summary>Структура проекта</summary>

```text
├── main.py              # Точка входа, мастер, инициализация
├── version.py           # APP_VERSION, APP_NAME
├── constants.py         # Таймеры, алерты, список брокеров
├── core/
│   ├── app.py           # StackTrayApp — координатор pystray + pywebview
│   ├── data_store.py    # Потокобезопасное хранилище с snapshot()
│   ├── config.py        # Загрузка/сохранение config.json
│   └── cache.py         # Кэш данных + история портфеля
├── api/
│   ├── client.py        # T-Bank REST-клиент (retry, rate-limit)
│   └── endpoints.py     # URL эндпоинтов
├── ui/
│   ├── window.py        # Менеджер pywebview-окна + JS API
│   ├── menu.py          # Callable-меню pystray
│   ├── wizard.py        # Мастер первого запуска
│   └── icons.py         # Иконки трея (Pillow + PNG из assets/)
├── utils/
│   ├── formatting.py    # Форматирование чисел/дат
│   ├── analytics.py     # YTM, аллокация, top-movers, cashflow
│   ├── notifications.py # Toast-уведомления (plyer)
│   ├── autostart.py     # Реестр Windows для автозапуска
│   └── updater.py       # GitHub Releases auto-update
├── assets/
│   ├── dashboard.html   # HTML-дашборд (Chart.js + Lucide)
│   └── icons/           # Логотип, state-иконки трея
└── tools/
    ├── gen_icons.py             # Генератор иконок из logo.svg
    └── gen_social_preview.py    # GitHub Social Preview
```

</details>

<details>
<summary>Стек</summary>

- **Python 3.13+** — основной язык
- **pystray** + **Pillow** — иконка в трее, генерация спрайтов
- **pywebview** (Edge WebView2) — окно дашборда
- **requests** — REST-клиент T-Bank
- **plyer** — нативные toast-уведомления Windows
- **openpyxl** — Excel-экспорт с формулами
- **Chart.js** + **Lucide** + **html2canvas** — фронт (CDN)
- **resvg-py** — SVG-рендеринг иконок (build-time)
- **PyInstaller** — сборка в один `.exe`

</details>

## Сборка `.exe`

```bash
build.bat
# или напрямую:
python -m PyInstaller stack.spec --noconfirm --clean
```

Результат — `dist/Stack.exe`. Все ресурсы (HTML, иконки) упакованы внутрь.

## Иконки

Все state-иконки трея (`positive.png` / `negative.png` / `neutral.png` / `warn.png` / `crit.png`) генерируются из одного `assets/icons/logo.svg`:

```bash
python tools/gen_icons.py             # всё: PNG-иконки + .ico
python tools/gen_icons.py --states    # только трей-состояния
python tools/gen_icons.py --brand     # только icon.png + icon.ico
```

Иконки рендерятся через `resvg-py` с перекраской по альфа-каналу и наложением на squircle-фон. Свой цвет — поправь `PRESETS` в `tools/gen_icons.py`.

## GitHub Social Preview

Превью-картинка для шаринга репозитория (1280×640). Использует скриншоты из `assets/mockups/` или рисует мокап через Pillow.

```bash
python tools/gen_social_preview.py            # en (по умолчанию)
python tools/gen_social_preview.py --locale ru
python tools/gen_social_preview.py --all      # обе локали сразу
```

Скриншоты из приложения: **Dev-режим** в настройках → иконка 📷 в шапке на нужном экране.

**Загрузка в репо:** `Settings → Options → Social preview → Edit → Upload image` (файл `assets/github-social-preview-ru.png`).

## Поддерживаемые брокеры

| Брокер | Статус |
|--------|--------|
| 🟢 **Т-Банк (T-Invest)** | Готово |
| 🟡 Сбер Инвестиции | В планах |
| 🟡 ВТБ Мои Инвестиции | В планах |
| 🟡 Альфа-Инвестиции | В планах |
| 🟡 БКС Мир Инвестиций | В планах |

Чтобы добавить брокера — реализуй класс, совместимый с `api/client.py`, и добавь `elif broker == "xxx"` в `main.py`.

## Разработчик

**Гашук Дмитрий**

<a href="https://pay.cloudtips.ru/p/789f174f">
  <img src="https://img.shields.io/badge/❤-Поддержать%20проект-FF2D55?style=for-the-badge" alt="Donate" />
</a>

<div align="center">
<sub>Сделано с ❤ · 2026</sub>
</div>

</details>

## Проверки на Windows

В локальном виртуальном окружении Python 3.13 выполните следующие команды.

```powershell
python -m pip install -r requirements-build.txt
python -m unittest discover -s tests -v
node --test tests/dashboard.test.cjs
python -m PyInstaller stack.spec --noconfirm --clean
$p = Start-Process -FilePath dist/Stack.exe -ArgumentList '--smoke-test' -PassThru -WindowStyle Hidden
$p.WaitForExit(60000)
$p.ExitCode
```

Проверка EXE загружает зависимости, проверяет наличие ресурсов и выполняет цикл шифрования тестовой строки в профиле Windows. Она не читает подключения, не запускает трей и не вызывает API брокеров. Ожидается код 0. Для разработки команда --reset сбрасывает подключения, историю, кэш и скрытые предупреждения. Файл .env сохраняется.
