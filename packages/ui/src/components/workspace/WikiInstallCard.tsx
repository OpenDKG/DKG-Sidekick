// SPDX-License-Identifier: GPL-3.0-or-later
import { useCallback, useEffect, useState } from 'react';
import { BookOpen, Check, Copy, ExternalLink, RefreshCw } from 'lucide-react';

export type WikiTargetOs = 'windows' | 'macos' | 'linux';

export function detectSidekickHostOs(): WikiTargetOs {
  if (typeof navigator === 'undefined') return 'windows';
  const uaDataPlatform =
    (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ?? '';
  const raw = `${uaDataPlatform} ${navigator.platform ?? ''} ${navigator.userAgent ?? ''}`.toLowerCase();
  if (raw.includes('mac') || raw.includes('darwin') || raw.includes('iphone') || raw.includes('ipad')) {
    return 'macos';
  }
  if (raw.includes('win')) {
    return 'windows';
  }
  return 'linux';
}

const WIKI_DEFAULT_URL = 'http://127.0.0.1:3929';
const WIKI_REPO_URL = 'https://github.com/OpenDKG/DKG-Wiki';

const WIKI_INSTALLERS: Record<
  WikiTargetOs,
  { label: string; shellName: string; command: string }
> = {
  windows: {
    label: 'Windows',
    shellName: 'PowerShell',
    command: 'irm https://raw.githubusercontent.com/OpenDKG/DKG-Wiki/main/scripts/install.ps1 | iex',
  },
  macos: {
    label: 'macOS',
    shellName: 'Terminal',
    command: 'curl -fsSL https://raw.githubusercontent.com/OpenDKG/DKG-Wiki/main/scripts/install.sh | bash',
  },
  linux: {
    label: 'Linux',
    shellName: 'Terminal',
    command: 'curl -fsSL https://raw.githubusercontent.com/OpenDKG/DKG-Wiki/main/scripts/install.sh | bash',
  },
};

export interface WikiInstallCardProps {
  accentHex: string;
}

export function WikiInstallCard({ accentHex }: WikiInstallCardProps) {
  const [os, setOs] = useState<WikiTargetOs>(() => detectSidekickHostOs());
  const [wikiOnline, setWikiOnline] = useState<boolean | null>(null);
  const [checking, setChecking] = useState(false);
  const [copied, setCopied] = useState(false);

  const checkWiki = useCallback(async () => {
    setChecking(true);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2000);
    try {
      const res = await fetch(`${WIKI_DEFAULT_URL}/healthz`, {
        method: 'GET',
        signal: controller.signal,
      });
      setWikiOnline(res.ok);
    } catch {
      setWikiOnline(false);
    } finally {
      clearTimeout(timer);
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    void checkWiki();
  }, [checkWiki]);

  const cfg = WIKI_INSTALLERS[os];

  const copyCommand = async () => {
    try {
      await navigator.clipboard.writeText(cfg.command);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = cfg.command;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        setCopied(true);
        setTimeout(() => setCopied(false), 2200);
      } finally {
        ta.remove();
      }
    }
  };

  return (
    <div
      className="rounded-2xl p-3 space-y-2.5"
      data-testid="wiki-install-card"
      style={{
        background: 'var(--surface-card)',
        border: '1px solid var(--border-subtle)',
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-xs font-bold text-[var(--text-primary)]">
          <BookOpen size={13} style={{ color: accentHex }} />
          <span>OpenDKG Workspace (DKG-Wiki)</span>
        </span>
        <span
          className="font-mono-axiom text-[10px] font-semibold"
          style={{ color: wikiOnline ? '#34d399' : '#94a3b8' }}
        >
          {wikiOnline === null ? 'Checking…' : wikiOnline ? 'Online · :3929' : 'Not Running'}
        </span>
      </div>

      <p className="text-[11px] leading-snug text-[var(--text-secondary)]">
        Full team Wiki, Task Board, AI Workflows, Whiteboards, Knowledge Graph &amp; Finances — auto-paired with DKG Sidekick.
      </p>

      {wikiOnline ? (
        <div className="flex flex-wrap items-center gap-2">
          <a
            href={WIKI_DEFAULT_URL}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[11px] font-semibold text-slate-950 no-underline"
            style={{ background: accentHex }}
          >
            <ExternalLink size={12} />
            <span>Open OpenDKG Workspace</span>
          </a>
          <button
            type="button"
            disabled={checking}
            onClick={() => void checkWiki()}
            className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-[var(--border-subtle)] px-2.5 py-1.5 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <RefreshCw size={11} className={checking ? 'animate-spin' : ''} />
            <span>Re-check</span>
          </button>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-black/20 p-0.5">
              {(['windows', 'macos', 'linux'] as const).map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => {
                    setOs(item);
                    setCopied(false);
                  }}
                  className="cursor-pointer rounded-md px-2 py-0.5 text-[10px] font-semibold transition-colors"
                  style={{
                    background: os === item ? accentHex : 'transparent',
                    color: os === item ? '#020617' : 'var(--text-secondary)',
                  }}
                >
                  {WIKI_INSTALLERS[item].label}
                </button>
              ))}
            </div>
            <span className="text-[10px] text-[var(--text-muted)]">
              Auto-detected: {cfg.label} ({cfg.shellName})
            </span>
          </div>

          <div
            className="rounded-xl border border-[var(--border-subtle)] bg-black/30 px-2.5 py-1.5 font-mono text-[10px] text-[var(--text-primary)] break-all select-all"
            title={`Run in ${cfg.shellName}`}
          >
            {cfg.command}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void copyCommand()}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-3 py-1.5 text-[11px] font-semibold text-slate-950"
              style={{ background: accentHex }}
            >
              {copied ? <Check size={12} /> : <Copy size={12} />}
              <span>{copied ? `Copied (${cfg.shellName})` : 'Copy 1-Shot Wiki Installer'}</span>
            </button>
            <a
              href={WIKI_REPO_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--text-primary)] no-underline hover:bg-white/5"
            >
              <ExternalLink size={11} />
              <span>OpenDKG/DKG-Wiki</span>
            </a>
            <button
              type="button"
              disabled={checking}
              onClick={() => void checkWiki()}
              className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-[var(--border-subtle)] px-2.5 py-1.5 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <RefreshCw size={11} className={checking ? 'animate-spin' : ''} />
              <span>Re-check</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
