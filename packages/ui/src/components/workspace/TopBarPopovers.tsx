// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Camera,
  Cloud,
  Crop,
  FolderOpen,
  Lock,
  Mic,
  MicOff,
  Monitor,
  ShieldCheck,
  Square,
  Video,
} from 'lucide-react';
import type { ServicesHealthSnapshot } from '@dkg-mini/shared';
import { OVERLAY_ENTER, OVERLAY_EXIT } from '../../lib/theme';

export interface TrustShieldPopoverProps {
  accentHex: string;
  dkgConnected: boolean;
  daemonOnline: boolean;
  servicesHealth: ServicesHealthSnapshot | null;
  onOpenSecurity: () => void;
  onOpenConnections: () => void;
}

export function TrustShieldPopover({
  accentHex,
  dkgConnected,
  daemonOnline,
  servicesHealth,
  onOpenSecurity,
  onOpenConnections,
}: TrustShieldPopoverProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [open]);

  const statusState: 'online' | 'degraded' | 'offline' = !daemonOnline
    ? 'offline'
    : servicesHealth?.overall === 'offline'
      ? 'offline'
      : dkgConnected || servicesHealth?.overall === 'running'
        ? 'online'
        : 'degraded';

  const statusMeta = {
    online: {
      label: 'Online',
      dot: '#10b981',
      glow: '0 0 8px rgba(16, 185, 129, 0.72)',
      badge: 'Protected',
    },
    degraded: {
      label: 'Degraded',
      dot: '#f59e0b',
      glow: '0 0 8px rgba(245, 158, 11, 0.65)',
      badge: 'Degraded',
    },
    offline: {
      label: 'Offline',
      dot: '#ef4444',
      glow: '0 0 8px rgba(239, 68, 68, 0.65)',
      badge: 'Offline',
    },
  }[statusState];

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={`Trust and sync status: ${statusMeta.label}`}
        aria-expanded={open}
        title={`Trust & Cloud Sync: ${statusMeta.label} — click for details`}
        className="btn-2030-glass inline-flex h-7 cursor-pointer items-center gap-1 rounded-full px-2 text-[10px] font-semibold tracking-tight"
        style={{ color: 'var(--text-primary)' }}
      >
        <span
          className="h-2 w-2 shrink-0 rounded-full"
          style={{
            backgroundColor: statusMeta.dot,
            boxShadow: statusMeta.glow,
          }}
        />
        <span>{statusMeta.label}</span>
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -6, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.96 }}
            transition={OVERLAY_ENTER}
            className="absolute right-[-72px] top-9 z-[100] w-68 rounded-2xl p-3.5 shadow-2xl backdrop-blur-2xl"
            style={{
              background: 'var(--surface-popover)',
              border: '1px solid var(--border-strong)',
              boxShadow: 'var(--panel-shadow)',
            }}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold" style={{ color: 'var(--text-primary)' }}>
                Trust &amp; Cloud Sync
              </span>
              <span className="rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-400">
                {statusMeta.badge}
              </span>
            </div>

            <div className="mt-2.5 space-y-2 text-[11px]">
              <div
                className="flex items-start gap-2 rounded-xl p-2"
                style={{ background: 'var(--surface-input)' }}
              >
                <Lock size={13} className="mt-0.5 shrink-0 text-emerald-400" />
                <div>
                  <div className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                    End-to-End Encrypted
                  </div>
                  <div className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                    Keys stay exclusively on your device.
                  </div>
                </div>
              </div>

              <div
                className="flex items-start gap-2 rounded-xl p-2"
                style={{ background: 'var(--surface-input)' }}
              >
                <Cloud size={13} className="mt-0.5 shrink-0" style={{ color: accentHex }} />
                <div>
                  <div className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                    OpenDKG Cloud Sync
                  </div>
                  <div className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                    {servicesHealth?.dkg.summary ?? (dkgConnected ? 'Connected via OpenDKG Relay' : 'Standby')}
                  </div>
                </div>
              </div>

              <div
                className="flex items-start gap-2 rounded-xl p-2"
                style={{ background: 'var(--surface-input)' }}
              >
                <ShieldCheck size={13} className="mt-0.5 shrink-0 text-emerald-400" />
                <div>
                  <div className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                    Umanitek Safety Shield
                  </div>
                  <div className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                    {servicesHealth?.blackbox.summary ?? 'Active protection for AI agents'}
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-3 flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onOpenConnections();
                }}
                className="btn-2030-glass flex-1 cursor-pointer rounded-xl py-1.5 text-[11px] font-semibold"
                style={{ color: 'var(--text-primary)' }}
              >
                Sync Settings
              </button>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onOpenSecurity();
                }}
                className="btn-2030-glass flex-1 cursor-pointer rounded-xl py-1.5 text-[11px] font-semibold"
                style={{ color: 'var(--text-primary)' }}
              >
                Safety Shield
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export interface CaptureToolsPopoverProps {
  accentHex: string;
  isRecording: boolean;
  includeAudio: boolean;
  onToggleAudio: () => void;
  onFullScreen: () => void;
  onAreaSelect: () => void;
  onStartRecording: () => void;
  onStopRecording: () => void;
  onOpenFolder: () => void;
}

export function CaptureToolsPopover({
  accentHex,
  isRecording,
  includeAudio,
  onToggleAudio,
  onFullScreen,
  onAreaSelect,
  onStartRecording,
  onStopRecording,
  onOpenFolder,
}: CaptureToolsPopoverProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => (isRecording ? onStopRecording() : setOpen((v) => !v))}
        aria-label={isRecording ? 'Stop recording' : 'Screen capture tools'}
        aria-expanded={open}
        title={isRecording ? 'Stop Screen Recording' : 'Capture Screen & Media'}
        className="btn-2030-glass flex h-7 w-7 cursor-pointer items-center justify-center rounded-full"
        style={{ color: isRecording ? '#f43f5e' : 'var(--text-secondary)' }}
      >
        {isRecording ? <Square size={12} /> : <Camera size={13} />}
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -6, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.96 }}
            transition={OVERLAY_EXIT}
            className="absolute right-[-32px] top-9 z-[100] w-56 rounded-2xl p-2 shadow-2xl backdrop-blur-2xl"
            style={{
              background: 'var(--surface-popover)',
              border: '1px solid var(--border-strong)',
              boxShadow: 'var(--panel-shadow)',
            }}
          >
            <div className="px-2 py-1 text-[10.5px] font-semibold" style={{ color: 'var(--text-muted)' }}>
              Screen Capture
            </div>
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onFullScreen();
                }}
                className="flex w-full cursor-pointer items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-medium transition hover:bg-white/10"
                style={{ color: 'var(--text-primary)' }}
              >
                <Monitor size={14} style={{ color: accentHex }} />
                <span>Full Screen Snapshot</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onAreaSelect();
                }}
                className="flex w-full cursor-pointer items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-medium transition hover:bg-white/10"
                style={{ color: 'var(--text-primary)' }}
              >
                <Crop size={14} style={{ color: accentHex }} />
                <span>Select Region</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onStartRecording();
                }}
                className="flex w-full cursor-pointer items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-medium transition hover:bg-white/10"
                style={{ color: 'var(--text-primary)' }}
              >
                <Video size={14} className="text-rose-400" />
                <span>Record Video</span>
              </button>
              <button
                type="button"
                onClick={onToggleAudio}
                className="flex w-full cursor-pointer items-center justify-between rounded-xl px-2.5 py-1.5 text-left text-[11px] font-medium transition hover:bg-white/10"
                style={{ color: 'var(--text-secondary)' }}
              >
                <span className="flex items-center gap-2">
                  {includeAudio ? <Mic size={13} /> : <MicOff size={13} />}
                  <span>Include Audio</span>
                </span>
                <span className="text-[10px] font-semibold">
                  {includeAudio ? 'On' : 'Off'}
                </span>
              </button>
              <div className="my-1 border-t" style={{ borderColor: 'var(--border-subtle)' }} />
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onOpenFolder();
                }}
                className="flex w-full cursor-pointer items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-[11px] font-medium transition hover:bg-white/10"
                style={{ color: 'var(--text-secondary)' }}
              >
                <FolderOpen size={13} />
                <span>Open Captures Folder</span>
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
