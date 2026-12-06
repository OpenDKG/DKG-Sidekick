// SPDX-License-Identifier: GPL-3.0-or-later
import type { UnifiedMessageEnvelope } from '@dkg-mini/shared';
import type { FetchLike } from '../ai/parser.js';
import type { DkgQuad } from './rdf.js';
import type { IDkgTransportAdapter, PolledP2pMessage } from './transport-adapter.js';

export const DEFAULT_OPENDKG_RELAY_URL = 'https://relay.opendkg.org';

export interface RelayHealthSnapshot {
  ok: boolean;
  relayUrl: string;
  service?: string;
  version?: string;
  findingsCount?: number;
  verifiedRules?: number;
  downloadedTriples?: number;
  graphAssets?: number;
  checkedAt: string;
  error?: string;
}

export interface CloudflareRelayTransportOptions {
  relayUrl?: string;
  /** Local actor / peer identifier (typically `self.actorId` or `self.dkgPeerId`). */
  getLocalActorId: () => string;
  authToken?: string;
  fetchFn?: FetchLike;
  timeoutMs?: number;
}

function assertSafeRelayUrl(rawUrl: string): string {
  const parsed = new URL(rawUrl.trim());
  const isLoopback =
    parsed.hostname === '127.0.0.1' ||
    parsed.hostname === 'localhost' ||
    parsed.hostname === '::1' ||
    parsed.hostname === '[::1]';
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLoopback)) {
    throw new Error(`OpenDKG Relay URL must use https:// (or loopback http:// for dev): ${rawUrl}`);
  }
  return parsed.toString().replace(/\/+$/, '');
}

/**
 * Zero-knowledge Cloudflare Relay transport implementing {@link IDkgTransportAdapter}.
 *
 * All DMs, group messages, key grants, and agent handoffs are already signed (Ed25519)
 * and encrypted (AES-256-GCM / X25519) by `V10MessagingService` before reaching this layer.
 * The relay only routes opaque ciphertexts and bridges opt-in anchoring to OriginTrail DKG.
 */
export class CloudflareRelayTransportAdapter implements IDkgTransportAdapter {
  public readonly relayUrl: string;
  private readonly getLocalActorId: () => string;
  private readonly authToken?: string;
  private readonly fetchFn: FetchLike;
  private readonly timeoutMs: number;
  private lastHealth: RelayHealthSnapshot | null = null;

  constructor(options: CloudflareRelayTransportOptions) {
    this.relayUrl = assertSafeRelayUrl(options.relayUrl || DEFAULT_OPENDKG_RELAY_URL);
    this.getLocalActorId = options.getLocalActorId;
    this.authToken = options.authToken?.trim() || undefined;
    this.fetchFn = options.fetchFn ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 10_000;
  }

  public getLastHealth(): RelayHealthSnapshot | null {
    return this.lastHealth;
  }

  private async requestJson(
    path: string,
    init: { method?: string; body?: unknown; headers?: Record<string, string> } = {},
  ): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const headers: Record<string, string> = {
        accept: 'application/json',
        'user-agent': 'DKG-Sidekick/1.3',
        ...init.headers,
      };
      if (this.authToken) {
        headers.authorization = `Bearer ${this.authToken}`;
      }
      let serializedBody: string | undefined;
      if (init.body !== undefined) {
        headers['content-type'] = 'application/json';
        serializedBody = JSON.stringify(init.body);
      }

      const res = await this.fetchFn(`${this.relayUrl}${path}`, {
        method: init.method ?? 'GET',
        headers,
        body: serializedBody,
        redirect: 'error',
        signal: controller.signal,
      } as RequestInit);

      const text = await res.text();
      let data: Record<string, unknown> = {};
      if (text.trim()) {
        try {
          const parsed = JSON.parse(text) as unknown;
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            data = parsed as Record<string, unknown>;
          }
        } catch {
          data = {};
        }
      }
      return { ok: res.ok, status: res.status, data };
    } finally {
      clearTimeout(timer);
    }
  }

  public async checkHealth(): Promise<RelayHealthSnapshot> {
    const checkedAt = new Date().toISOString();
    try {
      const res = await this.requestJson('/v1/health');
      if (!res.ok || res.data.ok !== true) {
        this.lastHealth = {
          ok: false,
          relayUrl: this.relayUrl,
          checkedAt,
          error: `HTTP ${res.status}`,
        };
        return this.lastHealth;
      }
      const stats =
        res.data.networkStats && typeof res.data.networkStats === 'object'
          ? (res.data.networkStats as Record<string, unknown>)
          : undefined;
      this.lastHealth = {
        ok: true,
        relayUrl: this.relayUrl,
        service: typeof res.data.service === 'string' ? res.data.service : 'opendkg-relay',
        version: typeof res.data.version === 'string' ? res.data.version : undefined,
        findingsCount: typeof res.data.findingsCount === 'number' ? res.data.findingsCount : 0,
        verifiedRules: typeof stats?.verifiedRules === 'number' ? stats.verifiedRules : undefined,
        downloadedTriples:
          typeof stats?.downloadedTriples === 'number' ? stats.downloadedTriples : undefined,
        graphAssets: typeof stats?.graphAssets === 'number' ? stats.graphAssets : undefined,
        checkedAt,
      };
      return this.lastHealth;
    } catch (err) {
      this.lastHealth = {
        ok: false,
        relayUrl: this.relayUrl,
        checkedAt,
        error: err instanceof Error ? err.message : String(err),
      };
      return this.lastHealth;
    }
  }

  public async getLocalPeerId(): Promise<string | undefined> {
    const actorId = this.getLocalActorId().trim();
    return actorId || undefined;
  }

  public async connectPeer(_peerIdOrMultiaddr: string): Promise<void> {
    // Stateless HTTPS relay requires no direct libp2p dial; peers address each other by actorId/peerId.
  }

  public async sendP2pEnvelope(
    toPeerId: string,
    envelope: UnifiedMessageEnvelope,
    opts?: { contextGraphId?: string },
  ): Promise<{ accepted: boolean; remoteId?: string }> {
    const fromPeerId = this.getLocalActorId().trim();
    if (!fromPeerId) {
      throw new Error('Local actor identity is not initialized');
    }
    const res = await this.requestJson('/v1/relay/envelopes', {
      method: 'POST',
      body: {
        toPeerId: toPeerId.trim(),
        fromPeerId,
        text: JSON.stringify(envelope),
        ...(opts?.contextGraphId ? { contextGraphId: opts.contextGraphId } : {}),
      },
    });
    if (!res.ok) {
      throw new Error(String(res.data.error ?? `OpenDKG Relay send failed (HTTP ${res.status})`));
    }
    return {
      accepted: true,
      ...(typeof res.data.id === 'string' || typeof res.data.id === 'number'
        ? { remoteId: String(res.data.id) }
        : {}),
    };
  }

  public async pollP2pEnvelopes(
    opts: {
      peer?: string;
      since?: number;
      sinceId?: number;
      limit?: number;
      direction?: 'in' | 'out';
      order?: 'asc' | 'desc';
    } = {},
  ): Promise<PolledP2pMessage[]> {
    const localPeer = this.getLocalActorId().trim();
    if (!localPeer) return [];

    const params = new URLSearchParams({ peer: localPeer });
    if (opts.sinceId !== undefined) params.set('sinceId', String(opts.sinceId));
    if (opts.limit !== undefined) params.set('limit', String(opts.limit));

    const res = await this.requestJson(`/v1/relay/envelopes?${params.toString()}`);
    if (!res.ok) return [];
    const items = Array.isArray(res.data.items) ? res.data.items : [];
    const out: PolledP2pMessage[] = [];
    for (const raw of items) {
      if (!raw || typeof raw !== 'object') continue;
      const row = raw as Record<string, unknown>;
      const fromPeerId = String(row.fromPeerId ?? '').trim();
      const text = typeof row.text === 'string' ? row.text : '';
      if (!fromPeerId || !text) continue;
      if (opts.peer && fromPeerId !== opts.peer) continue;
      out.push({
        ...(typeof row.id === 'number' ? { id: row.id } : {}),
        fromPeerId,
        text,
        ...(typeof row.timestamp === 'string' ? { timestamp: row.timestamp } : {}),
      });
    }
    return out;
  }

  public async createPrivateContextGraph(
    contextGraphId: string,
    name: string,
    description: string,
    allowedPeers?: string[],
  ): Promise<{ contextGraphId: string }> {
    const res = await this.requestJson('/v1/relay/graphs', {
      method: 'POST',
      body: {
        contextGraphId,
        name,
        description,
        allowedPeers: allowedPeers ?? [],
      },
    });
    if (!res.ok) {
      throw new Error(
        String(res.data.error ?? `OpenDKG Relay graph create failed (HTTP ${res.status})`),
      );
    }
    return { contextGraphId };
  }

  public async subscribeContextGraph(_contextGraphId: string): Promise<void> {
    // Polled on-demand via SWM asset routes.
  }

  public async addContextGraphPeer(_contextGraphId: string, _peerId: string): Promise<void> {
    // Peer authorization is enforced cryptographically via X25519-sealed group keys.
  }

  public async removeContextGraphPeer(_contextGraphId: string, _peerId: string): Promise<void> {
    // Removal rotates the AES-256-GCM group key locally in V10MessagingService.
  }

  public async publishSwmQuads(
    contextGraphId: string,
    assetName: string,
    quads: DkgQuad[],
  ): Promise<{ assetUri: string; swmShared: boolean }> {
    const res = await this.requestJson(
      `/v1/relay/swm/${encodeURIComponent(contextGraphId)}/assets/${encodeURIComponent(assetName)}`,
      {
        method: 'POST',
        body: { quads },
      },
    );
    if (!res.ok) {
      throw new Error(
        String(res.data.error ?? `OpenDKG Relay SWM publish failed (HTTP ${res.status})`),
      );
    }
    return {
      assetUri:
        typeof res.data.assetUri === 'string'
          ? res.data.assetUri
          : `swm://${contextGraphId}/${assetName}`,
      swmShared: res.data.swmShared !== false,
    };
  }

  public async readSwmAssetQuads(contextGraphId: string, assetName: string): Promise<DkgQuad[]> {
    const res = await this.requestJson(
      `/v1/relay/swm/${encodeURIComponent(contextGraphId)}/assets/${encodeURIComponent(assetName)}`,
    );
    if (!res.ok || !Array.isArray(res.data.quads)) return [];
    const out: DkgQuad[] = [];
    for (const raw of res.data.quads) {
      if (!raw || typeof raw !== 'object') continue;
      const q = raw as Record<string, unknown>;
      if (
        typeof q.subject === 'string' &&
        typeof q.predicate === 'string' &&
        typeof q.object === 'string'
      ) {
        out.push({
          subject: q.subject,
          predicate: q.predicate,
          object: q.object,
          graph: typeof q.graph === 'string' ? q.graph : '',
        });
      }
    }
    return out;
  }

  public async anchorSwmAssetToVm(
    contextGraphId: string,
    assetName: string,
  ): Promise<{ ual?: string; jobId?: string }> {
    const res = await this.requestJson('/v1/relay/vm/anchor', {
      method: 'POST',
      body: { contextGraphId, assetName },
    });
    if (!res.ok) {
      throw new Error(
        String(res.data.error ?? `OpenDKG Relay VM anchor failed (HTTP ${res.status})`),
      );
    }
    return {
      ...(typeof res.data.ual === 'string' ? { ual: res.data.ual } : {}),
      ...(typeof res.data.jobId === 'string' ? { jobId: res.data.jobId } : {}),
    };
  }
}

/**
 * Dynamic transport switcher: uses Cloudflare Relay by default (`cloud-relay`)
 * and transparently switches to `HttpDkgTransportAdapter` when the user enables
 * a local or BYO remote DKG v10 node in Advanced settings.
 */
export class HybridDkgTransportAdapter implements IDkgTransportAdapter {
  constructor(
    private readonly getMode: () => 'cloud-relay' | 'byo-remote' | 'local-node',
    private readonly relayAdapter: CloudflareRelayTransportAdapter,
    private readonly nodeAdapter: IDkgTransportAdapter,
  ) {}

  private active(): IDkgTransportAdapter {
    return this.getMode() === 'cloud-relay' ? this.relayAdapter : this.nodeAdapter;
  }

  public getLocalPeerId(): Promise<string | undefined> {
    return this.active().getLocalPeerId();
  }
  public connectPeer(peerIdOrMultiaddr: string): Promise<void> {
    return this.active().connectPeer(peerIdOrMultiaddr);
  }
  public sendP2pEnvelope(
    toPeerId: string,
    envelope: UnifiedMessageEnvelope,
    opts?: { contextGraphId?: string },
  ): Promise<{ accepted: boolean; remoteId?: string }> {
    return this.active().sendP2pEnvelope(toPeerId, envelope, opts);
  }
  public pollP2pEnvelopes(opts?: {
    peer?: string;
    since?: number;
    sinceId?: number;
    limit?: number;
    direction?: 'in' | 'out';
    order?: 'asc' | 'desc';
  }): Promise<PolledP2pMessage[]> {
    return this.active().pollP2pEnvelopes(opts);
  }
  public createPrivateContextGraph(
    contextGraphId: string,
    name: string,
    description: string,
    allowedPeers?: string[],
  ): Promise<{ contextGraphId: string }> {
    return this.active().createPrivateContextGraph(contextGraphId, name, description, allowedPeers);
  }
  public subscribeContextGraph(contextGraphId: string): Promise<void> {
    return this.active().subscribeContextGraph(contextGraphId);
  }
  public addContextGraphPeer(contextGraphId: string, peerId: string): Promise<void> {
    return this.active().addContextGraphPeer(contextGraphId, peerId);
  }
  public removeContextGraphPeer(contextGraphId: string, peerId: string): Promise<void> {
    return this.active().removeContextGraphPeer(contextGraphId, peerId);
  }
  public publishSwmQuads(
    contextGraphId: string,
    assetName: string,
    quads: DkgQuad[],
  ): Promise<{ assetUri: string; swmShared: boolean }> {
    return this.active().publishSwmQuads(contextGraphId, assetName, quads);
  }
  public readSwmAssetQuads(contextGraphId: string, assetName: string): Promise<DkgQuad[]> {
    return this.active().readSwmAssetQuads(contextGraphId, assetName);
  }
  public anchorSwmAssetToVm(
    contextGraphId: string,
    assetName: string,
  ): Promise<{ ual?: string; jobId?: string }> {
    return this.active().anchorSwmAssetToVm(contextGraphId, assetName);
  }
}
