// Pure helpers for the dock's app icons (self-check: node scripts/check-dock-apps.mjs).

/** Wheel step choices over an app icon (Settings › Widgets). */
export const APP_VOLUME_STEPS = [1, 2, 5] as const;
export type AppVolumeStep = (typeof APP_VOLUME_STEPS)[number];

/** Executable key shared by window lists, audio sessions and SMTC ids: "C:\x\Spotify.exe" -> "spotify". */
export function exeKey(name: string): string {
  const base = (name.split("!").pop() ?? name).split(/[\\/]/).pop() ?? "";
  return base.toLowerCase().replace(/\.exe$/, "");
}

/** One wheel notch: up = louder. An unknown step falls back to 5; the result stays in 0..100. */
export function stepVolume(current: number, deltaY: number, step: number): number {
  if (deltaY === 0) return current;
  const size = (APP_VOLUME_STEPS as readonly number[]).includes(step) ? step : 5;
  return Math.min(100, Math.max(0, Math.round(current) + (deltaY < 0 ? size : -size)));
}

/** `order` first (saved ids), then every other app in the backend's order; `max` > 0 keeps the first `max`. */
export function orderApps<T extends { id: string }>(apps: T[], order: readonly string[], max = 0): T[] {
  const rank = (a: T, i: number) => {
    const at = order.indexOf(a.id);
    return at >= 0 ? at : order.length + i;
  };
  const sorted = apps.map((a, i) => ({ a, r: rank(a, i) })).sort((x, y) => x.r - y.r).map((x) => x.a);
  return max > 0 ? sorted.slice(0, max) : sorted;
}

/** The ids after moving `from` to `to` (indices in `ids`). */
export function moveId(ids: readonly string[], from: number, to: number): string[] {
  const next = [...ids];
  const [moved] = next.splice(from, 1);
  if (moved !== undefined) next.splice(Math.max(0, Math.min(to, next.length)), 0, moved);
  return next;
}

export const CUSTOM_ICON_EXTENSIONS: Record<string, string> = {
  "image/gif": "gif",
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/x-icon": "ico",
  "image/vnd.microsoft.icon": "ico",
};

/** Resolve a supported media extension from MIME type or filename fallback. */
export function resolveImageExtension(file: { name: string; type: string }): string | null {
  const fromMime = CUSTOM_ICON_EXTENSIONS[file.type.toLowerCase()];
  if (fromMime) return fromMime;
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "jpeg") return "jpg";
  return ext === "gif" || ext === "png" || ext === "jpg" || ext === "webp" || ext === "ico" ? ext : null;
}

export interface AppIdentity {
  id?: string | null;
  pinnedPath?: string | null;
  launchPath?: string | null;
  exePath?: string | null;
  iconKey?: string | null;
}

/** Canonical storage key in `settings.customAppIcons` for an app entry. */
export function customAppIconKey(app: AppIdentity): string {
  return (app.id ?? app.launchPath ?? app.exePath ?? app.iconKey ?? "").trim().toLowerCase();
}

/** Ordered candidate keys (id, pin, launch target, exe, iconKey) for matching a custom icon. */
export function appIconCandidates(app: AppIdentity): string[] {
  const out: string[] = [];
  for (const raw of [app.id, app.pinnedPath, app.launchPath, app.exePath, app.iconKey]) {
    const k = raw?.trim().toLowerCase();
    if (k && !out.includes(k)) out.push(k);
  }
  return out;
}

/** Look up a custom icon file name in `map` across candidate keys (case-insensitive). */
export function findCustomAppIcon(
  map: Record<string, string> | undefined,
  keys: readonly (string | null | undefined)[],
): string | null {
  if (!map) return null;
  const lowered = new Map<string, string>();
  for (const [k, v] of Object.entries(map)) {
    const norm = k.trim().toLowerCase();
    if (norm && v) lowered.set(norm, v);
  }
  for (const raw of keys) {
    const k = raw?.trim().toLowerCase();
    if (!k) continue;
    const hit = lowered.get(k);
    if (hit) return hit;
  }
  return null;
}

/** Look up a custom icon's fit mode ("cover" | "contain"), defaulting to "contain". */
export function findCustomAppIconFit(
  map: Record<string, "cover" | "contain"> | undefined,
  keys: readonly (string | null | undefined)[],
): "cover" | "contain" {
  const hit = findCustomAppIcon(map, keys);
  return hit === "cover" ? "cover" : "contain";
}

export interface AppGroupItemLike {
  name: string;
  launchPath: string;
  iconKey: string;
  exePath?: string | null;
}

export interface AppGroupLike<T extends AppGroupItemLike = AppGroupItemLike> {
  id: string;
  name: string;
  apps: T[];
  iconImage?: string | null;
  iconFit?: "cover" | "contain";
}

/** Generate a stable id for a new dock App Group. */
export function newAppGroupId(): string {
  return `group-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

/** Add `item` to `group` unless an entry with the same `launchPath` (case-insensitive) is already inside. */
export function addItemToGroup<G extends AppGroupLike>(group: G, item: AppGroupItemLike): G {
  const path = item.launchPath.trim();
  if (!path) return group;
  const norm = path.toLowerCase();
  if (group.apps.some((a) => a.launchPath.trim().toLowerCase() === norm)) return group;
  const clean: AppGroupItemLike = {
    name: item.name.trim() || "App",
    launchPath: path,
    iconKey: item.iconKey.trim() || path,
    exePath: item.exePath ?? null,
  };
  return { ...group, apps: [...group.apps, clean] };
}

/** Remove any entry matching `launchPath` (case-insensitive) from `group`. */
export function removeItemFromGroup<G extends AppGroupLike>(group: G, launchPath: string): G {
  const norm = launchPath.trim().toLowerCase();
  return { ...group, apps: group.apps.filter((a) => a.launchPath.trim().toLowerCase() !== norm) };
}
