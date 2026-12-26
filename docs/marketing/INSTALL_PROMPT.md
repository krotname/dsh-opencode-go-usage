# Промпты установки и проверки Provider Usage

Актуальные версии промптов лежат под спойлерами в русском [README.ru.md](../../README.ru.md) и английском [README.md](../../README.md). Ниже — копии для копирования и короткий чек-лист.

<details>
<summary>📋 Промпт установки (RU)</summary>

```text
Установи и настрой плагин Provider Usage для DeepSeek Harness:
https://github.com/krotname/dsh-opencode-go-usage

Работай в моём текущем профиле DSH. Прочитай README репозитория и проверь, не установлен ли
уже бандл @krt/dsh-opencode-go-usage (строка `opencode-go-usage`). Если установлен — проверь
или обнови его без дубликата и сохрани остальные плагины.

Если плагина нет, добавь репозиторий как DSH-бандл (Plugins → Add plugin или аналог
`dsh plugin --profile <profile> add ...`) и включи строку `opencode-go-usage`.

Используй мои существующие провайдеры llm-pi-ai и учётные данные DSH. Не проси и не выводи
API-ключи, OAuth-токены и другие секреты, не добавляй телеметрию. Проверь, что индикатор
появился в доке композера и `/provider-usage` (или `provider_usage`) возвращает данные.
URL Prometheus спрашивай только если мне нужны метрики локальных GPU. Сообщи, что установил
или проверил, какие провайдеры вернули данные и чему ещё нужны ключи, права или URL метрик.
```

</details>

<details>
<summary>📋 Install prompt (EN)</summary>

```text
Install and configure the Provider Usage plugin for DeepSeek Harness:
https://github.com/krotname/dsh-opencode-go-usage

Work in my current DSH profile. Read the repository README and check whether bundle
@krt/dsh-opencode-go-usage (row `opencode-go-usage`) is already installed; update or verify
it instead of installing a duplicate, and keep my other plugins intact.

Otherwise add this repository as a DSH bundle (Plugins → Add plugin or the equivalent
`dsh plugin --profile <profile> add ...`) and enable row `opencode-go-usage`.

Use my existing llm-pi-ai providers and DSH credentials. Do not ask for or print API keys,
OAuth tokens or other secrets, and do not add telemetry. Verify that the usage pill appears
in the composer dock and `/provider-usage` (or `provider_usage`) returns data. Ask for an
optional Prometheus URL only if I want local GPU metrics. Report what you installed or
checked, which providers returned data and what still needs credentials, permissions or a
metrics URL.
```

</details>

## Чек-лист

- [ ] В DSH включена строка `opencode-go-usage`, остальные плагины не тронуты.
- [ ] В доке композера есть индикатор провайдера; `/provider-usage` или `provider_usage` возвращает данные.
- [ ] Секреты не вставлялись в чат и файлы; для OpenAI API при необходимости задан `openaiAdminKeyEnv` с правом `api.usage.read`.
- [ ] Для локальных GPU указан `localMetricsUrls`; для HTTPS и loopback-туннелей — явный URL.
- [ ] После временного сбоя провайдера остаются последние удачные данные с предупреждением.

## Если не получилось

| Симптом | Что проверить |
| --- | --- |
| Плагин не ставится | DSH `>=0.3.0-rc.4 <1.0.0-0`, Node.js 20+; актуальный синтаксис `dsh plugin --help` |
| Нет индикатора или строки плагина | Профиль DSH и включённую строку `opencode-go-usage`; нет ли второго экземпляра |
| Провайдер не определился | Провайдер настроен в `llm-pi-ai`; при необходимости `providers`, `providerKinds` |
| OpenAI API без данных | Admin API-ключ с правом `api.usage.read` в `openaiAdminKeyEnv`/`openaiAdminKeyEnvs` |
| Нет локальных GPU | `localMetricsUrls` и доступность Prometheus-endpoint-а |

Не публикуйте ключи, OAuth-токены и полные скриншоты с рабочим чатом, хостами и суммами.
