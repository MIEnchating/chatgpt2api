import { readBrowserPreference, writeBrowserPreference } from "./browser-preferences";

export function readNavigationPins(scope: string, availablePaths: readonly string[]): string[] {
  const paths = readBrowserPreference(`navigation-pins:${scope}`);
  if (!Array.isArray(paths)) return [];
  return [...new Set(paths.filter((path): path is string => typeof path === "string" && availablePaths.includes(path)))];
}

export function writeNavigationPins(scope: string, paths: readonly string[]) {
  writeBrowserPreference(`navigation-pins:${scope}`, paths.length ? paths : null);
}
