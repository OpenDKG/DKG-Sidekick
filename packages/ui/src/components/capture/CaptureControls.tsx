// SPDX-License-Identifier: GPL-3.0-or-later
import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  Calculator,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Crop,
  ExternalLink,
  FolderOpen,
  Monitor,
  PictureInPicture2,
  Send,
  Square,
  Video,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  OPENDKG_LINKS,
  type DkgWikiStatus,
  type GuardMode,
  type ServiceHealthState,
  type UiCustomization,
  type WorkspaceMode,
} from '@dkg-mini/shared';
import type { WikiPromoteResponse } from '../../lib/api';
import { isTauriRuntime, openExternalUrl, pickTauriFolder } from '../../lib/tauri';
import { daemonApi } from '../../lib/api';
import { isLightSurfaceTheme, SPRING_COZY } from '../../lib/theme';
import { UiThemeContext, useResolvedModeTheme } from '../../lib/customizationContext';
import { playClickTick, playSuccessChime } from '../../lib/sound';
import { cn } from '../../lib/cn';
import {
  SidekickAudioIcon,
  SidekickCalcIcon,
  SidekickCommandIcon,
  SidekickCropIcon,
  SidekickDonateIcon,
  SidekickFolderIcon,
  SidekickGitHubIcon,
  SidekickPipIcon,
  SidekickQuickKeyIcon,
  SidekickScreenIcon,
  SidekickTimerIcon,
  SidekickVideoIcon,
  SidekickWebsiteIcon,
  SidekickWikiIcon,
  SidekickWorldClockIcon,
} from '../animated-icons/SidekickToolIcons';
import { FocusTimerPopover } from '../workspace/FocusTimerPopover';
import { WorldClockPopover } from '../workspace/WorldClockPopover';
import { QuickUtilsPopover } from '../workspace/QuickUtilsPopover';
import { normalizeSelection, type CssRect, type NormalizedRegion } from '../../lib/capture';
import { MiniCalculator } from '../workspace/MiniCalculator';

export type CapturePillMode = 'idle' | 'screenshot' | 'recording';

interface CaptureMenuPopoverProps {
  open: boolean;
  anchorEl: HTMLButtonElement | null;
  activeMode: WorkspaceMode;
  customization?: UiCustomization;
  capturePillMode: CapturePillMode;
  includeAudio: boolean;
  onToggleIncludeAudio: () => void;
  onClose: () => void;
  onCaptureFullScreen: () => void;
  onStartAreaSelection: () => void;
  onStartScreenRecording: () => void;
  onStopScreenRecording?: () => void;
  onToggleScreenshotPill: () => void;
  onOpenCapturesFolder: () => void;
}

export function CaptureMenuPopover({
  open,
  anchorEl,
  activeMode,
  customization,
  capturePillMode,
  includeAudio,
  onToggleIncludeAudio,
  onClose,
  onCaptureFullScreen,
  onStartAreaSelection,
  onStartScreenRecording,
  onStopScreenRecording,
  onToggleScreenshotPill,
  onOpenCapturesFolder,
}: CaptureMenuPopoverProps) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [coords, setCoords] = useState<{ top: number; right: number }>({ top: 56, right: 16 });
  const theme = useResolvedModeTheme(activeMode, customization);
  const surfaceTheme = useContext(UiThemeContext);
  const isLight = isLightSurfaceTheme(surfaceTheme);
  // Distinct, tasteful jewel-whisper palette per tool category so every tool has soul & instant recognition
  const toolTone = {
    cmd: isLight ? '#334155' : '#e2e8f0',
    capture: isLight ? '#0284c7' : '#7dd3fc',
    record: '#fb7185',
    audio: isLight ? '#0d9488' : '#5eead4',
    pip: isLight ? '#d97706' : '#fcd34d',
    folder: isLight ? '#b45309' : '#fbbf24',
    timer: isLight ? '#ea580c' : '#fdba74',
    calc: isLight ? '#4f46e5' : '#a5b4fc',
    clock: isLight ? '#2563eb' : '#93c5fd',
    key: isLight ? '#059669' : '#6ee7b7',
    wiki: isLight ? '#7c3aed' : '#c4b5fd',
  };
  const isRecording = capturePillMode === 'recording';

  useLayoutEffect(() => {
    if (!open || !anchorEl || typeof window === 'undefined') return;
    const rect = anchorEl.getBoundingClientRect();
    setCoords({
      top: Math.max(8, Math.min(rect.bottom + 8, window.innerHeight - 280)),
      right: Math.max(8, Math.min(window.innerWidth - rect.right, Math.max(8, window.innerWidth - 246))),
    });
  }, [open, anchorEl]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: globalThis.PointerEvent) => {
      const target = e.target as Node;
      if (menuRef.current?.contains(target) || anchorEl?.contains(target)) return;
      onClose();
    };
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, anchorEl, onClose]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          ref={menuRef}
          initial={{ opacity: 0, y: -4, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -4, scale: 0.96 }}
          transition={SPRING_COZY}
          onClick={(e) => e.stopPropagation()}
          className="fixed z-[9999] w-[238px] rounded-2xl p-2 shadow-2xl backdrop-blur-2xl"
          style={{
            top: coords.top,
            right: coords.right,
            background: 'var(--surface-popover)',
            border: `1px solid ${theme.accentHex}55`,
            boxShadow: `0 20px 48px -10px rgba(0,0,0,0.9), 0 0 24px -6px ${theme.glowRgba}`,
          }}
        >
          <div className="flex items-center justify-between px-2 py-1">
            <span className="font-mono-axiom text-[9px] font-bold uppercase tracking-[0.16em] text-slate-400">
              Screen Capture
            </span>
            <Camera size={11} style={{ color: theme.accentHex }} />
          </div>

          <button
            type="button"
            onClick={() => {
              onClose();
              onCaptureFullScreen();
            }}
            className="mt-0.5 flex w-full cursor-pointer items-center justify-between rounded-xl px-2.5 py-2 text-left text-xs font-semibold text-slate-200 transition hover:bg-white/[0.08] hover:text-white"
          >
            <span className="flex items-center gap-2">
              <Monitor size={13} style={{ color: theme.accentHex }} />
              <span>Capture Full Screen</span>
            </span>
            <span className="font-mono-axiom text-[9px] text-slate-400">PNG</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              onStartAreaSelection();
            }}
            className="flex w-full cursor-pointer items-center justify-between rounded-xl px-2.5 py-2 text-left text-xs font-semibold text-slate-200 transition hover:bg-white/[0.08] hover:text-white"
          >
            <span className="flex items-center gap-2">
              <Crop size={13} style={{ color: theme.accentHex }} />
              <span>Select Area (Mouse)</span>
            </span>
            <span className="font-mono-axiom text-[9px] text-slate-400">Drag</span>
          </button>

          <div className="my-1.5 border-t border-white/[0.08]" />

          <button
            type="button"
            disabled={isRecording && !onStopScreenRecording}
            onClick={() => {
              onClose();
              if (isRecording) {
                onStopScreenRecording?.();
                return;
              }
              onStartScreenRecording();
            }}
            className="flex w-full cursor-pointer items-center justify-between rounded-xl px-2.5 py-2 text-left text-xs font-semibold text-rose-200 transition hover:bg-rose-500/15 hover:text-white disabled:cursor-not-allowed disabled:opacity-45"
          >
            <span className="flex items-center gap-2">
              {isRecording ? (
                <Square size={12} className="fill-current text-rose-400" />
              ) : (
                <Video size={13} className="text-rose-400" />
              )}
              <span>{isRecording ? 'Stop Recording' : 'Record Screen Video'}</span>
            </span>
            <span className="font-mono-axiom text-[9px] text-rose-300">
              {isRecording ? 'STOP' : 'WebM'}
            </span>
          </button>

          <button
            type="button"
            disabled={isRecording}
            onClick={onToggleIncludeAudio}
            title={
              isRecording
                ? 'Audio setting applies to next recording'
                : `Include Audio in Video: ${includeAudio ? 'ON' : 'OFF'}`
            }
            className="flex w-full cursor-pointer items-center justify-between rounded-xl px-2.5 py-1.5 text-left text-[11px] font-medium text-slate-300 transition hover:bg-white/[0.06] hover:text-white disabled:cursor-not-allowed disabled:opacity-45"
          >
            <span className="flex items-center gap-2">
              {includeAudio ? (
                <Volume2 size={12} style={{ color: theme.accentHex }} />
              ) : (
                <VolumeX size={12} className="text-slate-500" />
              )}
              <span>Include Audio in Video</span>
            </span>
            <span
              className="font-mono-axiom rounded px-1.5 py-0.5 text-[9px] font-bold"
              style={{
                background: includeAudio ? theme.softTintRgba : 'rgba(255,255,255,0.06)',
                color: includeAudio ? theme.accentHex : '#94a3b8',
              }}
            >
              {includeAudio ? 'ON' : 'OFF'}
            </span>
          </button>

          <div className="my-1.5 border-t border-white/[0.08]" />

          <button
            type="button"
            onClick={() => {
              onClose();
              onToggleScreenshotPill();
            }}
            className={cn(
              'flex w-full cursor-pointer items-center justify-between rounded-xl px-2.5 py-1.5 text-left text-[11px] font-medium transition hover:bg-white/[0.07]',
              capturePillMode === 'screenshot' ? 'text-white' : 'text-slate-300',
            )}
          >
            <span className="flex items-center gap-2">
              <PictureInPicture2 size={12} style={{ color: theme.accentHex }} />
              <span>Screenshot Pill Mode</span>
            </span>
            {capturePillMode === 'screenshot' && (
              <Check size={12} style={{ color: theme.accentHex }} />
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenCapturesFolder();
            }}
            className="flex w-full cursor-pointer items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-[11px] font-medium text-slate-300 transition hover:bg-white/[0.07] hover:text-white"
          >
            <FolderOpen size={12} style={{ color: theme.accentHex }} />
            <span>Open Captures Folder</span>
          </button>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

interface AreaSelectionOverlayProps {
  open: boolean;
  accentHex: string;
  onCancel: () => void;
  /** Selection in monitor fractions, measured on this overlay before the window changes size (#61). */
  onCaptureRegion: (region: NormalizedRegion) => void;
  onCaptureFullScreen: () => void;
}

function selectionToRegion(rect: CssRect): NormalizedRegion {
  return normalizeSelection(rect, { width: window.innerWidth, height: window.innerHeight });
}

export function AreaSelectionOverlay({
  open,
  accentHex,
  onCancel,
  onCaptureRegion,
  onCaptureFullScreen,
}: AreaSelectionOverlayProps) {
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null);
  const [rect, setRect] = useState<{ x: number; y: number; width: number; height: number } | null>(
    null,
  );

  useEffect(() => {
    if (!open) {
      setDragStart(null);
      setRect(null);
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
      } else if (e.key === 'Enter' && rect && rect.width >= 12 && rect.height >= 12) {
        e.preventDefault();
        onCaptureRegion(selectionToRegion(rect));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, rect, onCancel, onCaptureRegion]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[9998] cursor-crosshair select-none overflow-hidden bg-slate-950/35"
      onPointerDown={(e) => {
        if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return;
        const start = { x: e.clientX, y: e.clientY };
        setDragStart(start);
        setRect({ x: start.x, y: start.y, width: 0, height: 0 });
      }}
      onPointerMove={(e) => {
        if (!dragStart) return;
        const x = Math.min(dragStart.x, e.clientX);
        const y = Math.min(dragStart.y, e.clientY);
        const width = Math.abs(e.clientX - dragStart.x);
        const height = Math.abs(e.clientY - dragStart.y);
        setRect({ x, y, width, height });
      }}
      onPointerUp={() => {
        setDragStart(null);
      }}
    >
      {/* Hint Bar at Top */}
      <div className="pointer-events-none fixed top-4 left-1/2 z-20 -translate-x-1/2 rounded-full border border-white/15 bg-[var(--surface-card)]/90 px-4 py-1.5 text-xs font-semibold text-white shadow-xl backdrop-blur-xl">
        Drag across any area to capture · Press <span className="font-mono-axiom text-slate-300">Esc</span> to cancel
      </div>

      {/* Selected Crop Box */}
      {rect && rect.width > 4 && rect.height > 4 && (
        <div
          className="pointer-events-none fixed z-10 rounded-lg"
          style={{
            left: rect.x,
            top: rect.y,
            width: rect.width,
            height: rect.height,
            border: `2px solid ${accentHex}`,
            boxShadow: '0 0 0 9999px rgba(4, 6, 12, 0.52)',
          }}
        >
          <span
            className="font-mono-axiom absolute -top-6 left-0 rounded-md px-1.5 py-0.5 text-[10px] font-bold text-slate-950 shadow"
            style={{ backgroundColor: accentHex }}
          >
            {Math.round(rect.width)} × {Math.round(rect.height)} px
          </span>
        </div>
      )}

      {/* Floating Capture Action Bar */}
      <div
        className="fixed bottom-6 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 rounded-2xl border border-white/15 bg-[var(--surface-card)]/95 p-2 shadow-2xl backdrop-blur-2xl"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          disabled={!rect || rect.width < 12 || rect.height < 12}
          onClick={() => rect && onCaptureRegion(selectionToRegion(rect))}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold text-slate-950 transition disabled:cursor-not-allowed disabled:opacity-40"
          style={{ backgroundColor: accentHex }}
        >
          <Camera size={13} />
          <span>Capture Area</span>
        </button>

        <button
          type="button"
          onClick={onCaptureFullScreen}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-white/[0.1] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-white/[0.18]"
        >
          <Monitor size={13} />
          <span>Full Screen</span>
        </button>

        <button
          type="button"
          onClick={onCancel}
          className="inline-flex cursor-pointer items-center gap-1 rounded-xl bg-rose-500/20 px-3 py-1.5 text-xs font-semibold text-rose-200 transition hover:bg-rose-500/30"
        >
          <X size={13} />
          <span>Cancel</span>
        </button>
      </div>
    </div>,
    document.body,
  );
}

export function formatRecTime(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

const SERVICE_HEALTH_LABEL: Record<ServiceHealthState, string> = {
  running: 'Running',
  degraded: 'Degraded',
  offline: 'Offline',
};

const SERVICE_HEALTH_DOT: Record<ServiceHealthState, string> = {
  running: 'bg-emerald-400',
  degraded: 'bg-amber-400',
  offline: 'bg-rose-400',
};

export const RecordingStopIcon = Square;

function formatShortVersion(rawVersion: string): string {
  const clean = rawVersion.trim().replace(/^v/i, '');
  const parts = clean.split('.');
  if (parts.length >= 2) {
    return `v${parts[0]}.${parts[1]}`;
  }
  return clean ? `v${clean}` : 'v1.0';
}

function formatWikiHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url.replace(/^https?:\/\//i, '');
  }
}

interface WikiPopoverProps {
  open: boolean;
  anchorEl: HTMLButtonElement | null;
  accentHex: string;
  softTintRgba: string;
  glowRgba: string;
  wikiStatus: DkgWikiStatus | null;
  daemonOnline: boolean;
  onClose: () => void;
  onPromoteToWiki?: () => Promise<WikiPromoteResponse | null>;
  onUpdateWikiSettings?: (payload: {
    url?: string;
    token?: string;
    clearToken?: boolean;
  }) => Promise<DkgWikiStatus | null>;
}

function DkgWikiPopover({
  open,
  anchorEl,
  accentHex,
  softTintRgba,
  glowRgba,
  wikiStatus,
  daemonOnline,
  onClose,
  onPromoteToWiki,
  onUpdateWikiSettings,
}: WikiPopoverProps) {
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 140, left: 48 });
  const [promoting, setPromoting] = useState(false);
  const [wikiActionBusy, setWikiActionBusy] = useState<'launch' | 'install' | null>(null);
  const [promoteFeedback, setPromoteFeedback] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const [configOpen, setConfigOpen] = useState(false);
  const [wikiUrlInput, setWikiUrlInput] = useState(wikiStatus?.url ?? 'http://127.0.0.1:3929');
  const [wikiTokenInput, setWikiTokenInput] = useState('');
  const [savingConfig, setSavingConfig] = useState(false);
  const [copiedToken, setCopiedToken] = useState(false);
  const [syncCategories, setSyncCategories] = useState<Record<string, boolean>>({
    notes: true,
    plans: true,
    handoffs: true,
    reminders: true,
    messages: true,
  });
  const [liveStatus, setLiveStatus] = useState<DkgWikiStatus | null>(wikiStatus ?? null);

  useEffect(() => {
    if (wikiStatus) {
      setLiveStatus((prev) => ({
        ...wikiStatus,
        installProgress: wikiStatus.installProgress ?? prev?.installProgress,
        installDir: wikiStatus.installDir ?? prev?.installDir,
      }));
    }
  }, [wikiStatus]);

  useEffect(() => {
    if (!open || !daemonOnline) return;
    let cancelled = false;
    const poll = async () => {
      try {
        const fresh = await daemonApi.getWikiStatus();
        if (!cancelled) setLiveStatus(fresh);
      } catch {
        // ignore transient poll errors
      }
    };
    void poll();
    const id = window.setInterval(() => {
      void poll();
    }, 750);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [open, daemonOnline]);

  useEffect(() => {
    if (liveStatus?.url) {
      setWikiUrlInput(liveStatus.url);
    }
  }, [liveStatus?.url]);

  useLayoutEffect(() => {
    if (!open || !anchorEl || typeof window === 'undefined') return;
    const rect = anchorEl.getBoundingClientRect();
    const width = 264;
    const height = configOpen ? 330 : 230;
    const left = Math.max(8, Math.min(rect.right + 8, window.innerWidth - width - 8));
    const top = Math.max(8, Math.min(rect.top - 72, window.innerHeight - height - 8));
    setCoords({ top, left });
  }, [open, anchorEl, configOpen]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: globalThis.PointerEvent) => {
      const target = e.target as Node;
      if (popoverRef.current?.contains(target) || anchorEl?.contains(target)) return;
      onClose();
    };
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, anchorEl, onClose]);

  if (typeof document === 'undefined') return null;

  const effectiveStatus = liveStatus ?? wikiStatus;
  const wikiUrl = effectiveStatus?.url ?? 'http://127.0.0.1:3929';
  const reachable = Boolean(effectiveStatus?.reachable);
  const installed = Boolean(effectiveStatus?.installed) || reachable;
  const installProgress = effectiveStatus?.installProgress;
  const isInstalling = Boolean(installProgress?.active) || wikiActionBusy === 'install';

  const handleCopyWorkspaceToken = async () => {
    try {
      const { token } = await daemonApi.getWikiToken();
      if (!token) {
        setPromoteFeedback({ ok: false, text: 'No saved Workspace token yet.' });
        return;
      }
      await navigator.clipboard.writeText(token);
      setCopiedToken(true);
      setPromoteFeedback({ ok: true, text: 'Workspace access token copied — paste it into DKG-Workspace.' });
      window.setTimeout(() => setCopiedToken(false), 2000);
    } catch {
      setPromoteFeedback({ ok: false, text: 'Could not copy Workspace token.' });
    }
  };

  const handleSyncToWorkspace = async () => {
    if (promoting || !daemonOnline) return;
    const modes: string[] = [];
    if (syncCategories.notes) modes.push('note', 'sticky');
    if (syncCategories.plans) modes.push('plan');
    if (syncCategories.handoffs) modes.push('handoff');
    if (syncCategories.reminders) modes.push('reminder');
    if (syncCategories.messages) modes.push('message');
    if (modes.length === 0) {
      setPromoteFeedback({ ok: false, text: 'Select at least one category to sync.' });
      return;
    }
    setPromoting(true);
    setPromoteFeedback(null);
    try {
      const res = await daemonApi.syncToWiki(modes);
      if (res.ok) {
        playSuccessChime();
        setPromoteFeedback({ ok: true, text: res.message });
      } else if (res.needsToken) {
        setConfigOpen(true);
        setPromoteFeedback({
          ok: false,
          text: res.error || 'Bearer token required — add token below.',
        });
      } else {
        setPromoteFeedback({ ok: false, text: res.error || res.message || 'Sync failed.' });
      }
    } catch (err) {
      setPromoteFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to sync to DKG-Workspace.',
      });
    } finally {
      setPromoting(false);
    }
  };

  const handleSaveConfig = async (clearToken = false) => {
    if (!onUpdateWikiSettings || savingConfig) return;
    setSavingConfig(true);
    setPromoteFeedback(null);
    try {
      await onUpdateWikiSettings({
        ...(wikiUrlInput.trim() ? { url: wikiUrlInput.trim() } : {}),
        ...(clearToken ? { clearToken: true } : wikiTokenInput.trim() ? { token: wikiTokenInput.trim() } : {}),
      });
      setWikiTokenInput('');
      setPromoteFeedback({ ok: true, text: 'DKG-Workspace settings saved.' });
    } catch (err) {
      setPromoteFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to save settings.',
      });
    } finally {
      setSavingConfig(false);
    }
  };

  const handleOpenWikiSmart = async () => {
    if (wikiActionBusy || isInstalling) return;
    if (reachable || !daemonOnline) {
      void openExternalUrl(wikiUrl);
      return;
    }
    setWikiActionBusy('launch');
    setPromoteFeedback(null);
    try {
      const res = await daemonApi.launchWiki();
      setPromoteFeedback({ ok: res.ok, text: res.message });
      if (res.ok) {
        void openExternalUrl(res.url || wikiUrl);
      }
    } catch (err) {
      setPromoteFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Could not launch DKG-Workspace.',
      });
    } finally {
      setWikiActionBusy(null);
    }
  };

  const handleInstallWiki = async () => {
    if (isInstalling || !daemonOnline) return;
    let chosenDir: string | null = null;
    if (isTauriRuntime()) {
      chosenDir = await pickTauriFolder('Choose DKG-Workspace Install Folder');
      if (!chosenDir) return;
    } else {
      chosenDir = window.prompt('Choose DKG-Workspace install folder (e.g. D:\\ or ~/DKG-Workspace):', '');
      if (!chosenDir?.trim()) return;
    }
    setWikiActionBusy('install');
    setPromoteFeedback(null);
    setLiveStatus((prev) => ({
      url: prev?.url ?? wikiUrl,
      reachable: false,
      repoUrl: prev?.repoUrl ?? 'https://github.com/OpenDKG/DKG-Wiki',
      hasToken: Boolean(prev?.hasToken),
      installDir: chosenDir ?? undefined,
      installProgress: {
        active: true,
        percent: 5,
        stage: 'Preparing light DKG-Workspace…',
        installDir: chosenDir ?? undefined,
      },
    }));
    try {
      const res = await daemonApi.installWiki(chosenDir.trim());
      if (!res.ok) {
        setPromoteFeedback({ ok: false, text: res.message });
      }
      const fresh = await daemonApi.getWikiStatus().catch(() => null);
      if (fresh) setLiveStatus(fresh);
    } catch (err) {
      setPromoteFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Auto-install failed.',
      });
    } finally {
      setWikiActionBusy(null);
    }
  };

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          ref={popoverRef}
          role="dialog"
          aria-label="DKG-Workspace"
          initial={{ opacity: 0, x: -6, scale: 0.96 }}
          animate={{ opacity: 1, x: 0, scale: 1 }}
          exit={{ opacity: 0, x: -6, scale: 0.96 }}
          transition={SPRING_COZY}
          onClick={(e) => e.stopPropagation()}
          className="fixed z-[9999] w-[276px] rounded-2xl p-3 shadow-2xl backdrop-blur-2xl"
          style={{
            top: coords.top,
            left: coords.left,
            background: 'var(--surface-popover)',
            border: `1px solid ${accentHex}55`,
            boxShadow: `0 22px 48px -12px rgba(0,0,0,0.92), 0 0 24px -6px ${glowRgba}`,
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <span
              className="font-mono-axiom text-[9px] font-bold uppercase tracking-[0.16em]"
              style={{ color: accentHex }}
            >
              DKG-Workspace · Light Relay
            </span>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close DKG-Workspace popover"
              className="cursor-pointer rounded-md p-0.5 text-slate-400 hover:bg-white/[0.08] hover:text-white"
            >
              <X size={11} />
            </button>
          </div>

          <div className="mt-2 flex items-center justify-between rounded-xl border border-white/[0.07] bg-[var(--surface-input)] px-2.5 py-1.5">
            <div className="flex min-w-0 items-center gap-1.5">
              <span
                className={cn(
                  'h-2 w-2 shrink-0 rounded-full',
                  reachable ? 'bg-emerald-400' : isInstalling ? 'bg-sky-400 animate-pulse' : 'bg-amber-400/80',
                )}
              />
              <span className="truncate text-[11px] font-semibold text-white">
                {reachable
                  ? 'Installed & Running'
                  : isInstalling
                    ? 'Installing…'
                    : installed
                      ? 'Installed'
                      : 'Not Installed'}
              </span>
            </div>
            <span className="font-mono-axiom truncate text-[10px] text-slate-400">
              {formatWikiHost(wikiUrl)}
            </span>
          </div>

          {(!installed || isInstalling) && (
            <div className="mt-2 space-y-2 rounded-xl border border-white/[0.08] bg-white/[0.03] p-2.5">
              {isInstalling && installProgress ? (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-[10px]">
                    <span className="truncate font-medium text-slate-200">
                      {installProgress.stage}
                    </span>
                    <span
                      className="font-mono-axiom shrink-0 font-bold tabular-nums"
                      style={{ color: accentHex }}
                    >
                      {Math.round(installProgress.percent)}%
                    </span>
                  </div>
                  <div className="relative h-2 w-full overflow-hidden rounded-full bg-white/[0.08]">
                    <motion.div
                      className="h-full rounded-full"
                      initial={false}
                      animate={{ width: `${Math.max(4, Math.min(100, installProgress.percent))}%` }}
                      transition={{ duration: 0.35, ease: 'easeOut' }}
                      style={{
                        background: `linear-gradient(90deg, ${accentHex}, #38bdf8)`,
                      }}
                    />
                  </div>
                  {installProgress.installDir && (
                    <p
                      className="font-mono-axiom truncate text-[9px] text-slate-400"
                      title={installProgress.installDir}
                    >
                      {installProgress.installDir}
                    </p>
                  )}
                </div>
              ) : (
                <>
                  <p className="text-[10px] leading-relaxed text-slate-300">
                    Light Cloud Relay edition · zero heavy local nodes. Pick a drive or folder — <span className="font-mono-axiom text-slate-100">DKG-Workspace</span> is created automatically.
                  </p>
                  <button
                    type="button"
                    disabled={!daemonOnline}
                    onClick={() => void handleInstallWiki()}
                    className="inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-white/[0.14] bg-white/[0.09] py-1.5 text-[11px] font-semibold text-white transition hover:bg-white/[0.16] disabled:opacity-45"
                  >
                    <FolderOpen size={12} />
                    <span>Choose Folder &amp; Install DKG-Workspace</span>
                  </button>
                </>
              )}
              {installProgress?.error && !isInstalling && (
                <p className="rounded-lg border border-rose-400/30 bg-rose-500/12 px-2 py-1 text-[10px] leading-snug text-rose-200">
                  {installProgress.error}
                </p>
              )}
            </div>
          )}

          {installed && !isInstalling && effectiveStatus?.installDir && (
            <p
              className="font-mono-axiom mt-1.5 truncate px-0.5 text-[9px] text-slate-400"
              title={effectiveStatus.installDir}
            >
              {effectiveStatus.installDir}
            </p>
          )}

          <div className="mt-2 space-y-1.5">
            <button
              type="button"
              disabled={wikiActionBusy !== null || isInstalling}
              onClick={() => void handleOpenWikiSmart()}
              className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl py-1.5 text-[11px] font-bold text-slate-950 transition hover:brightness-110 disabled:opacity-50"
              style={{ backgroundColor: accentHex }}
            >
              <ExternalLink size={12} />
              <span>
                {wikiActionBusy === 'launch'
                  ? 'Starting DKG-Workspace…'
                  : reachable
                    ? 'Open DKG-Workspace'
                    : 'Start & Open DKG-Workspace'}
              </span>
            </button>

            {installed && (
              <div className="rounded-xl border border-white/[0.07] bg-white/[0.025] p-2">
                <div className="mb-1.5 flex flex-wrap gap-1">
                  {(
                    [
                      ['notes', 'Notes'],
                      ['plans', 'Plans'],
                      ['handoffs', 'Handoffs'],
                      ['reminders', 'Reminders'],
                      ['messages', 'Messages'],
                    ] as const
                  ).map(([key, label]) => {
                    const active = syncCategories[key];
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => {
                          playClickTick();
                          setSyncCategories((prev) => ({ ...prev, [key]: !prev[key] }));
                        }}
                        className="cursor-pointer rounded-md px-1.5 py-0.5 text-[9px] font-semibold transition"
                        style={
                          active
                            ? {
                                background: softTintRgba,
                                color: accentHex,
                                border: `1px solid ${accentHex}44`,
                              }
                            : {
                                background: 'rgba(255,255,255,0.04)',
                                color: '#64748b',
                                border: '1px solid rgba(255,255,255,0.07)',
                              }
                        }
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  disabled={!daemonOnline || promoting || isInstalling}
                  onClick={() => void handleSyncToWorkspace()}
                  className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.06] py-1.5 text-[11px] font-semibold text-slate-100 transition hover:bg-white/[0.12] disabled:cursor-not-allowed disabled:opacity-45"
                  style={
                    reachable
                      ? { borderColor: `${accentHex}45`, background: softTintRgba, color: '#f8fafc' }
                      : undefined
                  }
                >
                  <Send size={11} style={{ color: accentHex }} />
                  <span>{promoting ? 'Syncing…' : 'Sync Activity to DKG-Workspace'}</span>
                </button>
              </div>
            )}

            {effectiveStatus?.hasToken && (
              <button
                type="button"
                disabled={!daemonOnline}
                onClick={() => void handleCopyWorkspaceToken()}
                className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-white/[0.08] bg-white/[0.04] py-1 text-[10px] font-semibold text-slate-300 transition hover:bg-white/[0.1] hover:text-white disabled:opacity-45"
              >
                {copiedToken ? <Check size={11} className="text-emerald-400" /> : <FolderOpen size={10} />}
                <span>{copiedToken ? 'Access Token Copied!' : 'Copy Workspace Access Token'}</span>
              </button>
            )}
          </div>

          {promoteFeedback && (
            <p
              className={cn(
                'mt-2 rounded-lg px-2 py-1 text-[10px] leading-snug',
                promoteFeedback.ok
                  ? 'border border-emerald-400/30 bg-emerald-500/12 text-emerald-200'
                  : 'border border-amber-400/35 bg-amber-500/12 text-amber-200',
              )}
            >
              {promoteFeedback.text}
            </p>
          )}

          <button
            type="button"
            onClick={() => setConfigOpen((v) => !v)}
            className="mt-2 inline-flex cursor-pointer items-center gap-1 text-[10px] font-semibold text-slate-400 hover:text-white"
          >
            {configOpen ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
            <span>Workspace URL &amp; Token</span>
          </button>

          {configOpen && (
            <div className="mt-1.5 space-y-1.5 rounded-xl border border-white/[0.08] bg-[var(--surface-input)] p-2">
              <input
                type="url"
                value={wikiUrlInput}
                onChange={(e) => setWikiUrlInput(e.target.value)}
                placeholder="http://127.0.0.1:3929"
                className="font-mono-axiom w-full rounded-lg border border-white/[0.08] bg-[var(--surface-input)] px-2 py-1 text-[10px] text-white focus:outline-none"
              />
              <input
                type="password"
                value={wikiTokenInput}
                onChange={(e) => setWikiTokenInput(e.target.value)}
                placeholder={
                  wikiStatus?.hasToken ? 'Token saved (enter to replace)' : 'Optional Bearer token'
                }
                className="font-mono-axiom w-full rounded-lg border border-white/[0.08] bg-[var(--surface-input)] px-2 py-1 text-[10px] text-white focus:outline-none"
              />
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={savingConfig || !daemonOnline}
                  onClick={() => void handleSaveConfig(false)}
                  className="flex-1 cursor-pointer rounded-lg bg-white px-2 py-1 text-[10px] font-bold text-slate-950 hover:bg-slate-100 disabled:opacity-45"
                >
                  Save
                </button>
                {wikiStatus?.hasToken && (
                  <button
                    type="button"
                    disabled={savingConfig || !daemonOnline}
                    onClick={() => void handleSaveConfig(true)}
                    className="cursor-pointer rounded-lg bg-rose-500/20 px-2 py-1 text-[10px] font-semibold text-rose-200 hover:bg-rose-500/30"
                  >
                    Clear Token
                  </button>
                )}
              </div>
            </div>
          )}
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

interface CaptureSideRailProps {
  activeMode: WorkspaceMode;
  customization?: UiCustomization;
  capturePillMode: CapturePillMode;
  includeAudio: boolean;
  recordingDurationSec?: number;
  guardMode?: GuardMode | 'off';
  dkgConnected?: boolean;
  daemonOnline?: boolean;
  /** False when no DKG node identity/settings exist yet — first-run neutral badge (#116). */
  dkgConfigured?: boolean;
  blackboxHealthState?: ServiceHealthState;
  dkgHealthState?: ServiceHealthState;
  wikiStatus?: DkgWikiStatus | null;
  appVersion?: string;
  hasUpdateAvailable?: boolean;
  onToggleIncludeAudio: () => void;
  onCaptureFullScreen: () => void;
  onStartAreaSelection: () => void;
  onStartScreenRecording: () => void;
  onStopScreenRecording?: () => void;
  onToggleScreenshotPill: () => void;
  onOpenCapturesFolder: () => void;
  onOpenSettings?: () => void;
  onOpenSecuritySettings?: () => void;
  onOpenDkgSettings?: () => void;
  onOpenAbout?: () => void;
  onOpenCommandPalette?: () => void;
  onPromoteToWiki?: () => Promise<WikiPromoteResponse | null>;
  onUpdateWikiSettings?: (payload: {
    url?: string;
    token?: string;
    clearToken?: boolean;
  }) => Promise<DkgWikiStatus | null>;
  onPopoverOpenChange?: (open: boolean) => void;
}

export function CaptureSideRail({
  activeMode,
  customization,
  capturePillMode,
  includeAudio,
  recordingDurationSec = 0,
  guardMode = 'strict',
  dkgConnected = false,
  daemonOnline = false,
  dkgConfigured,
  blackboxHealthState,
  dkgHealthState,
  wikiStatus = null,
  appVersion = '1.3.0',
  hasUpdateAvailable = false,
  onToggleIncludeAudio,
  onCaptureFullScreen,
  onStartAreaSelection,
  onStartScreenRecording,
  onStopScreenRecording,
  onToggleScreenshotPill,
  onOpenCapturesFolder,
  onOpenSettings,
  onOpenSecuritySettings,
  onOpenDkgSettings,
  onOpenAbout,
  onOpenCommandPalette,
  onPromoteToWiki,
  onUpdateWikiSettings,
  onPopoverOpenChange,
}: CaptureSideRailProps) {
  const theme = useResolvedModeTheme(activeMode, customization);
  const surfaceTheme = useContext(UiThemeContext);
  const isLight = isLightSurfaceTheme(surfaceTheme);
  // Distinct, tasteful jewel-whisper palette per tool category so every tool has soul & instant recognition
  const toolTone = {
    cmd: isLight ? '#334155' : '#e2e8f0',
    capture: isLight ? '#0284c7' : '#7dd3fc',
    record: '#fb7185',
    audio: isLight ? '#0d9488' : '#5eead4',
    pip: isLight ? '#d97706' : '#fcd34d',
    folder: isLight ? '#b45309' : '#fbbf24',
    timer: isLight ? '#ea580c' : '#fdba74',
    calc: isLight ? '#4f46e5' : '#a5b4fc',
    clock: isLight ? '#2563eb' : '#93c5fd',
    key: isLight ? '#059669' : '#6ee7b7',
    wiki: isLight ? '#7c3aed' : '#c4b5fd',
  };
  const isRecording = capturePillMode === 'recording';
  const isScreenshotPill = capturePillMode === 'screenshot';

  const [hoveredTool, setHoveredTool] = useState<string | null>(null);
  const [calcOpen, setCalcOpen] = useState(false);
  const [wikiOpen, setWikiOpen] = useState(false);
  const [timerOpen, setTimerOpen] = useState(false);
  const [clockOpen, setClockOpen] = useState(false);
  const [utilsOpen, setUtilsOpen] = useState(false);
  const [timerTotalSec, setTimerTotalSec] = useState(25 * 60);
  const [timerRemainingSec, setTimerRemainingSec] = useState(25 * 60);
  const [timerRunning, setTimerRunning] = useState(false);
  const calcBtnRef = useRef<HTMLButtonElement | null>(null);
  const wikiBtnRef = useRef<HTMLButtonElement | null>(null);
  const timerBtnRef = useRef<HTMLButtonElement | null>(null);
  const clockBtnRef = useRef<HTMLButtonElement | null>(null);
  const utilsBtnRef = useRef<HTMLButtonElement | null>(null);

  const closeAllToolPopovers = () => {
    setCalcOpen(false);
    setWikiOpen(false);
    setTimerOpen(false);
    setClockOpen(false);
    setUtilsOpen(false);
  };

  useEffect(() => {
    onPopoverOpenChange?.(calcOpen || wikiOpen || timerOpen || clockOpen || utilsOpen);
  }, [calcOpen, wikiOpen, timerOpen, clockOpen, utilsOpen, onPopoverOpenChange]);

  useEffect(() => {
    if (!timerRunning) return;
    const id = window.setInterval(() => {
      setTimerRemainingSec((prev) => {
        if (prev <= 1) {
          setTimerRunning(false);
          playSuccessChime();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerRunning]);

  const guardActive = String(guardMode) !== 'off';
  // #116: first run — daemon is reachable but no DKG node has been configured yet.
  // Show a calm neutral badge instead of Degraded/Offline so nothing looks broken.
  const localStandby = daemonOnline && !dkgConnected && dkgConfigured === false;
  const dkgStatusLabel = dkgConnected
    ? 'Connected'
    : localStandby
      ? 'Local mode'
      : daemonOnline
        ? 'Daemon Online (Queued)'
        : 'Offline';
  const shortVersion = formatShortVersion(appVersion);

  const blackboxHealth: ServiceHealthState =
    blackboxHealthState ?? (guardActive ? 'running' : 'degraded');
  const dkgHealth: ServiceHealthState =
    dkgHealthState ?? (dkgConnected ? 'running' : daemonOnline ? 'degraded' : 'offline');
  const blackboxStateLabel = SERVICE_HEALTH_LABEL[blackboxHealth];
  const dkgStateLabel = localStandby ? 'Standby' : SERVICE_HEALTH_LABEL[dkgHealth];
  const blackboxDotClass = SERVICE_HEALTH_DOT[blackboxHealth] ?? 'bg-slate-500';
  const dkgDotClass = localStandby
    ? 'bg-slate-400'
    : SERVICE_HEALTH_DOT[dkgHealth] ?? 'bg-slate-500';

  return (
    <aside
      aria-label="Capture tools rail"
      className="select-none-chrome relative z-30 flex w-[42px] shrink-0 flex-col items-center justify-between border-r py-2.5 backdrop-blur-xl transition-colors duration-300"
      style={{
        background: 'var(--surface-rail)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <div className="scrollbar-none flex min-h-0 flex-col items-center gap-1 overflow-y-auto px-0.5">
        <span
          className="mb-0.5 text-[8px] font-bold uppercase tracking-[0.12em] opacity-60"
          style={{ color: 'var(--text-muted)' }}
          title="Quick Tools & Capture"
        >
          Tools
        </span>

        {onOpenCommandPalette && (
          <button
            type="button"
            onClick={() => {
              playClickTick();
              onOpenCommandPalette();
            }}
            onMouseEnter={() => setHoveredTool('cmd')}
            onMouseLeave={() => setHoveredTool(null)}
            aria-label="Quick command search (Ctrl+K)"
            title="Quick Command Search (Ctrl+K)"
            className="btn-2030-glass flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-xl"
            style={{ color: 'var(--text-primary)' }}
          >
            <SidekickCommandIcon size={14} color={toolTone.cmd} hovered={hoveredTool === 'cmd'} />
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            playClickTick();
            onCaptureFullScreen();
          }}
          onMouseEnter={() => setHoveredTool('screen')}
          onMouseLeave={() => setHoveredTool(null)}
          aria-label="Capture full screen PNG"
          title="Capture Full Screen (PNG)"
          className="btn-2030-glass flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-xl"
          style={{ color: toolTone.capture }}
        >
          <SidekickScreenIcon size={14} color={toolTone.capture} hovered={hoveredTool === 'screen'} />
        </button>

        <button
          type="button"
          onClick={() => {
            playClickTick();
            onStartAreaSelection();
          }}
          onMouseEnter={() => setHoveredTool('crop')}
          onMouseLeave={() => setHoveredTool(null)}
          aria-label="Select area screenshot"
          title="Select Area (Mouse Drag)"
          className="btn-2030-glass flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-xl"
          style={{ color: toolTone.capture }}
        >
          <SidekickCropIcon size={14} color={toolTone.capture} hovered={hoveredTool === 'crop'} />
        </button>

        <div className="my-0.5 h-px w-4 shrink-0" style={{ background: 'var(--border-subtle)' }} />

        <button
          type="button"
          onClick={() => {
            playClickTick();
            if (isRecording) onStopScreenRecording?.();
            else onStartScreenRecording();
          }}
          onMouseEnter={() => setHoveredTool('video')}
          onMouseLeave={() => setHoveredTool(null)}
          aria-label={isRecording ? 'Stop screen recording' : 'Record screen video'}
          title={isRecording ? 'Stop Recording & Save WebM' : 'Record Screen Video (WebM)'}
          className={cn(
            'btn-2030-glass flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-xl',
            isRecording && 'animate-pulse border-rose-400/70 bg-rose-500/20',
          )}
          style={{ color: isRecording ? '#e11d48' : '#e11d48' }}
        >
          {isRecording ? (
            <Square size={12} className="fill-current" />
          ) : (
            <SidekickVideoIcon size={14} color="#e11d48" hovered={hoveredTool === 'video'} active={isRecording} />
          )}
        </button>

        {isRecording && (
          <span
            aria-label="Recording duration"
            className="font-mono-axiom truncate rounded-md border border-rose-400/45 bg-rose-500/20 px-1 py-0.5 text-[8px] font-bold tracking-tight text-rose-400 tabular-nums"
          >
            {formatRecTime(recordingDurationSec)}
          </span>
        )}

        <button
          type="button"
          onClick={() => {
            playClickTick();
            onToggleIncludeAudio();
          }}
          onMouseEnter={() => setHoveredTool('audio')}
          onMouseLeave={() => setHoveredTool(null)}
          aria-label={includeAudio ? 'Disable audio in video recording' : 'Enable audio in video recording'}
          title={`Include Audio in Video: ${includeAudio ? 'ON' : 'OFF'}`}
          className="btn-2030-glass flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-xl"
          style={
            includeAudio
              ? {
                  borderColor: `${theme.accentHex}55`,
                  background: theme.softTintRgba,
                  color: theme.accentHex,
                }
              : { color: 'var(--text-secondary)' }
          }
        >
          <SidekickAudioIcon
            size={14}
            color={includeAudio ? toolTone.audio : 'var(--text-muted)'}
            active={includeAudio}
            hovered={hoveredTool === 'audio'}
          />
        </button>

        <div className="my-0.5 h-px w-4 shrink-0" style={{ background: 'var(--border-subtle)' }} />

        <button
          type="button"
          onClick={() => {
            playClickTick();
            onToggleScreenshotPill();
          }}
          onMouseEnter={() => setHoveredTool('pip')}
          onMouseLeave={() => setHoveredTool(null)}
          aria-label="Toggle screenshot pill mode"
          title="Screenshot Pill Mode"
          className="btn-2030-glass flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-xl"
          style={
            isScreenshotPill
              ? {
                  borderColor: `${toolTone.pip}66`,
                  background: `${toolTone.pip}1f`,
                  color: toolTone.pip,
                }
              : { color: toolTone.pip }
          }
        >
          <SidekickPipIcon
            size={14}
            color={toolTone.pip}
            active={isScreenshotPill}
            hovered={hoveredTool === 'pip'}
          />
        </button>

        <button
          type="button"
          onClick={() => {
            playClickTick();
            onOpenCapturesFolder();
          }}
          onMouseEnter={() => setHoveredTool('folder')}
          onMouseLeave={() => setHoveredTool(null)}
          aria-label="Open captures folder"
          title="Open Captures Folder"
          className="btn-2030-glass flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-xl"
          style={{ color: toolTone.folder }}
        >
          <SidekickFolderIcon size={14} color={toolTone.folder} hovered={hoveredTool === 'folder'} />
        </button>

        <div className="my-0.5 h-px w-4 shrink-0" style={{ background: 'var(--border-subtle)' }} />

        {/* Focus Timer (Pomodoro) Utility */}
        <button
          ref={timerBtnRef}
          type="button"
          onClick={() => {
            playClickTick();
            const next = !timerOpen;
            closeAllToolPopovers();
            setTimerOpen(next);
          }}
          onMouseEnter={() => setHoveredTool('timer')}
          onMouseLeave={() => setHoveredTool(null)}
          aria-label="Open Focus Timer"
          title={
            timerRunning
              ? `Focus Timer running (${Math.ceil(timerRemainingSec / 60)}m left)`
              : 'Focus Timer (Pomodoro)'
          }
          aria-expanded={timerOpen}
          className="btn-2030-glass relative flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-xl"
          style={
            timerOpen || timerRunning
              ? {
                  borderColor: `${theme.accentHex}66`,
                  background: theme.softTintRgba,
                  color: theme.accentHex,
                }
              : { color: 'var(--text-secondary)' }
          }
        >
          <SidekickTimerIcon
            size={14}
            color={toolTone.timer}
            active={timerRunning}
            hovered={hoveredTool === 'timer'}
            progress={timerTotalSec > 0 ? 1 - timerRemainingSec / timerTotalSec : 0}
          />
        </button>
        {timerRunning && (
          <span
            className="font-mono-axiom text-[8px] font-bold tabular-nums"
            style={{ color: theme.accentHex }}
          >
            {Math.ceil(timerRemainingSec / 60)}m
          </span>
        )}

        {/* Mini Calculator Utility */}
        <button
          ref={calcBtnRef}
          type="button"
          onClick={() => {
            playClickTick();
            const next = !calcOpen;
            closeAllToolPopovers();
            setCalcOpen(next);
          }}
          onMouseEnter={() => setHoveredTool('calc')}
          onMouseLeave={() => setHoveredTool(null)}
          aria-label="Open mini calculator"
          title="Mini Calculator"
          aria-expanded={calcOpen}
          className="btn-2030-glass flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-xl"
          style={
            calcOpen
              ? {
                  borderColor: `${theme.accentHex}66`,
                  background: theme.softTintRgba,
                  color: theme.accentHex,
                }
              : { color: 'var(--text-secondary)' }
          }
        >
          <SidekickCalcIcon
            size={14}
            color={toolTone.calc}
            active={calcOpen}
            hovered={hoveredTool === 'calc'}
          />
        </button>

        {/* World Clock Utility */}
        <button
          ref={clockBtnRef}
          type="button"
          onClick={() => {
            playClickTick();
            const next = !clockOpen;
            closeAllToolPopovers();
            setClockOpen(next);
          }}
          onMouseEnter={() => setHoveredTool('clock')}
          onMouseLeave={() => setHoveredTool(null)}
          aria-label="Open World Clock"
          title="World Clock & UTC Timestamp"
          aria-expanded={clockOpen}
          className="btn-2030-glass flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-xl"
          style={
            clockOpen
              ? {
                  borderColor: `${theme.accentHex}66`,
                  background: theme.softTintRgba,
                  color: theme.accentHex,
                }
              : { color: 'var(--text-secondary)' }
          }
        >
          <SidekickWorldClockIcon
            size={14}
            color={toolTone.clock}
            active={clockOpen}
            hovered={hoveredTool === 'clock'}
          />
        </button>

        {/* Quick Crypto Utilities (Passphrase & UUID Generator) */}
        <button
          ref={utilsBtnRef}
          type="button"
          onClick={() => {
            playClickTick();
            const next = !utilsOpen;
            closeAllToolPopovers();
            setUtilsOpen(next);
          }}
          onMouseEnter={() => setHoveredTool('utils')}
          onMouseLeave={() => setHoveredTool(null)}
          aria-label="Open Quick Key & UUID Generator"
          title="Passphrase & UUID Generator"
          aria-expanded={utilsOpen}
          className="btn-2030-glass flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-xl"
          style={
            utilsOpen
              ? {
                  borderColor: `${theme.accentHex}66`,
                  background: theme.softTintRgba,
                  color: theme.accentHex,
                }
              : { color: 'var(--text-secondary)' }
          }
        >
          <SidekickQuickKeyIcon
            size={14}
            color={toolTone.key}
            active={utilsOpen}
            hovered={hoveredTool === 'utils'}
          />
        </button>

        {/* DKG-Wiki Knowledge Layer Trigger (distinct layered constellation icon) */}
        <button
          ref={wikiBtnRef}
          type="button"
          onClick={() => {
            playClickTick();
            const next = !wikiOpen;
            closeAllToolPopovers();
            setWikiOpen(next);
          }}
          onMouseEnter={() => setHoveredTool('wiki')}
          onMouseLeave={() => setHoveredTool(null)}
          aria-label="DKG-Workspace"
          title="DKG-Workspace"
          aria-expanded={wikiOpen}
          className="btn-2030-glass relative flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-xl"
          style={
            wikiOpen
              ? {
                  borderColor: `${theme.accentHex}66`,
                  background: theme.softTintRgba,
                  color: theme.accentHex,
                }
              : { color: 'var(--text-secondary)' }
          }
        >
          <SidekickWikiIcon
            size={14}
            color={toolTone.wiki}
            active={wikiOpen}
            hovered={hoveredTool === 'wiki'}
          />
          {wikiStatus?.reachable && (
            <span
              aria-hidden="true"
              className="absolute top-1 right-1 h-1.5 w-1.5 rounded-full bg-emerald-400 shadow-[0_0_6px_#34d399]"
            />
          )}
        </button>
      </div>

      {/* Bottom-left community links (Donate · Website · GitHub) + version */}
      <div className="flex w-full flex-col items-center gap-1 px-1 pt-2">
        <button
          type="button"
          onClick={() => {
            playClickTick();
            void openExternalUrl(OPENDKG_LINKS.donateUrl);
          }}
          onMouseEnter={() => setHoveredTool('donate')}
          onMouseLeave={() => setHoveredTool(null)}
          title="Support OpenDKG (Donate)"
          aria-label="Support OpenDKG (Donate)"
          className="btn-2030-glass flex h-6 w-6 cursor-pointer items-center justify-center rounded-lg"
          style={{ color: '#e11d48' }}
        >
          <SidekickDonateIcon size={12} color="#e11d48" hovered={hoveredTool === 'donate'} />
        </button>

        <button
          type="button"
          onClick={() => {
            playClickTick();
            void openExternalUrl(OPENDKG_LINKS.website);
          }}
          onMouseEnter={() => setHoveredTool('website')}
          onMouseLeave={() => setHoveredTool(null)}
          title="OpenDKG Website (opendkg.org)"
          aria-label="OpenDKG Website"
          className="btn-2030-glass flex h-6 w-6 cursor-pointer items-center justify-center rounded-lg"
          style={{ color: 'var(--text-secondary)' }}
        >
          <SidekickWebsiteIcon size={12} color="currentColor" hovered={hoveredTool === 'website'} />
        </button>

        <button
          type="button"
          onClick={() => {
            playClickTick();
            void openExternalUrl(OPENDKG_LINKS.githubRepo);
          }}
          onMouseEnter={() => setHoveredTool('github')}
          onMouseLeave={() => setHoveredTool(null)}
          title="OpenDKG on GitHub"
          aria-label="OpenDKG GitHub Repository"
          className="btn-2030-glass flex h-6 w-6 cursor-pointer items-center justify-center rounded-lg"
          style={{ color: 'var(--text-secondary)' }}
        >
          <SidekickGitHubIcon size={12} color="currentColor" hovered={hoveredTool === 'github'} />
        </button>

        <button
          type="button"
          onClick={onOpenAbout}
          title={hasUpdateAvailable ? `DKG-Mini ${shortVersion} · Update available` : `About DKG-Mini (${shortVersion})`}
          aria-label="Open About and Updates modal"
          className="font-mono-axiom relative mt-0.5 flex w-full cursor-pointer items-center justify-center rounded-md py-0.5 text-[8px] font-semibold tracking-tight transition hover:bg-white/[0.08]"
          style={{ color: 'var(--text-secondary)' }}
        >
          <span>{shortVersion}</span>
          {hasUpdateAvailable && (
            <span
              aria-hidden="true"
              className="absolute top-0.5 right-0.5 h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400 shadow-[0_0_6px_#34d399]"
            />
          )}
        </button>
      </div>

      <MiniCalculator
        open={calcOpen}
        anchorEl={calcBtnRef.current}
        accentHex={theme.accentHex}
        softTintRgba={theme.softTintRgba}
        glowRgba={theme.glowRgba}
        onClose={() => setCalcOpen(false)}
      />

      <DkgWikiPopover
        open={wikiOpen}
        anchorEl={wikiBtnRef.current}
        accentHex={theme.accentHex}
        softTintRgba={theme.softTintRgba}
        glowRgba={theme.glowRgba}
        wikiStatus={wikiStatus}
        daemonOnline={daemonOnline}
        onClose={() => setWikiOpen(false)}
        onPromoteToWiki={onPromoteToWiki}
        onUpdateWikiSettings={onUpdateWikiSettings}
      />

      <FocusTimerPopover
        open={timerOpen}
        anchorRef={timerBtnRef}
        accentHex={theme.accentHex}
        totalSec={timerTotalSec}
        remainingSec={timerRemainingSec}
        running={timerRunning}
        onSelectPreset={(sec) => {
          setTimerRunning(false);
          setTimerTotalSec(sec);
          setTimerRemainingSec(sec);
        }}
        onToggleRunning={() => {
          if (timerRemainingSec === 0) {
            setTimerRemainingSec(timerTotalSec);
          }
          setTimerRunning((r) => !r);
        }}
        onReset={() => {
          setTimerRunning(false);
          setTimerRemainingSec(timerTotalSec);
        }}
        onClose={() => setTimerOpen(false)}
      />

      <WorldClockPopover
        open={clockOpen}
        anchorRef={clockBtnRef}
        accentHex={theme.accentHex}
        onClose={() => setClockOpen(false)}
      />

      <QuickUtilsPopover
        open={utilsOpen}
        anchorRef={utilsBtnRef}
        accentHex={theme.accentHex}
        onClose={() => setUtilsOpen(false)}
      />
    </aside>
  );
}
