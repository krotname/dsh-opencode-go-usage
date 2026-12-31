/**
 * Multi-provider usage monitor — DSH Client UI plugin.
 *
 * Renders native composer-dock and Models-settings surfaces using only React
 * and Host theme tokens:
 *   1. `conversation.composer.dock` (id: "opencode-go-usage", order: 2):
 *      compact live indicator for the active session provider, with a
 *      portaled popover listing every configured provider.
 *   2. `settings.models.provider-card` (key: "llm-pi-ai"):
 *      inline usage/balance block inside each provider card on Settings > Models.
 */

window.__ModuleLoader__.load({
  id: '@krt/dsh-opencode-go-usage',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const API_PATH = '/api/provider-usage'
    const POLL_MS = 60_000
    const VISIBILITY_STALE_MS = 30_000
    const FETCH_TIMEOUT_MS = 30_000

    // BEGIN GENERATED LOCALES (npm run locales:sync)
    const DICT = {
      "en": {
        "title": "Provider usage",
        "cardTitle": "Limits and balance",
        "refresh": "Refresh",
        "refreshing": "Refreshing…",
        "close": "Close",
        "rolling": "5-hour",
        "weekly": "Weekly",
        "monthly": "Monthly",
        "daily": "Daily",
        "limitFallback": "Limit",
        "weeklyInputTokens": "Weekly · input tokens",
        "dailyInputTokens": "Daily · input tokens",
        "monthlyLimit": "Monthly limit",
        "rateLimited": "Limit reached",
        "resetsIn": "resets in {countdown}",
        "resetsNow": "resets now",
        "updatedAt": "Updated {time}",
        "loading": "Loading usage…",
        "noProviders": "No providers configured.",
        "loadFailed": "Failed to load usage",
        "localNoQuota": "Local server — no quota",
        "localShort": "local",
        "unknownProvider": "No usage source for this provider",
        "noData": "No data",
        "noDataShort": "no data",
        "active": "Active",
        "balance": "Balance",
        "credits": "Credits",
        "unlimited": "Unlimited",
        "last30d": "Last 30 days",
        "requestsShort": "req.",
        "tokensShort": "tokens",
        "monthlySpend": "Monthly spend",
        "monthlyLimitLabel": "Monthly limit",
        "noLimit": "no limit",
        "pending": "Pending",
        "overageReached": "Overage limit reached",
        "errorMissingCredential": "API key or OAuth credential is not configured.",
        "errorInvalidCredential": "Saved credential is incomplete or invalid.",
        "errorUnauthorized": "Credential rejected or expired (HTTP 401).",
        "errorForbidden": "Access denied by the provider (HTTP 403).",
        "errorOpenAiNoUsageScope": "This API key cannot read organization usage (requires api.usage.read).",
        "errorNoPermission": "The key lacks permission to read usage statistics.",
        "errorInvalidResponse": "The provider returned an unexpected response.",
        "errorInvalidUrl": "Configured endpoint URL is invalid.",
        "errorResponseTooLarge": "Provider response exceeded the maximum allowed size.",
        "errorHttp": "Provider request failed (HTTP {status}).",
        "errorInternal": "Internal error while querying the provider.",
        "errorTimeout": "The provider did not respond in time.",
        "errorNetwork": "Could not reach the provider.",
        "errorRateLimited": "The provider is rate-limiting requests (HTTP 429).",
        "statusActive": "Subscription active",
        "statusInactive": "Subscription inactive",
        "statusDisabled": "Key disabled",
        "keySpend": "Key spend",
        "keyBudget": "Key budget",
        "keyRemaining": "Budget left",
        "keyOverage": "Budget overage",
        "keyUnlimited": "No key budget cap",
        "keyBlocked": "Key blocked",
        "rpmLimit": "RPM limit",
        "tpmLimit": "TPM limit",
        "server": "Server",
        "vram": "VRAM",
        "gibUnit": "GiB",
        "wattUnit": "W",
        "gpuLoad": "Load",
        "gpuTemp": "Temp",
        "gpuPower": "Power",
        "loadAverage": "Load average",
        "loadedModel": "Loaded model",
        "geminiModels": "Gemini models",
        "until": "until",
        "serverMetricsUnavailable": "Server metrics unavailable",
        "groupClaudeGpt": "Claude and GPT models",
        "groupGemini": "Gemini models",
        "remaining": "Left to limit",
        "remainingPill": "Left",
        "overLimit": "Over limit",
        "limitNotEnforced": "Spend limit is not enforced",
        "staleData": "Showing last successful data",
        "staleShort": "Stale",
        "highUsage": "High usage",
        "totalCredits": "Credits purchased",
        "totalUsage": "Credits used",
        "shortWeek": "wk",
        "shortMonth": "mo",
        "shortDay": "d",
        "shortHour": "h",
        "shortMinute": "m",
        "shortCredits": "cr.",
        "quotaLeft": "Remaining",
        "settings": "Settings",
        "basicSettings": "General",
        "advancedSettings": "Advanced",
        "collapseExhausted": "Collapse exhausted accounts",
        "showBalances": "Show balances on cards",
        "showBilling": "Show subscription dates",
        "showServers": "Show local servers and GPUs",
        "serversHidden": "Servers are hidden in Settings.",
        "detailsHidden": "Details hidden in Settings.",
        "showInactiveLimit": "Show note for inactive spending limits",
        "pollSeconds": "Check usage every",
        "minuteUnit": "min",
        "warnAt": "Warn when usage reaches",
        "save": "Save",
        "defaults": "Reset to defaults",
        "saving": "Saving…",
        "saved": "Saved",
        "settingsReadonly": "This profile is read-only.",
        "saveFailed": "Could not save changes. Try again.",
        "settingsConflict": "Settings changed elsewhere. Refresh to discard this draft and load current values.",
        "backToLimits": "Back to limits",
        "pool": "Pool",
        "nextPayment": "Next payment",
        "cancelled": "Auto-renewal off · active until",
        "scheduled": "Expected renewal",
        "prepaid": "Next period paid · current period ends",
        "periodEnd": "Period ends"
      },
      "ru": {
        "title": "Лимиты провайдеров",
        "cardTitle": "Лимиты и баланс",
        "refresh": "Обновить",
        "refreshing": "Обновление…",
        "close": "Закрыть",
        "rolling": "5 часов",
        "weekly": "Неделя",
        "monthly": "Месяц",
        "daily": "День",
        "limitFallback": "Лимит",
        "weeklyInputTokens": "Неделя · входные токены",
        "dailyInputTokens": "День · входные токены",
        "monthlyLimit": "Месячный лимит",
        "rateLimited": "Лимит исчерпан",
        "resetsIn": "сброс через {countdown}",
        "resetsNow": "сброс сейчас",
        "updatedAt": "Обновлено {time}",
        "loading": "Загрузка лимитов…",
        "noProviders": "Провайдеры не настроены.",
        "loadFailed": "Не удалось загрузить данные",
        "localNoQuota": "Локальный сервер — квота не предусмотрена",
        "localShort": "локально",
        "unknownProvider": "Источник статистики не настроен",
        "noData": "Нет данных",
        "noDataShort": "нет данных",
        "active": "Активен",
        "balance": "Баланс",
        "credits": "Кредиты",
        "unlimited": "Безлимитно",
        "last30d": "За 30 дней",
        "requestsShort": "запр.",
        "tokensShort": "токенов",
        "monthlySpend": "Расход за месяц",
        "monthlyLimitLabel": "Лимит за месяц",
        "noLimit": "без лимита",
        "pending": "В ожидании",
        "overageReached": "Достигнут лимит перерасхода",
        "errorMissingCredential": "Не настроен API-ключ или OAuth-доступ.",
        "errorInvalidCredential": "Сохранённые учётные данные неполны или некорректны.",
        "errorUnauthorized": "Доступ отклонён или истёк (HTTP 401).",
        "errorForbidden": "Провайдер запретил доступ (HTTP 403).",
        "errorOpenAiNoUsageScope": "API-ключ не имеет права читать статистику организации (требуется право api.usage.read).",
        "errorNoPermission": "Ключу не хватает прав на чтение статистики.",
        "errorInvalidResponse": "Провайдер вернул неожиданный ответ.",
        "errorInvalidUrl": "Некорректный адрес эндпоинта.",
        "errorResponseTooLarge": "Ответ провайдера превысил допустимый размер.",
        "errorHttp": "Ошибка запроса к провайдеру (HTTP {status}).",
        "errorInternal": "Внутренняя ошибка при опросе провайдера.",
        "errorTimeout": "Провайдер не ответил вовремя.",
        "errorNetwork": "Не удалось связаться с провайдером.",
        "errorRateLimited": "Провайдер ограничивает частоту запросов (HTTP 429).",
        "statusActive": "Подписка активна",
        "statusInactive": "Подписка неактивна",
        "statusDisabled": "Ключ отключён",
        "keySpend": "Расход по ключу",
        "keyBudget": "Бюджет ключа",
        "keyRemaining": "Остаток бюджета",
        "keyOverage": "Перерасход",
        "keyUnlimited": "Ключ без лимита расходов",
        "keyBlocked": "Ключ заблокирован",
        "rpmLimit": "Лимит RPM",
        "tpmLimit": "Лимит TPM",
        "server": "Сервер",
        "vram": "Видеопамять",
        "gibUnit": "ГиБ",
        "wattUnit": "Вт",
        "gpuLoad": "Нагрузка",
        "gpuTemp": "Темп.",
        "gpuPower": "Питание",
        "loadAverage": "Средняя нагрузка",
        "loadedModel": "Загруженная модель",
        "geminiModels": "Модели Gemini",
        "until": "до",
        "serverMetricsUnavailable": "Метрики сервера недоступны",
        "groupClaudeGpt": "Модели Claude и GPT",
        "groupGemini": "Модели Gemini",
        "remaining": "До лимита расходов",
        "remainingPill": "До лимита",
        "overLimit": "Перерасход",
        "limitNotEnforced": "Лимит расходов не применяется",
        "staleData": "Показаны последние успешные данные",
        "staleShort": "Устарело",
        "highUsage": "Высокий расход",
        "totalCredits": "Куплено кредитов",
        "totalUsage": "Израсходовано кредитов",
        "shortWeek": "нед",
        "shortMonth": "мес",
        "shortDay": "дн",
        "shortHour": "ч",
        "shortMinute": "м",
        "shortCredits": "кр.",
        "quotaLeft": "Осталось",
        "settings": "Настройки",
        "basicSettings": "Основные",
        "advancedSettings": "Дополнительные",
        "collapseExhausted": "Сворачивать карточки при исчерпании лимита",
        "showBalances": "Показывать балансы в карточках",
        "showBilling": "Показывать сроки подписок",
        "showServers": "Показывать локальные серверы и GPU",
        "serversHidden": "Серверы скрыты в настройках.",
        "detailsHidden": "Данные скрыты в настройках.",
        "showInactiveLimit": "Показывать заметку о неактивном лимите расходов",
        "pollSeconds": "Интервал обновления",
        "minuteUnit": "мин",
        "warnAt": "Предупреждать при расходе от",
        "save": "Сохранить",
        "defaults": "По умолчанию",
        "saving": "Сохранение…",
        "saved": "Сохранено",
        "settingsReadonly": "Профиль доступен только для чтения.",
        "saveFailed": "Не удалось сохранить. Попробуйте ещё раз.",
        "settingsConflict": "Настройки изменились в другом окне. «Обновить» заменит черновик актуальными значениями.",
        "backToLimits": "К лимитам",
        "pool": "Пул",
        "nextPayment": "Следующая оплата",
        "cancelled": "Автопродление отключено · действует до",
        "scheduled": "Ожидаемое продление",
        "prepaid": "Следующий период оплачен · текущий до",
        "periodEnd": "Конец периода"
      },
      "de": {
        "title": "Nutzung nach Anbieter",
        "cardTitle": "Limits und Guthaben",
        "refresh": "Aktualisieren",
        "refreshing": "Wird aktualisiert…",
        "close": "Schließen",
        "rolling": "5 Stunden",
        "weekly": "Wöchentlich",
        "monthly": "Monatlich",
        "daily": "Täglich",
        "limitFallback": "Limit",
        "weeklyInputTokens": "Eingabetokens pro Woche",
        "dailyInputTokens": "Eingabetokens pro Tag",
        "monthlyLimit": "Monatslimit",
        "rateLimited": "Limit erreicht",
        "resetsIn": "Zurücksetzung in {countdown}",
        "resetsNow": "Wird jetzt zurückgesetzt",
        "updatedAt": "Aktualisiert um {time}",
        "loading": "Nutzungsdaten werden geladen…",
        "noProviders": "Keine Anbieter konfiguriert.",
        "loadFailed": "Nutzungsdaten konnten nicht geladen werden",
        "localNoQuota": "Lokaler Server – kein Kontingent",
        "localShort": "lokal",
        "unknownProvider": "Für diesen Anbieter gibt es keine Quelle für Nutzungsdaten",
        "noData": "Keine Daten",
        "noDataShort": "keine Daten",
        "active": "Aktiv",
        "balance": "Guthaben",
        "credits": "Credits",
        "unlimited": "Unbegrenzt",
        "last30d": "Letzte 30 Tage",
        "requestsShort": "Anfr.",
        "tokensShort": "Tokens",
        "monthlySpend": "Monatliche Ausgaben",
        "monthlyLimitLabel": "Monatslimit",
        "noLimit": "kein Limit",
        "pending": "Ausstehend",
        "overageReached": "Limit für Mehrverbrauch erreicht",
        "errorMissingCredential": "API-Schlüssel oder OAuth-Zugangsdaten fehlen.",
        "errorInvalidCredential": "Die gespeicherten Zugangsdaten sind unvollständig oder ungültig.",
        "errorUnauthorized": "Die Zugangsdaten wurden abgelehnt oder sind abgelaufen (HTTP 401).",
        "errorForbidden": "Der Anbieter hat den Zugriff verweigert (HTTP 403).",
        "errorOpenAiNoUsageScope": "Mit diesem API-Schlüssel lassen sich die Nutzungsdaten der Organisation nicht abrufen. Dafür ist die Berechtigung api.usage.read erforderlich.",
        "errorNoPermission": "Dem Schlüssel fehlt die Berechtigung zum Lesen der Nutzungsstatistik.",
        "errorInvalidResponse": "Der Anbieter hat eine unerwartete Antwort gesendet.",
        "errorInvalidUrl": "Die konfigurierte Endpunkt-URL ist ungültig.",
        "errorResponseTooLarge": "Die Antwort des Anbieters überschreitet die zulässige Größe.",
        "errorHttp": "Die Anfrage an den Anbieter ist fehlgeschlagen (HTTP {status}).",
        "errorInternal": "Interner Fehler bei der Abfrage des Anbieters.",
        "errorTimeout": "Der Anbieter hat nicht rechtzeitig geantwortet.",
        "errorNetwork": "Der Anbieter ist nicht erreichbar.",
        "errorRateLimited": "Der Anbieter begrenzt die Anfragerate (HTTP 429).",
        "statusActive": "Abo aktiv",
        "statusInactive": "Abo inaktiv",
        "statusDisabled": "Schlüssel deaktiviert",
        "keySpend": "Ausgaben pro Schlüssel",
        "keyBudget": "Schlüsselbudget",
        "keyRemaining": "Restbudget",
        "keyOverage": "Budgetüberschreitung",
        "keyUnlimited": "Kein Budgetlimit für den Schlüssel",
        "keyBlocked": "Schlüssel gesperrt",
        "rpmLimit": "RPM-Limit",
        "tpmLimit": "TPM-Limit",
        "server": "Server",
        "vram": "VRAM",
        "gibUnit": "GiB",
        "wattUnit": "W",
        "gpuLoad": "Auslastung",
        "gpuTemp": "Temp.",
        "gpuPower": "Leistungsaufnahme",
        "loadAverage": "Durchschnittliche Systemlast",
        "loadedModel": "Geladenes Modell",
        "geminiModels": "Gemini-Modelle",
        "until": "bis",
        "serverMetricsUnavailable": "Servermetriken nicht verfügbar",
        "groupClaudeGpt": "Claude- und GPT-Modelle",
        "groupGemini": "Gemini-Modelle",
        "remaining": "Bis zum Limit verbleibend",
        "remainingPill": "Übrig",
        "overLimit": "Über dem Limit",
        "limitNotEnforced": "Ausgabenlimit wird nicht durchgesetzt",
        "staleData": "Die letzten erfolgreich abgerufenen Daten werden angezeigt",
        "staleShort": "Veraltet",
        "highUsage": "Hohe Nutzung",
        "totalCredits": "Gekaufte Credits",
        "totalUsage": "Verbrauchte Credits",
        "shortWeek": "Wo",
        "shortMonth": "Mon",
        "shortDay": "T",
        "shortHour": "h",
        "shortMinute": "min",
        "shortCredits": "Cr",
        "quotaLeft": "Verbleibend",
        "settings": "Einstellungen",
        "basicSettings": "Allgemein",
        "advancedSettings": "Erweitert",
        "collapseExhausted": "Konten bei erreichtem Limit einklappen",
        "showBalances": "Guthaben auf Karten anzeigen",
        "showBilling": "Abodaten anzeigen",
        "showServers": "Lokale Server und GPUs anzeigen",
        "serversHidden": "Server sind in den Einstellungen ausgeblendet.",
        "detailsHidden": "Daten sind in den Einstellungen ausgeblendet.",
        "showInactiveLimit": "Hinweis zu inaktiven Ausgabenlimits anzeigen",
        "pollSeconds": "Aktualisieren alle",
        "minuteUnit": "Min.",
        "warnAt": "Warnen ab",
        "save": "Speichern",
        "defaults": "Standardwerte",
        "saving": "Speichern…",
        "saved": "Gespeichert",
        "settingsReadonly": "Profil ist schreibgeschützt.",
        "saveFailed": "Speichern fehlgeschlagen. Erneut versuchen.",
        "settingsConflict": "Einstellungen geändert. Aktualisieren verwirft den Entwurf und lädt die aktuellen Werte.",
        "backToLimits": "Zurück zu den Limits",
        "pool": "Pool",
        "nextPayment": "Nächste Zahlung",
        "cancelled": "Verlängerung aus · gültig bis",
        "scheduled": "Voraussichtliche Verlängerung",
        "prepaid": "Folgezeitraum bezahlt · aktueller endet",
        "periodEnd": "Zeitraum endet"
      },
      "es": {
        "title": "Consumo por proveedor",
        "cardTitle": "Límites y saldo",
        "refresh": "Actualizar",
        "refreshing": "Actualizando…",
        "close": "Cerrar",
        "rolling": "5 horas",
        "weekly": "Semanal",
        "monthly": "Mensual",
        "daily": "Diario",
        "limitFallback": "Límite",
        "weeklyInputTokens": "Semanal · tokens de entrada",
        "dailyInputTokens": "Diario · tokens de entrada",
        "monthlyLimit": "Límite mensual",
        "rateLimited": "Límite alcanzado",
        "resetsIn": "se restablece en {countdown}",
        "resetsNow": "se restablece ahora",
        "updatedAt": "Actualizado a las {time}",
        "loading": "Cargando datos de consumo…",
        "noProviders": "No hay proveedores configurados.",
        "loadFailed": "No se pudieron cargar los datos de consumo",
        "localNoQuota": "Servidor local sin cuota de uso",
        "localShort": "local",
        "unknownProvider": "No hay una fuente de datos de consumo para este proveedor",
        "noData": "Sin datos",
        "noDataShort": "sin datos",
        "active": "Activo",
        "balance": "Saldo",
        "credits": "Créditos",
        "unlimited": "Ilimitado",
        "last30d": "Últimos 30 días",
        "requestsShort": "solic.",
        "tokensShort": "tokens",
        "monthlySpend": "Gasto mensual",
        "monthlyLimitLabel": "Límite mensual",
        "noLimit": "sin límite",
        "pending": "Pendiente",
        "overageReached": "Se alcanzó el límite de gasto adicional",
        "errorMissingCredential": "Falta configurar la clave de API o la credencial de OAuth.",
        "errorInvalidCredential": "La credencial guardada está incompleta o no es válida.",
        "errorUnauthorized": "El proveedor rechazó la credencial o esta ha caducado (HTTP 401).",
        "errorForbidden": "El proveedor denegó el acceso (HTTP 403).",
        "errorOpenAiNoUsageScope": "Esta clave de API no permite consultar el consumo de la organización. Se requiere el permiso api.usage.read.",
        "errorNoPermission": "La clave no tiene permiso para consultar las estadísticas de consumo.",
        "errorInvalidResponse": "El proveedor devolvió una respuesta inesperada.",
        "errorInvalidUrl": "La URL configurada para el punto de conexión no es válida.",
        "errorResponseTooLarge": "La respuesta del proveedor superó el tamaño máximo permitido.",
        "errorHttp": "Falló la solicitud al proveedor (HTTP {status}).",
        "errorInternal": "Error interno al consultar al proveedor.",
        "errorTimeout": "El proveedor no respondió a tiempo.",
        "errorNetwork": "No se pudo establecer la conexión con el proveedor.",
        "errorRateLimited": "El proveedor ha limitado la frecuencia de las solicitudes (HTTP 429).",
        "statusActive": "Suscripción activa",
        "statusInactive": "Suscripción inactiva",
        "statusDisabled": "Clave desactivada",
        "keySpend": "Gasto de la clave",
        "keyBudget": "Presupuesto de la clave",
        "keyRemaining": "Presupuesto restante",
        "keyOverage": "Exceso de gasto",
        "keyUnlimited": "Clave sin límite de gasto",
        "keyBlocked": "Clave bloqueada",
        "rpmLimit": "Límite de RPM",
        "tpmLimit": "Límite de TPM",
        "server": "Servidor",
        "vram": "VRAM",
        "gibUnit": "GiB",
        "wattUnit": "W",
        "gpuLoad": "Carga",
        "gpuTemp": "Temp.",
        "gpuPower": "Potencia",
        "loadAverage": "Carga media",
        "loadedModel": "Modelo cargado",
        "geminiModels": "Modelos de Gemini",
        "until": "hasta",
        "serverMetricsUnavailable": "Métricas del servidor no disponibles",
        "groupClaudeGpt": "Modelos de Claude y GPT",
        "groupGemini": "Modelos de Gemini",
        "remaining": "Disponible hasta el límite",
        "remainingPill": "Disponible:",
        "overLimit": "Límite superado",
        "limitNotEnforced": "El límite de gasto no bloquea el uso",
        "staleData": "Se muestran los datos de la última consulta correcta",
        "staleShort": "Sin actualizar",
        "highUsage": "Consumo elevado",
        "totalCredits": "Créditos comprados",
        "totalUsage": "Créditos consumidos",
        "shortWeek": "sem",
        "shortMonth": "mes",
        "shortDay": "d",
        "shortHour": "h",
        "shortMinute": "min",
        "shortCredits": "cr",
        "quotaLeft": "Restante",
        "settings": "Ajustes",
        "basicSettings": "General",
        "advancedSettings": "Avanzado",
        "collapseExhausted": "Contraer cuentas con límite agotado",
        "showBalances": "Mostrar saldos en tarjetas",
        "showBilling": "Mostrar fechas de suscripción",
        "showServers": "Mostrar servidores locales y GPU",
        "serversHidden": "Los servidores están ocultos en los ajustes.",
        "detailsHidden": "Datos ocultos en los ajustes.",
        "showInactiveLimit": "Mostrar aviso de límite de gasto inactivo",
        "pollSeconds": "Actualizar cada",
        "minuteUnit": "min",
        "warnAt": "Avisar a partir de",
        "save": "Guardar",
        "defaults": "Restablecer valores",
        "saving": "Guardando…",
        "saved": "Guardado",
        "settingsReadonly": "Perfil de solo lectura.",
        "saveFailed": "Error al guardar. Vuelve a intentarlo.",
        "settingsConflict": "Ajustes modificados. Actualizar descarta el borrador y carga los valores actuales.",
        "backToLimits": "Volver a los límites",
        "pool": "Grupo",
        "nextPayment": "Próximo pago",
        "cancelled": "Renovación desactivada · activo hasta",
        "scheduled": "Renovación prevista",
        "prepaid": "Próximo período pagado · el actual termina",
        "periodEnd": "Fin del período"
      },
      "fr": {
        "title": "Utilisation par fournisseur",
        "cardTitle": "Limites et solde",
        "refresh": "Actualiser",
        "refreshing": "Actualisation…",
        "close": "Fermer",
        "rolling": "5 heures",
        "weekly": "Par semaine",
        "monthly": "Par mois",
        "daily": "Par jour",
        "limitFallback": "Limite",
        "weeklyInputTokens": "Tokens d’entrée par semaine",
        "dailyInputTokens": "Tokens d’entrée par jour",
        "monthlyLimit": "Limite mensuelle",
        "rateLimited": "Limite atteinte",
        "resetsIn": "réinitialisation dans {countdown}",
        "resetsNow": "réinitialisation en cours",
        "updatedAt": "Mise à jour à {time}",
        "loading": "Chargement des données d’utilisation…",
        "noProviders": "Aucun fournisseur configuré.",
        "loadFailed": "Impossible de charger les données d’utilisation",
        "localNoQuota": "Serveur local sans quota",
        "localShort": "local",
        "unknownProvider": "Aucune source de données d’utilisation pour ce fournisseur",
        "noData": "Aucune donnée",
        "noDataShort": "aucune donnée",
        "active": "Actif",
        "balance": "Solde",
        "credits": "Crédits",
        "unlimited": "Illimité",
        "last30d": "30 derniers jours",
        "requestsShort": "req.",
        "tokensShort": "tokens",
        "monthlySpend": "Dépenses mensuelles",
        "monthlyLimitLabel": "Limite mensuelle",
        "noLimit": "sans limite",
        "pending": "En attente",
        "overageReached": "Plafond de dépassement atteint",
        "errorMissingCredential": "La clé API ou les identifiants OAuth ne sont pas configurés.",
        "errorInvalidCredential": "Les identifiants enregistrés sont incomplets ou incorrects.",
        "errorUnauthorized": "Identifiants refusés ou expirés (HTTP 401).",
        "errorForbidden": "Accès refusé par le fournisseur (HTTP 403).",
        "errorOpenAiNoUsageScope": "Cette clé API ne permet pas de consulter les données d’utilisation de l’organisation. L’autorisation api.usage.read est requise.",
        "errorNoPermission": "La clé ne permet pas de consulter les statistiques d’utilisation.",
        "errorInvalidResponse": "Le fournisseur a renvoyé une réponse inattendue.",
        "errorInvalidUrl": "L’URL du point de terminaison configuré n’est pas valide.",
        "errorResponseTooLarge": "La réponse du fournisseur dépasse la taille maximale autorisée.",
        "errorHttp": "Échec de la requête auprès du fournisseur (HTTP {status}).",
        "errorInternal": "Erreur interne lors de la requête auprès du fournisseur.",
        "errorTimeout": "Le fournisseur n’a pas répondu dans le délai imparti.",
        "errorNetwork": "Impossible de joindre le fournisseur.",
        "errorRateLimited": "Le fournisseur limite la fréquence des requêtes (HTTP 429).",
        "statusActive": "Abonnement actif",
        "statusInactive": "Abonnement inactif",
        "statusDisabled": "Clé désactivée",
        "keySpend": "Dépenses de la clé",
        "keyBudget": "Budget de la clé",
        "keyRemaining": "Budget restant",
        "keyOverage": "Dépassement du budget",
        "keyUnlimited": "Clé sans plafond de dépenses",
        "keyBlocked": "Clé bloquée",
        "rpmLimit": "Limite RPM",
        "tpmLimit": "Limite TPM",
        "server": "Serveur",
        "vram": "VRAM",
        "gibUnit": "Gio",
        "wattUnit": "W",
        "gpuLoad": "Charge",
        "gpuTemp": "Temp.",
        "gpuPower": "Puissance",
        "loadAverage": "Charge moyenne",
        "loadedModel": "Modèle chargé",
        "geminiModels": "Modèles Gemini",
        "until": "jusqu’à",
        "serverMetricsUnavailable": "Métriques du serveur indisponibles",
        "groupClaudeGpt": "Modèles Claude et GPT",
        "groupGemini": "Modèles Gemini",
        "remaining": "Montant disponible avant le plafond",
        "remainingPill": "Reste",
        "overLimit": "Dépassement",
        "limitNotEnforced": "La limite de dépenses ne bloque pas l’utilisation",
        "staleData": "Affichage des dernières données obtenues",
        "staleShort": "Périmé",
        "highUsage": "Utilisation élevée",
        "totalCredits": "Crédits achetés",
        "totalUsage": "Crédits utilisés",
        "shortWeek": "sem",
        "shortMonth": "mois",
        "shortDay": "j",
        "shortHour": "h",
        "shortMinute": "min",
        "shortCredits": "cr",
        "quotaLeft": "Reste",
        "settings": "Réglages",
        "basicSettings": "Général",
        "advancedSettings": "Avancé",
        "collapseExhausted": "Réduire les comptes au quota épuisé",
        "showBalances": "Afficher les soldes sur les fiches",
        "showBilling": "Afficher les dates des abonnements",
        "showServers": "Afficher les serveurs locaux et GPU",
        "serversHidden": "Les serveurs sont masqués dans les réglages.",
        "detailsHidden": "Données masquées dans les réglages.",
        "showInactiveLimit": "Signaler les plafonds de dépenses inactifs",
        "pollSeconds": "Actualiser toutes les",
        "minuteUnit": "min",
        "warnAt": "Avertir à partir de",
        "save": "Enregistrer",
        "defaults": "Par défaut",
        "saving": "Enregistrement…",
        "saved": "Enregistré",
        "settingsReadonly": "Profil en lecture seule.",
        "saveFailed": "Échec de l’enregistrement. Réessayez.",
        "settingsConflict": "Réglages modifiés. Actualiser remplace le brouillon par les valeurs actuelles.",
        "backToLimits": "Retour aux limites",
        "pool": "Groupe",
        "nextPayment": "Prochain paiement",
        "cancelled": "Renouvellement désactivé · actif jusqu’au",
        "scheduled": "Renouvellement prévu",
        "prepaid": "Période suivante payée · fin de la période actuelle",
        "periodEnd": "Fin de période"
      },
      "pt": {
        "title": "Consumo por provedor",
        "cardTitle": "Limites e saldo",
        "refresh": "Atualizar",
        "refreshing": "Atualizando…",
        "close": "Fechar",
        "rolling": "5 horas",
        "weekly": "Semanal",
        "monthly": "Mensal",
        "daily": "Diário",
        "limitFallback": "Limite",
        "weeklyInputTokens": "Semanal · tokens de entrada",
        "dailyInputTokens": "Diário · tokens de entrada",
        "monthlyLimit": "Limite mensal",
        "rateLimited": "Limite atingido",
        "resetsIn": "renova em {countdown}",
        "resetsNow": "renova agora",
        "updatedAt": "Atualizado às {time}",
        "loading": "Carregando dados de consumo…",
        "noProviders": "Nenhum provedor configurado.",
        "loadFailed": "Não foi possível carregar os dados de consumo",
        "localNoQuota": "Servidor local sem cota de uso",
        "localShort": "local",
        "unknownProvider": "Não há fonte de dados de consumo para este provedor",
        "noData": "Sem dados",
        "noDataShort": "sem dados",
        "active": "Ativo",
        "balance": "Saldo",
        "credits": "Créditos",
        "unlimited": "Ilimitado",
        "last30d": "Últimos 30 dias",
        "requestsShort": "solic.",
        "tokensShort": "tokens",
        "monthlySpend": "Gasto mensal",
        "monthlyLimitLabel": "Limite mensal",
        "noLimit": "sem limite",
        "pending": "Pendente",
        "overageReached": "Limite de gastos adicionais atingido",
        "errorMissingCredential": "É preciso configurar a chave de API ou a credencial do OAuth.",
        "errorInvalidCredential": "A credencial salva está incompleta ou é inválida.",
        "errorUnauthorized": "A credencial foi recusada ou expirou (HTTP 401).",
        "errorForbidden": "O provedor negou o acesso (HTTP 403).",
        "errorOpenAiNoUsageScope": "Esta chave de API não permite consultar o consumo da organização. É necessária a permissão api.usage.read.",
        "errorNoPermission": "A chave não tem permissão para consultar as estatísticas de consumo.",
        "errorInvalidResponse": "O provedor retornou uma resposta inesperada.",
        "errorInvalidUrl": "A URL configurada para o endpoint é inválida.",
        "errorResponseTooLarge": "A resposta do provedor excedeu o tamanho máximo permitido.",
        "errorHttp": "Falha na solicitação ao provedor (HTTP {status}).",
        "errorInternal": "Erro interno ao consultar o provedor.",
        "errorTimeout": "O provedor não respondeu a tempo.",
        "errorNetwork": "Não foi possível estabelecer conexão com o provedor.",
        "errorRateLimited": "O provedor está limitando a frequência das solicitações (HTTP 429).",
        "statusActive": "Assinatura ativa",
        "statusInactive": "Assinatura inativa",
        "statusDisabled": "Chave desativada",
        "keySpend": "Gasto da chave",
        "keyBudget": "Orçamento da chave",
        "keyRemaining": "Orçamento restante",
        "keyOverage": "Gasto excedente",
        "keyUnlimited": "Chave sem limite de gastos",
        "keyBlocked": "Chave bloqueada",
        "rpmLimit": "Limite de RPM",
        "tpmLimit": "Limite de TPM",
        "server": "Servidor",
        "vram": "VRAM",
        "gibUnit": "GiB",
        "wattUnit": "W",
        "gpuLoad": "Carga",
        "gpuTemp": "Temp.",
        "gpuPower": "Potência",
        "loadAverage": "Carga média",
        "loadedModel": "Modelo carregado",
        "geminiModels": "Modelos do Gemini",
        "until": "até",
        "serverMetricsUnavailable": "Métricas do servidor indisponíveis",
        "groupClaudeGpt": "Modelos Claude e GPT",
        "groupGemini": "Modelos do Gemini",
        "remaining": "Disponível até o limite",
        "remainingPill": "Disponível:",
        "overLimit": "Limite excedido",
        "limitNotEnforced": "O limite de gastos não bloqueia o uso",
        "staleData": "Dados da última consulta bem-sucedida",
        "staleShort": "Desatualizado",
        "highUsage": "Consumo elevado",
        "totalCredits": "Créditos comprados",
        "totalUsage": "Créditos usados",
        "shortWeek": "sem",
        "shortMonth": "mês",
        "shortDay": "d",
        "shortHour": "h",
        "shortMinute": "min",
        "shortCredits": "cr",
        "quotaLeft": "Restante",
        "settings": "Configurações",
        "basicSettings": "Geral",
        "advancedSettings": "Avançado",
        "collapseExhausted": "Recolher contas com limite esgotado",
        "showBalances": "Mostrar saldos nos cartões",
        "showBilling": "Mostrar datas de assinatura",
        "showServers": "Mostrar servidores locais e GPUs",
        "serversHidden": "Os servidores estão ocultos nas configurações.",
        "detailsHidden": "Dados ocultos nas configurações.",
        "showInactiveLimit": "Mostrar nota de limite de gastos inativo",
        "pollSeconds": "Atualizar a cada",
        "minuteUnit": "min",
        "warnAt": "Avisar a partir de",
        "save": "Salvar",
        "defaults": "Restaurar padrões",
        "saving": "Salvando…",
        "saved": "Salvo",
        "settingsReadonly": "Perfil somente leitura.",
        "saveFailed": "Falha ao salvar. Tente novamente.",
        "settingsConflict": "Configurações alteradas. Atualizar descarta o rascunho e carrega os valores atuais.",
        "backToLimits": "Voltar aos limites",
        "pool": "Grupo",
        "nextPayment": "Próximo pagamento",
        "cancelled": "Renovação desativada · ativo até",
        "scheduled": "Renovação prevista",
        "prepaid": "Próximo período pago · fim do atual",
        "periodEnd": "Fim do período"
      },
      "ja": {
        "title": "Purobaidā-betsu no riyō jōkyō",
        "cardTitle": "Jōgen to zandaka",
        "refresh": "Kōshin",
        "refreshing": "Kōshin-chū…",
        "close": "Tojiru",
        "rolling": "5-jikan",
        "weekly": "Shūkan",
        "monthly": "Gekkan",
        "daily": "Ichinichi",
        "limitFallback": "Jōgen",
        "weeklyInputTokens": "Shūkan · nyūryoku tōkun",
        "dailyInputTokens": "Ichinichi · nyūryoku tōkun",
        "monthlyLimit": "Gekkan jōgen",
        "rateLimited": "Jōgen ni tōtatsu",
        "resetsIn": "Ato {countdown} de risetto",
        "resetsNow": "Mamonaku risetto",
        "updatedAt": "Saishū kōshin: {time}",
        "loading": "Riyō jōkyō o yomikomi-chū…",
        "noProviders": "Purobaidā ga settei sarete imasen.",
        "loadFailed": "Riyō jōkyō o yomikomemasen deshita",
        "localNoQuota": "Rōkaru sābā — jōgen nashi",
        "localShort": "rōkaru",
        "unknownProvider": "Kono purobaidā no riyō jōkyō no shutokusaki ga arimasen",
        "noData": "Dēta nashi",
        "noDataShort": "nashi",
        "active": "Yūkō",
        "balance": "Zandaka",
        "credits": "Kurejitto",
        "unlimited": "Museigen",
        "last30d": "Kako 30-nichikan",
        "requestsShort": "rikuesuto",
        "tokensShort": "tōkun",
        "monthlySpend": "Gekkan riyōgaku",
        "monthlyLimitLabel": "Gekkan jōgen",
        "noLimit": "jōgen nashi",
        "pending": "Taiki-chū",
        "overageReached": "Chōka riyō no jōgen ni tōtatsu",
        "errorMissingCredential": "API kī mata wa OAuth no ninshō jōhō ga settei sarete imasen.",
        "errorInvalidCredential": "Hozon sareta ninshō jōhō ga fukanzen ka mukō desu.",
        "errorUnauthorized": "Ninshō jōhō ga kyohi sareta ka, yūkō kigen ga kirete imasu (HTTP 401).",
        "errorForbidden": "Purobaidā ga akusesu o kyohi shimashita (HTTP 403).",
        "errorOpenAiNoUsageScope": "Kono API kī de wa soshiki no riyō jōkyō o yomitoremasen (api.usage.read ga hitsuyō desu).",
        "errorNoPermission": "Kono kī ni wa riyō tōkei o yomitoru kengen ga arimasen.",
        "errorInvalidResponse": "Purobaidā kara yosōgai no ōtō ga arimashita.",
        "errorInvalidUrl": "Settei sareta endopointo no URL ga mukō desu.",
        "errorResponseTooLarge": "Purobaidā no ōtō ga kyoka sareta saidai saizu o koemashita.",
        "errorHttp": "Purobaidā e no rikuesuto ni shippai shimashita (HTTP {status}).",
        "errorInternal": "Purobaidā e no toiawase-chū ni naibu erā ga hassei shimashita.",
        "errorTimeout": "Jikan-nai ni purobaidā kara ōtō ga arimasen deshita.",
        "errorNetwork": "Purobaidā ni setsuzoku dekimasen deshita.",
        "errorRateLimited": "Purobaidā ga rikuesuto no hindo o seigen shite imasu (HTTP 429).",
        "statusActive": "Keiyaku yūkō",
        "statusInactive": "Keiyaku mukō",
        "statusDisabled": "Kī wa mukō",
        "keySpend": "Kī no riyōgaku",
        "keyBudget": "Kī no yosan",
        "keyRemaining": "Yosan no nokori",
        "keyOverage": "Yosan chōkagaku",
        "keyUnlimited": "Kī no yosan jōgen nashi",
        "keyBlocked": "Kī wa burokku-zumi",
        "rpmLimit": "RPM jōgen",
        "tpmLimit": "TPM jōgen",
        "server": "Sābā",
        "vram": "VRAM",
        "gibUnit": "GiB",
        "wattUnit": "W",
        "gpuLoad": "Fuka",
        "gpuTemp": "Ondo",
        "gpuPower": "Shōhi denryoku",
        "loadAverage": "Heikin fuka",
        "loadedModel": "Yomikomi-zumi no moderu",
        "geminiModels": "Gemini moderu",
        "until": "Kigen:",
        "serverMetricsUnavailable": "Sābā no shihyō o shutoku dekimasen",
        "groupClaudeGpt": "Claude to GPT no moderu",
        "groupGemini": "Gemini moderu",
        "remaining": "Jōgen made no nokori",
        "remainingPill": "Nokori",
        "overLimit": "Jōgen chōka",
        "limitNotEnforced": "Shishutsu jōgen wa tekiyō saremasen",
        "staleData": "Zenkai shutoku ni seikō shita dēta o hyōji shite imasu",
        "staleShort": "Furui dēta",
        "highUsage": "Riyōryō ga ōi",
        "totalCredits": "Kōnyū-zumi kurejitto",
        "totalUsage": "Shiyō-zumi kurejitto",
        "shortWeek": "shū",
        "shortMonth": "getsu",
        "shortDay": "nichi",
        "shortHour": "h",
        "shortMinute": "min",
        "shortCredits": "cr",
        "quotaLeft": "Nokori",
        "settings": "Settei",
        "basicSettings": "Kihon",
        "advancedSettings": "Shōsai",
        "collapseExhausted": "Jōgen ni tasshita akaunto o tatamu",
        "showBalances": "Kādo ni zandaka o hyōji",
        "showBilling": "Keiyaku kigen o hyōji",
        "showServers": "Rōkaru sābā to GPU o hyōji",
        "serversHidden": "Settei de sābā ga hihyōji desu.",
        "detailsHidden": "Settei de dēta ga hihyōji desu.",
        "showInactiveLimit": "Mukō na shishutsu jōgen no chūki o hyōji",
        "pollSeconds": "Kōshin kankaku",
        "minuteUnit": "min",
        "warnAt": "Keikoku no kijun",
        "save": "Hozon",
        "defaults": "Shoki settei",
        "saving": "Hozon-chū…",
        "saved": "Hozon shimashita",
        "settingsReadonly": "Yomikomi senyō desu.",
        "saveFailed": "Hozon dekimasen. Saishikō shite kudasai.",
        "settingsConflict": "Settei ga kawarimashita. Kōshin de shitagaki o haki shimasu.",
        "backToLimits": "Jōgen ni modoru",
        "pool": "Pūru",
        "nextPayment": "Tsugi no shiharai",
        "cancelled": "Jidō kōshin nashi · yūkō kigen",
        "scheduled": "Kōshin yotei",
        "prepaid": "Jikai shiharai-zumi · konki matsu",
        "periodEnd": "Kikan shūryō"
      },
      "zh": {
        "title": "Fúwùshāng yòngliàng",
        "cardTitle": "Xiàn'é hé yú'é",
        "refresh": "Shuāxīn",
        "refreshing": "Zhèngzài shuāxīn…",
        "close": "Guānbì",
        "rolling": "5 xiǎoshí",
        "weekly": "Měi zhōu",
        "monthly": "Měi yuè",
        "daily": "Měi tiān",
        "limitFallback": "Xiàn'é",
        "weeklyInputTokens": "Měi zhōu · shūrù lìngpái",
        "dailyInputTokens": "Měi tiān · shūrù lìngpái",
        "monthlyLimit": "Měi yuè xiàn'é",
        "rateLimited": "Yǐ dá xiàn'é",
        "resetsIn": "{countdown} hòu chóngzhì",
        "resetsNow": "Lìjí chóngzhì",
        "updatedAt": "Gēngxīn shíjiān: {time}",
        "loading": "Zhèngzài jiāzài yòngliàng…",
        "noProviders": "Wèi pèizhì rènhé fúwùshāng.",
        "loadFailed": "Wúfǎ jiāzài yòngliàng",
        "localNoQuota": "Běndì fúwùqì — wú pèi'é xiànzhì",
        "localShort": "běndì",
        "unknownProvider": "Gāi fúwùshāng méiyǒu yòngliàng shùjùyuán",
        "noData": "Zàn wú shùjù",
        "noDataShort": "wú shùjù",
        "active": "Yǐ qǐyòng",
        "balance": "Yú'é",
        "credits": "Jīfēn",
        "unlimited": "Wú xiànzhì",
        "last30d": "Zuìjìn 30 tiān",
        "requestsShort": "cì qǐngqiú",
        "tokensShort": "lìngpái",
        "monthlySpend": "Měi yuè zhīchū",
        "monthlyLimitLabel": "Měi yuè xiàn'é",
        "noLimit": "wú xiànzhì",
        "pending": "Dài chǔlǐ",
        "overageReached": "Yǐ dá chāo'é fèiyòng shàngxiàn",
        "errorMissingCredential": "Wèi pèizhì API mìyào huò OAuth píngjù.",
        "errorInvalidCredential": "Yǐ bǎocún de píngjù bù wánzhěng huò wúxiào.",
        "errorUnauthorized": "Píngjù bèi jùjué huò yǐ guòqī (HTTP 401).",
        "errorForbidden": "Fúwùshāng jùjué le fǎngwèn (HTTP 403).",
        "errorOpenAiNoUsageScope": "Cǐ API mìyào wúfǎ dúqǔ zǔzhī de yòngliàng (xūyào api.usage.read quánxiàn).",
        "errorNoPermission": "Cǐ mìyào wúquán dúqǔ yòngliàng tǒngjì.",
        "errorInvalidResponse": "Fúwùshāng fǎnhuí le yùqī zhī wài de xiǎngyìng.",
        "errorInvalidUrl": "Pèizhì de duāndiǎn URL wúxiào.",
        "errorResponseTooLarge": "Fúwùshāng de xiǎngyìng dàxiǎo chāoguò le yǔnxǔ de shàngxiàn.",
        "errorHttp": "Xiàng fúwùshāng fāsòng qǐngqiú shībài (HTTP {status}).",
        "errorInternal": "Cháxún fúwùshāng shí fāshēng nèibù cuòwù.",
        "errorTimeout": "Fúwùshāng wèi néng jíshí xiǎngyìng.",
        "errorNetwork": "Wúfǎ liánjiē dào fúwùshāng.",
        "errorRateLimited": "Fúwùshāng zhèngzài xiànzhì qǐngqiú pínlǜ (HTTP 429).",
        "statusActive": "Dìngyuè yǒuxiào",
        "statusInactive": "Dìngyuè wèi jīhuó",
        "statusDisabled": "Mìyào yǐ tíngyòng",
        "keySpend": "Mìyào zhīchū",
        "keyBudget": "Mìyào yùsuàn",
        "keyRemaining": "Shèngyú yùsuàn",
        "keyOverage": "Chāozhī jīn'é",
        "keyUnlimited": "Mìyào yùsuàn wú shàngxiàn",
        "keyBlocked": "Mìyào yǐ bèi suǒdìng",
        "rpmLimit": "RPM shàngxiàn",
        "tpmLimit": "TPM shàngxiàn",
        "server": "Fúwùqì",
        "vram": "VRAM",
        "gibUnit": "GiB",
        "wattUnit": "W",
        "gpuLoad": "Fùzài",
        "gpuTemp": "Wēndù",
        "gpuPower": "Gōnghào",
        "loadAverage": "Píngjūn fùzài",
        "loadedModel": "Yǐ jiāzài de móxíng",
        "geminiModels": "Gemini móxíng",
        "until": "zhì",
        "serverMetricsUnavailable": "Wúfǎ huòqǔ fúwùqì zhǐbiāo",
        "groupClaudeGpt": "Claude hé GPT móxíng",
        "groupGemini": "Gemini móxíng",
        "remaining": "Shèngyú édù",
        "remainingPill": "Shèngyú",
        "overLimit": "Yǐ chāo'é",
        "limitNotEnforced": "Zhīchū shàngxiàn bù qiángzhì zhíxíng",
        "staleData": "Zhèngzài xiǎnshì shàng cì chénggōng huòqǔ de shùjù",
        "staleShort": "Yǐ guòshí",
        "highUsage": "Yòngliàng jiào gāo",
        "totalCredits": "Yǐ gòumǎi de jīfēn",
        "totalUsage": "Yǐ shǐyòng de jīfēn",
        "shortWeek": "zhōu",
        "shortMonth": "yuè",
        "shortDay": "tiān",
        "shortHour": "h",
        "shortMinute": "min",
        "shortCredits": "jīfēn",
        "quotaLeft": "Shèngyú",
        "settings": "Settings",
        "basicSettings": "General",
        "advancedSettings": "Advanced",
        "collapseExhausted": "Collapse exhausted accounts",
        "showBalances": "Show balances on cards",
        "showBilling": "Show subscription dates",
        "showServers": "Show local servers and GPUs",
        "serversHidden": "Servers are hidden in Settings.",
        "detailsHidden": "Details hidden in Settings.",
        "showInactiveLimit": "Show note for inactive spending limits",
        "pollSeconds": "Check usage every",
        "minuteUnit": "min",
        "warnAt": "Warn when usage reaches",
        "save": "Save",
        "defaults": "Reset to defaults",
        "saving": "Saving…",
        "saved": "Saved",
        "settingsReadonly": "This profile is read-only.",
        "saveFailed": "Could not save changes. Try again.",
        "settingsConflict": "Settings changed elsewhere. Refresh to discard this draft and load current values.",
        "backToLimits": "Back to limits",
        "pool": "Zhànghù chí",
        "nextPayment": "Xià cì fùkuǎn",
        "cancelled": "Yǐ guānbì zìdòng xùfèi · yǒuxiào qī zhì",
        "scheduled": "Yùjì xùfèi",
        "prepaid": "Xià qī yǐ fùkuǎn · běn qī jiéshù",
        "periodEnd": "Běn qī jiéshù"
      }
    }
    // END GENERATED LOCALES

    const CSS = [
      '.ocg-anchor{display:inline-flex;align-items:center;min-width:0;font-size:calc(var(--dsh-content-font-size-secondary,13px) - 1px);line-height:calc(20px + var(--dsh-content-font-delta-secondary,0px));}',
      '.ocg-pill{display:inline-flex;align-items:center;gap:6px;box-sizing:border-box;max-width:100%;padding:1px 8px;border:none;border-radius:var(--dsw-radius-sm,6px);background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-variant-numeric:tabular-nums;line-height:inherit;white-space:nowrap;cursor:pointer;transition:background 120ms ease,color 120ms ease;}',
      '.ocg-pill:hover,.ocg-pill[aria-expanded="true"]{background:var(--dsw-alias-interactive-bg-hover,var(--dsw-alias-bg-layer-2));color:var(--dsw-alias-label-primary);}',
      '.ocg-pill:focus-visible{outline:1.5px solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary,var(--dsw-alias-brand-primary)));outline-offset:1px;}',
      '.ocg-pill-label{min-width:0;overflow:hidden;text-overflow:ellipsis;}',
      '.ocg-anchor{max-width:100%;}',
      '.ocg-pill-label{flex:0 1 auto;white-space:nowrap;}',
      '.ocg-sep{opacity:0.45;margin:0 4px;}',
      '.ocg-dot{width:6px;height:6px;border-radius:999px;corner-shape:round;flex:none;background:var(--dsw-alias-state-success-primary);}',
      '.ocg-dot-warn{background:var(--dsw-alias-state-warn-primary);}',
      '.ocg-dot-err{background:var(--dsw-alias-state-error-primary);}',
      '.ocg-dot-idle{background:var(--dsw-alias-state-idle-primary);}',
      '.ocg-dot-stale{background:transparent;box-shadow:inset 0 0 0 1.5px var(--dsw-alias-state-warn-primary);}',
      '.ocg-popover{position:fixed;z-index:1150;box-sizing:border-box;width:min(492px,calc(100vw - 24px));overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;touch-action:pan-y;-webkit-overflow-scrolling:touch;padding:0 12px 9px;border-radius:var(--dsw-radius-lg,12px);background:var(--dsw-specific-menu,var(--dsw-alias-bg-layer-2));backdrop-filter:var(--dsw-menu-backdrop-filter,none);-webkit-backdrop-filter:var(--dsw-menu-backdrop-filter,none);border:1px solid var(--dsw-alias-border-l2,var(--dsw-alias-border-l1));box-shadow:var(--dsw-elevation-prominent);--dsh-scrollbar-thumb:var(--dsw-alias-scrollbar-bg-l2);color:var(--dsw-alias-label-primary);font-size:12px;line-height:16px;font-variant-numeric:tabular-nums;}',
      '.ocg-popover:focus{outline:none;}',
      '.ocg-head{position:sticky;top:0;z-index:2;display:flex;align-items:center;justify-content:space-between;gap:4px 12px;flex-wrap:wrap;margin:0 -12px 6px;padding:9px 12px 6px;border-bottom:1px solid var(--dsw-alias-border-l2,var(--dsw-alias-border-l1));background:var(--dsw-specific-menu,var(--dsw-alias-bg-layer-2));}',
      '.ocg-head-actions{display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap;max-width:100%;}',
      '.ocg-title{display:inline-flex;align-items:center;gap:6px;min-width:0;font-weight:600;color:var(--dsw-alias-label-primary);}',
      '.ocg-title{flex:0 1 auto;overflow-wrap:anywhere;}',
      '.ocg-btn{display:inline-flex;align-items:center;justify-content:center;gap:5px;min-height:26px;padding:3px 10px;border-radius:var(--dsw-radius-sm,6px);border:1px solid var(--dsw-alias-border-l2,var(--dsw-alias-border-l1));background:var(--dsw-alias-card-fill,var(--dsw-alias-bg-layer-1));color:var(--dsw-alias-label-primary);font:inherit;font-size:11px;cursor:pointer;transition:background 120ms ease,border-color 120ms ease;white-space:nowrap;}',
      '.ocg-btn-icon{padding:3px 7px;min-width:26px;}',
      '.ocg-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,var(--dsw-alias-bg-layer-2));border-color:var(--dsw-alias-border-l3,var(--dsw-alias-border-l2));}',
      '.ocg-btn:disabled{opacity:0.6;cursor:default;}',
      '.ocg-btn:focus-visible{outline:1.5px solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary,var(--dsw-alias-brand-primary)));outline-offset:1px;}',
      '.ocg-list{display:flex;flex-direction:column;gap:3px;}',
      '.ocg-provider{display:flex;flex-direction:column;gap:2px;padding:4px 9px;border-radius:var(--dsw-radius-sm,8px);background:var(--dsw-alias-card-fill,var(--dsw-alias-bg-layer-1));border:1px solid var(--dsw-alias-border-l2,var(--dsw-alias-border-l1));min-width:0;}',
      '.ocg-provider-compact{gap:1px;padding:3px 9px;}',
      '.ocg-provider-compact .ocg-provider-head{gap:2px 6px;}',
      '.ocg-provider-compact .ocg-provider-name{font-size:11.5px;line-height:16px;}',
      '.ocg-provider-compact .ocg-chip{font-size:9.5px;line-height:14px;padding:0 5px;}',
      '.ocg-compact-line{color:var(--dsw-alias-state-error-primary);font-size:10.5px;line-height:14px;overflow-wrap:anywhere;}',
      '.ocg-compact-balances{gap:3px;}',
      '.ocg-compact-balances .ocg-balance{padding:1px 6px;font-size:10px;line-height:14px;}',
      '.ocg-local-list{display:flex;flex-direction:column;gap:3px;}',
      '.ocg-local-row{display:flex;align-items:center;justify-content:space-between;gap:4px 8px;flex-wrap:wrap;min-width:0;font-size:11.5px;}',
      '.ocg-local-name{color:var(--dsw-alias-label-primary);font-weight:500;flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
      '.ocg-local-name{white-space:normal;overflow-wrap:anywhere;word-break:break-all;}',
      '.ocg-local-note{color:var(--dsw-alias-label-secondary);flex:0 1 auto;max-width:100%;overflow-wrap:anywhere;}',
      '.ocg-warn-text{color:var(--dsw-alias-state-warn-label,var(--dsw-alias-state-warn-primary));font-size:11.5px;overflow-wrap:anywhere;}',
      '.ocg-provider-active{border-color:var(--dsw-alias-brand-primary);}',
      '.ocg-provider-head{display:flex;align-items:center;justify-content:space-between;gap:2px 8px;flex-wrap:wrap;}',
      '.ocg-provider-name{font-weight:600;color:var(--dsw-alias-label-primary);min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:100%;}',
      '.ocg-provider-name{flex:0 1 auto;white-space:normal;overflow-wrap:anywhere;word-break:break-all;}',
      '.ocg-chips{display:inline-flex;align-items:center;gap:4px;flex-wrap:wrap;}',
      '.ocg-chip{font-size:10px;font-weight:500;padding:1px 6px;border-radius:999px;corner-shape:round;background:var(--dsw-alias-bg-module-platform,var(--dsw-alias-bg-layer-2));color:var(--dsw-alias-brand-primary);border:1px solid var(--dsw-alias-border-l2,var(--dsw-alias-border-l1));flex:none;white-space:nowrap;}',
      '.ocg-chip{flex:0 1 auto;max-width:100%;white-space:normal;overflow-wrap:anywhere;}',
      '.ocg-chip-err{color:var(--dsw-alias-state-error-primary);}',
      '.ocg-chip-warn{color:var(--dsw-alias-state-warn-label,var(--dsw-alias-state-warn-primary));}',
      '.ocg-chip-muted{color:var(--dsw-alias-label-secondary);}',
      '.ocg-meters{display:flex;flex-direction:column;gap:7px;}',
      '.ocg-meter{display:flex;flex-direction:column;gap:3px;}',
      '.ocg-meter-row{display:flex;align-items:baseline;justify-content:space-between;gap:2px 8px;flex-wrap:wrap;font-size:11.5px;}',
      '.ocg-meter-label{color:var(--dsw-alias-label-secondary);min-width:0;flex:1 1 110px;overflow-wrap:anywhere;}',
      '.ocg-meter-val{display:inline-flex;align-items:baseline;gap:6px;flex-wrap:wrap;justify-content:flex-end;color:var(--dsw-alias-label-primary);font-weight:500;flex:0 1 auto;max-width:100%;}',
      '.ocg-meter-reset{color:var(--dsw-alias-label-secondary);font-weight:400;font-size:11px;overflow-wrap:anywhere;}',
      '.ocg-track{height:5px;direction:ltr;border-radius:999px;corner-shape:round;background:var(--dsw-alias-interactive-bg-hover,var(--dsw-alias-bg-layer-2));overflow:hidden;}',
      '.ocg-fill{height:100%;border-radius:999px;corner-shape:round;background:var(--dsw-alias-brand-primary);transition:width 200ms ease;}',
      '.ocg-fill-warn{background:var(--dsw-alias-state-warn-primary);}',
      '.ocg-fill-err{background:var(--dsw-alias-state-error-primary);}',
      '.ocg-err-text{color:var(--dsw-alias-state-error-primary);font-size:11.5px;overflow-wrap:anywhere;}',
      '.ocg-muted{color:var(--dsw-alias-label-secondary);font-size:11.5px;}',
      '.ocg-balances{display:flex;flex-wrap:wrap;gap:6px;}',
      '.ocg-balance{display:inline-flex;align-items:baseline;gap:5px;padding:2px 7px;border-radius:var(--dsw-radius-sm,6px);background:var(--dsw-alias-bg-module-platform,var(--dsw-alias-bg-layer-2));border:1px solid var(--dsw-alias-border-l1);font-size:11.5px;}',
      '.ocg-balances{min-width:0;}',
      '.ocg-balance{min-width:0;max-width:100%;flex-wrap:wrap;}',
      '.ocg-balance-label{color:var(--dsw-alias-label-secondary);}',
      '.ocg-balance-label{min-width:0;overflow-wrap:anywhere;}',
      '.ocg-balance-value{color:var(--dsw-alias-label-primary);font-weight:600;min-width:0;overflow-wrap:anywhere;}',
      '.ocg-stats{display:flex;flex-wrap:wrap;gap:2px 10px;color:var(--dsw-alias-label-secondary);font-size:11px;line-height:16px;}',
      '.ocg-stat{white-space:normal;max-width:100%;overflow-wrap:anywhere;}',
      '.ocg-stat-strong{color:var(--dsw-alias-label-primary);font-weight:600;}',
      '.ocg-stat-warn{color:var(--dsw-alias-state-warn-label,var(--dsw-alias-state-warn-primary));flex:1 0 100%;white-space:normal;overflow-wrap:anywhere;}',
      '.ocg-stat-danger{color:var(--dsw-alias-state-error-primary);flex:1 0 100%;white-space:normal;overflow-wrap:anywhere;}',
      '.ocg-foot{display:flex;align-items:center;justify-content:space-between;gap:3px 8px;flex-wrap:wrap;margin-top:6px;padding-top:5px;border-top:1px solid var(--dsw-alias-border-l2,var(--dsw-alias-border-l1));color:var(--dsw-alias-label-secondary);font-size:11px;}',
      '.ocg-foot>*{min-width:0;overflow-wrap:anywhere;}',
      '.ocg-code{font-family:var(--ds-font-family-code,ui-monospace,SFMono-Regular,Menlo,Consolas,monospace);font-size:10.5px;padding:1px 5px;border-radius:4px;background:var(--dsw-alias-bg-module-platform,var(--dsw-alias-bg-layer-2));color:var(--dsw-alias-label-secondary);}',
      '.ocg-popover .ocg-meters{gap:3px;}',
      '.ocg-popover .ocg-meter{flex-flow:row wrap;align-items:baseline;gap:0 8px;}',
      '.ocg-popover .ocg-meter-row{flex:1 1 auto;max-width:100%;}',
      '.ocg-popover .ocg-meter-label{flex-basis:auto;}',
      '.ocg-popover .ocg-meter>.ocg-meter-reset{max-width:100%;}',
      '.ocg-popover .ocg-meter>.ocg-track{order:1;flex:0 0 100%;}',
      '.ocg-popover .ocg-balances{row-gap:3px;}',
      '.ocg-popover .ocg-provider:not(.ocg-provider-compact):has(>.ocg-balances){flex-flow:row wrap;align-items:center;column-gap:8px;}',
      '.ocg-popover .ocg-provider:not(.ocg-provider-compact):has(>.ocg-balances)>:not(.ocg-provider-head,.ocg-balances){flex:1 1 100%;min-width:0;}',
      '.ocg-popover .ocg-provider-head{flex:1 1 auto;gap:2px 8px;min-width:0;}',
      '.ocg-popover .ocg-server{gap:3px;}',
      '.ocg-popover .ocg-gpus{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(212px,100%),1fr));gap:6px;}',
      '.ocg-popover .ocg-gpu{padding:3px 8px;gap:2px;}',
      '@media (max-height:760px){.ocg-popover{padding:7px 12px;}.ocg-card{padding:8px 10px;gap:6px;}}',
      '.ocg-card{padding:10px 12px;border-radius:var(--dsw-radius-sm,8px);background:var(--dsw-alias-card-fill,var(--dsw-alias-bg-layer-1));border:1px solid var(--dsw-alias-border-l2,var(--dsw-alias-border-l1));font-size:12px;line-height:18px;font-variant-numeric:tabular-nums;display:flex;flex-direction:column;gap:8px;}',
      '.ocg-card-head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;}',
      '.ocg-card-muted{padding:6px 10px;border-radius:var(--dsw-radius-sm,8px);background:var(--dsw-alias-card-fill,var(--dsw-alias-bg-layer-1));border:1px solid var(--dsw-alias-border-l2,var(--dsw-alias-border-l1));color:var(--dsw-alias-label-secondary);font-size:11.5px;display:flex;align-items:center;gap:6px;flex-wrap:wrap;}',
      '.ocg-server{display:flex;flex-direction:column;gap:5px;min-width:0;}',
      '.ocg-server-head{display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;min-width:0;font-size:11px;color:var(--dsw-alias-label-secondary);}',
      '.ocg-server-head>span{min-width:0;overflow-wrap:anywhere;}',
      '.ocg-server-name{flex:0 1 auto;}',
      '.ocg-server-name{font-weight:600;color:var(--dsw-alias-label-primary);}',
      '.ocg-server-rows{display:flex;flex-direction:column;gap:2px;}',
      '.ocg-server-row{display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;font-size:11px;color:var(--dsw-alias-label-secondary);}',
      '.ocg-server-row>*{min-width:0;overflow-wrap:anywhere;}',
      '.ocg-server-row b{font-weight:500;color:var(--dsw-alias-label-primary);}',
      '.ocg-track-sm{height:3px;border-radius:999px;corner-shape:round;background:var(--dsw-alias-interactive-bg-hover,var(--dsw-alias-bg-layer-2));overflow:hidden;}',
      '.ocg-server-rows .ocg-track-sm{margin-top:2px;margin-bottom:2px;}',
      '.ocg-fill-ok{background:var(--dsw-alias-state-success-primary);}',
      '.ocg-val-ok{color:var(--dsw-alias-state-success-primary) !important;}',
      '.ocg-val-warn{color:var(--dsw-alias-state-warn-label,var(--dsw-alias-state-warn-primary)) !important;}',
      '.ocg-val-err{color:var(--dsw-alias-state-error-primary) !important;}',
      '.ocg-gpus{display:flex;flex-direction:column;gap:5px;}',
      '.ocg-gpu{padding:6px 8px;border-radius:var(--dsw-radius-sm,6px);background:var(--dsw-alias-bg-module-platform,var(--dsw-alias-bg-layer-2));border:1px solid var(--dsw-alias-border-l1);display:flex;flex-direction:column;gap:4px;min-width:0;}',
      '.ocg-gpu-head{display:flex;justify-content:space-between;gap:4px 8px;flex-wrap:wrap;font-size:11px;font-weight:600;color:var(--dsw-alias-label-primary);}',
      '.ocg-gpu-head>*{min-width:0;overflow-wrap:anywhere;}',
      '.ocg-gpu-grid{display:flex;flex-wrap:wrap;gap:2px 10px;font-size:10.5px;line-height:15px;color:var(--dsw-alias-label-secondary);}',
      '.ocg-gpu-item{display:inline-flex;gap:4px;flex-wrap:wrap;min-width:0;max-width:100%;white-space:normal;}',
      '.ocg-gpu-item b{font-weight:500;color:var(--dsw-alias-label-primary);}',
      '.ocg-settings{max-width:660px;padding:16px;color:var(--dsw-alias-label-primary);}',
      '.ocg-settings{box-sizing:border-box;width:100%;}',
      '.ocg-settings select{max-width:100%;min-width:0;}',
      '.ocg-settings h2{font-size:16px;margin:0 0 14px;}',
      '.ocg-options{display:grid;gap:12px;font-size:13px;line-height:1.45;color:var(--dsw-alias-label-primary);}',
      '.ocg-options fieldset{min-width:0;margin:0;padding:4px 12px;border:1px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-sm,8px);}',
      '.ocg-options legend{padding:0 4px;font-weight:600;}',
      '.ocg-option,.ocg-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap;}',
      '.ocg-option{justify-content:space-between;padding:9px 0;cursor:pointer;}',
      '.ocg-option+.ocg-option{border-top:1px solid var(--dsw-alias-border-l1);}',
      '.ocg-option span{flex:1;min-width:80px;overflow-wrap:anywhere;}',
      '.ocg-option select{font:inherit;color:inherit;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l2);border-radius:6px;padding:4px 8px;}',
      '.ocg-option input{width:17px;height:17px;margin:0;cursor:pointer;}',
      '.ocg-actions .ocg-btn{font-size:12px;min-height:30px;}',
      '.ocg-actions .ocg-save:not(:disabled),.ocg-btn[aria-pressed=true]{border-color:var(--dsw-alias-brand-primary);font-weight:600;}',

      '@media (pointer:coarse){.ocg-pill{min-height:32px;padding:4px 10px;}.ocg-btn{min-height:32px;padding:5px 12px;}.ocg-btn-icon{min-width:32px;padding:5px 8px;}}',
      '@media (max-width:480px){.ocg-popover{width:calc(100vw - 16px);padding:0 10px 8px;}.ocg-head{margin:0 -10px 6px;padding:8px 10px 6px;}.ocg-provider{padding:4px 7px;}.ocg-card{padding:8px 10px;}.ocg-head{gap:4px 8px;}.ocg-head-actions{margin-left:auto;}.ocg-btn{min-height:32px;padding:5px 10px;}.ocg-btn-icon{min-width:32px;padding:5px 8px;}.ocg-pill{min-height:32px;padding:4px 6px;gap:4px;font-size:11px;white-space:normal;}.ocg-pill-label{white-space:normal;overflow:visible;text-overflow:clip;overflow-wrap:anywhere;line-height:16px;}.ocg-meter-row{gap:2px 6px;}.ocg-popover .ocg-provider:not(.ocg-provider-compact):has(>.ocg-balances){flex-flow:column nowrap;align-items:stretch;}.ocg-popover .ocg-provider:not(.ocg-provider-compact):has(>.ocg-balances)>.ocg-balances{flex:1 1 auto;}.ocg-popover .ocg-gpus{grid-template-columns:minmax(0,1fr);}.ocg-settings{padding:12px;}}',
    ].join('\n')

    function formatTemplate(str, vars) {
      if (!vars) return str
      return str.replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined ? String(vars[k]) : ''))
    }

    function localizeGroupName(rawGroup, lang, t) {
      if (typeof rawGroup !== 'string' || rawGroup.trim() === '') return rawGroup
      const normalized = rawGroup.trim()
      if (/^claude and gpt models$/i.test(normalized)) return t('groupClaudeGpt')
      if (/^gemini( models)?$/i.test(normalized)) return t('groupGemini')
      return rawGroup
    }

    function getLocaleService(ctx) {
      try {
        return ctx.get('locale') || ctx.locale || null
      } catch {
        return ctx.locale || null
      }
    }

    function languageOf(tag) {
      const id = String(tag || '').trim().toLowerCase().split(/[-_]/)[0]
      return Object.hasOwn(DICT, id) ? id : null
    }

    function numberLocale(lang) {
      return ({ en: 'en-US', ru: 'ru-RU', zh: 'en-US', ja: 'en-US' })[lang] || lang
    }

    function pickLocaleId(ctx) {
      try {
        const service = getLocaleService(ctx)
        const snap = service?.getSnapshot?.() || service?.getLocale?.()
        const tag = typeof snap === 'string' ? snap : snap?.active || snap?.id || snap?.locale || snap?.language
        if (tag && tag !== 'auto') return languageOf(tag) || 'en'
      } catch { /* Fall back to browser preferences. */ }
      const nav = typeof navigator !== 'undefined' ? navigator : null
      const tags = nav?.languages?.length ? nav.languages : [nav?.language]
      return tags.map(languageOf).find(Boolean) || 'en'
    }

    const HOUR_MS = 3_600_000
    const CLOCK_WINDOW_MS = 36 * HOUR_MS

    function formatCountdown(resetsAtIso, nowMs, lang) {
      if (!resetsAtIso) return null
      const target = Date.parse(resetsAtIso)
      if (!Number.isFinite(target)) return null
      const diff = target - nowMs
      const units = DICT[lang]
      if (diff <= 0) return null
      if (diff >= 24 * HOUR_MS) return `${Math.round(diff / (24 * HOUR_MS))}${units.shortDay}`
      return `${diff < HOUR_MS ? '<1' : Math.round(diff / HOUR_MS)}${units.shortHour}`
    }

    function formatClock(iso, lang) {
      if (!iso) return ''
      const d = new Date(iso)
      if (!Number.isFinite(d.getTime())) return ''
      try {
        return new Intl.DateTimeFormat(numberLocale(lang), {
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        }).format(d)
      } catch {
        return ''
      }
    }

    function formatUsageDate(iso, lang, nowMs = Date.now()) {
      if (typeof iso !== 'string' || !/^\d{4}-\d{2}-\d{2}(?:T|$)/.test(iso)) return ''
      const date = new Date(iso)
      if (!Number.isFinite(date.getTime())) return ''
      // A billing day is a calendar date, not midnight in the viewer's zone.
      const dayOnly = iso.length === 10
      if (dayOnly && !date.toISOString().startsWith(iso)) return ''
      return new Intl.DateTimeFormat(numberLocale(lang), {
        year: 'numeric', month: '2-digit', day: '2-digit',
        ...(dayOnly ? { timeZone: 'UTC' } : date.getTime() - nowMs < CLOCK_WINDOW_MS
          ? { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } : {}),
      }).format(date)
    }

    function resetText(meter, lang, t, nowMs) {
      const clock = formatUsageDate(meter.resetsAt, lang, nowMs)
      if (!clock) return ''
      const countdown = formatCountdown(meter.resetsAt, nowMs, lang)
      return `${countdown ? formatTemplate(t('resetsIn'), { countdown }) : t('resetsNow')} · ${clock}`
    }

    function billingLine(item, lang, t, nowMs) {
      const payment = formatUsageDate(item.nextPaymentAt, lang, nowMs)
      const end = formatUsageDate(item.periodEndsAt, lang, nowMs)
      const status = ['cancelled', 'scheduled', 'prepaid'].includes(item.renewalStatus) ? item.renewalStatus : 'periodEnd'
      const lines = []
      if (payment) lines.push(`${t('nextPayment')}: ${payment}`)
      if (end) lines.push(`${t(status)}: ${end}`)

      return lines.length ? h('div', { key: 'billing', className: 'ocg-meter-reset' }, lines.join(' · ')) : null
    }

    function remainingPercent(used) {
      return Number.isFinite(used) ? Math.max(0, Math.min(100, Number((100 - used).toFixed(6)))) : null
    }

    function quotaText(used, t) {
      const left = remainingPercent(used)
      return left === null ? t('noDataShort') : `${t('quotaLeft')} ${left}%`
    }

    function fmtMoney(amount, currency, lang) {
      const value = Number(amount)
      if (!Number.isFinite(value)) return String(amount ?? '')
      const locale = numberLocale(lang)
      try {
        if (currency === 'USD') {
          return new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD', currencyDisplay: lang === 'ru' ? 'narrowSymbol' : 'symbol' }).format(value)
        }
        if (currency === 'RUB') {
          return new Intl.NumberFormat(locale, { style: 'currency', currency: 'RUB', currencyDisplay: 'symbol' }).format(value)
        }
      } catch {
        /* fallback */
      }
      return `${value.toFixed(2)} ${currency || ''}`.trim()
    }

    function fmtInt(value, lang) {
      const n = Number(value)
      if (!Number.isFinite(n)) return String(value ?? '')
      try { return new Intl.NumberFormat(numberLocale(lang), { maximumFractionDigits: 0 }).format(n) } catch { return String(n) }
    }

    function fmtCompactTokens(value, lang) {
      const n = Number(value)
      if (!Number.isFinite(n)) return String(value ?? '')
      const ru = lang === 'ru'
      const compact = divisor => new Intl.NumberFormat(numberLocale(lang), { maximumFractionDigits: 1 }).format(n / divisor)
      if (n >= 1_000_000_000) return `${compact(1_000_000_000)} ${ru ? 'млрд' : 'B'}`
      if (n >= 1_000_000) return `${compact(1_000_000)} ${ru ? 'млн' : 'M'}`
      if (n >= 1_000) return `${compact(1_000)} ${ru ? 'тыс.' : 'K'}`
      return fmtInt(n, lang)
    }

    function formatBalance(balance, lang, t, short) {
      if (balance.unlimited) return t('unlimited')
      const locale = numberLocale(lang)
      if (balance.currency === 'credits') {
        const n = Number(balance.amount)
        if (!Number.isFinite(n)) return String(balance.amount ?? '')
        try {
          return `${new Intl.NumberFormat(locale, { maximumFractionDigits: short ? 0 : 2 }).format(n)} ${DICT[lang].shortCredits}`
        } catch {
          return `${n.toFixed(short ? 0 : 2)} cr.`
        }
      }
      return fmtMoney(balance.amount, balance.currency, lang)
    }

    function balanceLabel(balance, t) {
      if (balance.currency === 'credits') return t('credits')
      return t('balance')
    }

    function renderBalances(item, lang, t, { compact = false } = {}) {
      const balances = Array.isArray(item?.balances)
        ? item.balances.filter((b) => b && typeof b === 'object' && typeof b.currency === 'string' && b.currency !== '')
        : []
      if (balances.length === 0) return null
      const className = compact ? 'ocg-balances ocg-compact-balances' : 'ocg-balances'
      return h(
        'div',
        { key: 'balances', className },
        balances.map((b, idx) => h(
          'span',
          { key: b.id || `${b.currency}-${idx}`, className: 'ocg-balance' },
          h('span', { className: 'ocg-balance-label' }, balanceLabel(b, t)),
          h('span', { className: 'ocg-balance-value' }, formatBalance(b, lang, t, false)),
        )),
      )
    }

    function fmtGiB(bytes, lang) {
      const n = Number(bytes)
      if (!Number.isFinite(n)) return '—'
      const value = n / 1024 ** 3
      try {
        return new Intl.NumberFormat(numberLocale(lang), { maximumFractionDigits: 1 }).format(value)
      } catch {
        return value.toFixed(1)
      }
    }

    function fmtDecimal(value, lang, digits = 2) {
      const n = Number(value)
      if (!Number.isFinite(n)) return '—'
      try {
        return new Intl.NumberFormat(numberLocale(lang), { maximumFractionDigits: digits }).format(n)
      } catch {
        return n.toFixed(digits)
      }
    }

    function serverCompactValue(server, lang, t, brief = false) {
      const gpus = Array.isArray(server?.gpus) ? server.gpus : []
      if (gpus.length > 0) {
        const util = gpus.map(g => g?.utilizationPercent).filter(Number.isFinite)
        let used = 0, total = 0
        for (const gpu of gpus) {
          const u = gpu?.memoryUsedBytes, capacity = gpu?.memoryTotalBytes
          if (!Number.isFinite(u) || !Number.isFinite(capacity) || u < 0 || capacity <= 0 || u > capacity) continue
          used += u
          total += capacity
        }
        const load = util.length > 0 ? `${Math.round(Math.max(...util))}%` : '—'
        return !brief && total > 0
          ? `${gpus.length}×GPU ${load} · VRAM ${fmtGiB(used, lang)}/${fmtGiB(total, lang)} ${t('gibUnit')}`
          : `${gpus.length}×GPU ${load}`
      }
      if (server?.ram && Number.isFinite(Number(server.ram.percent))) return `RAM ${server.ram.percent}%`
      return null
    }

    function isInactiveOpenAiSpendLimit(meter, item) {
      if (!meter || !item || item.kind !== 'openai-api') return false
      if (meter.id !== 'openai-monthly-limit' && meter.labelKey !== 'monthlyLimit') return false
      return Array.isArray(item.stats) && item.stats.some((stat) => stat && stat.id === 'spendLimitInactive' && stat.flag === true)
    }

    function meterSeverity(meter, item) {
      if (!meter) return 'ok'
      if (meter.status === 'rate-limited') return 'err'
      // A configured-but-not-enforced OpenAI spend limit is only an advisory
      // threshold: reaching it must not look like a blocking quota exhaustion.
      if (meter.percent >= 100 && !isInactiveOpenAiSpendLimit(meter, item)) return 'err'
      if (meter.percent >= (item?.panel?.warnAt ?? 80)) return 'warn'
      return 'ok'
    }

    function metricTone(value, warnAt, errAt) {
      const n = Number(value)
      if (!Number.isFinite(n)) return ''
      if (n >= errAt) return 'err'
      if (n >= warnAt) return 'warn'
      return 'ok'
    }

    function metricToneClass(tone) {
      if (tone === 'err') return 'ocg-val-err'
      if (tone === 'warn') return 'ocg-val-warn'
      if (tone === 'ok') return 'ocg-val-ok'
      return undefined
    }

    function metricFillClass(tone) {
      if (tone === 'err') return 'ocg-fill ocg-fill-err'
      if (tone === 'warn') return 'ocg-fill ocg-fill-warn'
      return 'ocg-fill ocg-fill-ok'
    }

    function isGeminiGroup(meter) {
      return meter && meter.labelKey !== 'geminiModel' && typeof meter.group === 'string' && /gemini/i.test(meter.group)
    }

    function resolveDisplayMeters(item, lang, t, nowMs) {
      const meters = Array.isArray(item?.meters) ? item.meters : []
      const barMeters = meters.filter((m) => m && m.labelKey !== 'geminiModel')
      const geminiMeters = meters.filter((m) => m && m.labelKey === 'geminiModel')
      const geminiGroupMeters = barMeters.filter(isGeminiGroup)
      const geminiSummary = geminiGroupMeters.length === 0 ? buildGeminiSummaryMeter(geminiMeters, lang, t, nowMs) : null
      let displayMeters = geminiSummary ? [...barMeters, geminiSummary] : barMeters
      if (geminiGroupMeters.length > 0 && geminiMeters.length > 0) {
        const target = geminiGroupMeters.find((m) => m.labelKey === 'rolling') || geminiGroupMeters[0]
        const details = buildGeminiDetails(geminiMeters, lang, t, nowMs)
        displayMeters = barMeters.map((m) => (m === target ? { ...m, details } : m))
      }
      return displayMeters
    }

    function hasQuotaCard(item) {
      return item?.ok && !['local', 'unknown', 'litellm'].includes(item.kind)
    }

    function nextQuotaReset(providers, startedAt) {
      let next = Infinity
      for (const item of providers) {
        // Stale cards expand but their known future resets still warrant a read.
        if (!hasQuotaCard(item) || !Array.isArray(item.meters)) continue
        const hasGroup = item.meters.some(isGeminiGroup)
        for (const meter of item.meters) {
          if (!meter || (hasGroup && meter.labelKey === 'geminiModel') || meterSeverity(meter, item) !== 'err') continue
          const at = Date.parse(meter.resetsAt)
          if (at > startedAt && at < next) next = at
        }
      }
      return next
    }

    function compactExhaustedText(chosen, lang, t, nowMs) {
      // RATE_LIMITED without an exhausted visible window must not accuse an
      // arbitrary healthy-looking meter of being the limiting one.
      if (chosen.length === 0) return ''
      const parts = chosen.map((meter) => {
        const reset = resetText(meter, lang, t, nowMs)
        return `${meterLabel(meter, lang, t)}: ${quotaText(meter.percent, t)}${reset ? ` · ${reset}` : ''}`
      })
      return parts.join(' · ')
    }

    function worstSeverity(item) {
      const severity = worstSeverityBase(item)
      if (item && item.stale && (severity === 'ok' || severity === 'idle')) return 'warn'
      return severity
    }

    function worstSeverityBase(item) {
      if (!item) return 'idle'
      if (item.kind === 'local') {
        if (!item.ok) return item.code === 'NO_PERMISSION' || item.code === 'MISSING_CREDENTIAL' ? 'warn' : 'err'
        return item.serverError ? 'warn' : 'idle'
      }
      if (item.kind === 'unknown') return 'idle'
      if (!item.ok) {
        return item.code === 'NO_PERMISSION' || item.code === 'MISSING_CREDENTIAL' ? 'warn' : 'err'
      }
      if (item.code === 'RATE_LIMITED') return 'err'
      if (item.kind === 'litellm' && item.stats?.some((s) => s.id === 'keyBlocked' && s.flag === true)) return 'err'
      let worst = item.kind === 'litellm' && item.serverError ? 'warn' : 'ok'
      const meters = Array.isArray(item.meters) ? item.meters : []
      const barMeters = meters.filter((m) => m && m.labelKey !== 'geminiModel')
      const checkMeters = barMeters.length > 0 ? barMeters : meters
      for (const m of checkMeters) {
        const sev = meterSeverity(m, item)
        if (sev === 'err') return 'err'
        if (sev === 'warn') worst = 'warn'
      }
      return worst
    }

    function shortMeterLabel(meter, lang) {
      const k = meter.labelKey
      const units = DICT[lang]
      if (k === 'rolling') return `5${units.shortHour}`
      if (k === 'weekly' || k === 'weeklyInputTokens') return units.shortWeek
      if (k === 'monthly' || k === 'monthlyLimit') return units.shortMonth
      if (k === 'daily' || k === 'dailyInputTokens') return units.shortDay
      if (meter.label) return meter.label
      return String(k || '')
    }

    function shortGroupLabel(rawGroup) {
      const text = String(rawGroup || '').trim()
      if (!text) return ''
      if (/gemini/i.test(text)) return 'Gemini'
      if (/claude/i.test(text) && /gpt/i.test(text)) return 'Claude/GPT'
      if (/claude/i.test(text)) return 'Claude'
      if (/gpt/i.test(text)) return 'GPT'
      const word = text.split(/\s+/)[0]
      return word.length > 10 ? `${word.slice(0, 9)}…` : word
    }

    function meterLabel(meter, lang, t) {
      const base = DICT[lang][meter.labelKey] || meter.label || meter.labelKey || t('limitFallback')
      const group = meter.group ? localizeGroupName(meter.group, lang, t) : ''
      return group ? `${group} · ${base}` : base
    }

    function shortProviderName(item, lang) {
      const name = item.displayName || item.id
      if (item.kind === 'opencode-go') {
        const stripped = String(name).replace(/^OpenCode\s+(подписка\s+|subscription\s+)?/i, '').trim()
        return stripped ? `Go ${stripped}` : 'Go'
      }
      if (item.kind === 'openai-codex') return 'Codex'
      if (item.kind === 'nanogpt') return 'NanoGPT'
      if (item.kind === 'routerai') return 'RouterAI'
      if (item.kind === 'openrouter') return 'OpenRouter'
      if (item.kind === 'antigravity') return 'Antigravity'
      if (item.kind === 'openai-api') return 'OpenAI API'
      return String(name).replace(/\s*\([^)]*\)\s*$/, '').trim() || item.id
    }

    function providerIdsOf(item) {
      return item && Array.isArray(item.providerIds) && item.providerIds.length > 0
        ? item.providerIds
        : (item && item.id ? [item.id] : [])
    }

    function matchesProvider(item, providerId) {
      return typeof providerId === 'string' && providerId !== '' && providerIdsOf(item).includes(providerId)
    }

    function serverReadingIsStale(item) {
      if (!item?.server) return true
      if (item.kind === 'local') return Boolean(item.stale)
      return Boolean(item.stale && item.serverError)
    }

    function preferServerReading(candidate, current) {
      if (!current) return true
      const candidateStale = serverReadingIsStale(candidate)
      const currentStale = serverReadingIsStale(current)
      if (candidateStale !== currentStale) return !candidateStale
      const candidateAt = Date.parse(candidate.server?.sampledAt || candidate.fetchedAt || '')
      const currentAt = Date.parse(current.server?.sampledAt || current.fetchedAt || '')
      return Number.isFinite(candidateAt) && Number.isFinite(currentAt) && candidateAt > currentAt
    }

    function keyCompactValue(item, lang, t) {
      if (!item.ok) return t('noDataShort')
      const stats = Object.fromEntries((item.stats || []).map((s) => [s.id, s]))
      if (stats.keyBlocked?.flag) return t('keyBlocked')
      if (stats.keyOverage?.amount > 0) return `${t('overLimit')} ${fmtMoney(stats.keyOverage.amount, stats.keyOverage.currency, lang)}`
      if (Number.isFinite(stats.keyRemaining?.amount)) return `${t('remainingPill')} ${fmtMoney(stats.keyRemaining.amount, stats.keyRemaining.currency, lang)}`
      const meter = item.meters?.find((m) => m.id === 'litellm-budget')
      if (Number.isFinite(meter?.percent)) return `${t('keyBudget')} ${quotaText(meter.percent, t)}`
      if (Number.isFinite(stats.keySpend?.amount)) return `${t('keySpend')} ${fmtMoney(stats.keySpend.amount, stats.keySpend.currency, lang)}`
      if (stats.keyUnlimited?.flag) return t('keyUnlimited')
      if (Number.isFinite(stats.keyBudget?.amount)) return `${t('keyBudget')} ${fmtMoney(stats.keyBudget.amount, stats.keyBudget.currency, lang)}`
      return t('noDataShort')
    }

    function poolValue(items, lang, t, forPill = false) {
      const windows = new Map()
      for (const item of items) {
        if (!item.ok) continue
        for (const meter of item.meters || []) {
          const left = remainingPercent(meter.percent)
          if (left === null) continue
          const key = JSON.stringify([meter.group, meter.labelKey, meter.label])
          if (!windows.has(key)) windows.set(key, { meter, values: [] })
          windows.get(key).values.push(left)
        }
      }
      const parts = []
      for (const { meter, values } of windows.values()) {
        const total = values.reduce((sum, left) => sum + left, 0)
        const pooled = Number((total / values.length).toFixed(1))
        const coverage = values.length === items.length ? '' : ` (${values.length}/${items.length})`
        const group = meter.group ? `${shortGroupLabel(meter.group)} ` : ''
        parts.push(`${group}${shortMeterLabel(meter, lang)} ${pooled}%${coverage}`)
      }
      return parts.length ? `${forPill ? '' : `${t('quotaLeft')} `}${parts.join(' / ')}` : t('noDataShort')
    }

    function compactValue(item, lang, t, activeModel) {
      if (item.kind === 'litellm') return keyCompactValue(item, lang, t)
      if (item.kind === 'local') {
        if (!item.ok) return t('noDataShort')
        if (item.server) {
          const summary = serverCompactValue(item.server, lang, t)
          if (summary) return summary
        }
        if (item.serverError) return t('serverMetricsUnavailable')
        return t('localShort')
      }
      if (item.kind === 'unknown') return t('noDataShort')
      const credit = item.kind === 'openai-api' && item.balances?.find(b => b.id === 'openai-credit')
      if (credit) return `${t('balance')} ${formatBalance(credit, lang, t, false)}`
      if (!item.ok) return t('noDataShort')
      const rawMeters = Array.isArray(item.meters) ? item.meters : []
      const geminiSelection = item.kind === 'antigravity' && typeof activeModel === 'string' && /^gemini/i.test(activeModel)
      const meters = geminiSelection
        ? rawMeters.filter((m) => m.labelKey !== 'geminiModel' && /gemini/i.test(m.group || ''))
        : rawMeters
      const primaryMeters = meters.filter((m) => m.labelKey !== 'geminiModel')
      const stats = Object.fromEntries((item.stats || []).map((s) => [s.id, s]))
      if (item.kind === 'openai-api') {
        if (stats.monthlySpend && !stats.monthlyRemaining) return `${t('monthlySpend')}: ${fmtMoney(stats.monthlySpend.amount, stats.monthlySpend.currency, lang)}`
      }
      if (stats.monthlyOverage && Number(stats.monthlyOverage.amount) > 0) {
        return `${t('overLimit')} ${fmtMoney(stats.monthlyOverage.amount, stats.monthlyOverage.currency, lang)}`
      }
      if (stats.monthlyRemaining) {
        return `${t('remainingPill')} ${fmtMoney(stats.monthlyRemaining.amount, stats.monthlyRemaining.currency, lang)}`
      }
      const parts = []
      const distinctGroups = new Set(primaryMeters.map((m) => (typeof m.group === 'string' ? m.group.trim() : '')).filter(Boolean))
      if (distinctGroups.size > 1) {
        const byGroup = new Map()
        for (const m of primaryMeters) {
          const g = typeof m.group === 'string' && m.group.trim() !== '' ? m.group.trim() : ''
          if (!byGroup.has(g)) byGroup.set(g, [])
          byGroup.get(g).push(m)
        }
        for (const [groupName, groupMeters] of [...byGroup.entries()].slice(0, 2)) {
          const tag = shortGroupLabel(groupName)
          const meterText = groupMeters.slice(0, 2).map((m) => `${shortMeterLabel(m, lang)} ${Number.isFinite(m.percent) ? `${remainingPercent(m.percent)}%` : '—'}`).join(' ')
          parts.push(tag ? `${tag} ${meterText}` : meterText)
        }
      } else {
        for (const m of primaryMeters.slice(0, 3)) {
          parts.push(`${shortMeterLabel(m, lang)} ${Number.isFinite(m.percent) ? `${remainingPercent(m.percent)}%` : '—'}`)
        }
      }
      if (parts.length) parts[0] = `${t('quotaLeft')} ${parts[0]}`
      const balances = Array.isArray(item.balances) ? item.balances.filter((b) => b && typeof b === 'object') : []
      if (parts.length === 0 && balances.length > 0) {
        // Never round balances/credits to whole units in the pill: small real
        // balances such as 0.40 credits must not be displayed as zero.
        parts.push(formatBalance(balances[0], lang, t, false))
      } else if (balances.length > 0 && (item.kind === 'openai-codex' || worstSeverityBase(item) === 'err')) {
        // A quota can be exhausted while the subscription keeps working from
        // its remaining credits/balance (for example OpenAI Codex credits).
        const b = balances[0]
        parts.push(`${balanceLabel(b, t)} ${formatBalance(b, lang, t, false)}`)
      }
      if (parts.length === 0) {
        if (stats.spend30d) parts.push(fmtMoney(stats.spend30d.amount, stats.spend30d.currency, lang))
        else if (stats.monthlySpend) parts.push(fmtMoney(stats.monthlySpend.amount, stats.monthlySpend.currency, lang))
      }
      if (parts.length === 0) {
        const gemini = meters.filter((m) => m.labelKey === 'geminiModel')
        if (gemini.length > 0) {
          const maxPercent = Math.max(...gemini.map((m) => Number.isFinite(Number(m.percent)) ? Number(m.percent) : 0))
          parts.push(`${gemini.length} Gemini · ${quotaText(maxPercent, t)}`)
        }
      }
      return parts.length > 0 ? parts.join(' / ') : t('noDataShort')
    }

    // A route id is not enough to choose a quota: one proxy can serve models
    // billed to different providers. Resolve the selected alias before display.
    function selectedUsageProviders(providers, providerId, model) {
      const routes = providers.filter((p) => matchesProvider(p, providerId))
      const find = (id, kind) => providers.find((p) => p.id === id && (!kind || p.kind === kind)) || null
      if (providerId === 'litellm-paid-high' && typeof model === 'string') {
        const target = model.startsWith('openrouter/') ? find('openrouter', 'openrouter')
          : model.startsWith('routerai/') ? find('routerai', 'routerai') : null
        if (target) return { matches: [target], explicit: true }
        return { matches: [], explicit: true }
      }
      const viaAstra = routes.length === 1 && catalogOnly(routes[0])
      if (providerId === 'litellm-astra' && viaAstra) {
        if (SUBSCRIPTION_ALIASES.has(model)) {
          const codex = find('openai-codex', 'openai-codex')
          return codex ? { matches: [codex], explicit: true } : { matches: [], explicit: true }
        }
        if (CODEX_API_ALIASES.has(model)) {
          const api = find('openai-krot', 'openai-api')
          return api ? { matches: [api], explicit: true } : { matches: [], explicit: true }
        }
        return { matches: [], explicit: true }
      }
      if (providerId === 'litellm-google') {
        const antigravity = providers.find((p) => p.kind === 'antigravity') || null
        return antigravity ? { matches: [antigravity], explicit: true } : { matches: [], explicit: true }
      }
      const goRoutes = routes.some((p) => p.kind === 'opencode-go') || /^litellm(?:-go-|$)/.test(String(providerId || ''))
      if (goRoutes && model === 'gemini-4-argon') {
        const antigravity = providers.find((p) => p.kind === 'antigravity') || null
        return antigravity ? { matches: [antigravity], explicit: true } : { matches: [], explicit: true }
      }
      return { matches: routes, explicit: false }
    }

    const SUBSCRIPTION_ALIASES = new Set(['gpt-6.3-astra-subscription', 'gpt-6.2-sol-subscription', 'gpt-6.1-sol-subscription'])
    const CODEX_API_ALIASES = new Set(['gpt-6.3-astra-api', 'gpt-6.2-sol-api', 'openai-krot/gpt-6.1-sol'])

    function catalogOnly(item) {
      return item.kind === 'litellm' && item.ok && !item.stale && !item.code && !item.plan
        && !item.periodEndsAt && !item.nextPaymentAt && !item.balances?.length && !item.meters?.length
        && item.stats?.some(s => s.id === 'keyBudgetUnavailable' && s.flag)
        && item.stats.every(s => s.id === 'modelCount' || s.id === 'keyBudgetUnavailable')
    }

    function hoverSummary(providers, lang, t) {
      return providers.map((item) => {
        const head = item.displayName || item.id
        if (item.kind === 'local') {
          const staleSuffix = item.stale ? ` (${t('staleShort')})` : ''
          if (!item.ok) return `${head}: ${errorText(item, lang, t)}`
          if (item.server) return `${head}: ${serverCompactValue(item.server, lang, t) || t('serverMetricsUnavailable')}${staleSuffix}`
          return `${head}: ${item.serverError ? t('serverMetricsUnavailable') : t('localNoQuota')}${staleSuffix}`
        }
        if (item.kind === 'unknown') return `${head}: ${t('unknownProvider')}`
        if (item.kind === 'litellm') {
          const bits = item.ok ? statParts(item, lang, t).map((part) => part.text) : [errorText(item, lang, t)]
          if (item.ok) {
            for (const m of item.meters || []) bits.push(`${meterLabel(m, lang, t)}: ${quotaText(m.percent, t)}`)
          }
          if (!bits.length) bits.push(t('noDataShort'))
          return `${head}: ${bits.join(' / ')}${item.stale ? ` (${t('staleShort')})` : ''}`
        }
        if (!item.ok) return `${head}: ${errorText(item, lang, t)}`
        const bits = []
        const meters = Array.isArray(item.meters) ? item.meters : []
        for (const m of meters) {
          if (m.labelKey === 'geminiModel') continue
          bits.push(`${meterLabel(m, lang, t)}: ${quotaText(m.percent, t)}`)
        }
        for (const b of item.balances || []) bits.push(`${balanceLabel(b, t)}: ${formatBalance(b, lang, t, false)}`)
        const stats = Object.fromEntries((item.stats || []).map((s) => [s.id, s]))
        if (stats.monthlyRemaining) bits.push(`${t('remaining')}: ${fmtMoney(stats.monthlyRemaining.amount, stats.monthlyRemaining.currency, lang)}`)
        if (stats.monthlyOverage) bits.push(`${t('overLimit')}: ${fmtMoney(stats.monthlyOverage.amount, stats.monthlyOverage.currency, lang)}`)
        if (stats.creditUnavailable?.flag) bits.push(`${t('balance')} · Billing: ${t('loadFailed')}`)
        if (stats.spendLimitInactive?.flag && item.panel?.showInactiveLimit !== false) bits.push(t('limitNotEnforced'))
        if (bits.length === 0) {
          if (stats.spend30d) bits.push(`${t('last30d')}: ${fmtMoney(stats.spend30d.amount, stats.spend30d.currency, lang)}`)
          else if (stats.monthlySpend) bits.push(`${t('monthlySpend')}: ${fmtMoney(stats.monthlySpend.amount, stats.monthlySpend.currency, lang)}`)
        }
        if (bits.length === 0) {
          const gemini = meters.filter((m) => m.labelKey === 'geminiModel')
          if (gemini.length > 0) {
            const maxPercent = Math.max(...gemini.map((m) => Number.isFinite(Number(m.percent)) ? Number(m.percent) : 0))
            bits.push(`${t('geminiModels')}: ${gemini.length} · ${quotaText(maxPercent, t)}`)
          }
        }
        return `${head}: ${bits.join(' / ') || t('noDataShort')}${item.stale ? ` (${t('staleShort')})` : ''}`
      }).join('\n')
    }

    function errorText(item, lang, t) {
      const code = item.stale ? (item.staleCode || item.code) : item.code
      if (code === 'SNAPSHOT_ERROR') return t('loadFailed')
      if (code === 'MISSING_CREDENTIAL') return t('errorMissingCredential')
      if (code === 'INVALID_CREDENTIAL') return t('errorInvalidCredential')
      if (code === 'NO_PERMISSION') {
        if (item.kind === 'openai-api') return t('errorOpenAiNoUsageScope')
        return t('errorNoPermission')
      }
      if (code === 'FORBIDDEN') return t('errorForbidden')
      if (code === 'UNAUTHORIZED') return t('errorUnauthorized')
      if (code === 'TIMEOUT') return t('errorTimeout')
      if (code === 'NETWORK_ERROR') return t('errorNetwork')
      if (code === 'INVALID_RESPONSE') return t('errorInvalidResponse')
      if (code === 'INVALID_URL') return t('errorInvalidUrl')
      if (code === 'RESPONSE_TOO_LARGE') return t('errorResponseTooLarge')
      if (code === 'RATE_LIMITED') return t('errorRateLimited')
      if (code === 'METRICS_UNAVAILABLE') return t('serverMetricsUnavailable')
      if (code === 'HTTP_ERROR' && Number.isInteger(item.statusCode)) {
        return formatTemplate(t('errorHttp'), { status: item.statusCode })
      }
      if (code === 'INTERNAL_ERROR' || code === 'ADAPTER_ERROR') return t('errorInternal')
      if (item.kind === 'litellm') return t('loadFailed')
      return item.error || t('loadFailed')
    }

    function snapshotErrorText(error, t) {
      if (error === 'timeout') return t('errorTimeout')
      if (typeof error === 'string' && /failed to fetch|fetch failed|networkerror|load failed/i.test(error)) return t('errorNetwork')
      if (typeof error === 'string') {
        const httpMatch = error.match(/^HTTP\s+(\d{3})$/i)
        if (httpMatch) return formatTemplate(t('errorHttp'), { status: httpMatch[1] })
      }
      return error
    }

    function statParts(item, lang, t) {
      const stat = {}
      for (const s of item.stats || []) stat[s.id] = s
      const parts = []
      if (item.kind === 'litellm') {
        if (!item.ok) return parts
        if (stat.keyBlocked?.flag) parts.push({ id: 'keyBlocked', text: t('keyBlocked'), strong: true, danger: true })
        for (const id of ['keySpend', 'keyBudget', 'keyRemaining', 'keyOverage']) {
          const value = stat[id]
          if (!Number.isFinite(value?.amount)) continue
          const danger = id === 'keyOverage' && value.amount > 0
          parts.push({ id, text: `${t(id)}: ${fmtMoney(value.amount, value.currency, lang)}`, strong: danger || id === 'keyRemaining', danger })
        }
        if (stat.keyUnlimited?.flag) parts.push({ id: 'keyUnlimited', text: t('keyUnlimited') })
        for (const id of ['rpmLimit', 'tpmLimit']) {
          if (Number.isFinite(stat[id]?.count)) parts.push({ id, text: `${t(id)}: ${fmtInt(stat[id].count, lang)}` })
        }
        return parts
      }
      if (stat.spend30d && !stat.monthlySpend) {
        const bits = [fmtMoney(stat.spend30d.amount, stat.spend30d.currency, lang)]
        if (stat.requests30d) bits.push(`${fmtInt(stat.requests30d.count, lang)} ${t('requestsShort')}`)
        if (stat.tokens30d) bits.push(`${fmtCompactTokens(stat.tokens30d.count, lang)} ${t('tokensShort')}`)
        parts.push({ id: 'spend30d', text: `${t('last30d')}: ${bits.join(' · ')}` })
      }
      if (stat.monthlySpend) {
        parts.push({ id: 'monthlySpend', text: `${t('monthlySpend')}: ${fmtMoney(stat.monthlySpend.amount, stat.monthlySpend.currency, lang)}` })
      }
      if (stat.totalCredits) {
        parts.push({ id: 'totalCredits', text: `${t('totalCredits')}: ${fmtMoney(stat.totalCredits.amount, stat.totalCredits.currency, lang)}` })
      }
      if (stat.totalUsage) {
        parts.push({ id: 'totalUsage', text: `${t('totalUsage')}: ${fmtMoney(stat.totalUsage.amount, stat.totalUsage.currency, lang)}` })
      }
      if (stat.monthlyLimit) {
        const val = Number(stat.monthlyLimit.amount) > 0
          ? fmtMoney(stat.monthlyLimit.amount, stat.monthlyLimit.currency, lang)
          : t('noLimit')
        parts.push({ id: 'monthlyLimit', text: `${t('monthlyLimitLabel')}: ${val}` })
      }
      if (stat.monthlyRemaining) {
        parts.push({
          id: 'monthlyRemaining',
          text: `${t('remaining')}: ${fmtMoney(stat.monthlyRemaining.amount, stat.monthlyRemaining.currency, lang)}`,
          strong: true,
        })
      }
      if (stat.monthlyOverage) {
        parts.push({
          id: 'monthlyOverage',
          text: `${t('overLimit')}: ${fmtMoney(stat.monthlyOverage.amount, stat.monthlyOverage.currency, lang)}`,
          strong: true,
          danger: true,
        })
      }
      if (stat.creditUnavailable?.flag) parts.push({ id: 'creditUnavailable', text: `${t('balance')} · Billing: ${t('loadFailed')}` })
      if (stat.creditAt) parts.push({ id: 'creditAt', text: formatTemplate(t('updatedAt'), { time: formatUsageDate(new Date(stat.creditAt.count * 1000).toISOString(), lang) }) })
      if (stat.spendLimitInactive?.flag && item.panel?.showInactiveLimit !== false) {
        parts.push({ id: 'spendLimitInactive', text: t('limitNotEnforced') })
      }
      if (stat.pendingUsd) {
        parts.push({ id: 'pendingUsd', text: `${t('pending')}: ${fmtMoney(stat.pendingUsd.amount, stat.pendingUsd.currency, lang)}` })
      }
      if (stat.overageReached?.flag) parts.push({ id: 'overageReached', text: t('overageReached'), danger: true })
      return parts
    }

    function planLabel(plan, lang, t) {
      if (plan === 'active') return t('statusActive')
      if (plan === 'inactive') return t('statusInactive')
      if (plan === 'disabled') return t('statusDisabled')
      return String(plan).toUpperCase()
    }

    function GaugeIcon() {
      return h(
        'svg',
        {
          width: 14,
          height: 14,
          viewBox: '0 0 16 16',
          fill: 'none',
          'aria-hidden': true,
          style: { flex: 'none' },
        },
        h('path', {
          d: 'M3 11.5A5.5 5.5 0 1 1 13 11.5',
          stroke: 'currentColor',
          strokeWidth: 1.4,
          strokeLinecap: 'round',
        }),
        h('path', {
          d: 'M8 8.5L10.6 5.9',
          stroke: 'currentColor',
          strokeWidth: 1.4,
          strokeLinecap: 'round',
        }),
        h('circle', { cx: 8, cy: 8.8, r: 1, fill: 'currentColor' }),
      )
    }

    function nullSnapshot() {
      return null
    }

    // Credit is valid through age 1800s, but not at an explicit expiry instant.
    function creditDeadline(item) {
      if (item.kind !== 'openai-api' || !item.balances?.some(b => b.id === 'openai-credit')) return Infinity
      const at = item.stats?.find(s => s.id === 'creditAt')?.count
      const expires = item.stats?.find(s => s.id === 'creditExpires')?.count
      if (item.staleCode === 'SNAPSHOT_ERROR' || !Number.isFinite(at) || at > Date.now() / 1000 + 60) return 0
      return Math.min((at + 1800) * 1000 + 1, Number.isFinite(expires) ? Math.ceil(expires * 1000) : Infinity)
    }

    function displayAccount(item) {
      // Image-generation quota is intentionally not part of the product.
      // Filter it even when a cached or older host snapshot still carries it.
      const visibleMeters = Array.isArray(item.meters)
        ? item.meters.filter(m => m && m.labelKey !== 'dailyImages' && m.id !== 'dailyImages')
        : item.meters
      const base = visibleMeters === item.meters ? item : { ...item, meters: visibleMeters }
      if (base.kind !== 'openai-api') return base
      const inactive = base.stats?.some(s => s.id === 'spendLimitInactive' && s.flag)
      const expired = creditDeadline(base) <= Date.now()
      if (!inactive && !expired) return base
      const stats = (base.stats || []).filter(s => !(inactive && ['monthlyLimit','monthlyRemaining','monthlyOverage'].includes(s.id))
        && !(expired && ['creditAt','creditExpires'].includes(s.id)))
      if (expired) stats.push({ id: 'creditUnavailable', flag: true })
      return { ...base, stats,
        meters: (base.meters || []).filter(m => !isInactiveOpenAiSpendLimit(m, base)),
        balances: (base.balances || []).filter(b => !(expired && b.id === 'openai-credit')),
      }
    }

    function createClientStore() {
      let state = {
        status: 'idle',
        refreshing: false,
        fetchedAt: null,
        lastFetchMs: 0,
        providers: [],
        configuredIds: [],
        panel: {},
        error: null,
      }
      const listeners = new Set()
      let pollTimer = null
      let resetTimer = null
      let creditTimer = null
      let resetAt = Infinity
      let inFlight = null
      let activeController = null
      let activeTimeoutId = null
      let disposed = false
      let visibilityBound = false
      let requestSeq = 0
      let panelSeq = 0

      function emit() {
        for (const fn of listeners) {
          try { fn() } catch { /* isolate listener failure */ }
        }
      }

      function setState(patch) {
        state = Object.assign({}, state, patch)
        if (patch.providers || patch.panel) {
          state.providers = state.providers.map(item => ({ ...item, panel: state.panel }))
        }
        if (patch.status === 'error') {
          state.providers = state.providers.map(item => item.kind === 'openai-api' || (item.ok && !item.stale)
            ? displayAccount({ ...item, stale: true, staleCode: 'SNAPSHOT_ERROR' }) : item)
        }
        if (patch.providers || patch.status === 'error') scheduleCreditExpiry()
        emit()
      }

      function cancelActiveRequest() {
        if (activeTimeoutId !== null) {
          clearTimeout(activeTimeoutId)
          activeTimeoutId = null
        }
        if (activeController) {
          const ctrl = activeController
          activeController = null
          try { ctrl.abort() } catch { /* ignore */ }
        }
      }

      async function load(refresh) {
        if (disposed) return
        if (inFlight && !refresh) return inFlight
        if (refresh) cancelActiveRequest()
        const seq = ++requestSeq
        const panelAtStart = panelSeq
        const startedAt = Date.now()
        setState({
          status: state.status === 'idle' ? 'loading' : state.status,
          refreshing: Boolean(refresh) || state.status === 'idle',
        })
        const applyFinal = (data) => {
          if (panelAtStart === panelSeq) acceptPanel(data.panel)
          setState({
            status: 'ready',
            refreshing: false,
            fetchedAt: data.fetchedAt || new Date().toISOString(),
            configuredIds: Array.isArray(data.configuredIds) ? data.configuredIds : state.configuredIds,
            lastFetchMs: Date.now(),
            providers: Array.isArray(data.providers) ? data.providers.map(displayAccount) : state.providers,
            error: null,
          })
          resetAt = nextQuotaReset(state.providers, startedAt)
          scheduleReset()
        }
        const task = (async () => {
          let timeoutId = null
          let controller = null
          let timedOut = false
          try {
            const requestInit = {
              method: refresh ? 'POST' : 'GET',
              credentials: 'same-origin',
              cache: 'no-store',
              headers: { accept: typeof TextDecoder === 'undefined' ? 'application/json' : 'application/x-ndjson, application/json' },
            }
            if (typeof AbortController !== 'undefined') {
              controller = new AbortController()
              activeController = controller
              requestInit.signal = controller.signal
            }
            const requestPromise = Promise.resolve()
              .then(async () => {
                const res = await fetch(API_PATH, requestInit)
                const contentType = res && typeof res.headers?.get === 'function' ? (res.headers.get('content-type') || '') : ''
                if (res.ok && contentType.toLowerCase().includes('application/x-ndjson')
                  && res.body && typeof res.body.getReader === 'function') {
                  return { res, stream: true }
                }
                return { res, data: await res.json().catch(() => null), stream: false }
              })
            const timeoutPromise = new Promise((_, reject) => {
              timeoutId = setTimeout(() => {
                timedOut = true
                const timeoutError = new Error('timeout')
                timeoutError.name = 'TimeoutError'
                try { controller?.abort() } catch { /* ignore */ }
                reject(timeoutError)
              }, FETCH_TIMEOUT_MS)
              activeTimeoutId = timeoutId
            })
            const outcome = await Promise.race([requestPromise, timeoutPromise])
            const { res } = outcome
            if (disposed || seq !== requestSeq) return
            if (!res.ok) {
              setState({
                status: 'error',
                refreshing: false,
                lastFetchMs: Date.now(),
                error: res.status === 403 || res.status === 405 ? `HTTP ${res.status}` : (outcome.data && outcome.data.error) || `HTTP ${res.status}`,
              })
              return
            }
            if (outcome.stream) {
              const reader = res.body.getReader()
              const decoder = typeof TextDecoder !== 'undefined' ? new TextDecoder() : null
              let buffer = ''
              let metaIds = []
              let completed = false
              const handleLine = (line) => {
                if (!line) return
                let frame
                try { frame = JSON.parse(line) } catch { return }
                if (!frame || typeof frame !== 'object') return
                if (completed) return
                if (frame.type === 'error') {
                  throw new Error(typeof frame.error === 'string' && frame.error ? frame.error : 'HTTP error')
                }
                if (disposed || seq !== requestSeq) return
                if (frame.type === 'meta') {
                  if (panelAtStart === panelSeq) acceptPanel(frame.panel)
                  if (Array.isArray(frame.configuredIds)) {
                    metaIds = frame.configuredIds
                    setState({ configuredIds: metaIds })
                  }
                  return
                }
                if (frame.type === 'provider' && frame.provider && typeof frame.provider === 'object') {
                  const incoming = displayAccount(frame.provider)
                  const exists = state.providers.some(item => item.id === incoming.id)
                  const providers = exists
                    ? state.providers.map(item => item.id === incoming.id ? incoming : item)
                    : [...state.providers, incoming]
                  setState({
                    status: 'ready',
                    refreshing: true,
                    fetchedAt: incoming.fetchedAt || state.fetchedAt || new Date().toISOString(),
                    configuredIds: metaIds.length ? metaIds : state.configuredIds,
                    providers,
                    error: null,
                  })
                  resetAt = nextQuotaReset(state.providers, startedAt)
                  scheduleReset()
                  return
                }
                if (frame.type === 'done') {
                  applyFinal(frame)
                  completed = true
                }
              }
              const consume = (text) => {
                buffer += text
                let nl
                while ((nl = buffer.indexOf('\n')) >= 0) {
                  handleLine(buffer.slice(0, nl).trim())
                  buffer = buffer.slice(nl + 1)
                }
              }
              try {
                while (true) {
                  const chunk = await reader.read()
                  if (disposed || seq !== requestSeq) return
                  if (chunk.done) {
                    const tail = decoder ? decoder.decode() : ''
                    if (tail) consume(tail)
                    if (buffer.trim()) handleLine(buffer.trim())
                    break
                  }
                  const text = typeof chunk.value === 'string'
                    ? chunk.value
                    : (decoder ? decoder.decode(chunk.value, { stream: true }) : '')
                  if (text) consume(text)
                }
              } finally {
                try { reader.releaseLock?.() } catch { /* ignore */ }
              }
              if (!completed && !disposed && seq === requestSeq) {
                setState({
                  status: 'error',
                  refreshing: false,
                  lastFetchMs: Date.now(),
                  error: 'stream incomplete',
                })
              }
              return
            }
            const data = outcome.data
            if (!data || data.ok === false) {
              setState({
                status: 'error',
                refreshing: false,
                lastFetchMs: Date.now(),
                error: (data && data.error) || `HTTP ${res.status}`,
              })
              return
            }
            applyFinal(data)
          } catch (err) {
            if (disposed || seq !== requestSeq) return
            const isTimeout = timedOut || err?.name === 'TimeoutError'
            setState({
              status: 'error',
              refreshing: false,
              lastFetchMs: Date.now(),
              error: isTimeout ? 'timeout' : (err && typeof err.message === 'string' ? err.message : String(err)),
            })
          } finally {
            if (timeoutId !== null) {
              clearTimeout(timeoutId)
              if (activeTimeoutId === timeoutId) activeTimeoutId = null
            }
            if (activeController === controller) activeController = null
            if (inFlight === task) inFlight = null
          }
        })()
        inFlight = task
        return task
      }

      // Remove expired balances locally, even when polling only every five minutes.
      function scheduleCreditExpiry() {
        if (creditTimer !== null) clearTimeout(creditTimer)
        creditTimer = null
        if (disposed || !listeners.size) return
        let next = Infinity
        for (const item of state.providers) next = Math.min(next, creditDeadline(item))
        if (!Number.isFinite(next)) return
        const delay = next - Date.now()
        if (delay <= 0) {
          setState({ providers: state.providers.map(displayAccount) })
        } else {
          creditTimer = setTimeout(scheduleCreditExpiry, delay)
        }
      }

      function clearReset() {
        if (resetTimer !== null) clearTimeout(resetTimer)
        resetTimer = null
      }

      function scheduleReset() {
        clearReset()
        if (disposed || !listeners.size || !Number.isFinite(resetAt)) return
        const delay = resetAt - Date.now()
        // Polls re-arm long deadlines without overflowing the browser timeout.
        if (delay > 2_147_483_647) return
        resetTimer = setTimeout(() => {
          resetTimer = null
          if (disposed || !listeners.size || (typeof document !== 'undefined' && document.visibilityState === 'hidden')) return
          if (Date.now() < resetAt) return scheduleReset()
          void load(false)
        }, Math.max(0, delay))
      }

      function onVisibility() {
        if (disposed || listeners.size === 0) return
        if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
          scheduleCreditExpiry()
          if (Date.now() >= resetAt || Date.now() - state.lastFetchMs >= VISIBILITY_STALE_MS) {
            void load(false)
          }
        }
      }

      function pollDelay() {
        return [60, 120, 300].includes(state.panel.pollSeconds) ? state.panel.pollSeconds * 1000 : POLL_MS
      }

      function acceptPanel(panel) {
        if (disposed || !panel) return
        const previous = pollDelay()
        state = { ...state, panel }
        if (pollTimer !== null && pollDelay() !== previous) {
          clearInterval(pollTimer)
          pollTimer = null
          startPolling()
        }
      }

      function startPolling() {
        if (pollTimer === null && !disposed) {
          pollTimer = setInterval(() => {
            if (disposed || listeners.size === 0) return
            if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
            void load(false)
          }, pollDelay())
        }
        if (!visibilityBound && typeof document !== 'undefined') {
          document.addEventListener('visibilitychange', onVisibility)
          visibilityBound = true
        }
      }

      function stopPolling() {
        clearReset()
        if (creditTimer !== null) clearTimeout(creditTimer)
        creditTimer = null
        if (pollTimer !== null) {
          clearInterval(pollTimer)
          pollTimer = null
        }
        if (visibilityBound && typeof document !== 'undefined') {
          document.removeEventListener('visibilitychange', onVisibility)
          visibilityBound = false
        }
      }

      return {
        getSnapshot() {
          return state
        },
        setPanel(panel) {
          if (disposed) return
          panelSeq++
          acceptPanel(panel)
          setState({ panel })
        },
        refresh() {
          return load(true)
        },
        subscribe(listener) {
          listeners.add(listener)
          if (listeners.size === 1) {
            startPolling()
            scheduleCreditExpiry()
            if (state.status === 'idle' || Date.now() >= resetAt || Date.now() - state.lastFetchMs >= pollDelay()) {
              void load(false)
            } else {
              scheduleReset()
            }
          }
          return () => {
            listeners.delete(listener)
            if (listeners.size === 0) stopPolling()
          }
        },
        dispose() {
          disposed = true
          cancelActiveRequest()
          stopPolling()
          listeners.clear()
        },
      }
    }

    function MeterRow({ meter, item, lang, t, nowMs }) {
      const sev = meterSeverity(meter, item)
      const used = Number.isFinite(meter.percent) ? Math.max(0, Math.min(100, meter.percent)) : null
      const value = quotaText(meter.percent, t)
      const resetLabel = resetText(meter, lang, t, nowMs)
      const fillClass = sev === 'err' ? 'ocg-fill ocg-fill-err' : sev === 'warn' ? 'ocg-fill ocg-fill-warn' : 'ocg-fill'
      const label = meterLabel(meter, lang, t)
      const detailsTitle = Array.isArray(meter.details) && meter.details.length > 0 ? meter.details.join('\n') : undefined

      return h(
        'div',
        { className: 'ocg-meter', title: detailsTitle },
        h(
          'div',
          { className: 'ocg-meter-row' },
          h('span', { className: 'ocg-meter-label' }, label),
          h('span', { className: 'ocg-meter-val' }, value),
        ),
        used === null ? null : h(
          'div',
          {
            className: 'ocg-track',
            role: 'progressbar',
            'aria-valuemin': 0,
            'aria-valuemax': 100,
            'aria-valuenow': used,
            'aria-label': label,
            'aria-valuetext': `${used}% · ${value}`,
          },
          h('div', { className: fillClass, style: { width: `${used}%` } }),
        ),
        resetLabel ? h('div', { className: 'ocg-meter-reset' }, resetLabel) : null,
      )
    }

    function buildChips(item, lang, t, showActive, activeProviderId, nowMs) {
      const chips = []
      const isActive = showActive && matchesProvider(item, activeProviderId)
      if (isActive) {
        chips.push(h('span', { key: 'active', className: 'ocg-chip' }, t('active')))
      }
      if (item.plan) {
        chips.push(h('span', { key: 'plan', className: 'ocg-chip ocg-chip-muted' }, planLabel(item.plan, lang, t)))
      }
      if (item.stale) {
        chips.push(h('span', { key: 'stale', className: 'ocg-chip ocg-chip-warn' }, t('staleShort')))
      }
      const severities = resolveDisplayMeters(item, lang, t, nowMs).map((meter) => meterSeverity(meter, item))
      const limited = !item.stale && (severities.includes('err') || item.code === 'RATE_LIMITED')
      if (limited) {
        chips.push(h('span', { key: 'limit', className: 'ocg-chip ocg-chip-err' }, t('rateLimited')))
      } else if (severities.includes('warn')) {
        chips.push(h('span', { key: 'high-usage', className: 'ocg-chip ocg-chip-warn' }, t('highUsage')))
      }
      return chips
    }

    function renderChips(item, lang, t, showActive, activeProviderId, nowMs) {
      const chips = buildChips(item, lang, t, showActive, activeProviderId, nowMs)
      return chips.length > 0 ? h('span', { className: 'ocg-chips' }, chips) : null
    }

    function renderServerMetrics(server, lang, t, options = {}) {
      if (!server || typeof server !== 'object') return null
      const children = []
      const serverName = server.name || server.host || t('server').toLowerCase()
      const activeModel = Array.isArray(server.loadedModels) && typeof server.loadedModels[0] === 'string' && server.loadedModels[0].trim() !== ''
        ? server.loadedModels[0].trim()
        : ''
      const headBits = []
      if (activeModel) headBits.push(`${t('loadedModel')}: ${activeModel}`)
      children.push(h(
        'div',
        { key: 'head', className: 'ocg-server-head' },
        h('span', { className: 'ocg-server-name' }, `${t('server')} · ${serverName}`),
        headBits.length > 0 ? h('span', null, headBits.join(' · ')) : null,
      ))
      // Only the active (largest) model is shown. Individual local provider
      // profiles sharing this server are intentionally not listed here.
      const members = Array.isArray(options.members) ? options.members : []
      if (members.length > 0) {
        const activeId = options.activeProviderId
        const staleMembers = members.filter((member) => member.stale && (member.kind === 'local' || member.serverError))
        if (staleMembers.length > 0 && staleMembers.length === members.length) {
          const representative = staleMembers.find((member) => matchesProvider(member, activeId)) || staleMembers[0]
          children.push(h(
            'div',
            { key: 'stale', className: 'ocg-warn-text', title: representative.error || undefined },
            `${t('staleData')}: ${errorText(representative, lang, t)}`,
          ))
        }
      }
      const rows = []
      if (server.ram && Number.isFinite(Number(server.ram.totalBytes))) {
        const hasUsed = Number.isFinite(Number(server.ram.usedBytes))
        const ramPct = Number.isFinite(Number(server.ram.percent)) ? Math.max(0, Math.min(100, Number(server.ram.percent))) : null
        const ramTone = ramPct !== null ? metricTone(ramPct, 75, 90) : ''
        const pct = ramPct !== null ? ` (${ramPct}%)` : ''
        rows.push(h(
          'div',
          { key: 'ram', className: 'ocg-server-row' },
          h('span', null, 'RAM'),
          h('b', { className: metricToneClass(ramTone) }, `${hasUsed ? `${fmtGiB(server.ram.usedBytes, lang)} / ` : ''}${fmtGiB(server.ram.totalBytes, lang)} ${t('gibUnit')}${pct}`),
        ))
        if (ramPct !== null) {
          rows.push(h(
            'div',
            {
              key: 'ram-bar',
              className: 'ocg-track-sm',
              role: 'progressbar',
              'aria-valuemin': 0,
              'aria-valuemax': 100,
              'aria-valuenow': ramPct,
              'aria-label': `RAM: ${ramPct}%`,
            },
            h('div', { className: metricFillClass(ramTone), style: { width: `${ramPct}%` } }),
          ))
        }
      }
      if (server.load && ['load1', 'load5', 'load15'].some((k) => Number.isFinite(Number(server.load[k])))) {
        rows.push(h(
          'div',
          { key: 'load', className: 'ocg-server-row' },
          h('span', null, t('loadAverage')),
          h('b', null, `${fmtDecimal(server.load.load1, lang, 2)} / ${fmtDecimal(server.load.load5, lang, 2)} / ${fmtDecimal(server.load.load15, lang, 2)}`),
        ))
      }
      if (rows.length > 0) children.push(h('div', { key: 'rows', className: 'ocg-server-rows' }, rows))

      const gpus = Array.isArray(server.gpus) ? server.gpus : []
      if (gpus.length > 0) {
        children.push(h('div', { key: 'gpus', className: 'ocg-gpus' }, gpus.map((gpu, idx) => {
          const items = []
          const vramPct = Number.isFinite(Number(gpu.memoryPercent))
            ? Math.max(0, Math.min(100, Math.round(Number(gpu.memoryPercent))))
            : null
          const vramTone = vramPct !== null ? metricTone(vramPct, 75, 90) : ''
          if (Number.isFinite(Number(gpu.memoryTotalBytes)) && Number.isFinite(Number(gpu.memoryUsedBytes))) {
            const pct = vramPct !== null ? ` (${vramPct}%)` : ''
            items.push(h('span', { key: 'vram', className: 'ocg-gpu-item' },
              h('span', null, `${t('vram')}:`),
              h('b', { className: metricToneClass(vramTone) }, `${fmtGiB(gpu.memoryUsedBytes, lang)} / ${fmtGiB(gpu.memoryTotalBytes, lang)} ${t('gibUnit')}${pct}`)))
          }
          if (Number.isFinite(Number(gpu.utilizationPercent))) {
            const loadPct = Math.max(0, Math.min(100, Math.round(Number(gpu.utilizationPercent))))
            const loadTone = metricTone(loadPct, 80, 95)
            items.push(h('span', { key: 'load', className: 'ocg-gpu-item' },
              h('span', null, `${t('gpuLoad')}:`),
              h('b', { className: metricToneClass(loadTone) }, `${loadPct}%`)))
          }
          if (Number.isFinite(Number(gpu.temperatureC))) {
            const temp = Math.round(Number(gpu.temperatureC))
            const tempTone = metricTone(temp, 70, 85)
            items.push(h('span', { key: 'temp', className: 'ocg-gpu-item' },
              h('span', null, `${t('gpuTemp')}:`),
              h('b', { className: metricToneClass(tempTone) }, `${temp}°C`)))
          }
          if (Number.isFinite(Number(gpu.powerWatts))) {
            const capNum = Number(gpu.powerCapWatts)
            const hasCap = Number.isFinite(capNum) && capNum > 0
            const cap = hasCap ? ` / ${Math.round(capNum)}` : ''
            const powerTone = hasCap ? metricTone((Number(gpu.powerWatts) / capNum) * 100, 85, 95) : ''
            items.push(h('span', { key: 'power', className: 'ocg-gpu-item' },
              h('span', null, `${t('gpuPower')}:`),
              h('b', { className: metricToneClass(powerTone) }, `${fmtDecimal(gpu.powerWatts, lang, 1)}${cap} ${t('wattUnit')}`)))
          }
          return h(
            'div',
            { key: gpu.index ?? idx, className: 'ocg-gpu' },
            h(
              'div',
              { className: 'ocg-gpu-head' },
              h('span', null, `GPU ${gpu.index ?? idx} · ${gpu.name || 'GPU'}`),
              vramPct !== null ? h('span', { className: metricToneClass(vramTone) }, `${vramPct}% ${t('vram')}`) : null,
            ),
            vramPct !== null
              ? h(
                  'div',
                  {
                    className: 'ocg-track-sm',
                    role: 'progressbar',
                    'aria-valuemin': 0,
                    'aria-valuemax': 100,
                    'aria-valuenow': vramPct,
                    'aria-label': `GPU ${gpu.index ?? idx} VRAM: ${vramPct}%`,
                  },
                  h('div', { className: metricFillClass(vramTone), style: { width: `${vramPct}%` } }),
                )
              : null,
            h('div', { className: 'ocg-gpu-grid' }, items),
          )
        })))
      }
      return h('div', { className: 'ocg-server' }, children)
    }

    function buildGeminiDetails(meters, lang, t, nowMs) {
      if (!Array.isArray(meters)) return []
      return meters.map((m) => {
        const raw = Number(m.percent)
        const percent = Number.isFinite(raw) ? Math.max(0, Math.min(100, raw)) : 0
        const reset = typeof m.resetsAt === 'string' && m.resetsAt !== '' ? m.resetsAt : null
        const clock = reset ? formatUsageDate(reset, lang, nowMs) : ''
        return `${m.label || m.id}: ${quotaText(m.percent, t)}${clock ? ` · ${t('until')} ${clock}` : ''}`
      })
    }

    function buildGeminiSummaryMeter(meters, lang, t, nowMs) {
      if (!Array.isArray(meters) || meters.length === 0) return null
      let maxPercent = -1
      let rateLimited = false
      let earliestReset = null
      const details = []
      for (const m of meters) {
        const raw = Number(m.percent)
        const percent = Number.isFinite(raw) ? Math.max(0, Math.min(100, raw)) : 0
        const reset = typeof m.resetsAt === 'string' && m.resetsAt !== '' ? m.resetsAt : null
        if (m.status === 'rate-limited' || percent >= 100) rateLimited = true
        if (percent > maxPercent) {
          maxPercent = percent
          earliestReset = null
        }
        if (percent === maxPercent && reset) {
          const ms = Date.parse(reset)
          if (Number.isFinite(ms) && (earliestReset === null || ms < earliestReset.ms)) {
            earliestReset = { ms, iso: reset }
          }
        }
        const clock = reset ? formatUsageDate(reset, lang, nowMs) : ''
        details.push(`${m.label || m.id}: ${quotaText(m.percent, t)}${clock ? ` · ${t('until')} ${clock}` : ''}`)
      }
      return {
        id: 'gemini-models-summary',
        labelKey: 'custom',
        label: `${t('geminiModels')} · ${meters.length}`,
        percent: Math.max(0, maxPercent),
        status: rateLimited ? 'rate-limited' : 'ok',
        resetsAt: earliestReset?.iso || null,
        details,
      }
    }

    function serverDetails(item, lang, t) {
      const out = []
      if (item.server) {
        out.push(h('div', { key: 'server', className: 'ocg-server-wrap' }, renderServerMetrics(item.server, lang, t)))
      }
      if (item.serverError) {
        out.push(h(
          'div',
          { key: 'serverError', className: 'ocg-warn-text', title: t('serverMetricsUnavailable') },
          t('serverMetricsUnavailable'),
        ))
      }
      return out
    }

    function renderBody(item, lang, t, nowMs, hiddenDetails = false) {
      if (item.kind === 'local') {
        if (!item.ok) {
          const isWarning = item.code === 'NO_PERMISSION' || item.code === 'MISSING_CREDENTIAL'
          return h(
            'div',
            { key: 'error', className: isWarning ? 'ocg-warn-text' : 'ocg-err-text', title: errorText(item, lang, t) },
            errorText(item, lang, t),
          )
        }
        const out = []
        if (item.stale) {
          out.push(h(
            'div',
            { key: 'stale', className: 'ocg-warn-text', title: errorText(item, lang, t) },
            `${t('staleData')}: ${errorText(item, lang, t)}`,
          ))
        }
        out.push(...serverDetails(item, lang, t))
        if (out.length === 0) return h('div', { className: 'ocg-muted' }, t('localNoQuota'))
        return out.length === 1 ? out[0] : out
      }
      if (item.kind === 'unknown') {
        return h('div', { className: 'ocg-muted' }, t('unknownProvider'))
      }
      const out = []
      const balancesNode = renderBalances(item, lang, t)
      if (balancesNode) out.push(balancesNode)
      const displayMeters = resolveDisplayMeters(item, lang, t, nowMs)
      if (item.stale) {
        out.push(h(
          'div',
          { key: 'stale', className: 'ocg-warn-text', title: errorText(item, lang, t) },
          `${t('staleData')}: ${errorText(item, lang, t)}`,
        ))
      }
      if (!item.ok) {
        const isWarning = item.code === 'NO_PERMISSION' || item.code === 'MISSING_CREDENTIAL'
        out.push(
          h(
            'div',
            { key: 'error', className: isWarning ? 'ocg-warn-text' : 'ocg-err-text', title: errorText(item, lang, t) },
            errorText(item, lang, t),
          ),
        )
      } else if (displayMeters.length > 0) {
        out.push(
          h(
            'div',
            { key: 'meters', className: 'ocg-meters' },
            displayMeters.map((m, idx) => h(MeterRow, { key: m.id || idx, meter: m, item, lang, t, nowMs })),
          ),
        )
      }
      const parts = statParts(item, lang, t)
      if (parts.length > 0) {
        out.push(
          h(
            'div',
            { key: 'stats', className: 'ocg-stats' },
            parts.map((p, idx) => {
              const classNames = ['ocg-stat']
              if (p.strong) classNames.push('ocg-stat-strong')
              if (p.warn) classNames.push('ocg-stat-warn')
              if (p.danger) classNames.push('ocg-stat-danger')
              return h('span', { key: p.id || idx, className: classNames.join(' ') }, p.text)
            }),
          ),
        )
      }
      if (catalogOnly(item)) return h('div', { className: 'ocg-muted' }, t('unknownProvider'))
      const billing = billingLine(item, lang, t, nowMs)
      if (billing) out.push(billing)
      if (out.length === 0) return h('div', { className: 'ocg-muted' }, t(hiddenDetails ? 'detailsHidden' : 'noData'))
      return out
    }

    function sortProviders(providers, activeProviderId) {
      const prio = {
        'opencode-go': 1,
        'openai-codex': 2,
        antigravity: 3,
        nanogpt: 4,
        routerai: 5,
        openrouter: 6,
        'openai-api': 7,
        litellm: 8,
        unknown: 9,
        local: 10,
      }
      return [...providers].sort((a, b) => {
        if (matchesProvider(a, activeProviderId) && !matchesProvider(b, activeProviderId)) return -1
        if (matchesProvider(b, activeProviderId) && !matchesProvider(a, activeProviderId)) return 1
        const pa = prio[a.kind] ?? 9
        const pb = prio[b.kind] ?? 9
        return pa - pb
      })
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        const store = createClientStore()
        let nextSave = 0
        let lastSaved = 0

        // Inject scoped plugin styles and remove cleanly on unload.
        ctx.effect(() => {
          if (typeof document === 'undefined') return () => {}
          const styleEl = document.createElement('style')
          styleEl.setAttribute('data-dsh-plugin', '@krt/dsh-opencode-go-usage')
          styleEl.textContent = CSS
          document.head.appendChild(styleEl)
          return () => {
            if (styleEl.parentNode) styleEl.parentNode.removeChild(styleEl)
          }
        }, 'opencode-go-usage: styles')

        ctx.effect(() => () => store.dispose(), 'opencode-go-usage: store')

        function useLang() {
          const [lang, setLang] = React.useState(() => pickLocaleId(ctx))
          React.useEffect(() => {
            const localeService = getLocaleService(ctx)
            if (!localeService || typeof localeService.subscribe !== 'function') return undefined
            const sync = () => setLang(pickLocaleId(ctx))
            const unsubscribe = localeService.subscribe(sync)
            sync()
            return unsubscribe
          }, [])
          return lang
        }

        // Both Settings and the popover edit the same host profile, never browser-local storage.
        function usePanelEditor(active) {
          const [doc, setDoc] = React.useState(null)
          const [draft, setDraft] = React.useState(null)
          const [status, setStatus] = React.useState('loading')
          const [loadId, setLoadId] = React.useState(0)
          const generation = React.useRef(0)
          const url = `${API_PATH}/preferences`
          const options = () => ({ credentials: 'same-origin', cache: 'no-store',
            signal: typeof AbortSignal !== 'undefined' ? AbortSignal.timeout?.(FETCH_TIMEOUT_MS) : undefined })
          React.useEffect(() => {
            if (!active) return undefined
            const id = ++generation.current
            setDoc(null)
            setStatus('loading')
            void (async () => {
              try {
                const res = await fetch(url, options())
                const data = await res.json()
                if (!res.ok || !data?.ok || !data.values || !data.defaults || !data.choices) throw new Error()
                if (id !== generation.current) return
                setDoc(data)
                setDraft(data.values)
                setStatus(data.writable ? 'ready' : 'settingsReadonly')
              } catch {
                if (id === generation.current) setStatus('loadFailed')
              }
            })()
            return () => { generation.current++ }
          }, [active, loadId])

          const save = async () => {
            const id = generation.current
            const sequence = ++nextSave
            setStatus('saving')
            try {
              const res = await fetch(url, { ...options(), method: 'PUT', headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ previous: doc.values, next: draft }) })
              if (res.status === 409) {
                if (id === generation.current) setStatus('settingsConflict')
                return
              }
              const data = await res.json()
              if (!res.ok || !data?.ok || !data.values) throw new Error()
              // The panel survives the editor. Only a newer committed save supersedes this one.
              if (sequence < lastSaved) {
                if (id === generation.current) setStatus('settingsConflict')
                return
              }
              lastSaved = sequence
              store.setPanel(data.values)
              if (id !== generation.current) return
              setDoc(data)
              setDraft(data.values)
              setStatus('saved')
            } catch {
              if (id === generation.current) setStatus('saveFailed')
            }
          }
          return { doc, draft, status, save, reload: () => setLoadId(n => n + 1),
            change: value => { setDraft(value); setStatus('ready') } }
        }

        function PanelOptions({ editor, t }) {
          const { doc, draft, status, save, change, reload } = editor
          const disabled = !doc?.writable || status === 'saving' || status === 'settingsConflict'
          const dirty = doc && Object.keys(doc.values).some(key => draft[key] !== doc.values[key])
          const field = key => {
            const choices = doc.choices[key]
            const onChange = ev => change({ ...draft, [key]: choices ? Number(ev.target.value) : ev.target.checked })
            return h('label', { className: 'ocg-option', key }, h('span', null, t(key)),
              choices ? h('select', { name: key, disabled, value: draft[key], onChange },
                choices.map(value => h('option', { key: value, value },
                  key === 'warnAt' ? `${value}%` : `${value / 60} ${t('minuteUnit')}`)))
                : h('input', { name: key, type: 'checkbox', checked: draft[key], disabled, onChange }))
          }
          const group = (name, keys) => h('fieldset', null, h('legend', null, t(name)), keys.map(field))
          const error = ['loadFailed', 'settingsConflict', 'saveFailed'].includes(status)
          return h('div', { className: 'ocg-options' },
            doc ? group('basicSettings', ['collapseExhausted', 'showBalances', 'showBilling', 'showServers']) : null,
            doc ? group('advancedSettings', ['pollSeconds', 'warnAt', 'showInactiveLimit']) : null,
            h('div', { className: 'ocg-actions' },
              doc && doc.writable ? h('button', { type: 'button', className: 'ocg-btn ocg-save', onClick: save, disabled: disabled || !dirty }, t('save')) : null,
              doc && doc.writable ? h('button', { type: 'button', className: 'ocg-btn ocg-defaults', onClick: () => change(doc.defaults), disabled }, t('defaults')) : null,
              status === 'loadFailed' || status === 'settingsConflict' ? h('button', { type: 'button', className: 'ocg-btn ocg-retry', onClick: reload }, t('refresh')) : null,
              h('span', { role: error ? 'alert' : 'status', className: error ? 'ocg-err-text' : 'ocg-muted' }, status === 'ready' ? '' : t(status)),
            ),
          )
        }

        function UsageSettings() {
          const lang = useLang()
          const t = key => (DICT[lang] || DICT.en)[key] || key
          const editor = usePanelEditor(true)
          return h('section', { className: 'ocg-settings' }, h('h2', null, t('title')), h(PanelOptions, { editor, t }))
        }

        // 1. Composer dock pill + portaled details popover with every provider.
        function ComposerDockPill(props) {
          const snap = React.useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
          const lang = useLang()
          const t = (key, vars) => formatTemplate((DICT[lang] || DICT.en)[key] || key, vars)

          // Blank sessions have no recorded request yet, so modelSelection is empty there;
          // subscribe to the composer's model directory as a fallback for the selected provider.
          let modelDirectoryStore = null
          try {
            const directories = ctx.get('modelDirectories')
            if (directories && typeof directories.directoryFor === 'function' && props.sessionId) {
              modelDirectoryStore = directories.directoryFor(props.sessionId)?.store || null
            }
          } catch {
            /* optional model directory */
          }
          const subscribeDirectory = React.useCallback(
            (cb) => (modelDirectoryStore ? modelDirectoryStore.subscribe(cb) : () => {}),
            [modelDirectoryStore],
          )
          const snapshotDirectory = React.useCallback(
            () => (modelDirectoryStore ? modelDirectoryStore.getSnapshot() : null),
            [modelDirectoryStore],
          )
          const directoryState = React.useSyncExternalStore(subscribeDirectory, snapshotDirectory, nullSnapshot)

          let activeProviderId = null
          let activeModel = null
          try {
            const sel = typeof props.useProjection === 'function' ? props.useProjection('modelSelection') : null
            // modelSelection's wire view is { lastUsed, next }; accept both that and a flat selection for compatibility.
            const current = sel && typeof sel === 'object'
              ? (sel.next ?? sel.lastUsed ?? (typeof sel.provider === 'string' ? sel : null))
              : null
            if (current && typeof current.provider === 'string' && current.provider !== '') {
              activeProviderId = current.provider
              activeModel = current.model
            }
          } catch {
            /* optional projection */
          }
          if (!activeProviderId && directoryState && directoryState.current
            && typeof directoryState.current.provider === 'string' && directoryState.current.provider !== '') {
            activeProviderId = directoryState.current.provider
            activeModel = directoryState.current.model
          }

          let isRunning = false
          try {
            if (typeof props.useSession === 'function') {
              isRunning = Boolean(props.useSession((s) => s.running))
            }
          } catch {
            /* optional session selector */
          }

          // Refresh quietly right after a turn settles on a monitored provider.
          const wasRunning = React.useRef(false)
          const providersRef = React.useRef(snap.providers)
          providersRef.current = snap.providers
          React.useEffect(() => {
            const prev = wasRunning.current
            wasRunning.current = isRunning
            if (prev && !isRunning && activeProviderId) {
            const active = providersRef.current.some((p) => matchesProvider(p, activeProviderId) && p.kind !== 'local' && p.kind !== 'unknown')
              if (active) {
                const timer = setTimeout(() => { void store.refresh() }, 1200)
                return () => clearTimeout(timer)
              }
            }
            return undefined
          }, [isRunning, activeProviderId])

          const [open, setOpen] = React.useState(false)
          const [editing, setEditing] = React.useState(false)
          const editor = usePanelEditor(open && editing)
          const [coords, setCoords] = React.useState(null)
          const triggerRef = React.useRef(null)
          const panelRef = React.useRef(null)
          const popoverId = props.sessionId
            ? `ocg-usage-popover-${String(props.sessionId).replace(/[^A-Za-z0-9_-]/g, '')}`
            : 'ocg-usage-popover'
          const [, setTick] = React.useState(0)
          // Refresh countdowns while the popover is open without issuing extra network requests.
          React.useEffect(() => {
            if (!open) return undefined
            const timer = setInterval(() => setTick((value) => value + 1), 30_000)
            return () => clearInterval(timer)
          }, [open])

          const updatePosition = React.useCallback(() => {
            const btn = triggerRef.current
            if (!btn || typeof window === 'undefined') return
            const rect = btn.getBoundingClientRect()
            const vw = window.innerWidth
            const vh = window.innerHeight
            const topClearance = 20
            const panelWidth = Math.max(0, Math.min(492, vw - 24))
            let left = rect.left
            if (left + panelWidth > vw - 12) {
              left = Math.max(12, vw - 12 - panelWidth)
            }
            left = Math.max(0, Math.min(left, Math.max(0, vw - panelWidth)))
            const spaceAbove = rect.top - topClearance
            const spaceBelow = vh - rect.bottom - 20
            // Never force a 160 px minimum: on very short viewports an
            // oversized panel would extend beyond the viewport edge. The
            // available gap is the hard upper bound; overflow scrolls inside.
            const next = spaceAbove < 260 && spaceBelow > spaceAbove
              ? {
                  left: Math.round(left),
                  top: Math.round(Math.max(topClearance, rect.bottom + 8)),
                  bottom: null,
                  width: Math.round(panelWidth),
                  maxHeight: Math.max(0, Math.round(Math.min(vh - topClearance - 12, spaceBelow))),
                }
              : {
                  left: Math.round(left),
                  top: null,
                  bottom: Math.round(Math.max(12, vh - rect.top + 8)),
                  width: Math.round(panelWidth),
                  maxHeight: Math.max(0, Math.round(Math.min(vh - topClearance - 12, spaceAbove))),
                }
            setCoords((prev) => (
              prev
              && prev.left === next.left
              && prev.top === next.top
              && prev.bottom === next.bottom
              && prev.width === next.width
              && prev.maxHeight === next.maxHeight
                ? prev
                : next
            ))
          }, [])

          React.useEffect(() => {
            if (!open) return undefined
            updatePosition()
            const onKey = (ev) => {
              if (ev.key === 'Escape') {
                setOpen(false)
                triggerRef.current?.focus?.()
                return
              }
              if (ev.key !== 'Tab') return
              const panel = panelRef.current
              if (!panel) return
              let focusables = []
              try {
                focusables = typeof panel.querySelectorAll === 'function'
                  ? Array.from(panel.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'))
                  : []
              } catch { focusables = [] }
              if (focusables.length === 0) {
                ev.preventDefault?.()
                return
              }
              const first = focusables[0]
              const last = focusables[focusables.length - 1]
              const active = typeof document !== 'undefined' ? document.activeElement : null
              const outside = !panel.contains?.(active)
              if (ev.shiftKey) {
                if (active === first || active === panel || outside) {
                  ev.preventDefault?.()
                  last.focus?.()
                }
              } else if (active === last || outside) {
                ev.preventDefault?.()
                first.focus?.()
              }
            }
            const onPointer = (ev) => {
              const target = ev.target
              if (panelRef.current?.contains(target) || triggerRef.current?.contains(target)) return
              setOpen(false)
            }
            const onResize = () => updatePosition()
            const onScroll = (ev) => {
              const target = ev?.target
              if (target && panelRef.current && (target === panelRef.current || panelRef.current.contains?.(target))) {
                return
              }
              updatePosition()
            }
            document.addEventListener('keydown', onKey)
            document.addEventListener('pointerdown', onPointer, true)
            window.addEventListener('resize', onResize)
            window.addEventListener('scroll', onScroll, true)
            return () => {
              document.removeEventListener('keydown', onKey)
              document.removeEventListener('pointerdown', onPointer, true)
              window.removeEventListener('resize', onResize)
              window.removeEventListener('scroll', onScroll, true)
            }
          }, [open, updatePosition])

          // Move keyboard focus into the portaled dialog once it is mounted.
          // Without this, Tab after opening skips the dialog in document order.
          const hasPopoverCoords = Boolean(coords)
          React.useEffect(() => {
            if (!open || !hasPopoverCoords) return undefined
            const timer = setTimeout(() => {
              const panel = panelRef.current
              if (!panel || typeof panel.focus !== 'function') return
              try {
                panel.focus({ preventScroll: true })
              } catch {
                try { panel.focus() } catch { /* ignore */ }
              }
            }, 0)
            return () => clearTimeout(timer)
          }, [open, hasPopoverCoords])

          // Call slot hook unconditionally before any early return (Rules of Hooks).
          const Portal = typeof props.useDocumentPortal === 'function' ? props.useDocumentPortal() : null

          if (snap.status === 'ready' && snap.providers.length === 0) return null

          const selection = selectedUsageProviders(snap.providers, activeProviderId, activeModel)
          const matches = selection.matches
          const pooled = matches.length > 1
          const featured = matches[0]
            || (!selection.explicit && (snap.providers.find(p => p.ok && p.kind !== 'local' && p.kind !== 'unknown' && !catalogOnly(p))
              || snap.providers.find(p => p.ok && !catalogOnly(p))))
            || null
          const pillProviders = matches.length ? matches : featured ? [featured] : []

          const severities = matches.map(worstSeverity)
          const sev = snap.status === 'error' && snap.providers.length === 0
            ? 'err'
            : pooled
              ? severities.every(level => level === 'err') ? 'err' : severities.some(level => level !== 'ok') ? 'warn' : 'ok'
              : worstSeverity(featured)

          let pillText = null
          let pillAriaLabel = t('title')
          if (!featured && snap.status === 'ready') {
            pillText = t('title')
          } else if (!featured) {
            pillText = snap.status === 'error' ? `${t('title')} !` : `${t('title')} …`
            pillAriaLabel = snap.status === 'error' ? `${t('title')}: ${t('loadFailed')}` : t('loading')
          } else {
            const prefix = pooled
              ? `${matches.every((p) => p.kind === 'opencode-go') ? 'Go ' : ''}${t('pool')} ×${matches.length}`
              : shortProviderName(featured, lang)
            const value = catalogOnly(featured) ? t('title') : pooled ? poolValue(matches, lang, t, true) : compactValue(featured, lang, t, activeModel)
            pillAriaLabel = `${t('title')}: ${prefix} ${pooled && !catalogOnly(featured) ? `${t('quotaLeft')} ` : ''}${value}`
            pillText = h(
              React.Fragment,
              null,
              prefix,
              h('span', { className: 'ocg-sep', 'aria-hidden': true }, '·'),
              value,
            )
          }

          const dotClass = ((pooled ? matches.some((p) => p.stale) : featured?.stale) || (snap.error && snap.providers.length > 0))
            ? 'ocg-dot ocg-dot-stale'
            : sev === 'err'
              ? 'ocg-dot ocg-dot-err'
              : sev === 'warn'
                ? 'ocg-dot ocg-dot-warn'
                : sev === 'idle'
                  ? 'ocg-dot ocg-dot-idle'
                  : 'ocg-dot'

          const nowMs = Date.now()

          const popoverStyle = coords
            ? {
                left: `${coords.left}px`,
                width: `${coords.width}px`,
                maxHeight: `${coords.maxHeight}px`,
                ...(coords.bottom !== null ? { bottom: `${coords.bottom}px` } : { top: `${coords.top}px` }),
              }
            : null

          const orderedProviders = sortProviders(snap.providers, activeProviderId)
          const meteredProviders = orderedProviders.filter((p) => p.kind !== 'local' && p.kind !== 'unknown' && !catalogOnly(p))
          const passiveProviders = orderedProviders.filter((p) => p.kind === 'local' || p.kind === 'unknown')
          const activeIsPassive = activeProviderId !== null && passiveProviders.some((p) => matchesProvider(p, activeProviderId))
          const serversHidden = snap.panel.showServers === false && orderedProviders.some(p =>
            p.kind === 'local' || (p.kind === 'litellm' && (p.server || p.serverError)))

          const renderProviderCard = (reading) => {
            let item = reading
            if (snap.panel.showBalances === false) item = { ...item, balances: [] }
            if (snap.panel.showBilling === false) item = { ...item, nextPaymentAt: null, periodEndsAt: null }
            const isCurrent = activeProviderId !== null && matchesProvider(item, activeProviderId)
            const displayName = item.displayName || item.id
            // A full key budget must not hide the server, spend or overage.
            const eligible = snap.panel.collapseExhausted !== false && hasQuotaCard(item) && !item.stale
            const blocked = eligible
              ? resolveDisplayMeters(item, lang, t, nowMs).filter(meter => meterSeverity(meter, item) === 'err')
              : []
            if (blocked.length || (eligible && item.code === 'RATE_LIMITED')) {
              // Exhausted providers collapse to a two-line card to keep the whole popover inside the viewport.
              // The compact state is derived from the live snapshot, so the card expands again after reset.
              const compactText = compactExhaustedText(blocked, lang, t, nowMs)
              const classNames = ['ocg-provider', 'ocg-provider-compact']
              if (isCurrent) classNames.push('ocg-provider-active')
              return h(
                'div',
                {
                  key: item.id,
                  className: classNames.join(' '),
                  'data-exhausted': 'true',
                  title: hoverSummary([item], lang, t),
                },
                h(
                  'div',
                  { className: 'ocg-provider-head' },
                  h('span', { className: 'ocg-provider-name', title: `${displayName} (${item.id})` }, displayName),
                  renderChips(item, lang, t, true, activeProviderId, nowMs),
                ),
                compactText ? h('div', { className: 'ocg-compact-line' }, compactText) : null,
                renderBalances(item, lang, t, { compact: true }),
                billingLine(item, lang, t, nowMs),
              )
            }
            const hiddenDetails = (snap.panel.showBalances === false && reading.balances?.length > 0)
              || (snap.panel.showBilling === false && Boolean(reading.periodEndsAt || reading.nextPaymentAt))
              || (snap.panel.showInactiveLimit === false && reading.stats?.some(s => s.id === 'spendLimitInactive' && s.flag))
            const body = renderBody(item, lang, t, nowMs, hiddenDetails)
            const bodyNodes = Array.isArray(body) ? body : [body]
            return h(
              'div',
              {
                key: item.id,
                className: isCurrent ? 'ocg-provider ocg-provider-active' : 'ocg-provider',
              },
              h(
                'div',
                { className: 'ocg-provider-head' },
                h('span', { className: 'ocg-provider-name', title: `${displayName} (${item.id})` }, displayName),
                renderChips(item, lang, t, true, activeProviderId, nowMs),
              ),
              ...bodyNodes,
            )
          }

          const serverGroups = []
          const serverGroupByKey = new Map()
          const ungroupedPassive = []
          const serverErrors = []
          const seenServerErrorKeys = new Set()
          for (const item of orderedProviders) {
            if (snap.panel.showServers === false && (item.kind === 'local' || item.kind === 'litellm')) continue
            if ((item.kind === 'local' || item.kind === 'litellm') && item.server) {
              const key = `${item.server.name || ''}|${item.server.host || ''}`
              let group = serverGroupByKey.get(key)
              if (!group) {
                group = { key, server: item.server, source: item, items: [] }
                serverGroupByKey.set(key, group)
                serverGroups.push(group)
              } else if (preferServerReading(item, group.source)) {
                group.server = item.server
                group.source = item
              }
              group.items.push(item)
              continue
            }
            if (item.kind === 'local' || item.kind === 'unknown') {
              ungroupedPassive.push(item)
              if (item.kind === 'local' && item.serverError) {
                const errKey = `local:${item.id}`
                if (!seenServerErrorKeys.has(errKey)) {
                  seenServerErrorKeys.add(errKey)
                  serverErrors.push({ id: item.id, name: item.displayName || item.id })
                }
              }
            } else if (item.kind === 'litellm' && item.serverError) {
              const errKey = `litellm:${item.serverError}`
              if (!seenServerErrorKeys.has(errKey)) {
                seenServerErrorKeys.add(errKey)
                serverErrors.push({ id: item.id, name: t('server') })
              }
            }
          }
          const isActiveProvider = (item) => activeProviderId !== null && matchesProvider(item, activeProviderId)
          const passiveNodes = []
          for (const group of serverGroups) {
            const groupActive = group.items.some((p) => p.kind === 'local' && isActiveProvider(p))
            passiveNodes.push(h(
              'div',
              {
                key: `server-group-${group.key}`,
                className: groupActive ? 'ocg-provider ocg-server-group ocg-provider-active' : 'ocg-provider ocg-server-group',
              },
              renderServerMetrics(group.server, lang, t, { members: group.items, activeProviderId }),
            ))
          }
          if (ungroupedPassive.length > 0 || serverErrors.length > 0) {
            passiveNodes.push(h(
              'div',
              {
                key: 'passive-other',
                className: ungroupedPassive.some(isActiveProvider)
                  ? 'ocg-provider ocg-passive-other ocg-provider-active'
                  : 'ocg-provider ocg-passive-other',
              },
              ungroupedPassive.length > 0
                ? h(
                    'div',
                    { className: 'ocg-local-list' },
                    ungroupedPassive.map((item) => {
                      const displayName = item.displayName || item.id
                      return h(
                        'div',
                        { key: item.id, className: 'ocg-local-row', title: `${displayName} (${item.id})` },
                        h('span', { className: 'ocg-local-name' }, displayName),
                        h('span', { className: 'ocg-local-note' }, item.kind === 'local'
                          ? (!item.ok ? errorText(item, lang, t) : item.serverError ? t('localShort') : t('localNoQuota'))
                          : t('unknownProvider')),
                        isActiveProvider(item)
                          ? h('span', { className: 'ocg-chip' }, t('active'))
                          : null,
                      )
                    }),
                  )
                : null,
              ...serverErrors.map((errEntry) => h(
                'div',
                { key: `server-error-${errEntry.id}`, className: 'ocg-warn-text', title: t('serverMetricsUnavailable') },
                `${errEntry.name}: ${t('serverMetricsUnavailable')}`,
              )),
            ))
          }

          const popoverNode = open && coords
            ? h(
                'div',
                {
                  ref: panelRef,
                  id: popoverId,
                  className: 'ocg-popover',
                  role: 'dialog',
                  tabIndex: -1,
                  'aria-label': t('title'),
                  'aria-busy': snap.refreshing,
                  style: popoverStyle,
                },
                h(
                  'div',
                  { className: 'ocg-head' },
                  h('span', { className: 'ocg-title' }, h(GaugeIcon), t('title')),
                  h(
                    'span',
                    { className: 'ocg-head-actions' },
                    !editing && h(
                      'button',
                      {
                        type: 'button',
                        className: 'ocg-btn',
                        disabled: snap.refreshing,
                        onClick: () => { void store.refresh() },
                      },
                      snap.refreshing ? t('refreshing') : t('refresh'),
                    ),
                    h('button', {
                      type: 'button', className: 'ocg-btn ocg-settings-toggle', 'aria-pressed': editing,
                      onClick: () => setEditing(value => !value),
                    }, editing ? t('backToLimits') : t('settings')),
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'ocg-btn ocg-btn-icon',
                        'aria-label': t('close'),
                        title: t('close'),
                        onClick: () => {
                          setOpen(false)
                          triggerRef.current?.focus?.()
                        },
                      },
                      '×',
                    ),
                  ),
                ),
                editing ? h(PanelOptions, { editor, t }) : h(React.Fragment, null,
                  snap.error && snap.providers.length > 0
                    ? h('div', { className: 'ocg-err-text', style: { marginBottom: '8px' } }, `${t('loadFailed')}: ${snapshotErrorText(snap.error, t)}`)
                    : null,
                  snap.error && snap.providers.length === 0
                    ? h('div', { className: 'ocg-err-text' }, `${t('loadFailed')}: ${snapshotErrorText(snap.error, t)}`)
                    : meteredProviders.length === 0 && passiveNodes.length === 0
                      ? h('div', { className: 'ocg-muted' }, snap.refreshing ? t('loading')
                        : serversHidden ? t('serversHidden') : orderedProviders.length ? t('unknownProvider') : t('noProviders'))
                      : h(
                          'div',
                          { className: 'ocg-list' },
                          ...(activeIsPassive
                            ? [...passiveNodes, ...meteredProviders.map(renderProviderCard)]
                            : [...meteredProviders.map(renderProviderCard), ...passiveNodes]),
                        ),
                  h(
                    'div',
                    { className: 'ocg-foot' },
                    h(
                      'span',
                      null,
                      snap.fetchedAt ? formatTemplate(t('updatedAt'), { time: formatClock(snap.fetchedAt, lang) }) : '',
                    ),
                    h('span', { className: 'ocg-code' }, '/provider-usage'),
                  ),
                ),
              )
            : null

          return h(
            'span',
            { className: 'ocg-anchor', 'data-opencode-go-usage': 'pill' },
            h(
              'button',
              {
                ref: triggerRef,
                type: 'button',
                className: 'ocg-pill',
                'aria-haspopup': 'dialog',
                'aria-expanded': open,
                'aria-controls': open ? popoverId : undefined,
                'aria-label': pillAriaLabel,
                title: hoverSummary(pillProviders.filter(p => !catalogOnly(p)), lang, t) || t('title'),
                onClick: () => {
                  const next = !open
                  setEditing(false)
                  setOpen(next)
                  if (next) void store.refresh()
                },
              },
              h('span', { className: dotClass, 'aria-hidden': true }),
              h(GaugeIcon),
              h('span', { className: 'ocg-pill-label' }, pillText),
            ),
            popoverNode ? (Portal ? h(Portal, null, popoverNode) : popoverNode) : null,
          )
        }

        // 2. Inline limits/balance block inside each provider card on Settings > Models.
        function ProviderCardUsage(props) {
          const snap = React.useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
          const lang = useLang()
          const t = (key, vars) => formatTemplate((DICT[lang] || DICT.en)[key] || key, vars)

          const providerId = props?.provider?.provider
          const keyConfigured = Boolean(props?.keyConfigured)
          const prevKeyConfigured = React.useRef(keyConfigured)
          React.useEffect(() => {
            const prev = prevKeyConfigured.current
            prevKeyConfigured.current = keyConfigured
            if (!prev && keyConfigured && providerId) {
              void store.refresh()
            }
          }, [keyConfigured, providerId])

          // Trigger a refresh when a newly added provider appears in Settings > Models
          // that is not yet in our cached snapshot.
          const syncedMissingRef = React.useRef(null)
          const hasItem = Boolean(providerId && snap.providers.some((p) => matchesProvider(p, providerId)))
          React.useEffect(() => {
            if (!providerId || props?.configured === false) return
            if (hasItem) {
              if (syncedMissingRef.current === providerId) syncedMissingRef.current = null
              return
            }
            if (snap.status === 'ready' && !snap.refreshing && syncedMissingRef.current !== providerId) {
              syncedMissingRef.current = providerId
              void store.refresh()
            }
          }, [providerId, props?.configured, hasItem, snap.status, snap.refreshing])

          if (!providerId || props?.configured === false) return null
          const items = snap.providers.filter((p) => matchesProvider(p, providerId))
          const [item] = items
          if (!item) {
            if (snap.status === 'loading' || snap.refreshing) {
              return h(
                'div',
                { className: 'ocg-card-muted', 'data-opencode-go-usage': 'provider-card' },
                h(GaugeIcon),
                h('span', null, t('loading')),
              )
            }
            if (snap.error) {
              return h(
                'div',
                { className: 'ocg-card', 'data-opencode-go-usage': 'provider-card' },
                h(
                  'div',
                  { className: 'ocg-card-head' },
                  h('span', { className: 'ocg-title' }, h(GaugeIcon), t('cardTitle')),
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'ocg-btn',
                      disabled: snap.refreshing,
                      onClick: () => { void store.refresh() },
                    },
                    t('refresh'),
                  ),
                ),
                h('div', { className: 'ocg-err-text' }, `${t('loadFailed')}: ${snapshotErrorText(snap.error, t)}`),
              )
            }
            return null
          }

          if (items.length === 1 && item.kind === 'local') {
            if (!item.ok) {
              return h(
                'div',
                { className: 'ocg-card-muted', 'data-opencode-go-usage': 'provider-card', title: errorText(item, lang, t) },
                h(GaugeIcon),
                h('span', null, errorText(item, lang, t)),
              )
            }
            if (!item.server && !item.serverError) {
              return h(
                'div',
                { className: 'ocg-card-muted', 'data-opencode-go-usage': 'provider-card' },
                h(GaugeIcon),
                h('span', null, t('localNoQuota')),
              )
            }
            return h(
              'div',
              { className: 'ocg-card', 'data-opencode-go-usage': 'provider-card' },
              h(
                'div',
                { className: 'ocg-card-head' },
                h(
                  'span',
                  { className: 'ocg-title' },
                  h(GaugeIcon),
                  t('server'),
                  item.stale ? h('span', { className: 'ocg-chip ocg-chip-warn' }, t('staleShort')) : null,
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'ocg-btn',
                    disabled: snap.refreshing,
                    onClick: () => { void store.refresh() },
                  },
                  snap.refreshing ? t('refreshing') : t('refresh'),
                ),
              ),
              item.server ? renderServerMetrics(item.server, lang, t) : null,
              item.stale
                ? h('div', { className: 'ocg-warn-text', title: errorText(item, lang, t) }, `${t('staleData')}: ${errorText(item, lang, t)}`)
                : null,
              item.serverError
                ? h('div', { className: 'ocg-warn-text', title: t('serverMetricsUnavailable') }, t('serverMetricsUnavailable'))
                : null,
              snap.error
                ? h('div', { className: 'ocg-err-text' }, `${t('loadFailed')}: ${snapshotErrorText(snap.error, t)}`)
                : null,
            )
          }
          if (item.kind === 'unknown') {
            return h(
              'div',
              { className: 'ocg-card-muted', 'data-opencode-go-usage': 'provider-card' },
              h(GaugeIcon),
              h('span', null, t('unknownProvider')),
            )
          }

          const nowMs = Date.now()
          const pooled = items.length > 1
          const body = pooled ? items.map((member) => h(
            'div', { key: member.id, className: 'ocg-provider' },
            h('div', { className: 'ocg-provider-head' },
              h('span', { className: 'ocg-provider-name' }, member.displayName || member.id),
              renderChips(member, lang, t, false, null, nowMs),
            ),
            renderBody(member, lang, t, nowMs),
          )) : renderBody(item, lang, t, nowMs)

          return h(
            'div',
            { className: 'ocg-card', 'data-opencode-go-usage': 'provider-card' },
            h(
              'div',
              { className: 'ocg-card-head' },
              h(
                'span',
                { className: 'ocg-title' },
                h(GaugeIcon),
                t('cardTitle'),
              ),
              h(
                'span',
                { className: 'ocg-chips' },
                ...(pooled ? [] : buildChips(item, lang, t, false, null, nowMs)),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'ocg-btn',
                    disabled: snap.refreshing,
                    onClick: () => { void store.refresh() },
                  },
                  snap.refreshing ? t('refreshing') : t('refresh'),
                ),
              ),
            ),
            snap.error
              ? h('div', { className: 'ocg-err-text' }, `${t('loadFailed')}: ${snapshotErrorText(snap.error, t)}`)
              : null,
            Array.isArray(body) ? body : [body],
          )
        }

        ctx.slots.inject('settings.section', () => ctx.slots.register(
          { name: 'settings.section', id: 'opencode-go-usage', order: 75, label: () => DICT[pickLocaleId(ctx)].title },
          UsageSettings,
        ))

        ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register(
          { name: 'conversation.composer.dock', id: 'opencode-go-usage', order: 2 },
          ComposerDockPill,
        ))

        ctx.slots.inject('settings.models.provider-card', () => ctx.slots.register(
          { name: 'settings.models.provider-card', key: 'llm-pi-ai' },
          ProviderCardUsage,
        ))
      },
    }
  },
})
