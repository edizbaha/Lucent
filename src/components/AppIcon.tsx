// App icons by key (exe / shortcut path, or hwnd:<n>) from the backend's bounded icon LRU,
// with optional per-app user overrides stored in `settings.customAppIcons` (`wgmedia://`).

import { convertFileSrc } from "@tauri-apps/api/core";
import { AppWindow } from "lucide-react";
import { useEffect, useState } from "react";
import { getHub } from "../engine/DataHub";
import { appIconCandidates, customAppIconKey, findCustomAppIcon, resolveImageExtension, type AppIdentity } from "../lib/dockApps";
import { patchSettings, useSettings } from "../lib/hooks";
import { ipc } from "../lib/ipc";

/** Bounded per-window icon cache (the backend LRU holds the PNGs; this only avoids re-asking). */
const ICONS = new Map<string, string | null>();
const ICON_LIMIT = 64;

export const APP_ICON_ACCEPT = "image/png,image/jpeg,image/webp,image/gif,image/x-icon,.ico";

/** Save a user-chosen image as an app's custom icon and persist it in `settings.customAppIcons`. */
export async function saveCustomAppIcon(app: AppIdentity, file: File, badTypeMessage: string): Promise<string> {
  const ext = resolveImageExtension(file);
  if (!ext) throw new Error(badTypeMessage);
  const key = customAppIconKey(app);
  if (!key) throw new Error("missing app key");
  const current = getHub().settings?.customAppIcons ?? {};
  const old = findCustomAppIcon(current, [key, ...appIconCandidates(app)]);
  const sharedElsewhere =
    old !== null &&
    Object.entries(current).some(([k, v]) => k.trim().toLowerCase() !== key && v === old);
  const name = await ipc.mediaFrameSave(new Uint8Array(await file.arrayBuffer()), ext, sharedElsewhere ? null : old);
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
    return { ...s, customAppIcons: next };
  });
  const stillUsed = new Set(Object.values(remaining));
  for (const name of removedNames) {
    if (!stillUsed.has(name)) void ipc.mediaFrameDelete(name).catch(() => undefined);
  }
}

export function useCustomAppIconUrl(app: AppIdentity): string | null {
  const customAppIcons = useSettings()?.customAppIcons;
  const name = findCustomAppIcon(customAppIcons, appIconCandidates(app));
  return name ? convertFileSrc(name, "wgmedia") : null;
}

export function useIcon(path: string): string | null {
  const [url, setUrl] = useState<string | null>(() => ICONS.get(path) ?? null);
  useEffect(() => {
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

export function AppIcon({
  iconKey,
  size = 24,
  overrideKeys,
}: {
  iconKey: string;
  size?: number;
  overrideKeys?: readonly (string | null | undefined)[];
}) {
  const customAppIcons = useSettings()?.customAppIcons;
  const customName = findCustomAppIcon(customAppIcons, [iconKey, ...(overrideKeys ?? [])]);
  const customUrl = customName ? convertFileSrc(customName, "wgmedia") : null;
  const url = useIcon(iconKey);
  const shown = customUrl ?? url;
  return shown ? (
    <img
      src={shown}
      alt=""
      className={`shrink-0 object-contain ${customUrl ? "rounded-[5px]" : ""}`}
      style={{ width: size, height: size }}
      draggable={false}
    />
  ) : (
    <AppWindow size={Math.round(size * 0.82)} className="shrink-0 lb-muted" />
  );
}

