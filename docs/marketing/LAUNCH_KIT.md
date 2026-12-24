# Launch kit: готовые тексты для запуска Provider Usage

> Это черновики для владельца репозитория. Ни один текст ниже не опубликован автоматически. Перед публикацией проверьте актуальность версии, ссылок и правил конкретной площадки; изображения прикрепляйте из `docs/assets/`. В каждом сообществе раскрывайте, что вы автор плагина, и ссылайтесь на него только по делу.

## 1. GitHub: описание, топики и слоганы

**About (EN, основное в репозитории):**

```text
Every AI limit in sight: live quotas, balances, spend limits and local GPU health for DeepSeek Harness — OpenCode Go, Codex, Antigravity, OpenAI, NanoGPT, RouterAI and more.
```

**Описание для русского зеркала / карточки:**

```text
Все лимиты ИИ перед глазами: квоты, балансы, лимиты расходов и состояние локальных GPU для DeepSeek Harness — OpenCode Go, Codex, Antigravity, OpenAI, NanoGPT, RouterAI и других.
```

**Topics:** `deepseek-harness`, `dsh-plugin`, `provider-usage`, `quota-monitor`, `opencode`, `openai-codex`, `antigravity`, `nanogpt`, `routerai`, `openai-api`, `gpu-monitoring`, `prometheus`, `local-llm`, `spend-limit`, `bilingual`.

**Слоганы:**

- `Every AI limit in sight.` / `Все лимиты ИИ — перед глазами.`
- `One quiet line. Every provider limit.` / `Одна спокойная строка — все лимиты провайдеров.`
- `Know your limits before the run stops.` / `Знайте лимиты до того, как остановится запуск.`

## 2. Короткие описания продукта

**15 слов, EN:** Live quotas, balances, spend limits and local GPU health for DeepSeek Harness — in one quiet line.

**30 слов, EN:** Provider Usage is a bilingual DeepSeek Harness plugin that shows quotas, reset timers, balances, spend limits and local GPU metrics in a single popover. Open source, host-only secrets.

**50 слов, EN:** Provider Usage adds one quiet line to the DeepSeek Harness composer. Click it to see live quota windows, plan labels, balances, spend limits and local GPU health across seven provider kinds — from OpenCode Go and Codex to NanoGPT, RouterAI, Antigravity, OpenAI API and private LLM servers. MIT, RU/EN, no telemetry.

**15 слов, RU:** Квоты, балансы, лимиты расходов и локальные GPU для DeepSeek Harness — в одной спокойной строке.

**30 слов, RU:** Provider Usage — двуязычный плагин DeepSeek Harness: квоты, таймеры сброса, балансы, лимиты расходов и метрики локальных GPU в одной панели. Открытый код, секреты только на хосте.

**50 слов, RU:** Provider Usage добавляет в DeepSeek Harness одну ненавязчивую строку в доке композера. По клику — живые окна квот, метки тарифов, балансы, лимиты расходов и здоровье локальных GPU для семи типов источников: от OpenCode Go и Codex до NanoGPT, RouterAI, Antigravity, OpenAI API и приватных LLM-серверов. MIT, RU/EN, без телеметрии.

**100 слов, EN:** Every AI limit in sight. Provider Usage is an open-source plugin for DeepSeek Harness that turns the composer dock into a live provider dashboard. See 5-hour, weekly and monthly quota windows with reset countdowns, plan labels, balances, OpenAI API spend limits and local Prometheus GPU/server health in one keyboard-accessible popover. Exhausted providers collapse but keep remaining credits visible. Temporary API failures keep the last good numbers on screen. Credentials stay on the Host, no telemetry is sent, and the UI, docs and install prompts ship in English and Russian. MIT.

**100 слов, RU:** Все лимиты ИИ перед глазами. Provider Usage — открытый плагин для DeepSeek Harness, который превращает док композера в живую панель провайдеров. Пятичасовые, недельные и месячные окна квот с таймерами сброса, метки тарифов, балансы, лимиты расходов OpenAI API и здоровье локальных GPU через Prometheus — в одной доступной с клавиатуры панели. Исчерпанные провайдеры сворачиваются, но сохраняют кредиты. При сбое API последние удачные цифры остаются на экране. Секреты не покидают хост, телеметрии нет, интерфейс, документация и промпты установки — на русском и английском. MIT.

## 3. GitHub Release: шаблон для следующего релиза

**EN:**

```markdown
## Every limit in sight

Provider Usage 2.8.2 brings the docs and visuals in line with the plugin:

- New English and Russian READMEs with a copy-ready AI install prompt and manual install steps.
- Real anonymized DSH panel capture plus four bilingual synthetic feature previews.
- Refreshed gauge icon and social cards for link previews.
- Clearer repository description and topics. Provider logic and HTTP API are unchanged.

### Install

Copy the AI install prompt from the README or add the bundle with DSH Plugin Manager.

**Full guide:** https://github.com/krotname/dsh-opencode-go-usage
```

**RU:**

```markdown
## Все лимиты — перед глазами

В Provider Usage 2.8.2 документация и визуалы догнали возможности плагина:

- Новые английский и русский README с готовым промптом установки для ИИ-агента и ручными шагами.
- Реальный анонимизированный снимок панели DSH и четыре двуязычных синтетических превью возможностей.
- Обновлённая иконка-шкала и карточки для превью ссылок.
- Более понятные описание и темы репозитория. Логика провайдеров и HTTP API не менялись.

### Установка

Скопируйте промпт установки из README или добавьте бандл через DSH Plugin Manager.

**Полная инструкция:** https://github.com/krotname/dsh-opencode-go-usage
```

## 4. Статья для Habr (RU)

> Служебная пометка: изображения загрузите в редактор Habr из `docs/assets/hero-ru.png`, `docs/assets/screenshots/feature-exhausted-ru.png`, `feature-spend-ru.png`, `feature-gpu-ru.png`, `feature-stale-ru.png` и `real-panel-ru-anonymized.png`. Не вставляйте прямой исходник с личным чатом. Подпись к реальному снимку: «Реальный интерфейс; имена аккаунтов, хоста, модели и суммы заменены вымышленными значениями».

### Заголовок

**Как перестать узнавать о лимитах из оборванного запуска: Provider Usage для DeepSeek Harness**

### Текст

Агентные задачи имеют неприятную особенность: они любят работать долго. И в самый интересный момент выясняется, что недельная квота одного провайдера закончилась, у второго кончились кредиты, третий не отвечает, а локальная модель стоит из-за переполненной видеопамяти. Все это лежит в разных кабинетах, и пока обойдёшь их, контекст задачи уже потерян.

Я собрал **Provider Usage** — открытый плагин для DeepSeek Harness, который собирает состояние провайдеров в одну спокойную строку в доке композера. Нажимаете на неё — открывается панель со всеми лимитами, балансами, таймерами сброса и, если нужно, метриками локальных GPU.

![Обложка Provider Usage](../assets/hero-ru.png)

### Что показывает плагин

- **OpenCode Go** — пятичасовое, недельное и месячное окна с таймерами сброса и меткой тарифа Go / Go Plus / Go Teams.
- **OpenAI Codex** — тариф, окна лимитов и баланс кредитов.
- **Antigravity / Cloud Code** — группы квот, включая модели Gemini и Claude/GPT, с тарифом Google AI Pro / Plus / Ultra.
- **NanoGPT** — недельные и дневные лимиты, баланс и статистика за 30 дней.
- **RouterAI** — рублёвый баланс, расход за месяц и лимит, если он задан.
- **OpenAI API** — расход с начала месяца и за 30 дней, месячный лимит, остаток до лимита и предупреждение, если лимит не применяется.
- **Локальные и приватные LLM-серверы** — RAM и load average сервера, видеопамять, загрузка, температура и питание каждого GPU через Prometheus-экспортёры.

Поддержка не зашита в интерфейс намертво: плагин автоматически подхватывает провайдеров, уже настроенных в `llm-pi-ai`. Поставлю рядом OpenCode Go, Codex, Antigravity, NanoGPT, RouterAI, OpenAI API и пару локальных серверов — и вижу их в одном месте. [Реальный снимок панели с вымышленными именами и суммами].

### Лимит исчерпан — карточка сворачивается, но не исчезает

Когда окно квоты доходит до 100%, плагин не прячет провайдера и не занимает пол-экрана. Он сворачивает его в компактную карточку: видно, какое именно окно ограничило работу, когда сброс и сколько осталось кредитов или денег на балансе. Особенно полезно с OpenAI Codex: недельная квота подписки может быть исчерпана, но кредиты всё ещё позволяют работать. Плагин показывает их и в карточке, и рядом с исчерпанным индикатором активного провайдера.

![Исчерпанные лимиты и оставшиеся кредиты](../assets/screenshots/feature-exhausted-ru.png)

### Лимит расходов — это не баланс

В карточке OpenAI API отдельно идут расход за месяц, месячный лимит и остаток до лимита. Если лимит не применяется, интерфейс прямо об этом предупреждает. А предоплаченный баланс кредитов не выдумывается: Admin API OpenAI его не отдаёт, поэтому плагин честно пишет «До лимита расходов» и предлагает посмотреть баланс в OpenAI Platform → Billing.

![Лимит расходов OpenAI API](../assets/screenshots/feature-spend-ru.png)

### Локальные GPU — в той же панели

Если рядом с облачными моделями крутится локальная модель, полезно сразу видеть, упёрлась ли она в VRAM или просто простаивает. Плагин читает Prometheus-метрики DCGM, `nvidia_smi_*` и `node_exporter`: RAM и load average хоста, VRAM, загрузка, температура и питание каждого GPU. Провайдеры на одном сервере объединяются в одну карточку, а в строке модели показывается только активная загруженная модель — без шумного списка всех профилей.

![Метрики локальных GPU](../assets/screenshots/feature-gpu-ru.png)

### Если провайдер не ответил

Внешний API может зависнуть, вернуть 429 или превысить допустимый размер ответа. Плагин использует stale-while-error: последние успешные цифры остаются на экране с предупреждающей меткой, а не сменяются пустым экраном. У каждого провайдера свои тайм-аут и дедлайн, поэтому один зависший endpoint не блокирует остальные. Секреты используются только на хосте и не попадают в браузер; телеметрии нет.

![Stale-while-error](../assets/screenshots/feature-stale-ru.png)

### Как установить

Самый простой способ — скопировать готовый промпт из раздела «Установка с ИИ» в русском README и отправить своему агенту DeepSeek Harness. Он проверит, не установлен ли уже плагин, добавит бандл в текущий профиль и проверит `/provider-usage`. Можно и вручную:

```sh
dsh plugin --profile <profile> add https://github.com/krotname/dsh-opencode-go-usage
```

После установки включите строку `opencode-go-usage` и откройте чат. Индикатор появится в доке композера; проверить данные можно командой `/provider-usage`.

### Что внутри и чего сознательно нет

Плагин распространяется под MIT, код открыт: клиентская часть на стороне DSH, хост-обработчики запросов, отдельный модуль с адаптерами и тесты. В комплекте есть E2E с реальным loopback-сервером, fuzz-тесты парсеров и стресс-тесты. Подробности, конфигурация и полный список провайдеров — в [репозитории](https://github.com/krotname/dsh-opencode-go-usage).

В плагине нет автоматического переключения между аккаунтами: маршрутизацией моделей управляет DSH. Нет и обещания «покажем баланс любого API» — показывается только то, что реально отдают источники. Зато есть честные состояния, понятные ограничения и русский интерфейс на равных с английским.

Если вы тоже ведёте несколько провайдеров и не хотите узнавать о лимите из оборванного запуска — попробуйте Provider Usage. Идеи, замечания и pull request приветствуются в issues репозитория.

---

**Ссылка для читателей:** https://github.com/krotname/dsh-opencode-go-usage

## 5. Telegram / VK (RU)

### Анонс

```text
Все лимиты ИИ — перед глазами.

Provider Usage — плагин для DeepSeek Harness: квоты, таймеры сброса, тарифы, балансы и лимиты расходов для OpenCode Go, OpenAI Codex, Antigravity, NanoGPT, RouterAI, OpenAI API и локальных LLM. А ещё — RAM, load average и GPU в той же панели.

Исчерпанный провайдер сворачивается в компактную карточку, но кредиты и баланс остаются видны. При сбое API последние удачные цифры не исчезают. Ключи — только на хосте, телеметрии нет. Интерфейс и документация на русском и английском. MIT.

Установить можно промптом через ИИ-агента — блок «Установка с ИИ» в README:
https://github.com/krotname/dsh-opencode-go-usage
```

### Follow-up про исчерпанные лимиты

```text
Лимит исчерпан — не значит «всё сломалось».

В Provider Usage такой провайдер сворачивается в компактную карточку: видно ограничившее окно, таймер сброса и оставшиеся кредиты или баланс. Например, OpenAI Codex может продолжать работать за счёт кредитов, даже когда недельная квота подписки — 100%.

Подробнее и реальный скриншот панели: https://github.com/krotname/dsh-opencode-go-usage
```

## 6. X / Bluesky / Threads

### EN thread

1. `Every AI limit in sight. Provider Usage for DeepSeek Harness shows quotas, reset timers, balances, spend limits and local GPU health in one quiet line in the composer. OpenCode Go, Codex, Antigravity, NanoGPT, RouterAI, OpenAI API + local LLMs. MIT, RU/EN.`
2. `When a quota hits 100%, the provider collapses into a compact card — but remaining credits and balances stay visible. Codex can keep working from credits after its weekly quota is gone. No blank dashboard, no surprise 429 mid-run.`
3. `The OpenAI API card shows month-to-date spend, the monthly limit and what is left to the limit. If the limit is not enforced, it says so plainly instead of calling credits a “balance”.`
4. `Running local/private LLMs? Point the plugin at Prometheus to see host RAM, load average and per-GPU VRAM, load, temperature and power in the same popover. Providers on one server share a single metrics request.`
5. `Install with your DSH agent from the copy-ready prompt in the README. Secrets stay on the Host, no telemetry, keyboard-accessible popover. https://github.com/krotname/dsh-opencode-go-usage`

### RU thread

1. `Все лимиты ИИ — перед глазами. Provider Usage для DeepSeek Harness показывает квоты, таймеры сброса, балансы, лимиты расходов и здоровье локальных GPU в одной спокойной строке в доке композера.`
2. `Когда квота доходит до 100%, провайдер сворачивается в компактную карточку: остаются видны ограничившее окно, таймер сброса и кредиты. OpenAI Codex может работать за счёт кредитов после исчерпания недельной квоты.`
3. `OpenAI API: расход за месяц, месячный лимит и остаток до лимита. Если лимит не применяется — интерфейс честно предупреждает. OpenAI Codex, Antigravity, NanoGPT, RouterAI, OpenCode Go и локальные LLM — в одной панели.`
4. `Установка — промптом через ИИ-агента, блок «Установка с ИИ» в README. Секреты только на хосте, телеметрии нет, MIT. https://github.com/krotname/dsh-opencode-go-usage`

## 7. Dev.to / Hashnode (EN)

**Title:** Every AI limit in sight: a provider usage monitor for DeepSeek Harness

**Tags:** `deepseek`, `ai`, `opensource`, `devtools`

**Текст:**

```markdown
Long agent runs rarely fail politely. A weekly quota runs out, an API limit is hit, a local model runs out of VRAM — and you find out halfway through the task. Provider Usage is an open-source DeepSeek Harness plugin that puts all of those limits in one quiet line in the composer dock.

Click the pill and you get live 5-hour, weekly and monthly quota windows, reset countdowns, plan labels, balances and OpenAI API spend limits for seven provider kinds: OpenCode Go, NanoGPT, OpenAI Codex, RouterAI, Antigravity / Cloud Code, OpenAI API and local/private LLM servers.

![Provider Usage for DeepSeek Harness](https://raw.githubusercontent.com/krotname/dsh-opencode-go-usage/main/docs/assets/hero-en.png)

### What makes it different

- **Exhausted is not gone.** Providers at 100% collapse to compact cards with the limiting window and reset countdown. Remaining credits and balances stay visible — Codex can still work from credits after its weekly quota is used up.
- **Honest spend limits.** The OpenAI API card shows month-to-date spend, the monthly limit, what is left to the limit and a warning if the limit is not enforced. It does not pretend prepaid credits are an API-provided balance.
- **Local GPU health in the same popover.** Optional Prometheus metrics add host RAM, load average and per-GPU VRAM, utilization, temperature and power. Providers on the same host share one metrics request.
- **Stale-while-error.** If a provider times out or rate-limits, the last good numbers stay on screen with a warning instead of turning blank.
- **Private by design.** Credentials are resolved on the Host and never sent to the browser; no telemetry is collected; same-origin guards and response size caps protect the HTTP API.

### Install with your AI agent

Copy the install prompt from the README and send it to your DSH agent. It installs the bundle in your current profile, keeps existing providers and verifies `/provider-usage` — without asking you to paste secrets into chat.

Manual install:

```sh
dsh plugin --profile <profile> add https://github.com/krotname/dsh-opencode-go-usage
```

**Repo:** https://github.com/krotname/dsh-opencode-go-usage — MIT, English/Russian UI, tests included.
```

## 8. Show HN (EN)

**Title:** Show HN: Provider Usage – live AI quotas, balances and local GPU health in DeepSeek Harness

**Текст:**

```text
Hi HN — I built an open-source DeepSeek Harness plugin that shows live provider quotas, reset timers, plan labels, balances, spend limits and local GPU/server metrics in one popover. It sits as a quiet pill in the composer dock.

Supported sources: OpenCode Go (Go / Go Plus / Go Teams), OpenAI Codex, Antigravity / Cloud Code, NanoGPT, RouterAI, OpenAI API and private/local LLM servers via Prometheus. The local GPU view covers DCGM, nvidia_smi and node_exporter, groups providers on the same host and shows only the active loaded model.

A few details I cared about: exhausted providers collapse to compact cards but keep remaining credits visible; stale-while-error keeps the last good numbers on screen; secrets stay on the Host and no telemetry is sent. The UI and docs are bilingual (EN/RU), and the package ships with unit, fuzz, E2E and stress tests.

Repo: https://github.com/krotname/dsh-opencode-go-usage (MIT).

Feedback on supported providers, Prometheus setups and anything missing would be welcome.
```

## 9. Product Hunt (EN)

**Tagline (61 char max):** Every AI limit in sight — for DeepSeek Harness

**Description:** Provider Usage shows live quotas, reset timers, balances, spend limits and local GPU health for OpenCode Go, Codex, Antigravity, NanoGPT, RouterAI, OpenAI API and private LLMs — in one quiet line in DeepSeek Harness. Open source, MIT, English and Russian, host-only secrets.

**First comment:**

```text
Hi Product Hunt! I built Provider Usage because agent runs kept stopping at the worst moment: a weekly quota ran out, credits were sitting unnoticed, or a local GPU was out of memory. The plugin puts a compact status pill in the DeepSeek Harness composer. Click it to see every configured provider: quota windows, reset countdowns, plan labels, balances, spend limits and optional GPU/server metrics. Exhausted providers collapse but keep remaining credits visible. I would love feedback on which providers to support next.
```

## 10. Ответы сообществу (не спам)

Отвечайте только там, где вопрос действительно по теме; указывайте авторство и не вставляйте ссылку, если человек просит просто объяснить концепцию.

**RU: «Как смотреть лимиты OpenCode Go / Codex в DeepSeek Harness?»**

```text
Я автор открытого плагина Provider Usage для DSH: он показывает остаток по окнам, таймеры сброса, тарифы и балансы прямо в доке композера. Для OpenCode Go нужен провайдер с URL opencode.ai/.../go; для локальных GPU — Prometheus. В README есть промпт установки для агента, конфигурация и скриншоты: https://github.com/krotname/dsh-opencode-go-usage. Если нужен только расчёт по формуле без плагина — напишите, подскажу, какие поля запроса использовать.
```

**RU: «Почему кредиты Codex видны после 100% лимита?»**

```text
Это сделано намеренно в Provider Usage (я его автор): исчерпанный недельный лимит не означает, что кредиты потрачены. Плагин сворачивает провайдера в компактную карточку, но оставляет бейдж с кредитами и показывает их рядом с индикатором активного провайдера. Подробности: https://github.com/krotname/dsh-opencode-go-usage
```

**EN: “How do I see provider quotas inside DeepSeek Harness?”**

```text
I’m the author of Provider Usage, an MIT DeepSeek Harness plugin for this. It adds a pill to the composer dock; click it to see quota windows, reset timers, plan labels, balances, spend limits and local Prometheus GPU metrics. Install prompt and screenshots are in the README: https://github.com/krotname/dsh-opencode-go-usage. Happy to answer setup questions here.
```

## 11. Ссылки и измерение

- Канонический URL: `https://github.com/krotname/dsh-opencode-go-usage`.
- Для будущего лендинга: UTM-схема `?utm_source=<канал>&utm_medium=<пост|статья|видео>&utm_campaign=provider_usage_launch`; для GitHub полагайтесь на GitHub Traffic Referrers, поскольку UTM-метки репозиторий может не отражать в своей статистике.
- В каждом канале оставляйте ровно одну основную ссылку и один CTA, чтобы измерение было сопоставимым.
- Все скриншоты для публикаций берите из `docs/assets/screenshots/`; синтетические изображения подписывайте как иллюстрации, реальный снимок — как анонимизированный фрагмент интерфейса.