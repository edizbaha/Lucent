// Dock App Group tile: shows a 2x2 miniature preview (or a custom image), opens a 3-column
// folder popover on click to launch any app inside, and lets the user search/add/remove/rename.

import { convertFileSrc } from "@tauri-apps/api/core";
import { Check, Folder, FolderOpen, Globe, ImagePlus, Pencil, Plus, RotateCcw, Search, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { APP_ICON_ACCEPT, AppIcon, resetGroupIcon, saveCustomAppIcon } from "./AppIcon";
import { ContextMenu, type MenuItem } from "./ContextMenu";
import { Popover } from "./ui";
import { getHub } from "../engine/DataHub";
import { useI18n } from "../i18n";
import { addItemToGroup, defaultSiteName, isWebUrl, normalizeWebUrl, removeItemFromGroup } from "../lib/dockApps";
import { patchSettings, usePreview, useSettings } from "../lib/hooks";
import { errorMessage, ipc } from "../lib/ipc";
import type { AppEntry, AppGroup, AppGroupItem, AppHit } from "../types/lucent";

export interface GroupDragHandlers {
  onPointerDown: (e: ReactPointerEvent<HTMLButtonElement>, id: string) => void;
  onPointerMove: (e: ReactPointerEvent<HTMLButtonElement>) => void;
  onPointerUp: () => void;
  consumeClick: () => boolean;
}

function updateGroup(id: string, updater: (g: AppGroup) => AppGroup): Promise<unknown> {
  return patchSettings((s) => ({
    ...s,
    appGroups: (s.appGroups ?? []).map((g) => (g.id === id ? updater(g) : g)),
  }));
}

function deleteGroup(group: AppGroup): Promise<unknown> {
  if (group.iconImage) void ipc.mediaFrameDelete(group.iconImage).catch(() => undefined);
  return patchSettings((s) => ({
    ...s,
    appGroups: (s.appGroups ?? []).filter((g) => g.id !== group.id),
    appOrder: (s.appOrder ?? []).filter((id) => id !== group.id),
  }));
}

function matchRunningApp(item: AppGroupItem, runningApps: AppEntry[]): AppEntry | undefined {
  const lp = item.launchPath.trim().toLowerCase();
  const ep = item.exePath?.trim().toLowerCase();
  return runningApps.find((a) => {
    if (a.windows.length === 0) return false;
    if (a.launchPath && a.launchPath.trim().toLowerCase() === lp) return true;
    if (a.id.trim().toLowerCase() === lp) return true;
    if (ep && a.exePath && a.exePath.trim().toLowerCase() === ep) return true;
    return false;
  });
}

export function AppGroupIcon({ group, size = "var(--lb-icon)" }: { group: AppGroup; size?: number | string }) {
  const radius = typeof size === "number" ? Math.min(8, Math.round(size * 0.27)) : "var(--lb-app-radius)";
  if (group.iconImage) {
    return (
      <img
        src={convertFileSrc(group.iconImage, "wgmedia")}
        alt=""
        draggable={false}
        className={group.iconFit === "cover" ? "object-cover" : "object-contain"}
        style={{ width: size, height: size, borderRadius: radius }}
      />
    );
  }
  const thumbs = group.apps.slice(0, 4);
  const folderPx = typeof size === "number" ? Math.round(size * 0.56) : undefined;
  return (
    <span
      className="flex shrink-0 items-center justify-center overflow-hidden p-[3px]"
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        background: "var(--lb-card)",
        border: "1px solid var(--lb-track)",
        boxShadow: "inset 0 1px 0 rgb(255 255 255 / 0.12)",
      }}
    >
      {thumbs.length === 0 ? (
        <Folder size={folderPx} className="lb-muted" style={folderPx ? undefined : { width: "56%", height: "56%" }} />
      ) : (
        <span className="grid h-full w-full grid-cols-2 grid-rows-2 place-items-center gap-[2px]">
          {thumbs.map((item) => (
            <span key={item.launchPath} className="flex h-full w-full min-h-0 min-w-0 items-center justify-center">
              <AppIcon
                iconKey={item.iconKey}
                overrideKeys={[item.launchPath, item.exePath]}
                size="100%"
              />
            </span>
          ))}
        </span>
      )}
    </span>
  );
}

export function AppGroupButton(props: {
  group: AppGroup;
  runningApps: AppEntry[];
  framed: boolean;
  onError: (msg: string) => void;
  onPickGroupIcon: (group: AppGroup) => void;
  drag: GroupDragHandlers;
  dragStyle?: React.CSSProperties;
  autoOpen?: boolean;
  onAutoOpened?: () => void;
}) {
  const { group, runningApps, framed, onError, onPickGroupIcon, drag, dragStyle, autoOpen, onAutoOpened } = props;
  const { t } = useI18n();
  const preview = usePreview();
  const settings = useSettings();
  const ref = useRef<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [addingWeb, setAddingWeb] = useState(false);
  const [webUrl, setWebUrl] = useState("");
  const [webName, setWebName] = useState("");
  const [webFile, setWebFile] = useState<File | null>(null);
  const [webErr, setWebErr] = useState<string | null>(null);
  const webIconRef = useRef<HTMLInputElement | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [draftName, setDraftName] = useState(group.name);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<AppHit[]>([]);
  const [ctx, setCtx] = useState<{ x: number; y: number } | null>(null);

  useEffect(() => {
    setDraftName(group.name);
  }, [group.name]);

  useEffect(() => {
    if (autoOpen && !preview) {
      setOpen(true);
      setAdding(group.apps.length === 0);
      onAutoOpened?.();
    }
  }, [autoOpen, preview, group.apps.length, onAutoOpened]);

  useEffect(() => {
    if (!open || !adding) return;
    const q = query.trim();
    if (!q) {
      setHits([]);
      return;
    }
    let alive = true;
    const timer = window.setTimeout(() => {
      void ipc
        .searchInstalledApps(q)
        .then((res) => alive && setHits(res.slice(0, 18)))
        .catch(() => undefined);
    }, 150);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [open, adding, query]);

  const anyRunning = group.apps.some((item) => matchRunningApp(item, runningApps) !== undefined);
  const anyActive = group.apps.some((item) => matchRunningApp(item, runningApps)?.isActive);

  const commitRename = () => {
    setRenaming(false);
    const next = draftName.trim();
    if (!next || next === group.name) {
      setDraftName(group.name);
      return;
    }
    void updateGroup(group.id, (g) => ({ ...g, name: next })).catch((e) => onError(errorMessage(e)));
  };

  const launchItem = (item: AppGroupItem) => {
    setOpen(false);
    if (isWebUrl(item.launchPath)) {
      void ipc.openTarget(item.launchPath).catch((e) => onError(errorMessage(e)));
      return;
    }
    const live = matchRunningApp(item, runningApps);
    if (live && live.windows.length === 1) {
      void ipc.activateWindow(live.windows[0].hwnd).catch((e) => onError(errorMessage(e)));
      return;
    }
    void ipc.launchApp(item.launchPath).catch((e) => onError(errorMessage(e)));
  };

  const addWebToGroup = async () => {
    const normalized = normalizeWebUrl(webUrl);
    if (!normalized) {
      setWebErr(t("apps.webInvalidUrl"));
      return;
    }
    setWebErr(null);
    const label = webName.trim() || defaultSiteName(normalized);
    try {
      if (webFile) {
        await saveCustomAppIcon({ id: normalized, launchPath: normalized, iconKey: normalized }, webFile, t("apps.iconBadType"));
      }
      await updateGroup(group.id, (g) => addItemToGroup(g, { name: label, launchPath: normalized, iconKey: normalized, exePath: null }));
      setWebUrl("");
      setWebName("");
      setWebFile(null);
      setAddingWeb(false);
    } catch (e) {
      setWebErr(errorMessage(e));
    }
  };

  const addItem = (item: AppGroupItem) => {
    void updateGroup(group.id, (g) => addItemToGroup(g, item)).catch((e) => onError(errorMessage(e)));
  };

  const removeItem = (launchPath: string) => {
    void updateGroup(group.id, (g) => removeItemFromGroup(g, launchPath)).catch((e) => onError(errorMessage(e)));
  };

  const pickFromDisk = () => {
    void ipc
      .pickProgram()
      .then((path) => {
        if (!path) return;
        const base = path.split(/[\\/]/).pop()?.replace(/\.(exe|lnk)$/i, "") || "App";
        addItem({ name: base, launchPath: path, iconKey: path, exePath: path.toLowerCase().endsWith(".exe") ? path : null });
      })
      .catch((e) => onError(errorMessage(e)));
  };

  const inGroupSet = new Set(group.apps.map((a) => a.launchPath.trim().toLowerCase()));
  const siteSuggestions: AppGroupItem[] = (settings?.webShortcuts ?? []).map((w) => ({
    name: w.name,
    launchPath: w.url,
    iconKey: w.url,
    exePath: null,
  }));
  const qLower = query.trim().toLowerCase();
  const suggestions: AppGroupItem[] = qLower
    ? [
        ...siteSuggestions.filter((w) => w.name.toLowerCase().includes(qLower) || w.launchPath.toLowerCase().includes(qLower)),
        ...hits.map((h) => ({ name: h.name, launchPath: h.path, iconKey: h.path, exePath: null })),
      ]
    : [
        ...runningApps.flatMap((a) =>
          a.launchPath ? [{ name: a.name, launchPath: a.launchPath, iconKey: a.iconKey, exePath: a.exePath }] : [],
        ),
        ...siteSuggestions,
      ];

  const fit = group.iconFit === "cover" ? "cover" : "contain";
  const ctxItems: MenuItem[] = [
    {
      id: "group-open",
      label: t("apps.groupOpen"),
      icon: FolderOpen,
      onSelect: () => {
        setAdding(false);
        setOpen(true);
      },
    },
    {
      id: "group-add",
      label: t("apps.groupAddApp"),
      icon: Plus,
      onSelect: () => {
        setOpen(true);
        setAdding(true);
      },
    },
    {
      id: "group-rename",
      label: t("apps.groupRename"),
      icon: Pencil,
      onSelect: () => {
        setOpen(true);
        setAdding(false);
        setRenaming(true);
      },
    },
    { id: "group-icon", label: t("apps.changeIcon"), icon: ImagePlus, separatorBefore: true, onSelect: () => onPickGroupIcon(group) },
    ...(group.iconImage
      ? [
          {
            id: "group-cover",
            label: t("frame.cover"),
            checked: fit === "cover",
            onSelect: () => void updateGroup(group.id, (g) => ({ ...g, iconFit: "cover" })).catch((e) => onError(errorMessage(e))),
          },
          {
            id: "group-contain",
            label: t("frame.contain"),
            checked: fit === "contain",
            onSelect: () => void updateGroup(group.id, (g) => ({ ...g, iconFit: "contain" })).catch((e) => onError(errorMessage(e))),
          },
          {
            id: "group-reset-icon",
            label: t("apps.resetIcon"),
            icon: RotateCcw,
            onSelect: () => void resetGroupIcon(group.id).catch((e) => onError(errorMessage(e))),
          },
        ]
      : []),
    {
      id: "group-delete",
      label: t("apps.groupDelete"),
      icon: Trash2,
      danger: true,
      separatorBefore: true,
      onSelect: () => void deleteGroup(group).catch((e) => onError(errorMessage(e))),
    },
  ];

  return (
    <>
      <button
        ref={ref}
        data-mag=""
        data-mag-label={group.name}
        data-app-id={group.id}
        className={`lb-icon-btn lb-focus relative flex h-full shrink-0 flex-col items-center justify-center rounded-[12px] ${framed ? "lb-app-framed" : ""}`}
        style={{ width: framed ? "calc(var(--lb-icon) + 14px)" : "calc(var(--lb-icon) + 12px)", ...dragStyle }}
        title={`${group.name} (${group.apps.length})`}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          drag.onPointerDown(e, group.id);
        }}
        onPointerMove={drag.onPointerMove}
        onPointerUp={drag.onPointerUp}
        onPointerCancel={drag.onPointerUp}
        onClick={() => {
          if (drag.consumeClick() || preview) return;
          setOpen((o) => !o);
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setCtx({ x: e.clientX, y: e.clientY });
        }}
      >
        <span data-mag-icon="" className="flex items-center justify-center" style={{ width: "var(--lb-icon)", height: "var(--lb-icon)" }}>
          <AppGroupIcon group={group} />
        </span>
        <span
          className="absolute bottom-[2px] left-1/2 h-[3px] -translate-x-1/2 rounded-full"
          style={{
            width: anyActive ? 14 : anyRunning ? 4 : 0,
            background: anyActive ? "var(--lb-accent)" : "var(--lb-muted)",
            opacity: anyRunning ? 1 : 0,
            transition: "width 220ms cubic-bezier(0.2, 0.9, 0.3, 1.2), opacity 160ms ease",
          }}
        />
      </button>

      <Popover
        anchor={ref}
        open={open && !preview}
        onClose={() => {
          setOpen(false);
          setAdding(false);
          setAddingWeb(false);
          setWebErr(null);
          setRenaming(false);
          setQuery("");
        }}
        width={330}
        testId="app-group-popover"
      >
        <div className="flex flex-col gap-2.5">
          <div className="flex items-center gap-1.5">
            {renaming ? (
              <input
                autoFocus
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                onBlur={commitRename}
                onKeyDown={(e) => {
                  if (e.key === "Enter") commitRename();
                  if (e.key === "Escape") {
                    e.stopPropagation();
                    setDraftName(group.name);
                    setRenaming(false);
                  }
                }}
                className="min-w-0 flex-1 rounded-lg border-none px-2 py-1 text-[13px] font-semibold outline-none"
                style={{ background: "var(--lb-card)", color: "var(--lb-text)" }}
              />
            ) : (
              <button
                className="lb-focus flex min-w-0 flex-1 items-center gap-1.5 rounded-lg border-none bg-transparent px-1 py-0.5 text-start font-semibold"
                title={t("apps.groupRename")}
                onClick={() => setRenaming(true)}
              >
                <span className="truncate text-[13.5px]">{group.name}</span>
                <Pencil size={11} className="shrink-0 opacity-55" />
              </button>
            )}
            <button
              className="lb-focus flex shrink-0 items-center gap-1 rounded-full border-none px-2.5 py-1 text-[11.5px] font-semibold"
              style={{
                background: adding ? "var(--lb-accent)" : "var(--lb-card)",
                color: adding ? "#fff" : "var(--lb-text)",
              }}
              onClick={() => {
                setAdding((a) => !a);
                setAddingWeb(false);
                setWebErr(null);
              }}
            >
              <Plus size={12} strokeWidth={2.4} />
              <span>{adding ? t("common.done") : t("apps.groupAddApp")}</span>
            </button>
          </div>

          {adding ? (
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-1.5">
                <label className="flex min-w-0 flex-1 items-center gap-1.5 rounded-full px-2.5 py-1.5" style={{ background: "var(--lb-card)" }}>
                  <Search size={13} className="shrink-0 lb-muted" />
                  <input
                    autoFocus
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={t("apps.groupSearch")}
                    className="min-w-0 flex-1 border-none bg-transparent text-[12px] outline-none"
                  />
                </label>
                <button
                  className="lb-card lb-focus shrink-0 border-none px-2.5 py-1.5 text-[11.5px] font-medium"
                  onClick={pickFromDisk}
                  title={t("apps.addApp")}
                >
                  .exe
                </button>
                <button
                  className="lb-focus flex shrink-0 items-center gap-1 rounded-full border-none px-2.5 py-1.5 text-[11.5px] font-medium"
                  style={{
                    background: addingWeb ? "var(--lb-accent)" : "var(--lb-card)",
                    color: addingWeb ? "#fff" : "var(--lb-text)",
                  }}
                  onClick={() => {
                    setAddingWeb((v) => !v);
                    setWebErr(null);
                  }}
                  title={t("apps.addWeb")}
                >
                  <Globe size={12} />
                </button>
              </div>
              {addingWeb ? (
                <form
                  className="flex flex-col gap-1.5 rounded-xl p-2"
                  style={{ background: "var(--lb-card)" }}
                  onSubmit={(e) => {
                    e.preventDefault();
                    void addWebToGroup();
                  }}
                >
                  <input
                    autoFocus
                    value={webUrl}
                    onChange={(e) => setWebUrl(e.target.value)}
                    placeholder={t("apps.webUrlPlaceholder")}
                    className="rounded-lg border-none px-2.5 py-1.5 text-[12px] outline-none"
                    style={{ background: "var(--lb-card-hover)", color: "var(--lb-text)" }}
                  />
                  <div className="flex items-center gap-1.5">
                    <input
                      value={webName}
                      onChange={(e) => setWebName(e.target.value)}
                      placeholder={t("apps.webNamePlaceholder")}
                      className="min-w-0 flex-1 rounded-lg border-none px-2.5 py-1.5 text-[12px] outline-none"
                      style={{ background: "var(--lb-card-hover)", color: "var(--lb-text)" }}
                    />
                    <button
                      type="button"
                      className="lb-card lb-focus flex shrink-0 items-center gap-1 border-none px-2 py-1.5 text-[11px] font-medium"
                      onClick={() => webIconRef.current?.click()}
                      title={t("apps.changeIcon")}
                    >
                      <ImagePlus size={12} />
                      {webFile ? "✓" : null}
                    </button>
                    <button
                      type="submit"
                      className="lb-focus shrink-0 rounded-full border-none px-2.5 py-1.5 text-[11.5px] font-semibold"
                      style={{ background: "var(--lb-accent)", color: "#fff" }}
                    >
                      {t("common.add")}
                    </button>
                  </div>
                  {webErr && <div className="text-[11px]" style={{ color: "var(--lb-red)" }}>{webErr}</div>}
                  <input
                    ref={webIconRef}
                    type="file"
                    accept={APP_ICON_ACCEPT}
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0] ?? null;
                      e.target.value = "";
                      setWebFile(file);
                    }}
                  />
                </form>
              ) : (
                <div className="lb-thin-scroll flex max-h-[220px] flex-col gap-0.5 overflow-y-auto pe-0.5">
                  {suggestions.length === 0 ? (
                    <div className="px-2 py-3 text-center text-[11.5px] lb-muted">{t("search.noResults")}</div>
                  ) : (
                    suggestions.map((item) => {
                      const added = inGroupSet.has(item.launchPath.trim().toLowerCase());
                      return (
                        <button
                          key={item.launchPath}
                          className="lb-row lb-focus flex w-full items-center gap-2 rounded-lg border-none bg-transparent px-2 py-1.5 text-start"
                          onClick={() => (added ? removeItem(item.launchPath) : addItem(item))}
                        >
                          <AppIcon iconKey={item.iconKey} overrideKeys={[item.launchPath, item.exePath]} size={20} />
                          <span className="min-w-0 flex-1 truncate text-[12px] font-medium">{item.name}</span>
                          {added ? (
                            <Check size={14} className="shrink-0" style={{ color: "var(--lb-accent)" }} />
                          ) : (
                            <Plus size={14} className="shrink-0 lb-muted" />
                          )}
                        </button>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          ) : group.apps.length === 0 ? (
            <div className="flex flex-col items-center gap-2 rounded-xl py-5 text-center" style={{ background: "var(--lb-card)" }}>
              <Folder size={24} className="lb-muted" />
              <div className="px-3 text-[12px] lb-muted">{t("apps.groupEmpty")}</div>
              <button
                className="lb-focus rounded-full border-none px-3 py-1 text-[11.5px] font-semibold"
                style={{ background: "var(--lb-accent)", color: "#fff" }}
                onClick={() => setAdding(true)}
              >
                {t("apps.groupAddApp")}
              </button>
            </div>
          ) : (
            <div className="lb-thin-scroll grid max-h-[260px] grid-cols-3 gap-1.5 overflow-y-auto pe-0.5">
              {group.apps.map((item) => {
                const live = matchRunningApp(item, runningApps);
                return (
                  <div key={item.launchPath} className="group relative">
                    <button
                      className="lb-row lb-focus flex w-full flex-col items-center gap-1.5 rounded-xl border-none bg-transparent px-1.5 pb-2 pt-2.5"
                      title={item.name}
                      onClick={() => launchItem(item)}
                    >
                      <AppIcon iconKey={item.iconKey} overrideKeys={[item.launchPath, item.exePath]} size={32} />
                      <span className="line-clamp-2 w-full text-center text-[11px] leading-tight">{item.name}</span>
                      <span
                        className="h-[3px] rounded-full"
                        style={{
                          width: live?.isActive ? 12 : live ? 4 : 0,
                          background: live?.isActive ? "var(--lb-accent)" : "var(--lb-muted)",
                          opacity: live ? 1 : 0,
                        }}
                      />
                    </button>
                    <button
                      className="lb-focus absolute end-1 top-1 flex h-4 w-4 items-center justify-center rounded-full border-none opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
                      style={{ background: "var(--lb-card-hover)", color: "var(--lb-muted)" }}
                      title={t("common.remove")}
                      aria-label={t("common.remove")}
                      onClick={(e) => {
                        e.stopPropagation();
                        removeItem(item.launchPath);
                      }}
                    >
                      <X size={10} strokeWidth={2.5} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </Popover>

      {ctx && <ContextMenu x={ctx.x} y={ctx.y} items={ctxItems} preferUp={getHub().position === "bottom"} onClose={() => setCtx(null)} />}
    </>
  );
}
