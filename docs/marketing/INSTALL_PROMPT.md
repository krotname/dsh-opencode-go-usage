# Промпты установки и проверки для ИИ-агента

Эти промпты можно целиком скопировать в DSH-агента или другого агента с доступом к терминалу. Они написаны так, чтобы не просить у пользователя секреты, не дублировать уже установленный бандл и не отключать чужие плагины. Те же блоки продублированы в [README.ru.md](../../README.ru.md) и [README.md](../../README.md).

## Установка и проверка (RU)

```text
Установи и настрой плагин Provider Usage для DeepSeek Harness из репозитория:
https://github.com/krotname/dsh-opencode-go-usage

Работай в моём текущем профиле DSH. Сначала прочитай README репозитория и проверь,
не установлен ли уже бандл @krt/dsh-opencode-go-usage (строка плагина `opencode-go-usage`).
Если он установлен, проверь его настройки и обновляй только при необходимости; не ставь
дубликат и не отключай другие плагины.

Если плагина нет, добавь этот репозиторий как DSH-бандл штатным для текущей версии DSH
способом (Plugins → Add plugin или аналог `dsh plugin --profile <profile> add ...`),
затем включи строку `opencode-go-usage`.

Используй мои существующие провайдеры llm-pi-ai и учётные данные DSH. Не проси меня вставлять
API-ключи, OAuth-токены или другие секреты в чат или файлы; никогда не выводи секреты и не
добавляй телеметрию. ID провайдеров, хосты, балансы и адреса метрик — данные конкретной
установки, они не поставляются вместе с плагином.

После установки проверь, что индикатор Provider Usage появился в доке композера, а
`/provider-usage` (или инструмент `provider_usage`) возвращает данные для настроенных
провайдеров. Спрашивай у меня URL Prometheus только если мне нужны метрики локальных
GPU/серверов и они ещё не настроены.

Сообщи, что установил или проверил, какие провайдеры вернули данные и какому ещё нужны
учётные данные, права или URL метрик.
```

## Install and verify (EN)

```text
Install and configure the Provider Usage plugin for DeepSeek Harness from:
https://github.com/krotname/dsh-opencode-go-usage

Work in my current DSH profile. Read the repository README first and check whether the
bundle @krt/dsh-opencode-go-usage (plugin row `opencode-go-usage`) is already installed.
If it is, verify its configuration and update it only when appropriate; do not install
a duplicate or disable other plugins.

Otherwise add this repository as a DSH plugin bundle using DSH's current installation
flow (Plugins → Add plugin or the equivalent `dsh plugin --profile <profile> add ...`),
then enable row `opencode-go-usage`.

Use my existing llm-pi-ai providers and DSH credentials. Do not ask me to paste API keys,
OAuth tokens or other secrets into chat or into files; never print secrets or add telemetry.
Provider ids, hostnames, balances and metrics URLs are installation data and are not
shipped with the plugin.

After installation, verify that the provider-usage pill appears in the composer dock and
that `/provider-usage` (or the `provider_usage` tool) returns data for my configured
providers. Ask me for optional Prometheus endpoint URLs only if I want local GPU/server
metrics and they are not already configured.

Report what you installed or verified, which providers returned data, and which provider
still needs credentials, permissions or a metrics URL.
```

## Короткий промпт для повторной проверки (RU)

```text
Проверь уже установленный плагин Provider Usage (@krt/dsh-opencode-go-usage, строка
`opencode-go-usage`) в моём текущем профиле DeepSeek Harness. Не переустанавливай его без
необходимости и не трогай другие плагины. Убедись, что строка включена, запусти
`/provider-usage` и скажи, какие провайдеры вернули данные, какие требуют ключ, права или
URL метрик, и какие поля конфигурации стоит проверить. Секреты не выводи.
```

## Short re-check prompt (EN)

```text
Verify the already installed Provider Usage plugin (@krt/dsh-opencode-go-usage, plugin row
`opencode-go-usage`) in my current DeepSeek Harness profile. Do not reinstall it unless
needed and do not touch other plugins. Confirm that the row is enabled, run
`/provider-usage`, and tell me which providers returned data, which need a credential,
permission or metrics URL, and which config fields to check. Never print secrets.
```

## Что должен сделать агент

1. Прочитать README и определить актуальный способ установки бандла для текущей версии DSH.
2. Проверить текущий профиль и наличие `@krt/dsh-opencode-go-usage` / строки `opencode-go-usage`, чтобы не создать дубликат.
3. Установить или проверить бандл, не отключая и не удаляя другие плагины; настройки других провайдеров не менять без необходимости.
4. Использовать существующие `llm-pi-ai` и учётные данные DSH, не запрашивая секреты в чат и не печатая их.
5. Проверить появление индикатора в доке и ответ `/provider-usage` или `provider_usage`.
6. Если локальные GPU нужны, а метрики не настроены, запросить только URL Prometheus; HTTPS-метрики и loopback требуют явного `localMetricsUrls`.
7. Отчитаться: что установлено/проверено, какие провайдеры вернули данные, какому нужны учётные данные, права или URL метрик.

## Ручная проверка

```sh
npm run check
npm test
```

- **Индикатор:** в доке композера появился индикатор с точкой состояния и названием активного провайдера.
- **Панель:** клик открывает список провайдеров, полосы квот, таймеры сброса, метки тарифов, балансы и кнопку обновления.
- **Команда:** `/provider-usage` возвращает сводку по настроенным провайдерам; доступны формы `/provider-usage refresh <provider-id>` и прежняя `/opencode-usage`.
- **Инструмент агента:** `provider_usage` (и прежний `opencode_go_usage`).
- **Локальные GPU:** в конфигурации указан `localMetricsUrls` для нужного локального провайдера; в панели видны RAM, load average и карточки GPU.

## Если что-то не так

| Симптом | Что проверить |
| --- | --- |
| Плагин не устанавливается | Версии: DeepSeek Harness `^0.3.0-rc.4`, Node.js 20+; актуальный синтаксис установки в самом DSH (`dsh plugin --help`, Plugins → Add plugin) |
| Строка `opencode-go-usage` отсутствует или выключена | Профиль DSH и применённый patch-файл бандла; не установлен ли уже другой экземпляр |
| Индикатор есть, но провайдеров нет | Настройка `llm-pi-ai`: плагин подхватывает настроенных провайдеров; при необходимости ограничьте или переопределите список через `providers` / `providerKinds` |
| OpenAI API пишет про отсутствие прав | Для чтения статистики организации нужен Admin API-ключ с правом `api.usage.read`; inference-ключ не заменяется, укажите `openaiAdminKeyEnv` или `openaiAdminKeyEnvs` |
| Локальные GPU не показываются | Указан ли `localMetricsUrls`; для HTTPS-метрик и loopback-туннелей нужен явный URL; проверьте доступность exporter-а |
| Устаревшие данные после сбоя | Это штатный stale-while-error: последние удачные значения остаются с предупреждением; нажмите Refresh после восстановления endpoint-а |
| Провайдер не определяется автоматически | Укажите `providerKinds.<id>` в конфигурации или проверьте URL/хост провайдера по таблице в README |

## Безопасность

- Никогда не вставляйте API-ключи и OAuth-токены в промпт, чат, README или коммиты. Плагин использует штатные учётные данные DSH и провайдеров.
- Для публикации скриншотов используйте только `docs/assets/screenshots/` из этого репозитория. Не публикуйте исходный полный скриншот с рабочим чатом, контактами, именами хостов и реальными суммами.
- Плагин не отправляет телеметрию; не добавляйте её ради маркетинговых метрик.
- Промпты не дают агенту права менять системные настройки, отключать защиту или передавать секреты третьим лицам.
