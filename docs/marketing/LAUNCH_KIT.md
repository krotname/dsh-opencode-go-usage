# Launch kit: готовые тексты для запуска

> Черновики для владельца. Ничего не публикуется автоматически; перед публикацией проверьте правила площадки, актуальность ссылок и раскрывайте авторство.
> Изображения берите из `docs/assets/`. Реальный снимок подписывайте как анонимизированный фрагмент интерфейса, синтетику — как иллюстрацию.

## GitHub

**About (EN):** Every AI limit in sight: multilingual provider usage monitor for DeepSeek Harness with live quotas, plan labels, balances, spend limits and local GPU health — OpenCode Go, Codex, Antigravity, OpenAI, NanoGPT, RouterAI and more.

**Описание (RU):** Все лимиты ИИ перед глазами: квоты, балансы, лимиты расходов и локальное здоровье GPU для DeepSeek Harness — OpenCode Go, Codex, Antigravity, OpenAI, NanoGPT, RouterAI и другие.

**Topics:** `deepseek-harness`, `dsh-plugin`, `provider-usage`, `quota-monitor`, `llm-monitoring`, `cost-tracking`, `opencode`, `openai-codex`, `openai-api`, `antigravity`, `nanogpt`, `routerai`, `local-llm`, `gpu-monitoring`, `prometheus`, `bilingual`.

### Короткие описания

- **20 слов, RU:** Все лимиты ИИ перед глазами: квоты, таймеры сброса, балансы, лимиты расходов и локальные GPU в одной спокойной строке DeepSeek Harness.
- **40 слов, RU:** Provider Usage — открытый плагин для DeepSeek Harness. В доке композера появляется индикатор активного провайдера; по клику — квоты, тарифы, балансы, лимиты расходов OpenAI API и здоровье локальных GPU. Без телеметрии, секреты только на хосте. MIT.
- **25 слов, EN:** Every AI limit in sight: live quotas, reset timers, balances, spend limits and local GPU health for DeepSeek Harness in one quiet composer-dock line.
- **45 слов, EN:** Provider Usage is an open-source DeepSeek Harness plugin. Click the composer-dock pill to see quota windows, plan labels, balances, OpenAI API spend limits and local Prometheus GPU health across cloud and local providers. Host-only secrets, no telemetry, RU/EN interface. MIT.

### Шаблон GitHub Release

```markdown
## Every limit in sight

- New Russian-primary and English READMEs with a compact AI install prompt.
- Real anonymized DSH panel capture and bilingual synthetic feature previews.
- Refreshed gauge icon, OG cards and repository topics.

Install with your DSH agent from the prompt in README.ru.md (RU) or README.md (EN).
Provider logic and HTTP API are unchanged. MIT.
```

## Habr (RU)

> Изображения загрузите из `docs/assets/` при публикации. Ниже готовый короткий текст; при желании расширьте его скриншотами без добавления новых обещаний.

### Заголовок

**Все лимиты ИИ перед глазами: Provider Usage для DeepSeek Harness**

### Текст

Агентные задачи любят работать долго. В самый неподходящий момент заканчивается недельная квота одного провайдера, у второго не хватает кредитов, третий не отвечает, а локальная модель упирается в видеопамять. Обычно всё это лежит в разных кабинетах, и пока обойдёшь их, контекст уже потерян.

Я собрал **Provider Usage** — открытый плагин для DeepSeek Harness, который добавляет в док композера одну спокойную строку с активным провайдером. По клику открывается панель со всеми лимитами, балансами, таймерами сброса и, при желании, метриками локальных GPU.

![Реальная панель Provider Usage](../assets/screenshots/real-panel-ru-anonymized.png)

*Реальный интерфейс; названия аккаунтов, хоста и модели, а также денежные суммы заменены вымышленными значениями.*

Что показывает панель: **OpenCode Go** (5 часов / неделя / месяц и тариф Go / Go Plus / Go Teams), **OpenAI Codex** (тариф, окна и кредиты), **Antigravity / Cloud Code** (Gemini и Claude/GPT, тарифы Google AI), **NanoGPT**, **RouterAI**, **OpenAI API** (расход за месяц, лимит, остаток до лимита) и **локальные LLM-серверы** через Prometheus — RAM, load average и каждый GPU.

![Лимиты и оставшиеся кредиты](../assets/screenshots/feature-exhausted-ru.png)

Важные детали: исчерпанный провайдер сворачивается в компактную карточку, но сохраняет оставшиеся кредиты и баланс. При сбое API включается stale-while-error — последние удачные цифры остаются с предупреждением. Секреты используются только на хосте, телеметрии нет.

![Метрики локальных GPU](../assets/screenshots/feature-gpu-ru.png)

### Установка

Скопируйте промпт из раздела «Установка» в README и отправьте своему DSH-агенту — он проверит наличие плагина, установит бандл и проверит `/provider-usage`. Вручную:

```sh
dsh plugin --profile <profile> add https://github.com/krotname/dsh-opencode-go-usage
```

Код открыт под MIT, тесты и конфигурация — в [репозитории](https://github.com/krotname/dsh-opencode-go-usage). Автоматического переключения между аккаунтами нет: маршрутизацией управляет DSH. Буду рад идеям и pull request.

## Telegram / VK (RU)

```text
Все лимиты ИИ — перед глазами.

Provider Usage — открытый плагин для DeepSeek Harness: квоты, таймеры сброса, тарифы, балансы и лимиты расходов для OpenCode Go, Codex, Antigravity, NanoGPT, RouterAI, OpenAI API и локальных LLM. А ещё RAM и GPU в той же панели.

Исчерпанный провайдер сворачивается, но кредиты остаются видны. При сбое API последние цифры не исчезают. Секреты только на хосте, телеметрии нет. Интерфейс и документация на русском и английском. MIT.

Установка промптом через ИИ-агента — в README:
https://github.com/krotname/dsh-opencode-go-usage
```

**Follow-up:** «Лимит исчерпан — не всё потеряно. В Provider Usage такой провайдер сворачивается в компактную карточку: видны окно, таймер сброса и оставшиеся кредиты. Например, OpenAI Codex может работать за счёт кредитов при 100% недельной квоты: https://github.com/krotname/dsh-opencode-go-usage»

## X / Bluesky / Threads

**EN thread:**

1. `Every AI limit in sight. Provider Usage for DeepSeek Harness shows quotas, reset timers, balances, spend limits and local GPU health in one quiet line in the composer. OpenCode Go, Codex, Antigravity, NanoGPT, RouterAI, OpenAI API + local LLMs. MIT, RU/EN.`
2. `When a quota hits 100%, the provider collapses into a compact card — but remaining credits and balances stay visible. Codex can keep working from credits after its weekly quota is gone. No surprise 429 mid-run.`
3. `The OpenAI API card shows monthly spend, the limit and what is left to the limit. If the limit is not enforced, it says so plainly instead of calling credits a “balance”. Local Prometheus metrics add GPU health to the same popover.`
4. `Install with your DSH agent from the prompt in the README. Secrets stay on the Host, no telemetry, keyboard-accessible popover. https://github.com/krotname/dsh-opencode-go-usage`

**RU thread:**

1. `Все лимиты ИИ перед глазами. Provider Usage для DeepSeek Harness показывает квоты, таймеры сброса, балансы, лимиты расходов и здоровье локальных GPU в одной спокойной строке в доке композера.`
2. `Квота достигла 100%? Провайдер сворачивается в компактную карточку, но оставляет видны ограничившее окно, таймер и кредиты. OpenAI Codex может работать за счёт кредитов после исчерпания недельной квоты.`
3. `OpenAI API: расход за месяц, лимит и остаток до него. Если лимит не применяется — интерфейс честно предупреждает. Плюс Antigravity, NanoGPT, RouterAI, OpenCode Go и локальные LLM в одной панели.`
4. `Установка промптом через ИИ-агента — в README. Секреты только на хосте, телеметрии нет, MIT. https://github.com/krotname/dsh-opencode-go-usage`

## Show HN / Product Hunt (EN)

**Show HN title:** Show HN: Provider Usage – live AI quotas, balances and local GPU health in DeepSeek Harness

```text
I built an MIT DeepSeek Harness plugin that shows live provider quotas, reset timers, balances, spend limits and local GPU metrics in one popover in the composer dock. Supports OpenCode Go, OpenAI Codex, Antigravity / Cloud Code, NanoGPT, RouterAI, OpenAI API and private LLMs via Prometheus. Exhausted providers collapse but keep credits visible; stale-while-error keeps the last good numbers. Host-only secrets, no telemetry, RU/EN UI, tests included. Repo: https://github.com/krotname/dsh-opencode-go-usage — feedback welcome.
```

**Product Hunt tagline:** Every AI limit in sight — for DeepSeek Harness

**Product Hunt description:** Live quotas, reset timers, balances, spend limits and local GPU health for OpenCode Go, Codex, Antigravity, NanoGPT, RouterAI, OpenAI API and private LLMs — in one quiet line in DeepSeek Harness. Open source, MIT, RU/EN, no telemetry.

## Ответы сообществу

Отвечать только по теме вопроса; раскрывать авторство. Примеры:

- **RU:** «Я автор Provider Usage — открытого плагина для DSH. Он показывает остаток по окнам, таймеры сброса, тарифы и балансы в доке композера; для OpenCode Go нужен провайдер с URL `opencode.ai/.../go`. В README есть промпт установки и конфигурация: https://github.com/krotname/dsh-opencode-go-usage».
- **EN:** «I’m the author of Provider Usage, an MIT DeepSeek Harness plugin for this. It adds a pill to the composer dock with quota windows, reset timers, balances, spend limits and local Prometheus GPU metrics. Install prompt and screenshots are in the README: https://github.com/krotname/dsh-opencode-go-usage».

## Измерение

- Основная ссылка: `https://github.com/krotname/dsh-opencode-go-usage`; смотреть GitHub Traffic → Referrers, views, clones и stars.
- Для будущего лендинга: UTM `?utm_source=<канал>&utm_medium=<пост|статья|видео>&utm_campaign=provider_usage_launch`. GitHub может не отражать UTM в своей статистике.
- Один канал — одна ссылка и один CTA. Не закупать отзывы и звёзды, не писать в личку без повода.
