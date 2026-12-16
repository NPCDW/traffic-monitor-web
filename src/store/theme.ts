import { computed, onScopeDispose, readonly, ref, watch } from "vue";
import { defineStore } from "pinia";

export type ThemePreference = "light" | "dark" | "system";
const storageKey = "theme-preference";

function parsePreference(value: string | null): ThemePreference {
  return value === "light" || value === "dark" ? value : "system";
}

function readPreference(): ThemePreference {
  try {
    return parsePreference(localStorage.getItem(storageKey));
  } catch {
    return "system";
  }
}

export const useThemeStore = defineStore("theme", () => {
  const preference = ref<ThemePreference>(readPreference());
  const systemTheme = window.matchMedia("(prefers-color-scheme: dark)");
  const systemDark = ref(systemTheme.matches);
  const isDark = computed(() =>
    preference.value === "system"
      ? systemDark.value
      : preference.value === "dark",
  );

  watch(
    isDark,
    (dark) => {
      document.documentElement.classList.toggle("dark", dark);
      document.documentElement.style.colorScheme = dark ? "dark" : "light";
      document
        .querySelector('meta[name="theme-color"]')
        ?.setAttribute("content", dark ? "#111615" : "#238e7d");
    },
    { immediate: true, flush: "sync" },
  );

  function setPreference(value: ThemePreference) {
    preference.value = value;
    try {
      localStorage.setItem(storageKey, value);
    } catch {
      // Theme switching still works when browser storage is unavailable.
    }
  }

  function updateSystemTheme(event: MediaQueryListEvent) {
    systemDark.value = event.matches;
  }

  function syncPreference(event: StorageEvent) {
    if (
      event.storageArea === localStorage &&
      (event.key === storageKey || event.key === null)
    ) {
      preference.value = parsePreference(event.newValue);
    }
  }

  systemTheme.addEventListener("change", updateSystemTheme);
  window.addEventListener("storage", syncPreference);
  onScopeDispose(() => {
    systemTheme.removeEventListener("change", updateSystemTheme);
    window.removeEventListener("storage", syncPreference);
  });

  return { preference: readonly(preference), isDark, setPreference };
});
