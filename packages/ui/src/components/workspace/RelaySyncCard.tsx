// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect, useState } from 'react';
import { Check, ChevronDown, ChevronUp, Cloud, RefreshCw, Server, ShieldCheck } from 'lucide-react';
import {
  daemonApi,
  type DkgTransportMode,
  type RelayHealthResponse,
} from '../../lib/api';

export interface RelaySyncCardProps {
  accentHex: string;
  daemonOnline: boolean;
}

const MODE_OPTIONS: Array<{
  id: DkgTransportMode;
  title: string;
  subtitle: string;
}> = [
  {
    id: 'cloud-relay',
    title: 'OpenDKG Cloud Relay (Recommended)',
    subtitle: 'Instant E2EE sync & Safety Shield via Cloudflare — zero local node setup.',
  },
  {
    id: 'byo-remote',
    title: 'Remote DKG Node (BYO)',
    subtitle: 'Connect to your own self-hosted OriginTrail DKG v10 HTTPS endpoint.',
  },
  {
    id: 'local-node',
    title: 'Local DKG V10 Node (Advanced)',
    subtitle: 'Run a full local OriginTrail DKG node on this machine.',
  },
];

function compactNumber(n?: number): string {
  if (!n || n <= 0) return '—';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

export function RelaySyncCard({ accentHex, daemonOnline }: RelaySyncCardProps) {
  const [mode, setMode] = useState<DkgTransportMode>('cloud-relay');
  const [relayUrl, setRelayUrl] = useState('https://relay.opendkg.org');
  const [health, setHealth] = useState<RelayHealthResponse | null>(null);
  const [saving, setSaving] = useState(false);
  const [syncingRules, setSyncingRules] = useState(false);
  const [selfHostOpen, setSelfHostOpen] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!daemonOnline) return;
    let cancelled = false;
    void Promise.all([
      daemonApi.getSettings().catch(() => null),
      daemonApi.getRelayHealth().catch(() => null),
    ]).then(([s, h]) => {
      if (cancelled) return;
      if (s?.dkgTransportMode) setMode(s.dkgTransportMode);
      if (s?.dkgRelayUrl) setRelayUrl(s.dkgRelayUrl);
      if (h) setHealth(h);
    });
    return () => {
      cancelled = true;
    };
  }, [daemonOnline]);

  const handleSelectMode = async (nextMode: DkgTransportMode) => {
    setMode(nextMode);
    setSaving(true);
    setStatusMessage(null);
    try {
      await daemonApi.updateSettings({
        dkgTransportMode: nextMode,
        dkgRelayUrl: relayUrl.trim() || 'https://relay.opendkg.org',
      });
      setStatusMessage(
        nextMode === 'cloud-relay'
          ? 'Switched to OpenDKG Cloud Relay (E2EE).'
          : nextMode === 'byo-remote'
            ? 'Switched to Remote DKG Node.'
            : 'Switched to Local DKG V10 Node.',
      );
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Could not save transport mode.');
    } finally {
      setSaving(false);
    }
  };

  const handleCheckAndSync = async () => {
    setSyncingRules(true);
    setStatusMessage(null);
    try {
      const [h, sync] = await Promise.all([
        daemonApi.getRelayHealth(),
        daemonApi.syncRelayRuleset(),
      ]);
      setHealth(h);
      if (sync.ok) {
        setStatusMessage(
          `Protected · Synced ${sync.rulesCount.toLocaleString('en-US')} verified Safety Shield rules via OpenDKG Relay.`,
        );
      } else {
        setStatusMessage(`Relay check complete (${h.relay.ok ? 'Online' : h.relay.error ?? 'Offline'}).`);
      }
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Could not reach OpenDKG Relay.');
    } finally {
      setSyncingRules(false);
    }
  };

  const verifiedRules =
    health?.blackboxRuleset?.verifiedRulesCount ?? health?.relay.verifiedRules;
  const triples = health?.relay.downloadedTriples;
  const assets = health?.relay.graphAssets;

  return (
    <div
      data-testid="relay-sync-card"
      className="card-2030 rounded-[22px] p-3.5"
      style={{
        borderColor: `${accentHex}45`,
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-xs font-bold text-white">
          <Cloud size={14} style={{ color: accentHex }} />
          <span>Cloud Sync &amp; Safety Shield</span>
        </span>
        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/35 bg-emerald-400/15 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-200">
          <ShieldCheck size={11} />
          <span>
            {mode === 'cloud-relay'
              ? health?.relay.ok
                ? 'Online · E2EE'
                : 'Protected · E2EE'
              : mode}
          </span>
        </span>
      </div>

      <p className="mt-1.5 text-[11px] leading-relaxed text-[var(--text-muted)]">
        Private messages, groups, and AI handoffs are encrypted on your device before syncing. Zero local DKG or Python setup required.
      </p>

      {mode === 'cloud-relay' && (verifiedRules || triples || assets) && (
        <div className="mt-2.5 grid grid-cols-3 gap-1.5">
          <div className="rounded-xl border border-white/10 bg-white/[0.04] px-2.5 py-1.5">
            <div className="text-[9px] uppercase tracking-wider text-slate-400">Verified Rules</div>
            <div className="font-mono-axiom mt-0.5 text-xs font-bold text-emerald-300">
              {compactNumber(verifiedRules)}
            </div>
          </div>
          <div className="rounded-xl border border-white/10 bg-white/[0.04] px-2.5 py-1.5">
            <div className="text-[9px] uppercase tracking-wider text-slate-400">DKG Triples</div>
            <div className="font-mono-axiom mt-0.5 text-xs font-bold text-sky-300">
              {compactNumber(triples)}
            </div>
          </div>
          <div className="rounded-xl border border-white/10 bg-white/[0.04] px-2.5 py-1.5">
            <div className="text-[9px] uppercase tracking-wider text-slate-400">DKG Assets</div>
            <div className="font-mono-axiom mt-0.5 text-xs font-bold text-white">
              {compactNumber(assets)}
            </div>
          </div>
        </div>
      )}

      <div className="mt-2.5 flex flex-col gap-1.5">
        {MODE_OPTIONS.map((opt) => {
          const active = mode === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              disabled={saving}
              onClick={() => void handleSelectMode(opt.id)}
              className="flex cursor-pointer items-start justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition-all"
              style={{
                background: active
                  ? `linear-gradient(135deg, ${accentHex}22, var(--surface-card-hover))`
                  : 'var(--surface-input)',
                border: `1px solid ${active ? `${accentHex}70` : 'var(--border-subtle)'}`,
                boxShadow: active ? 'var(--specular-top)' : undefined,
              }}
            >
              <div className="min-w-0">
                <div className="text-[11px] font-bold text-white">{opt.title}</div>
                <div className="text-[10px] text-[var(--text-muted)]">{opt.subtitle}</div>
              </div>
              {active && <Check size={14} style={{ color: accentHex }} className="mt-0.5 shrink-0" />}
            </button>
          );
        })}
      </div>

      {mode === 'cloud-relay' && (
        <div className="mt-2.5 space-y-2">
          <div className="flex items-center gap-1.5">
            <input
              type="url"
              value={relayUrl}
              onChange={(e) => setRelayUrl(e.target.value)}
              placeholder="https://relay.opendkg.org"
              aria-label="OpenDKG Relay URL"
              className="font-mono-axiom flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-input)] px-2.5 py-1 text-[10.5px] text-[var(--text-primary)] focus:outline-none"
            />
            <button
              type="button"
              disabled={saving || !daemonOnline}
              onClick={() => void handleSelectMode('cloud-relay')}
              className="btn-2030-glass shrink-0 cursor-pointer rounded-xl px-2.5 py-1 text-[10.5px] font-semibold text-[var(--text-primary)] disabled:opacity-50"
            >
              Save
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setSelfHostOpen((v) => !v)}
              className="inline-flex cursor-pointer items-center gap-1 text-[10px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <Server size={10} />
              <span>Self-Host Your Own Relay</span>
              {selfHostOpen ? <ChevronUp size={10} /> : <ChevronDown size={10} />}
            </button>

            <button
              type="button"
              disabled={syncingRules || !daemonOnline}
              onClick={() => void handleCheckAndSync()}
              className="btn-2030-glass inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-2.5 py-1 text-[11px] font-semibold text-[var(--text-primary)] disabled:opacity-50"
            >
              <RefreshCw size={11} className={syncingRules ? 'animate-spin' : undefined} />
              <span>{syncingRules ? 'Syncing…' : 'Sync Shield Rules'}</span>
            </button>
          </div>

          {selfHostOpen && (
            <div className="space-y-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-input)] p-2.5 text-[10.5px] leading-relaxed text-[var(--text-secondary)]">
              <div className="font-semibold text-[var(--text-primary)]">
                Run a private or community OpenDKG Relay on Cloudflare:
              </div>
              <ol className="list-decimal space-y-1 pl-4 text-[10px]">
                <li>
                  Clone <code className="font-mono-axiom">OpenDKG/DKG-Sidekick</code> and enter{' '}
                  <code className="font-mono-axiom">packages/auth-worker</code>.
                </li>
                <li>
                  Run <code className="font-mono-axiom">npx wrangler deploy</code> to deploy your
                  zero-knowledge Cloudflare Worker.
                </li>
                <li>
                  Paste your worker URL (e.g. <code className="font-mono-axiom">https://relay.yourdomain.com</code>)
                  above and click <strong>Save</strong>.
                </li>
              </ol>
            </div>
          )}
        </div>
      )}

      {statusMessage && (
        <p className="mt-2 text-[10px] text-emerald-300/90" role="status">
          {statusMessage}
        </p>
      )}
    </div>
  );
}
