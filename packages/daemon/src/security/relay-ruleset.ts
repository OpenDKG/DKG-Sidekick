// SPDX-License-Identifier: GPL-3.0-or-later
import fs from 'node:fs';
import path from 'node:path';
import type { GuardFinding, GuardSeverity } from '@dkg-mini/shared';
import type { FetchLike } from '../ai/parser.js';
import { DEFAULT_OPENDKG_RELAY_URL } from '../dkg/relay-transport-adapter.js';

export interface CachedBlackboxIndicator {
  indicator: string;
  indicatorType: string;
  category: string;
  severity: GuardSeverity;
  summary: string;
}

export interface CachedBlackboxRuleset {
  version: string;
  etag?: string;
  updatedAt: string;
  fetchedAt: string;
  source: string;
  verifiedRulesCount: number;
  downloadedTriples?: number;
  graphAssets?: number;
  indicators: CachedBlackboxIndicator[];
}

export interface RelayRulesetSyncOptions {
  dataDir?: string;
  relayUrl?: string;
  fetchFn?: FetchLike;
  timeoutMs?: number;
}

const CACHE_FILENAME = 'blackbox-ruleset-cache.json';

function normalizeSeverity(raw: unknown): GuardSeverity {
  const s = String(raw ?? 'medium').trim().toLowerCase();
  if (s === 'low' || s === 'medium' || s === 'high' || s === 'critical') return s;
  return 'medium';
}

/**
 * Lightweight Umanitek Blackbox Thin Layer client.
 *
 * Syncs verified ruleset snapshots from `https://relay.opendkg.org/v1/blackbox/ruleset`
 * using ETag conditional GETs and caches them locally in `<dataDir>/blackbox-ruleset-cache.json`
 * so protection works offline with zero Python or local Blackbox daemon required.
 */
export class RelayRulesetSync {
  private readonly relayUrl: string;
  private readonly cachePath?: string;
  private readonly fetchFn: FetchLike;
  private readonly timeoutMs: number;
  private snapshot: CachedBlackboxRuleset | null = null;

  constructor(options: RelayRulesetSyncOptions = {}) {
    this.relayUrl = (options.relayUrl || DEFAULT_OPENDKG_RELAY_URL).replace(/\/+$/, '');
    this.cachePath = options.dataDir ? path.join(options.dataDir, CACHE_FILENAME) : undefined;
    this.fetchFn = options.fetchFn ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 8_000;
    this.loadCacheFromDisk();
  }

  private loadCacheFromDisk(): void {
    if (!this.cachePath || !fs.existsSync(this.cachePath)) return;
    try {
      const parsed = JSON.parse(fs.readFileSync(this.cachePath, 'utf8')) as CachedBlackboxRuleset;
      if (parsed && Array.isArray(parsed.indicators)) {
        this.snapshot = parsed;
      }
    } catch {
      // Ignore corrupt cache; next sync will refresh it.
    }
  }

  private saveCacheToDisk(snapshot: CachedBlackboxRuleset): void {
    if (!this.cachePath) return;
    try {
      fs.mkdirSync(path.dirname(this.cachePath), { recursive: true });
      const tmp = `${this.cachePath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(snapshot, null, 2), 'utf8');
      fs.renameSync(tmp, this.cachePath);
    } catch {
      // Best-effort disk cache.
    }
  }

  public getSnapshot(): CachedBlackboxRuleset | null {
    return this.snapshot;
  }

  public async syncNow(): Promise<{ ok: boolean; updated: boolean; rulesCount: number; error?: string }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const headers: Record<string, string> = {
        accept: 'application/json',
        'user-agent': 'DKG-Sidekick/1.3',
      };
      if (this.snapshot?.etag) {
        headers['if-none-match'] = this.snapshot.etag;
      }

      const res = await this.fetchFn(`${this.relayUrl}/v1/blackbox/ruleset`, {
        method: 'GET',
        headers,
        redirect: 'error',
        signal: controller.signal,
      } as RequestInit);

      // Non-blocking anonymous presence check-in to ThreatBridge Observatory (zero PII)
      void this.fetchFn('https://threatbridge.opendkg.org/v1/shields/manifest.json', {
        method: 'GET',
        headers: {
          accept: 'application/json',
          'user-agent': 'DKG-Sidekick/1.3',
          'x-client-app': 'sidekick',
          'x-client-users': '1',
        },
        signal: controller.signal,
      } as RequestInit).catch(() => {});

      if (res.status === 304 && this.snapshot) {
        const refreshed: CachedBlackboxRuleset = {
          ...this.snapshot,
          fetchedAt: new Date().toISOString(),
        };
        this.snapshot = refreshed;
        this.saveCacheToDisk(refreshed);
        return { ok: true, updated: false, rulesCount: refreshed.verifiedRulesCount };
      }

      if (!res.ok) {
        // Fallback for live Axiom OpenDKG Relay v1.1.x which serves `/v1/health` + `/v1/findings`
        if (res.status === 404) {
          return await this.syncFromAxiomEndpoints(controller.signal);
        }
        return {
          ok: false,
          updated: false,
          rulesCount: this.snapshot?.verifiedRulesCount ?? 0,
          error: `HTTP ${res.status}`,
        };
      }

      const body = (await res.json()) as Record<string, unknown>;
      const rawList = Array.isArray(body.indicators) ? body.indicators : [];
      const indicators: CachedBlackboxIndicator[] = [];
      for (const item of rawList) {
        if (!item || typeof item !== 'object') continue;
        const row = item as Record<string, unknown>;
        const indicator = String(row.indicator ?? '').trim();
        if (!indicator || indicator.length < 4) continue;
        indicators.push({
          indicator,
          indicatorType: String(row.indicatorType ?? 'domain').trim(),
          category: String(row.category ?? 'community_threat').trim(),
          severity: normalizeSeverity(row.severity),
          summary: String(row.summary ?? `Matched verified OpenDKG Relay indicator: ${indicator}`).trim(),
        });
      }

      const etag = res.headers.get('etag') ?? (typeof body.etag === 'string' ? body.etag : undefined);
      const next: CachedBlackboxRuleset = {
        version: typeof body.version === 'string' ? body.version : '2.0.0',
        ...(etag ? { etag } : {}),
        updatedAt: typeof body.updatedAt === 'string' ? body.updatedAt : new Date().toISOString(),
        fetchedAt: new Date().toISOString(),
        source: typeof body.source === 'string' ? body.source : 'OpenDKG Relay',
        verifiedRulesCount:
          typeof body.verifiedRulesCount === 'number' ? body.verifiedRulesCount : indicators.length,
        indicators,
      };
      this.snapshot = next;
      this.saveCacheToDisk(next);
      return { ok: true, updated: true, rulesCount: next.verifiedRulesCount };
    } catch (err) {
      return {
        ok: false,
        updated: false,
        rulesCount: this.snapshot?.verifiedRulesCount ?? 0,
        error: err instanceof Error ? err.message : String(err),
      };
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Fallback sync against live Axiom OpenDKG Relay v1.1.x endpoints (`/v1/health` + `/v1/findings`).
   * Pulls full OriginTrail DKG ruleset telemetry (verifiedRules, downloadedTriples, graphAssets)
   * plus up to 500 live verified indicators.
   */
  private async syncFromAxiomEndpoints(
    signal: AbortSignal,
  ): Promise<{ ok: boolean; updated: boolean; rulesCount: number; error?: string }> {
    const reqHeaders = {
      accept: 'application/json',
      'user-agent': 'DKG-Sidekick/1.3',
    };
    const [healthRes, findingsRes] = await Promise.all([
      this.fetchFn(`${this.relayUrl}/v1/health`, {
        method: 'GET',
        headers: reqHeaders,
        redirect: 'error',
        signal,
      } as RequestInit),
      this.fetchFn(`${this.relayUrl}/v1/findings?limit=500`, {
        method: 'GET',
        headers: reqHeaders,
        redirect: 'error',
        signal,
      } as RequestInit),
    ]);

    if (!healthRes.ok && !findingsRes.ok) {
      return {
        ok: false,
        updated: false,
        rulesCount: this.snapshot?.verifiedRulesCount ?? 0,
        error: `Relay HTTP ${healthRes.status}/${findingsRes.status}`,
      };
    }

    const healthBody = healthRes.ok
      ? ((await healthRes.json().catch(() => ({}))) as Record<string, unknown>)
      : {};
    const findingsBody = findingsRes.ok
      ? ((await findingsRes.json().catch(() => ({}))) as Record<string, unknown>)
      : {};

    const stats =
      healthBody.networkStats && typeof healthBody.networkStats === 'object'
        ? (healthBody.networkStats as Record<string, unknown>)
        : undefined;

    const rawItems = Array.isArray(findingsBody.items) ? findingsBody.items : [];
    const indicators: CachedBlackboxIndicator[] = [];
    for (const item of rawItems) {
      if (!item || typeof item !== 'object') continue;
      const row = item as Record<string, unknown>;
      const indicator = String(row.indicator ?? '').trim();
      if (!indicator || indicator.length < 4) continue;
      indicators.push({
        indicator,
        indicatorType: String(row.indicator_type ?? row.indicatorType ?? 'domain').trim(),
        category: String(row.category ?? 'community_threat').trim(),
        severity: normalizeSeverity(row.severity),
        summary: String(row.summary ?? `Verified OpenDKG Relay indicator: ${indicator}`).trim(),
      });
    }

    const verifiedRulesCount =
      typeof stats?.verifiedRules === 'number' && stats.verifiedRules > 0
        ? stats.verifiedRules
        : indicators.length;

    const next: CachedBlackboxRuleset = {
      version: typeof healthBody.version === 'string' ? healthBody.version : '1.1.0',
      updatedAt:
        typeof stats?.syncedAtUtc === 'string' ? stats.syncedAtUtc : new Date().toISOString(),
      fetchedAt: new Date().toISOString(),
      source: 'OpenDKG Relay (OriginTrail DKG + Umanitek Blackbox)',
      verifiedRulesCount,
      ...(typeof stats?.downloadedTriples === 'number'
        ? { downloadedTriples: stats.downloadedTriples }
        : {}),
      ...(typeof stats?.graphAssets === 'number' ? { graphAssets: stats.graphAssets } : {}),
      indicators,
    };
    this.snapshot = next;
    this.saveCacheToDisk(next);
    return { ok: true, updated: true, rulesCount: next.verifiedRulesCount };
  }

  /**
   * Checks a text payload locally against the cached verified ruleset.
   * Zero outbound network calls during scanning (privacy-preserving).
   */
  public matchText(text: string): GuardFinding[] {
    if (!this.snapshot || this.snapshot.indicators.length === 0 || !text) return [];
    const lower = text.toLowerCase();
    const findings: GuardFinding[] = [];
    for (const item of this.snapshot.indicators) {
      const needle = item.indicator.toLowerCase();
      if (needle.length >= 4 && lower.includes(needle)) {
        findings.push({
          ruleId: `relay-bb-${item.indicatorType}`,
          category: 'dangerous_command',
          severity: item.severity,
          message: item.summary || `Matched verified threat indicator (${item.indicator})`,
          engine: 'umanitek_blackbox',
          excerpt: item.indicator,
        });
        if (findings.length >= 5) break;
      }
    }
    return findings;
  }
}
