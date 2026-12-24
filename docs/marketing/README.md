# Маркетинговый комплект Provider Usage

Короткий рабочий набор для продвижения открытого плагина `@krt/dsh-opencode-go-usage`. Ничего не публикуется автоматически.

| Файл | Что внутри |
| --- | --- |
| [POSITIONING.md](POSITIONING.md) | Одна строка, аудитория, ценность, доказательства, возражения |
| [FUNNEL.md](FUNNEL.md) | Воронка, каналы, активация, план на 14 дней, метрики |
| [LAUNCH_KIT.md](LAUNCH_KIT.md) | Готовые тексты: GitHub, Habr, Telegram/VK, X, HN/Product Hunt, ответы |
| [INSTALL_PROMPT.md](INSTALL_PROMPT.md) | Промпты для ИИ-агента и быстрый чек-лист установки |
| [BRAND.md](BRAND.md) | Иконка, палитра, скриншоты и правила обновления визуалов |
| [tools/build_synthetic_assets.py](tools/build_synthetic_assets.py) | Генератор синтетических PNG на Pillow |

## Ассеты

- `docs/assets/hero-{ru,en}.png` — обложки README 1600×900; `og-{ru,en}.png` — карточки 1200×630.
- `docs/assets/screenshots/real-panel-ru-anonymized.png` — очищенный реальный снимок панели.
- `docs/assets/screenshots/feature-{exhausted,spend,gpu,stale}-{ru,en}.png` — четыре синтетических превью 1200×720.
- `icon.svg` — иконка плагина; `docs/assets/icon-512.png`, `icon-tile-512.png`, `icon-tile-128.png` — PNG-экспорты.

## Главное о скриншотах

Исходный присланный скриншот не хранится в репозитории: на нём рабочий чат и личные данные. Опубликован только фрагмент панели: чат обрезан, аккаунты заменены на `Team A`–`Team D`, хост — на `gpu-worker-01`, модель — на `qwen3-coder-30b-a3b-q4`, суммы — на вымышленные. Синтетические превью созданы с нуля и имеют маркировку **Synthetic preview / Синтетическая иллюстрация**.

## Обновить визуалы

1. При изменении [icon.svg](../../icon.svg) перерисуйте его в `docs/assets/icon-512.png` (ImageMagick: `magick -background none -density 384 icon.svg -resize 512x512 docs/assets/icon-512.png`).
2. Пересоберите синтетику: `python docs/marketing/tools/build_synthetic_assets.py docs/assets` (нужны Python 3.10+, Pillow, numpy, шрифты Segoe UI и Consolas).
3. Сверьте размеры (обложки 1600×900, OG 1200×630, фичи 1200×720, файлы менее 500 КБ) и alt-тексты в README.

**Статус:** [README.md](../../README.md) — основной русский README, [README.en.md](../../README.en.md) — английский. Описание GitHub и темы обновлены; Social preview при желании загружается вручную из `docs/assets/og-ru.png` или `og-en.png` (Settings → General → Social preview).
