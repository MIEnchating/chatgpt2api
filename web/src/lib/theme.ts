import { readBrowserPreference, writeBrowserPreference } from "./browser-preferences";

export type ColorTheme = "light" | "dark";

export const COLOR_THEME_CHANGE_EVENT = "chatgpt2api:color-theme-change";

type ThemeTransitionOptions = {
  force?: boolean;
  origin?: {
    x: number;
    y: number;
  };
};

type ViewTransitionDocument = Document & {
  startViewTransition?: (callback: () => void) => void;
};

const THEME_TRANSITION_MAX_ELEMENTS = 2500;
const THEME_TRANSITION_MAX_TABLE_ROWS = 80;

export function getPreferredColorTheme(): ColorTheme {
  if (typeof window === "undefined") {
    return "light";
  }

  const storedTheme = readBrowserPreference("colorTheme");
  if (storedTheme === "light" || storedTheme === "dark") return storedTheme;

  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function applyColorThemeToRoot(theme: ColorTheme) {
  const root = document.documentElement;
  root.classList.remove("light", "dark");
  root.classList.add(theme);
  root.style.colorScheme = theme;
  window.dispatchEvent(new CustomEvent<ColorTheme>(COLOR_THEME_CHANGE_EVENT, { detail: theme }));
}

function shouldAnimateThemeTransition() {
  const startViewTransition = (document as ViewTransitionDocument).startViewTransition;
  if (typeof startViewTransition !== "function") {
    return false;
  }

  const root = document.getElementById("root");
  const elementCount = root?.getElementsByTagName("*").length ?? document.getElementsByTagName("*").length;
  const tableRowCount = root?.querySelectorAll('[data-slot="table-row"]').length ?? 0;
  return elementCount <= THEME_TRANSITION_MAX_ELEMENTS && tableRowCount <= THEME_TRANSITION_MAX_TABLE_ROWS;
}

function getThemeTransitionRadius(x: number, y: number) {
  const maxHorizontalDistance = Math.max(x, window.innerWidth - x);
  const maxVerticalDistance = Math.max(y, window.innerHeight - y);
  return Math.hypot(maxHorizontalDistance, maxVerticalDistance);
}

export function applyColorTheme(theme: ColorTheme, options: ThemeTransitionOptions = {}) {
  if (typeof document === "undefined") {
    return;
  }

  const origin = options.origin;
  const startViewTransition = (document as ViewTransitionDocument).startViewTransition;
  if (
    origin
    && !window.matchMedia("(prefers-reduced-motion: reduce)").matches
    && typeof startViewTransition === "function"
    && (options.force || shouldAnimateThemeTransition())
  ) {
    const root = document.documentElement;
    const radius = getThemeTransitionRadius(origin.x, origin.y);
    root.style.setProperty("--theme-transition-x", `${origin.x}px`);
    root.style.setProperty("--theme-transition-y", `${origin.y}px`);
    root.style.setProperty("--theme-transition-radius", `${radius}px`);

    startViewTransition.call(document, () => {
      applyColorThemeToRoot(theme);
    });
    return;
  }

  applyColorThemeToRoot(theme);
}

export function saveColorTheme(theme: ColorTheme) {
  writeBrowserPreference("colorTheme", theme);
}
