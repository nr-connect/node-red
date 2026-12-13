import en from "./en.json";
import de from "./de.json";
import fr from "./fr.json";
import it from "./it.json";
import nl from "./nl.json";

export const SUPPORTED_LOCALES = ["en", "de", "fr", "it", "nl"];
export const BASE_LOCALE = "en";
export const LOCALE_COOKIE_NAME = "__nr_connect_locale";

const CATALOGS = { en, de, fr, it, nl };
const SUPPORTED_SET = new Set(SUPPORTED_LOCALES);

export function normalizeWidgetLocale(raw) {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim().toLowerCase().replace(/_/g, "-");
  if (!trimmed) return null;
  if (SUPPORTED_SET.has(trimmed)) return trimmed;
  const primary = trimmed.split("-")[0];
  return primary && SUPPORTED_SET.has(primary) ? primary : null;
}

export function readWidgetLocaleCookie() {
  if (typeof document === "undefined" || typeof document.cookie !== "string") {
    return null;
  }
  const escaped = LOCALE_COOKIE_NAME.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(`(?:^|;\\s*)${escaped}=([^;]*)`).exec(document.cookie);
  if (!match) return null;
  try {
    return normalizeWidgetLocale(decodeURIComponent(match[1]));
  } catch {
    return null;
  }
}

export function resolveWidgetLocale(explicitLocale) {
  const fromProp = normalizeWidgetLocale(explicitLocale);
  if (fromProp) return fromProp;

  const fromCookie = readWidgetLocaleCookie();
  if (fromCookie) return fromCookie;

  if (typeof navigator !== "undefined") {
    const candidates = Array.isArray(navigator.languages) && navigator.languages.length > 0
      ? navigator.languages
      : navigator.language
        ? [navigator.language]
        : [];
    for (const candidate of candidates) {
      const matched = normalizeWidgetLocale(candidate);
      if (matched) return matched;
    }
  }

  return BASE_LOCALE;
}

function getNested(obj, key) {
  const parts = key.split(".");
  let curr = obj;
  for (const part of parts) {
    if (!curr || typeof curr !== "object" || !(part in curr)) {
      return undefined;
    }
    curr = curr[part];
  }
  return curr;
}

export function createWidgetTranslator(locale) {
  const active = CATALOGS[locale] || CATALOGS[BASE_LOCALE];
  return (key, vars) => {
    const raw = getNested(active, key) ?? getNested(CATALOGS[BASE_LOCALE], key);
    if (typeof raw !== "string") return key;
    if (!vars) return raw;
    return raw.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, name) =>
      Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match
    );
  };
}
