# <img src="icon.svg" width="42" height="42" align="absmiddle" alt=""> Provider Usage for DeepSeek Harness

[English](README.md) · **Русский** · [Установка](#установка) · [Скриншоты](#скриншоты) · [Участие в проекте](CONTRIBUTING.md)

[![CI](https://github.com/krotname/dsh-opencode-go-usage/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/krotname/dsh-opencode-go-usage/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE) ![Node.js 20+](https://img.shields.io/badge/node-%3E%3D20-43853d)

[Стабильная версия](https://github.com/krotname/dsh-opencode-go-usage/releases/latest) · [Что изменилось](CHANGELOG.md)

Узнайте, сколько осталось запросов, когда обновится лимит и сколько уже потрачено, прямо в строке ввода DSH. Откройте панель, чтобы сравнить провайдеров или проверить загрузку GPU перед сменой модели.

![Provider Usage для DeepSeek Harness](docs/assets/hero-ru.png)

*Пример с вымышленными данными. Плагин запрашивает статистику, а не тексты запросов и ответов.*

**Требования:** DeepSeek Harness `>=0.3.0-rc.4 <1.0.0-0` и Node.js 20+. Для работы не нужны дополнительные npm-пакеты.

Пакет `@krt/dsh-opencode-go-usage`, строка плагина `opencode-go-usage` и прежние псевдонимы сохранены для совместимости.

**После обновления DSH.** Версия 2.10.1 устраняет отказ загрузчика в 0.4.0-rc.1. Более новые версии 0.x, включая предварительные, допускаются по номеру, но их API может измениться. Если индикатор пропал, проверьте версию и источник пакета в разделе плагинов. Для локальной ссылки обновите именно подключённую папку, примените пакет и проверьте `/provider-usage`.

## Установка

В **Plugins → Add plugin** добавьте адрес репозитория в текущий профиль, включите `opencode-go-usage` и выполните `/provider-usage` для проверки.

```text
https://github.com/krotname/dsh-opencode-go-usage
```

Если плагин уже установлен, обновите его, не создавая дубликат. [Обработка данных](PRIVACY.md) · [Сообщить о проблеме безопасности](SECURITY.md).

<details>
<summary>📋 Скопировать промпт для ИИ-агента</summary>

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

Или вручную: `dsh plugin --profile <profile> add https://github.com/krotname/dsh-opencode-go-usage`, включите `opencode-go-usage`, затем выполните `/provider-usage`. Подойдёт и **Plugins → Add plugin**.

## Языки

Панель следует языку DSH: английский, русский, немецкий, испанский, французский, португальский, японский (ромадзи) и китайский (пиньинь). Для последних двух используется латиница. Региональные коды вроде `pt-BR` выбирают основной язык, неизвестные — английский.

## Что вы получаете

- **Все провайдеры в одной панели** — OpenCode Go, NanoGPT, Codex, RouterAI, OpenRouter, Antigravity / Cloud Code, OpenAI API, LiteLLM и локальные LLM.
- **Лимиты без сюрпризов** — окна 5 часов / неделя / месяц, сбросы, тарифы, балансы и лимиты расходов. Полоса растёт слева направо по мере расхода. Подпись показывает остаток: при расходе 62% — «Осталось 38%». На свёрнутых карточках виден баланс.
- **Локальные GPU** — RAM, load average, видеопамять, загрузка, температура и питание; с группировкой по серверам и только активной моделью.
- **Спокойная надёжность** — stale-while-error, тайм-ауты по провайдерам, секреты только на хосте, без телеметрии, живой интерфейс RU/EN и клавиатурная навигация.

## Настройки панели

Откройте **Лимиты провайдеров → Настройки** в панели или **Настройки → Лимиты провайдеров** в DSH.

- **Основные** — сворачивать карточки при исчерпании квоты, показывать балансы, сроки подписок и локальные серверы с GPU. Все четыре пункта изначально включены. Скрытие данных в панели не отключает сбор и не меняет отчёты.
- **Дополнительные** — интервал обновления (1, 2 или 5 минут), порог предупреждения о расходе (70, 80, 90 или 95%) и серая заметка о неактивном лимите. По умолчанию: 1 минута, 80%, заметка видна. Проверка при сбросе квоты работает отдельно.

Кнопка **Сохранить** применяет изменения в текущем профиле DSH. После **По умолчанию** нажмите **Сохранить** для подтверждения. Выход без сохранения отменит правки. Если настройки уже изменили в другом окне, нажмите «Обновить», чтобы загрузить актуальные значения. Когда редактор профиля недоступен, форма работает только для чтения.

## Скриншоты

<p align="center">
  <img src="docs/assets/screenshots/real-panel-ru-anonymized.png" width="350" alt="Реальная панель Provider Usage в DeepSeek Harness">
</p>

*Реальный снимок DSH, русский интерфейс. Названия аккаунтов, хоста и модели, уточнение в названии подписки и денежные суммы заменены вымышленными значениями.*

<details>
<summary>Четыре синтетических превью возможностей</summary>

![Исчерпанные квоты и оставшиеся кредиты](docs/assets/screenshots/feature-exhausted-ru.png)
*Когда исчерпан недельный или месячный лимит, карточка сворачивается. При сбросе панель заново проверяет квоты и раскрывает карточку, если других ограничений нет. Балансы остаются видны.*

![Лимит расходов OpenAI API](docs/assets/screenshots/feature-spend-ru.png)
*Расход за месяц, лимит, остаток и честное предупреждение, если лимит не применяется.*

![Метрики локальных GPU и сервера](docs/assets/screenshots/feature-gpu-ru.png)
*RAM, load average и метрики каждого GPU из Prometheus в той же панели.*

![Stale-while-error](docs/assets/screenshots/feature-stale-ru.png)
*Неудачное обновление оставляет последние удачные цифры с предупреждением.*

</details>

<details>
<summary>Поддерживаемые провайдеры и локальные метрики</summary>

| Провайдер | Что показывается |
| --- | --- |
| **OpenCode Go** (`opencode.ai/.../go`) | Окна 5 часов / неделя / месяц со сбросами; Go, Go Plus или Go Teams |
| **OpenAI Codex** (`openai-codex`) | Тариф, 5-часовое и недельное окна, кредиты; обновляет истекающий OAuth |
| **Antigravity / Cloud Code** (`antigravity-cpa`, loopback `antigravity`) | Группы Gemini и Claude/GPT, детали по моделям Gemini; тарифы Google AI Pro / Plus / Ultra / Free |
| **NanoGPT** (`nano-gpt.com`) | Недельные входные токены, изображения сегодня, баланс, расход/запросы/токены за 30 дней |
| **RouterAI** (`routerai.ru`) | Баланс в рублях, расход за месяц и необязательный месячный лимит |
| **OpenRouter** (`openrouter.ai`) | Остаток кредитов (разница `total_credits` и `total_usage` из `/credits`), всего куплено и израсходовано; лимит ключа, если он задан |
| **OpenAI API** (`api.openai.com`) | Расход за месяц и 30 дней UTC, применяемый лимит и отдельно подтверждённый баланс |
| **LiteLLM** | Расход, бюджет, остаток или перерасход в USD, время сброса, блокировка ключа и лимиты запросов/токенов; одна карточка на виртуальный ключ и одна карточка сервера на хост |
| **Локальные / приватные LLM** (`localhost`, RFC1918, `.lan`, `.local`) | RAM, load average, имя узла, VRAM, загрузка, температура, питание и лимит каждого GPU; одна карточка на сервер, только активная модель |

Локальные метрики поддерживают NVIDIA DCGM, `nvidia_smi_*` (`nvidia_gpu_exporter`) и `node_exporter` (память, нагрузка, uname). Для loopback- и HTTPS-эндпоинтов метрик нужен явный `localMetricsUrls`.

**Подписки за LiteLLM (2.12.0).** На хосте можно создать `~/.config/dsh-provider-usage/accounts.json` и перезапустить DSH. Файл применяется к совпадающим маршрутам профилей пользователя. Задавайте только имя ссылки на исходный ключ, не его значение и не ключ прокси. Напрямую у Go и NanoGPT запрашивается только статистика, маршруты моделей не меняются. Поддерживаются `opencode-go`, `nanogpt` и `local` (метрики сервера). Фильтр по маршруту возвращает весь пул. Для существующей подписки можно указать ID и подтверждённую дату оплаты `nextPaymentAt`. Прошедшие даты скрываются. Ожидаемое продление и срок действия не означают списание. Интерфейс показывает остаток, поле API `percent` по-прежнему означает расход. Счётчик моделей скрыт.

```json
[
  {"id":"go-a","kind":"opencode-go","displayName":"Go A","apiKeyEnv":"GO_A","proxy":"https://proxy.example/v1","routes":["litellm","litellm-high"]},
  {"id":"go-b","kind":"opencode-go","displayName":"Go B","apiKeyEnv":"GO_B","proxy":"https://proxy.example/v1","routes":["litellm","litellm-high"]},
  {"id":"openai-codex","nextPaymentAt":"2030-01-15"}
]
```

**Разные пути одного шлюза.** Для каждого префикса укажите точный `proxy` и его `routes`. Если разные пути обслуживают одну подписку NanoGPT, повторите `id`, `kind` и `apiKeyEnv` для каждого пути. Неизвестный путь не наследует ключ. Если шлюз отдаёт только каталог, лишняя карточка не появляется. Исчерпанная подписка сворачивается до причины, сброса, известных сроков и баланса. Полный список окон остаётся в настройках моделей.

Для отдельного счёта добавьте в массив запись ниже. `monitorOnly` поддерживает `openrouter`, `routerai` и `openai-api`, не добавляет модели и использует только штатные адреса статистики. Для OpenRouter необязательно поле `managementKeyEnv`, для OpenAI API — `usageKeyEnv`. При непустом списке `providers` включите в него и маршрут шлюза, и ID счёта.

```json
{"id":"credits","kind":"openrouter","monitorOnly":true,"proxy":"https://proxy.example/v1","apiKeyEnv":"CREDITS_REF"}
```

**Баланс OpenAI API.** Расход за месяц, остаток до действующего лимита и кредитный баланс — разные величины. Плагин не вычисляет баланс из расходов. Для подтверждённой суммы можно добавить в запись `openai-api` в локальном файле мониторинга поле `creditSource` (пример ниже). Хост отправляет GET без ключей и без перенаправлений на доверенный HTTPS или локальный HTTP. Источник должен возвращать `schema_version: 1`, `provider: "openai"`, совпадающие `account` и `source`, `currency: "USD"`, числовой `balance` и `at` в секундах Unix. Используйте отдельный источник, проверяющий организацию в Billing. Снимки старше 30 минут не принимаются.

```json
{"creditSource":{"url":"http://localhost:8099/openai-balance.json","account":"example","source":"billing"}}
```

**LiteLLM (с версии 2.11.0).** Плагин автоматически распознаёт ID `litellm` и `litellm-*`. Для другого ID, например `team-proxy`, укажите `providerKinds`, как в примере ниже. Расходы относятся только к настроенному виртуальному ключу, а не ко всей организации. Период бюджета задаёт прокси. Если у ключа нет собственного ограничения бюджета, другие лимиты всё равно могут действовать. Панель отдельно показывает блокировку ключа.

Хост берёт существующий ключ из переменной, указанной в `apiKeyEnv` провайдера, и передаёт его в заголовке `Authorization` по схеме Bearer. Не указывайте мастер-ключ. Запрос `GET /key/info` без параметров идёт на тот же прокси: хост убирает конечный `/v1`, сохраняя префикс пути. Например, `https://proxy.example/team/v1` превращается в `https://proxy.example/team/key/info`. Разрешён HTTPS или локальный HTTP, без переходов по перенаправлениям.

При HTTP 404 на `/key/info` прокси не отдаёт сведения о ключе. Каталог моделей не отражает остаток подписки.

Несколько маршрутов `llm-pi-ai` с одинаковым адресом прокси (конечный `/v1` не учитывается), одним `apiKeyEnv` и одним адресом метрик считаются одним виртуальным ключом: запрос `/key/info` выполняется один раз, а в панели остаётся одна карточка. Все исходные ID сохраняются в `providerIds`, поэтому активная карточка, настройки и фильтр `provider_usage(provider=...)` работают по любому из них. LiteLLM необязателен: без таких провайдеров остальные карточки и серверные метрики показываются как прежде.

Для метрик сервера укажите тот же ID в `localMetricsUrls`. Если ключ недоступен или прокси отказал в доступе, панель покажет ошибку вместе с доступными метриками. Сбой сбора метрик не скрывает данные о расходах по ключу. GPU и RAM показываются одной карточкой на сервер, а не повторяются в каждой карточке ключа; в настройках провайдера метрики сервера остаются доступны.

</details>

<details>
<summary>Настройка</summary>

Идентификатор строки плагина: `opencode-go-usage`. Все поля необязательны; значения по умолчанию безопасны.

```yaml
- id: opencode-go-usage
  config:
    usageUrl: https://opencode.ai/inference/go/v1/usage
    # opencodeGoStatusUrl: https://opencode.ai/console/api/go/status
    cacheTtlMs: 60000
    timeoutMs: 10000
    # minRefreshGapMs: 1500
    # providerDeadlineMs: 20250
    # locale: auto        # auto | en | ru | de | es | fr | pt | ja | zh, по умолчанию следует locale.preference DSH
    # providers: [my-opencode, my-nanogpt]
    # providerKinds:
    #   my-custom-gateway: antigravity
    #   team-proxy: litellm
    #   my-local-box: local
    # cpaAuthDir: C:\Users\<user>\AppData\Local\ClaudeSubscriptionGateway\auth
    # antigravityUserAgent: antigravity/hub/2.42.0 (aidev_client; os_type=windows; arch=amd64; cl=1021296516)
    openaiAdminKeyEnv: OPENAI_ADMIN_API_KEY
    # openaiAdminKeyEnvs:
    #   my-openai-api: MY_OPENAI_ADMIN_KEY
    openrouterManagementKeyEnv: OPENROUTER_MANAGEMENT_API_KEY
    # openrouterManagementKeyEnvs:
    #   my-openrouter: MY_OPENROUTER_MANAGEMENT_KEY
    # localMetricsUrls:
    #   team-proxy: https://monitoring.example/metrics
    #   my-local-box: http://monitoring-host:9100/metrics
```

Учётные данные берутся из DSH и `apiKeyEnv` провайдеров в `llm-pi-ai`. ID провайдеров, хосты, модели и URL метрик — данные конкретной установки, они не поставляются в репозитории.

</details>

<details>
<summary>Тесты, runbook и источники идей</summary>

- `npm run check` и `npm test` — адаптеры провайдеров, Host API, клиентский интерфейс, fuzz, реальный TCP E2E и stress.
- Добавление ещё одного аккаунта OpenCode Go: [RUNBOOK.md](RUNBOOK.md).
- Идеи переосмыслены из MIT/Apache community-проектов: [dsh-quota-panel](https://github.com/brittanistrehlowll-oss/dsh-quota-panel), [dsh-quotacat](https://github.com/merrily01/dsh-quotacat), [dsh-usage-stats](https://github.com/Ychris12138/dsh-usage-stats), [dsh-ocgu](https://github.com/3575-Z/dsh-ocgu), [opencode-go-usage-plugin](https://github.com/ionutale/opencode-go-usage-plugin), [dsh-usage](https://github.com/Aisland-SJL/dsh-usage), [dsh-subscription-antigravity](https://github.com/shaomingbo/dsh-subscription-antigravity).
- Маркетинговый комплект для мейнтейнера: [docs/marketing](https://github.com/krotname/dsh-opencode-go-usage/blob/main/docs/marketing/README.md).

</details>

## Лицензия

MIT

## Разработка

В рабочей копии выполните `npm run check` и `npm test`. См. [правила участия](CONTRIBUTING.md), [инструкции для ИИ](AGENTS.md), [контракты OpenSpec](openspec/README.md), [карту проверки Reversa](docs/reversa/README.md) и [историю версий](CHANGELOG.md).
