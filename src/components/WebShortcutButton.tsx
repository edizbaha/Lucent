// Dock Website Shortcut tile: opens an http(s) URL in Windows' default browser, displays a
// custom uploaded image or site favicon (with Globe fallback), and supports inline editing
// and drag reordering alongside apps and App Groups.

import { FolderPlus, Globe, ImagePlus, Pencil, Plus, RotateCcw, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { resetWebShortcutIcon, WebSiteIcon } from "./AppIcon";
import { ContextMenu, type MenuItem } from "./ContextMenu";
import { Popover } from "./ui";
import { getHub } from "../engine/DataHub";
import { useI18n } from "../i18n";
import { addItemToGroup, defaultSiteName, normalizeWebUrl, removeItemFromGroup } from "../lib/dockApps";
import { patchSettings, usePreview } from "../lib/hooks";
import { errorMessage, ipc } from "../lib/ipc";
import type { AppGroup, AppGroupItem, WebShortcut } from "../types/lucent";

export interface DockDragHandlers {
  onPointerDown: (e: ReactPointerEvent<HTMLButtonElement>, id: string) => void;
  onPointerMove: (e: ReactPointerEvent<HTMLButtonElement>) => void;
  onPointerUp: () => void;
  consumeClick: () => boolean;
}

function updateSite(id: string, updater: (w: WebShortcut) => WebShortcut): Promise<unknown> {
  return patchSettings((s) => ({
    ...s,
    webShortcuts: (s.webShortcuts ?? []).map((w) => (w.id === id ? updater(w) : w)),
  }));
}

function deleteSite(site: WebShortcut): Promise<unknown> {
  if (site.iconImage) void ipc.mediaFrameDelete(site.iconImage).catch(() => undefined);
  return patchSettings((s) => ({
    ...s,
    webShortcuts: (s.webShortcuts ?? []).filter((w) => w.id !== site.id),
    appOrder: (s.appOrder ?? []).filter((id) => id !== site.id),
  }));
}

export function WebShortcutButton(props: {
  site: WebShortcut;
  groups: AppGroup[];
  framed: boolean;
  onError: (msg: string) => void;
  onPickIcon: (site: WebShortcut) => void;
  onAddWeb: () => void;
  onCreateGroup: (initialItem?: AppGroupItem) => void;
  drag: DockDragHandlers;
  dragStyle?: React.CSSProperties;
}) {
  const { site, groups, framed, onError, onPickIcon, onAddWeb, onCreateGroup, drag, dragStyle } = props;
  const { t } = useI18n();
  const preview = usePreview();
  const ref = useRef<HTMLButtonElement | null>(null);
  const [editing, setEditing] = useState(false);
  const [draftName, setDraftName] = useState(site.name);
  const [draftUrl, setDraftUrl] = useState(site.url);
  const [editErr, setEditErr] = useState<string | null>(null);
  const [ctx, setCtx] = useState<{ x: number; y: number } | null>(null);

  useEffect(() => {
    setDraftName(site.name);
    setDraftUrl(site.url);
  }, [site.name, site.url]);

  const openUrl = () => {
    void ipc.openTarget(site.url).catch((e) => onError(errorMessage(e)));
  };

  const saveEdit = () => {
    const normalized = normalizeWebUrl(draftUrl);
    if (!normalized) {
      setEditErr(t("apps.webInvalidUrl"));
      return;
    }
    setEditErr(null);
    const nextName = draftName.trim() || defaultSiteName(normalized);
    setEditing(false);
    void updateSite(site.id, (w) => ({ ...w, name: nextName, url: normalized })).catch((e) => onError(errorMessage(e)));
  };

  const fit = site.iconFit === "cover" ? "cover" : "contain";
  const targetUrlLower = site.url.trim().toLowerCase();
  const ctxItems: MenuItem[] = [
    { id: "web-open", label: t("apps.webOpen"), icon: Globe, onSelect: openUrl },
    {
      id: "web-edit",
      label: t("apps.webEdit"),
      icon: Pencil,
      onSelect: () => {
        setDraftName(site.name);
        setDraftUrl(site.url);
        setEditErr(null);
        setEditing(true);
      },
    },
    { id: "web-icon", label: t("apps.changeIcon"), icon: ImagePlus, separatorBefore: true, onSelect: () => onPickIcon(site) },
    ...(site.iconImage
      ? [
          {
            id: "web-cover",
            label: t("frame.cover"),
            checked: fit === "cover",
            onSelect: () => void updateSite(site.id, (w) => ({ ...w, iconFit: "cover" })).catch((e) => onError(errorMessage(e))),
          },
          {
            id: "web-contain",
            label: t("frame.contain"),
            checked: fit === "contain",
            onSelect: () => void updateSite(site.id, (w) => ({ ...w, iconFit: "contain" })).catch((e) => onError(errorMessage(e))),
          },
          {
            id: "web-reset-icon",
            label: t("apps.resetIcon"),
            icon: RotateCcw,
            onSelect: () => void resetWebShortcutIcon(site.id).catch((e) => onError(errorMessage(e))),
          },
        ]
      : []),
    {
      id: "web-add-to-group",
      label: t("apps.addToGroup"),
      icon: FolderPlus,
      separatorBefore: true,
      submenu: [
        ...groups.map((g) => {
          const inGroup = g.apps.some((i) => i.launchPath.trim().toLowerCase() === targetUrlLower);
          return {
            id: `group-${g.id}`,
            label: g.name,
            checked: inGroup,
            onSelect: () =>
              void patchSettings((s) => ({
                ...s,
                appGroups: (s.appGroups ?? []).map((x) => {
                  if (x.id !== g.id) return x;
                  return inGroup
                    ? removeItemFromGroup(x, site.url)
                    : addItemToGroup(x, { name: site.name, launchPath: site.url, iconKey: site.url, exePath: null });
                }),
              })).catch((e) => onError(errorMessage(e))),
          };
        }),
        {
          id: "group-new-from-web",
          label: t("apps.newGroup"),
          icon: Plus,
          separatorBefore: groups.length > 0,
          onSelect: () => onCreateGroup({ name: site.name, launchPath: site.url, iconKey: site.url, exePath: null }),
        },
      ],
    },
    { id: "web-add-another", label: t("apps.addWeb"), icon: Plus, onSelect: onAddWeb },
    {
      id: "web-delete",
      label: t("apps.webDelete"),
      icon: Trash2,
      danger: true,
      separatorBefore: true,
      onSelect: () => void deleteSite(site).catch((e) => onError(errorMessage(e))),
    },
  ];

  return (
    <>
      <button
        ref={ref}
        data-mag=""
        data-mag-label={site.name}
        data-app-id={site.id}
        className={`lb-icon-btn lb-focus relative flex h-full shrink-0 flex-col items-center justify-center rounded-[12px] ${framed ? "lb-app-framed" : ""}`}
        style={{ width: framed ? "calc(var(--lb-icon) + 14px)" : "calc(var(--lb-icon) + 12px)", ...dragStyle }}
        title={`${site.name} (${site.url})`}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          drag.onPointerDown(e, site.id);
        }}
        onPointerMove={drag.onPointerMove}
        onPointerUp={drag.onPointerUp}
        onPointerCancel={drag.onPointerUp}
        onClick={() => {
          if (drag.consumeClick() || preview) return;
          openUrl();
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setCtx({ x: e.clientX, y: e.clientY });
        }}
      >
        <span data-mag-icon="" className="flex items-center justify-center" style={{ width: "var(--lb-icon)", height: "var(--lb-icon)" }}>
          <WebSiteIcon url={site.url} iconImage={site.iconImage} iconFit={site.iconFit} size="var(--lb-icon)" />
        </span>
      </button>

      <Popover
        anchor={ref}
        open={editing && !preview}
        onClose={() => {
          setEditing(false);
          setEditErr(null);
        }}
        width={290}
        testId="web-shortcut-popover"
      >
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            saveEdit();
          }}
        >
          <div className="flex items-center gap-2">
            <WebSiteIcon url={normalizeWebUrl(draftUrl) ?? site.url} iconImage={site.iconImage} iconFit={site.iconFit} size={22} />
            <span className="flex-1 truncate text-[13px] font-semibold">{t("apps.webEdit")}</span>
            <button
              type="button"
              className="lb-card lb-focus flex shrink-0 items-center gap-1 border-none px-2 py-1 text-[11px] font-medium"
              onClick={() => onPickIcon(site)}
              title={t("apps.changeIcon")}
            >
              <ImagePlus size={12} />
            </button>
          </div>
          <input
            autoFocus
            value={draftUrl}
            onChange={(e) => setDraftUrl(e.target.value)}
            placeholder={t("apps.webUrlPlaceholder")}
            className="rounded-lg border-none px-2.5 py-1.5 text-[12px] outline-none"
            style={{ background: "var(--lb-card)", color: "var(--lb-text)" }}
          />
          <input
            value={draftName}
            onChange={(e) => setDraftName(e.target.value)}
            placeholder={t("apps.webNamePlaceholder")}
            className="rounded-lg border-none px-2.5 py-1.5 text-[12px] outline-none"
            style={{ background: "var(--lb-card)", color: "var(--lb-text)" }}
          />
          {editErr && <div className="text-[11px]" style={{ color: "var(--lb-red)" }}>{editErr}</div>}
          <div className="flex justify-end gap-1.5 pt-0.5">
            <button
              type="button"
              className="lb-card lb-focus border-none px-2.5 py-1 text-[11.5px] font-medium"
              onClick={() => {
                setEditing(false);
                setEditErr(null);
              }}
            >
              {t("common.close")}
            </button>
            <button
              type="submit"
              className="lb-focus rounded-full border-none px-3 py-1 text-[11.5px] font-semibold"
              style={{ background: "var(--lb-accent)", color: "#fff" }}
            >
              {t("common.done")}
            </button>
          </div>
        </form>
      </Popover>

      {ctx && <ContextMenu x={ctx.x} y={ctx.y} items={ctxItems} preferUp={getHub().position === "bottom"} onClose={() => setCtx(null)} />}
    </>
  );
}
