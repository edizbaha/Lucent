// App icons by key (exe / shortcut path, or hwnd:<n>) from the backend's bounded icon LRU,
// with optional per-app user overrides stored in `settings.customAppIcons` (`wgmedia://`).

import { convertFileSrc } from "@tauri-apps/api/core";
import { AppWindow, Globe } from "lucide-react";
import { useEffect, useState } from "react";
import { getHub } from "../engine/DataHub";
import { appIconCandidates, customAppIconKey, findCustomAppIcon, findCustomAppIconFit, isWebUrl, resolveImageExtension, webFaviconUrl, type AppIdentity } from "../lib/dockApps";
import { patchSettings, useSettings } from "../lib/hooks";
import { ipc } from "../lib/ipc";

/** Bounded per-window icon cache (the backend LRU holds the PNGs; this only avoids re-asking). */
const ICONS = new Map<string, string | null>();
const ICON_LIMIT = 64;

export const APP_ICON_ACCEPT = "image/png,image/jpeg,image/webp,image/gif,image/x-icon,.ico";

/** Validate and upload an image file into `widget_media/` via `mediaFrameSave`. */
export async function uploadMediaFile(file: File, badTypeMessage: string, replaceName: string | null): Promise<string> {
  const ext = resolveImageExtension(file);
  if (!ext) throw new Error(badTypeMessage);
  return ipc.mediaFrameSave(new Uint8Array(await file.arrayBuffer()), ext, replaceName);
}

/** Save a user-chosen image as an app's custom icon and persist it in `settings.customAppIcons`. */
export async function saveCustomAppIcon(app: AppIdentity, file: File, badTypeMessage: string): Promise<string> {
  const key = customAppIconKey(app);
  if (!key) throw new Error("missing app key");
  const current = getHub().settings?.customAppIcons ?? {};
  const old = findCustomAppIcon(current, [key, ...appIconCandidates(app)]);
  const sharedElsewhere =
    old !== null &&
    Object.entries(current).some(([k, v]) => k.trim().toLowerCase() !== key && v === old);
  const name = await uploadMediaFile(file, badTypeMessage, sharedElsewhere ? null : old);
  await patchSettings((s) => {
    const next: Record<string, string> = {};
    for (const [k, v] of Object.entries(s.customAppIcons ?? {})) {
      const norm = k.trim().toLowerCase();
      if (norm && v) next[norm] = v;
    }
    next[key] = name;
    return { ...s, customAppIcons: next };
  });
  return name;
}

/** Save a user-chosen image as a dock App Group's custom icon. */
export async function saveGroupIcon(groupId: string, file: File, badTypeMessage: string): Promise<string> {
  const current = (getHub().settings?.appGroups ?? []).find((g) => g.id === groupId);
  const name = await uploadMediaFile(file, badTypeMessage, current?.iconImage ?? null);
  await patchSettings((s) => ({
    ...s,
    appGroups: (s.appGroups ?? []).map((g) => (g.id === groupId ? { ...g, iconImage: name } : g)),
  }));
  return name;
}

/** Reset a dock App Group's custom icon back to its 2x2 miniature grid. */
export async function resetGroupIcon(groupId: string): Promise<void> {
  const current = (getHub().settings?.appGroups ?? []).find((g) => g.id === groupId);
  if (!current?.iconImage) return;
  const old = current.iconImage;
  await patchSettings((s) => ({
    ...s,
    appGroups: (s.appGroups ?? []).map((g) => (g.id === groupId ? { ...g, iconImage: null } : g)),
  }));
  void ipc.mediaFrameDelete(old).catch(() => undefined);
}

/** Save a user-chosen image as a dock website shortcut's custom icon. */
export async function saveWebShortcutIcon(siteId: string, file: File, badTypeMessage: string): Promise<string> {
  const current = (getHub().settings?.webShortcuts ?? []).find((w) => w.id === siteId);
  const name = await uploadMediaFile(file, badTypeMessage, current?.iconImage ?? null);
  await patchSettings((s) => ({
    ...s,
    webShortcuts: (s.webShortcuts ?? []).map((w) => (w.id === siteId ? { ...w, iconImage: name } : w)),
  }));
  return name;
}

/** Reset a dock website shortcut's custom icon back to its site favicon / globe fallback. */
export async function resetWebShortcutIcon(siteId: string): Promise<void> {
  const current = (getHub().settings?.webShortcuts ?? []).find((w) => w.id === siteId);
  if (!current?.iconImage) return;
  const old = current.iconImage;
  await patchSettings((s) => ({
    ...s,
    webShortcuts: (s.webShortcuts ?? []).map((w) => (w.id === siteId ? { ...w, iconImage: null } : w)),
  }));
  void ipc.mediaFrameDelete(old).catch(() => undefined);
}

/** Save a custom display name for `app` (empty resets back to the default system name). */
export async function saveCustomAppName(app: AppIdentity, name: string): Promise<void> {
  const key = customAppIconKey(app);
  if (!key) return;
  const trimmed = name.trim().slice(0, 120);
  const candidates = new Set(appIconCandidates(app));
  await patchSettings((s) => {
    const next: Record<string, string> = {};
    for (const [k, v] of Object.entries(s.customAppNames ?? {})) {
      const norm = k.trim().toLowerCase();
      if (norm && v && !candidates.has(norm)) next[norm] = v;
    }
    if (trimmed) next[key] = trimmed;
    return { ...s, customAppNames: next };
  });
}

/** Remove any custom display name override for `app`. */
export async function resetCustomAppName(app: AppIdentity): Promise<void> {
  return saveCustomAppName(app, "");
}

/** Save a user-chosen image as the 1x1 Search widget's custom icon. */
export async function saveSearchIcon(file: File, badTypeMessage: string): Promise<string> {
  const old = getHub().settings?.searchIconImage ?? null;
  const name = await uploadMediaFile(file, badTypeMessage, old);
  await patchSettings((s) => ({ ...s, searchIconImage: name }));
  return name;
}

/** Set the fit mode ("cover" | "contain") for the 1x1 Search widget custom icon. */
export async function setSearchIconFit(fit: "cover" | "contain"): Promise<void> {
  await patchSettings((s) => ({ ...s, searchIconFit: fit }));
}

/** Remove the 1x1 Search widget custom icon back to the default magnifying glass. */
export async function resetSearchIcon(): Promise<void> {
  const old = getHub().settings?.searchIconImage;
  if (!old) return;
  await patchSettings((s) => ({ ...s, searchIconImage: null }));
  void ipc.mediaFrameDelete(old).catch(() => undefined);
}

/** Persist the custom icon fit mode ("cover" | "contain") for `app`. */
export async function setCustomAppIconFit(app: AppIdentity, fit: "cover" | "contain"): Promise<void> {
  const key = customAppIconKey(app);
  if (!key) return;
  const candidates = new Set(appIconCandidates(app));
  await patchSettings((s) => {
    const next: Record<string, "cover" | "contain"> = {};
    for (const [k, v] of Object.entries(s.customAppIconFits ?? {})) {
      const norm = k.trim().toLowerCase();
      if (norm && !candidates.has(norm) && (v === "cover" || v === "contain")) next[norm] = v;
    }
    next[key] = fit;
    return { ...s, customAppIconFits: next };
  });
}

/** Remove any custom icon override for `app` and delete the stored media file when unreferenced. */
export async function resetCustomAppIcon(app: AppIdentity): Promise<void> {
  const candidates = new Set(appIconCandidates(app));
  if (candidates.size === 0) return;
  const current = getHub().settings?.customAppIcons ?? {};
  const removedNames = new Set<string>();
  const remaining: Record<string, string> = {};
  for (const [k, v] of Object.entries(current)) {
    const norm = k.trim().toLowerCase();
    if (!norm || !v) continue;
    if (candidates.has(norm)) removedNames.add(v);
    else remaining[norm] = v;
  }
  if (removedNames.size === 0) return;
  await patchSettings((s) => {
    const next: Record<string, string> = {};
    for (const [k, v] of Object.entries(s.customAppIcons ?? {})) {
      const norm = k.trim().toLowerCase();
      if (norm && v && !candidates.has(norm)) next[norm] = v;
    }
    const nextFits: Record<string, "cover" | "contain"> = {};
    for (const [k, v] of Object.entries(s.customAppIconFits ?? {})) {
      const norm = k.trim().toLowerCase();
      if (norm && !candidates.has(norm) && (v === "cover" || v === "contain")) nextFits[norm] = v;
    }
    return { ...s, customAppIcons: next, customAppIconFits: nextFits };
  });
  const stillUsed = new Set(Object.values(remaining));
  for (const name of removedNames) {
    if (!stillUsed.has(name)) void ipc.mediaFrameDelete(name).catch(() => undefined);
  }
}

export function useCustomAppIcon(app: AppIdentity): { url: string | null; fit: "cover" | "contain" } {
  const settings = useSettings();
  const candidates = appIconCandidates(app);
  const name = findCustomAppIcon(settings?.customAppIcons, candidates);
  const fit = findCustomAppIconFit(settings?.customAppIconFits, candidates);
  return { url: name ? convertFileSrc(name, "wgmedia") : null, fit };
}

export function useIcon(path: string): string | null {
  const [url, setUrl] = useState<string | null>(() => (isWebUrl(path) ? null : (ICONS.get(path) ?? null)));
  useEffect(() => {
    if (!path || isWebUrl(path)) {
      setUrl(null);
      return;
    }
    if (ICONS.has(path)) {
      setUrl(ICONS.get(path) ?? null);
      return;
    }
    let alive = true;
    void ipc
      .getAppIcon(path)
      .then((u) => {
        if (ICONS.size >= ICON_LIMIT) ICONS.delete(ICONS.keys().next().value as string);
        ICONS.set(path, u);
        if (alive) setUrl(u);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [path]);
  return url;
}

export function WebSiteIcon({
  url,
  iconImage,
  iconFit = "contain",
  size = 24,
  className = "",
}: {
  url: string;
  iconImage?: string | null;
  iconFit?: "cover" | "contain";
  size?: number | string;
  className?: string;
}) {
  const [faviconFailed, setFaviconFailed] = useState(false);
  const customSrc = iconImage ? convertFileSrc(iconImage, "wgmedia") : null;
  const favicon = !customSrc && !faviconFailed ? webFaviconUrl(url) : null;
  useEffect(() => {
    setFaviconFailed(false);
  }, [url, iconImage]);

  if (customSrc) {
    return (
      <img
        src={customSrc}
        alt=""
        draggable={false}
        className={`shrink-0 ${iconFit === "cover" ? "object-cover" : "object-contain"} ${className}`}
        style={{ width: size, height: size, borderRadius: typeof size === "number" ? Math.min(7, Math.round(size * 0.25)) : "var(--lb-app-radius)" }}
      />
    );
  }
  if (favicon) {
    return (
      <img
        src={favicon}
        alt=""
        draggable={false}
        onError={() => setFaviconFailed(true)}
        className={`shrink-0 object-contain ${className}`}
        style={{ width: size, height: size, borderRadius: typeof size === "number" ? Math.min(6, Math.round(size * 0.22)) : "var(--lb-app-radius)" }}
      />
    );
  }
  const px = typeof size === "number" ? Math.round(size * 0.78) : undefined;
  return (
    <Globe
      size={px}
      className={`shrink-0 lb-muted ${className}`}
      style={px ? undefined : { width: size, height: size, padding: "10%" }}
    />
  );
}

export function AppIcon({
  iconKey,
  size = 24,
  overrideKeys,
}: {
  iconKey: string;
  size?: number | string;
  overrideKeys?: readonly (string | null | undefined)[];
}) {
  const settings = useSettings();
  const keys = [iconKey, ...(overrideKeys ?? [])];
  const customName = findCustomAppIcon(settings?.customAppIcons, keys);
  const customFit = findCustomAppIconFit(settings?.customAppIconFits, keys);
  const customUrl = customName ? convertFileSrc(customName, "wgmedia") : null;
  const url = useIcon(iconKey);
  if (!customUrl && isWebUrl(iconKey)) {
    const lower = iconKey.trim().toLowerCase();
    const matchedSite = (settings?.webShortcuts ?? []).find((w) => w.url.trim().toLowerCase() === lower);
    return <WebSiteIcon url={iconKey} iconImage={matchedSite?.iconImage} iconFit={matchedSite?.iconFit} size={size} />;
  }
  const shown = customUrl ?? url;
  if (shown) {
    return (
      <img
        src={shown}
        alt=""
        className={`shrink-0 ${customUrl ? (customFit === "cover" ? "rounded-[5px] object-cover" : "rounded-[5px] object-contain") : "object-contain"}`}
        style={{ width: size, height: size }}
        draggable={false}
      />
    );
  }
  const px = typeof size === "number" ? Math.round(size * 0.82) : undefined;
  return <AppWindow size={px} className="shrink-0 lb-muted" style={px ? undefined : { width: size, height: size }} />;
}

