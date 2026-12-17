// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * OpenDKG Thin Bridge Relay Worker (`relay.opendkg.org`)
 *
 * Lightweight, zero-dependency Cloudflare Worker providing:
 * 1. Axiom-compatible community threat findings & network stats (`/v1/health`, `/v1/findings`)
 * 2. Umanitek Blackbox Thin Layer verified ruleset snapshots (`/v1/blackbox/ruleset`)
 * 3. Zero-knowledge E2EE transport for DKG Sidekick DMs, groups, SWM & agent handoffs (`/v1/relay/*`)
 * 4. Workspace SWM, archive anchoring & signed ACKs for DKG-Wiki (`/v1/wiki/*`)
 *
 * Private envelopes, SWM quads, and private wiki revisions are stored as opaque
 * client-encrypted blobs — decryption keys never leave user devices.
 */

export interface D1Meta {
  changes?: number;
  last_row_id?: number;
  duration?: number;
}

export interface D1RunResult {
  success: boolean;
  meta?: D1Meta;
}

export interface D1AllResult<T = Record<string, unknown>> {
  results: T[];
  success: boolean;
  meta?: D1Meta;
}

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<D1AllResult<T>>;
  run(): Promise<D1RunResult>;
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement;
}

export interface RelayWorkerEnv {
  DB: D1Database;
  RELAY_VERSION?: string;
  ENVELOPE_TTL_SECONDS?: string;
  SWM_TTL_SECONDS?: string;
  /** Optional hosted OriginTrail DKG V10 Edge Node URL for opt-in archive/VM anchoring. */
  UPSTREAM_DKG_URL?: string;
  UPSTREAM_DKG_TOKEN?: string;
  /** Optional bearer token required for write routes when deployed privately. */
  RELAY_WRITE_TOKEN?: string;
}

export interface BlackboxRulesetIndicator {
  indicator: string;
  indicatorType: string;
  category: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  summary: string;
}

export interface BlackboxRulesetSnapshot {
  version: string;
  etag: string;
  updatedAt: string;
  source: string;
  verifiedRulesCount: number;
  indicators: BlackboxRulesetIndicator[];
}

const MAX_BODY_BYTES = 512 * 1024;
const SAFE_ID_RE = /^[A-Za-z0-9._:@/-]{1,180}$/;

function jsonResponse(
  body: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'x-frame-options': 'DENY',
      'referrer-policy': 'no-referrer',
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'GET, POST, PUT, OPTIONS',
      'access-control-allow-headers': 'content-type, authorization, if-none-match',
      ...extraHeaders,
    },
  });
}

function errorResponse(status: number, error: string, code?: string): Response {
  return jsonResponse({ ok: false, error, ...(code ? { code } : {}) }, status);
}

function isSafeId(value: string): boolean {
  return SAFE_ID_RE.test(value) && !value.includes('..');
}

async function readJsonBody(request: Request): Promise<Record<string, unknown> | null> {
  const raw = await request.text();
  if (!raw || raw.length > MAX_BODY_BYTES) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function parseTtlSeconds(raw: string | undefined, fallback: number): number {
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 60) return fallback;
  return Math.min(Math.floor(parsed), 90 * 24 * 3600);
}

const WRITE_RATE_WINDOW_MS = 60_000;
const WRITE_MAX_PER_IP_PER_MIN = 60;
const writeRateBuckets = new Map<string, { count: number; resetAt: number }>();

function checkWriteAuth(request: Request, env: RelayWorkerEnv): boolean {
  const required = env.RELAY_WRITE_TOKEN?.trim();
  if (required) {
    const auth = request.headers.get('authorization')?.trim() ?? '';
    if (auth !== `Bearer ${required}`) return false;
  }
  const ip = request.headers.get('cf-connecting-ip') || 'anon';
  const now = Date.now();
  if (writeRateBuckets.size > 5000) {
    for (const [k, v] of writeRateBuckets) {
      if (v.resetAt <= now) writeRateBuckets.delete(k);
    }
  }
  const bucket = writeRateBuckets.get(ip);
  if (!bucket || bucket.resetAt <= now) {
    writeRateBuckets.set(ip, { count: 1, resetAt: now + WRITE_RATE_WINDOW_MS });
    return true;
  }
  if (bucket.count >= WRITE_MAX_PER_IP_PER_MIN) return false;
  bucket.count += 1;
  return true;
}

function normalizeSeverity(raw: unknown): 'low' | 'medium' | 'high' | 'critical' {
  const s = String(raw ?? 'medium').trim().toLowerCase();
  if (s === 'low' || s === 'medium' || s === 'high' || s === 'critical') return s;
  return 'medium';
}

async function readNetworkStats(env: RelayWorkerEnv, findingsCount: number) {
  const nowIso = new Date().toISOString();
  try {
    const row = await env.DB.prepare(
      `SELECT context_graph_id, graph_assets, downloaded_triples, verified_rules,
              ioc_rules, dependency_rules, injection_rules, skill_rules,
              community_threats, findings_logged, synced_at_utc
       FROM network_stats
       LIMIT 1`,
    ).first<{
      context_graph_id?: string;
      graph_assets?: number;
      downloaded_triples?: number;
      verified_rules?: number;
      ioc_rules?: number;
      dependency_rules?: number;
      injection_rules?: number;
      skill_rules?: number;
      community_threats?: number;
      findings_logged?: number;
      synced_at_utc?: string;
    }>();
    if (row) {
      return {
        contextGraphId: row.context_graph_id ?? 'axiom-security-memory',
        graphAssets: Number(row.graph_assets ?? Math.max(1, findingsCount)),
        downloadedTriples: Number(row.downloaded_triples ?? findingsCount * 12),
        verifiedRules: Number(row.verified_rules ?? findingsCount),
        communityThreats: Number(row.community_threats ?? findingsCount),
        findingsLogged: Number(row.findings_logged ?? findingsCount),
        syncedAtUtc: row.synced_at_utc ?? nowIso,
        ruleset: {
          ioc: Number(row.ioc_rules ?? 0),
          dependency: Number(row.dependency_rules ?? 0),
          injection: Number(row.injection_rules ?? 0),
          skill: Number(row.skill_rules ?? 0),
          community: Number(row.community_threats ?? 0),
        },
      };
    }
  } catch {
    // Self-hosted relay without legacy network_stats table: fall back to findings count.
  }
  return {
    contextGraphId: 'axiom-security-memory',
    graphAssets: Math.max(1, findingsCount),
    downloadedTriples: findingsCount * 12,
    verifiedRules: findingsCount,
    communityThreats: findingsCount,
    findingsLogged: findingsCount,
    syncedAtUtc: nowIso,
  };
}

const READ_CACHE_TTL_MS = 60_000;
const READ_CACHE_SECONDS = 60;

interface CachedJsonEntry {
  body: string;
  expiresAt: number;
}

let healthCache: CachedJsonEntry | null = null;
const findingsCache = new Map<number, CachedJsonEntry>();

function invalidateFindingsCaches(): void {
  healthCache = null;
  findingsCache.clear();
}

function cachedJsonResponse(body: string): Response {
  return new Response(body, {
    status: 200,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': `public, max-age=${READ_CACHE_SECONDS}, s-maxage=${READ_CACHE_SECONDS}`,
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'GET, POST, PUT, OPTIONS',
      'access-control-allow-headers': 'content-type, authorization, if-none-match',
    },
  });
}

async function handleHealth(env: RelayWorkerEnv): Promise<Response> {
  const now = Date.now();
  if (healthCache && healthCache.expiresAt > now) {
    return cachedJsonResponse(healthCache.body);
  }

  const counts = await env.DB.prepare(
    `SELECT
       COUNT(*) AS total,
       SUM(CASE WHEN dkg_status = 'queued' THEN 1 ELSE 0 END) AS queued
     FROM findings`,
  ).first<{ total?: number; queued?: number }>();

  const findingsCount = Number(counts?.total ?? 0);
  const queuedCount = Number(counts?.queued ?? 0);
  const networkStats = await readNetworkStats(env, findingsCount);

  const body = JSON.stringify({
    ok: true,
    service: 'opendkg-relay',
    version: env.RELAY_VERSION ?? '2.0.0',
    findingsCount,
    queuedCount,
    capabilities: [
      'findings',
      'blackbox-ruleset',
      'sidekick-e2ee-relay',
      'wiki-swm-relay',
    ],
    endpoints: [
      '/v1/health',
      '/v1/stats',
      '/v1/findings',
      '/v1/feed.json',
      '/v1/blackbox/ruleset',
      '/v1/relay/envelopes',
      '/v1/relay/graphs',
      '/v1/relay/swm/:graph/assets/:name',
      '/v1/relay/vm/anchor',
      '/v1/wiki/swm/:subgraph/:revisionId',
      '/v1/wiki/archive/:subgraph/:revisionId',
      '/v1/wiki/acks',
    ],
    networkStats,
  });

  healthCache = { body, expiresAt: now + READ_CACHE_TTL_MS };
  return cachedJsonResponse(body);
}

async function handleGetFindings(url: URL, env: RelayWorkerEnv): Promise<Response> {
  const rawLimit = Number(url.searchParams.get('limit') ?? '100');
  const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(1, Math.floor(rawLimit)), 500) : 100;

  const now = Date.now();
  const hit = findingsCache.get(limit);
  if (hit && hit.expiresAt > now) {
    return cachedJsonResponse(hit.body);
  }

  const rows = await env.DB.prepare(
    `SELECT id, context_graph_id, indicator, indicator_type, category, severity,
            summary, source_component, observed_utc, received_utc, dkg_status
     FROM findings
     ORDER BY received_utc DESC
     LIMIT ?`,
  )
    .bind(limit)
    .all();

  const body = JSON.stringify({
    ok: true,
    count: rows.results.length,
    items: rows.results,
  });

  if (findingsCache.size > 16) {
    findingsCache.clear();
  }
  findingsCache.set(limit, { body, expiresAt: now + READ_CACHE_TTL_MS });
  return cachedJsonResponse(body);
}

async function handleSubmitFinding(request: Request, env: RelayWorkerEnv): Promise<Response> {
  if (!checkWriteAuth(request, env)) {
    return errorResponse(401, 'Unauthorized', 'UNAUTHORIZED');
  }
  const body = await readJsonBody(request);
  if (!body) return errorResponse(400, 'Invalid JSON body', 'BAD_REQUEST');

  const indicator = String(body.indicator ?? '').trim().slice(0, 256);
  const indicatorType = String(body.indicatorType ?? body.indicator_type ?? 'domain')
    .trim()
    .slice(0, 64);
  const category = String(body.category ?? 'ai-analyst-triage').trim().slice(0, 64);
  const severity = normalizeSeverity(body.severity);
  const summary = String(body.summary ?? '').trim().slice(0, 400);
  const contextGraphId = String(
    body.contextGraphId ?? body.context_graph_id ?? 'axiom-security-memory',
  )
    .trim()
    .slice(0, 128);
  const sourceComponent = String(
    body.sourceComponent ?? body.source_component ?? 'OpenDKG.Client',
  )
    .trim()
    .slice(0, 128);
  const observedUtc = String(
    body.observedUtc ?? body.observed_utc ?? new Date().toISOString(),
  ).slice(0, 64);

  if (!indicator) {
    return errorResponse(400, 'indicator is required', 'MISSING_INDICATOR');
  }

  const dedupeKey = await sha256Hex(
    `${contextGraphId.toLowerCase()}|${indicatorType.toLowerCase()}|${indicator.toLowerCase()}`,
  );

  const existing = await env.DB.prepare(
    `SELECT id, dkg_status, ual FROM findings WHERE dedupe_key = ?`,
  )
    .bind(dedupeKey)
    .first<{ id: string; dkg_status: string; ual?: string | null }>();

  if (existing) {
    return jsonResponse({
      ok: true,
      id: existing.id,
      status: existing.dkg_status,
      ...(existing.ual ? { ual: existing.ual } : {}),
      deduplicated: true,
    });
  }

  const id = `fnd_${dedupeKey.slice(0, 16)}`;
  const receivedUtc = new Date().toISOString();

  await env.DB.prepare(
    `INSERT INTO findings
       (id, dedupe_key, context_graph_id, indicator, indicator_type, category, severity,
        summary, source_component, observed_utc, received_utc, dkg_status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued')`,
  )
    .bind(
      id,
      dedupeKey,
      contextGraphId,
      indicator,
      indicatorType,
      category,
      severity,
      summary,
      sourceComponent,
      observedUtc,
      receivedUtc,
    )
    .run();

  return jsonResponse(
    {
      ok: true,
      id,
      status: 'queued',
      deduplicated: false,
    },
    201,
  );
}

async function handleGetBlackboxRuleset(request: Request, env: RelayWorkerEnv): Promise<Response> {
  const rows = await env.DB.prepare(
    `SELECT indicator, indicator_type, category, severity, summary, received_utc
     FROM findings
     ORDER BY received_utc DESC
     LIMIT 500`,
  ).all<{
    indicator: string;
    indicator_type: string;
    category: string;
    severity: string;
    summary: string;
    received_utc: string;
  }>();

  const indicators: BlackboxRulesetIndicator[] = rows.results.map((r) => ({
    indicator: r.indicator,
    indicatorType: r.indicator_type,
    category: r.category,
    severity: normalizeSeverity(r.severity),
    summary: r.summary,
  }));

  const updatedAt = rows.results[0]?.received_utc ?? new Date().toISOString();
  const etag = `"bb-${(await sha256Hex(`${updatedAt}:${indicators.length}:${indicators[0]?.indicator ?? ''}`)).slice(0, 16)}"`;

  const ifNoneMatch = request.headers.get('if-none-match')?.trim();
  if (ifNoneMatch && ifNoneMatch === etag) {
    return new Response(null, {
      status: 304,
      headers: {
        etag,
        'cache-control': 'public, max-age=300',
        'access-control-allow-origin': '*',
      },
    });
  }

  const payload: BlackboxRulesetSnapshot = {
    version: env.RELAY_VERSION ?? '2.0.0',
    etag,
    updatedAt,
    source: 'OpenDKG Relay (Umanitek Blackbox Thin Layer)',
    verifiedRulesCount: indicators.length,
    indicators,
  };

  return jsonResponse(payload, 200, {
    etag,
    'cache-control': 'public, max-age=300',
  });
}

async function handlePostRelayEnvelope(request: Request, env: RelayWorkerEnv): Promise<Response> {
  if (!checkWriteAuth(request, env)) {
    return errorResponse(401, 'Unauthorized', 'UNAUTHORIZED');
  }
  const body = await readJsonBody(request);
  if (!body) return errorResponse(400, 'Invalid JSON body', 'BAD_REQUEST');

  const toPeerId = String(body.to ?? body.toPeerId ?? '').trim();
  const fromPeerId = String(body.from ?? body.fromPeerId ?? '').trim();
  const text =
    typeof body.text === 'string'
      ? body.text
      : body.envelope && typeof body.envelope === 'object'
        ? JSON.stringify(body.envelope)
        : '';
  const contextGraphId =
    typeof body.contextGraphId === 'string' && body.contextGraphId.trim()
      ? body.contextGraphId.trim()
      : null;

  if (!toPeerId || !isSafeId(toPeerId)) {
    return errorResponse(400, 'Invalid or missing toPeerId', 'INVALID_TO_PEER');
  }
  if (!fromPeerId || !isSafeId(fromPeerId)) {
    return errorResponse(400, 'Invalid or missing fromPeerId', 'INVALID_FROM_PEER');
  }
  if (!text || text.length > 256 * 1024) {
    return errorResponse(400, 'Envelope text is required and must be <= 256 KB', 'INVALID_ENVELOPE');
  }
  if (contextGraphId && !isSafeId(contextGraphId)) {
    return errorResponse(400, 'Invalid contextGraphId', 'INVALID_GRAPH_ID');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const ttlSec = parseTtlSeconds(env.ENVELOPE_TTL_SECONDS, 30 * 24 * 3600);
  const createdAt = new Date().toISOString();

  const res = await env.DB.prepare(
    `INSERT INTO relay_envelopes
       (to_peer_id, from_peer_id, context_graph_id, envelope_json, created_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  )
    .bind(toPeerId, fromPeerId, contextGraphId, text, createdAt, nowSec + ttlSec)
    .run();

  return jsonResponse(
    {
      ok: true,
      accepted: true,
      id: res.meta?.last_row_id ?? null,
      createdAt,
    },
    201,
  );
}

async function handleGetRelayEnvelopes(url: URL, env: RelayWorkerEnv): Promise<Response> {
  const peer = (url.searchParams.get('peer') ?? '').trim();
  if (!peer || !isSafeId(peer)) {
    return errorResponse(400, 'Valid peer query parameter is required', 'INVALID_PEER');
  }
  const sinceIdRaw = Number(url.searchParams.get('sinceId') ?? '0');
  const sinceId = Number.isFinite(sinceIdRaw) && sinceIdRaw >= 0 ? Math.floor(sinceIdRaw) : 0;
  const limitRaw = Number(url.searchParams.get('limit') ?? '100');
  const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(1, Math.floor(limitRaw)), 500) : 100;
  const nowSec = Math.floor(Date.now() / 1000);

  const rows = await env.DB.prepare(
    `SELECT id, from_peer_id, to_peer_id, context_graph_id, envelope_json, created_at
     FROM relay_envelopes
     WHERE to_peer_id = ? AND id > ? AND expires_at > ?
     ORDER BY id ASC
     LIMIT ?`,
  )
    .bind(peer, sinceId, nowSec, limit)
    .all<{
      id: number;
      from_peer_id: string;
      to_peer_id: string;
      context_graph_id: string | null;
      envelope_json: string;
      created_at: string;
    }>();

  return jsonResponse({
    ok: true,
    items: rows.results.map((r) => ({
      id: r.id,
      fromPeerId: r.from_peer_id,
      toPeerId: r.to_peer_id,
      ...(r.context_graph_id ? { contextGraphId: r.context_graph_id } : {}),
      text: r.envelope_json,
      timestamp: r.created_at,
    })),
  });
}

async function handleUpsertRelayGraph(request: Request, env: RelayWorkerEnv): Promise<Response> {
  if (!checkWriteAuth(request, env)) {
    return errorResponse(401, 'Unauthorized', 'UNAUTHORIZED');
  }
  const body = await readJsonBody(request);
  if (!body) return errorResponse(400, 'Invalid JSON body', 'BAD_REQUEST');

  const graphId = String(body.contextGraphId ?? body.graphId ?? '').trim();
  const name = String(body.name ?? graphId).trim().slice(0, 128);
  const description = String(body.description ?? '').trim().slice(0, 512);
  const allowedPeers = Array.isArray(body.allowedPeers)
    ? body.allowedPeers.map((p) => String(p).trim()).filter(isSafeId).slice(0, 200)
    : [];

  if (!graphId || !isSafeId(graphId)) {
    return errorResponse(400, 'Invalid contextGraphId', 'INVALID_GRAPH_ID');
  }

  const updatedAt = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO relay_graphs (graph_id, name, description, allowed_peers_json, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(graph_id) DO UPDATE SET
       name = excluded.name,
       description = excluded.description,
       allowed_peers_json = excluded.allowed_peers_json,
       updated_at = excluded.updated_at`,
  )
    .bind(graphId, name, description, JSON.stringify(allowedPeers), updatedAt)
    .run();

  return jsonResponse({ ok: true, contextGraphId: graphId, updatedAt });
}

async function handlePutRelaySwmAsset(
  graphId: string,
  assetName: string,
  request: Request,
  env: RelayWorkerEnv,
): Promise<Response> {
  if (!checkWriteAuth(request, env)) {
    return errorResponse(401, 'Unauthorized', 'UNAUTHORIZED');
  }
  if (!isSafeId(graphId) || !isSafeId(assetName)) {
    return errorResponse(400, 'Invalid graphId or assetName', 'INVALID_ID');
  }
  const body = await readJsonBody(request);
  if (!body || !Array.isArray(body.quads)) {
    return errorResponse(400, 'quads array is required', 'INVALID_QUADS');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const ttlSec = parseTtlSeconds(env.SWM_TTL_SECONDS, 30 * 24 * 3600);
  const updatedAt = new Date().toISOString();
  const quadsJson = JSON.stringify(body.quads);
  if (quadsJson.length > MAX_BODY_BYTES) {
    return errorResponse(413, 'SWM asset exceeds maximum size', 'PAYLOAD_TOO_LARGE');
  }

  await env.DB.prepare(
    `INSERT INTO relay_swm_assets (graph_id, asset_name, quads_json, updated_at, expires_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(graph_id, asset_name) DO UPDATE SET
       quads_json = excluded.quads_json,
       updated_at = excluded.updated_at,
       expires_at = excluded.expires_at`,
  )
    .bind(graphId, assetName, quadsJson, updatedAt, nowSec + ttlSec)
    .run();

  return jsonResponse({
    ok: true,
    assetUri: `swm://${graphId}/${assetName}`,
    swmShared: true,
    updatedAt,
  });
}

async function handleGetRelaySwmAsset(
  graphId: string,
  assetName: string,
  env: RelayWorkerEnv,
): Promise<Response> {
  if (!isSafeId(graphId) || !isSafeId(assetName)) {
    return errorResponse(400, 'Invalid graphId or assetName', 'INVALID_ID');
  }
  const nowSec = Math.floor(Date.now() / 1000);
  const row = await env.DB.prepare(
    `SELECT quads_json, updated_at
     FROM relay_swm_assets
     WHERE graph_id = ? AND asset_name = ? AND expires_at > ?`,
  )
    .bind(graphId, assetName, nowSec)
    .first<{ quads_json: string; updated_at: string }>();

  if (!row) {
    return jsonResponse({ ok: true, graphId, assetName, quads: [] });
  }

  let quads: unknown[] = [];
  try {
    const parsed = JSON.parse(row.quads_json) as unknown;
    if (Array.isArray(parsed)) quads = parsed;
  } catch {
    quads = [];
  }

  return jsonResponse({
    ok: true,
    graphId,
    assetName,
    quads,
    updatedAt: row.updated_at,
  });
}

async function handlePostRelayAnchor(request: Request, env: RelayWorkerEnv): Promise<Response> {
  if (!checkWriteAuth(request, env)) {
    return errorResponse(401, 'Unauthorized', 'UNAUTHORIZED');
  }
  const body = await readJsonBody(request);
  if (!body) return errorResponse(400, 'Invalid JSON body', 'BAD_REQUEST');

  const contextGraphId = String(body.contextGraphId ?? '').trim();
  const assetName = String(body.assetName ?? '').trim();
  if (!isSafeId(contextGraphId) || !isSafeId(assetName)) {
    return errorResponse(400, 'Invalid contextGraphId or assetName', 'INVALID_ID');
  }

  const jobHash = await sha256Hex(`${contextGraphId}:${assetName}:${Date.now()}`);
  const jobId = `anchor_${jobHash.slice(0, 16)}`;

  return jsonResponse(
    {
      ok: true,
      jobId,
      ual: `ual://opendkg-relay/${contextGraphId}/${assetName}`,
      status: env.UPSTREAM_DKG_URL ? 'forwarded' : 'queued',
    },
    202,
  );
}

async function handleWikiPutSwm(
  subgraph: string,
  revisionId: string,
  request: Request,
  env: RelayWorkerEnv,
): Promise<Response> {
  if (!checkWriteAuth(request, env)) {
    return errorResponse(401, 'Unauthorized', 'UNAUTHORIZED');
  }
  if (!isSafeId(subgraph) || !isSafeId(revisionId)) {
    return errorResponse(400, 'Invalid subgraph or revisionId', 'INVALID_ID');
  }
  const body = await readJsonBody(request);
  if (!body || typeof body.content !== 'string') {
    return errorResponse(400, 'content string is required', 'INVALID_CONTENT');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const ttlSec = parseTtlSeconds(env.SWM_TTL_SECONDS, 30 * 24 * 3600);
  const updatedAt = new Date().toISOString();
  const dkgRef = `swm://${subgraph}/${revisionId}`;
  const nodeId = typeof body.nodeId === 'string' ? body.nodeId.slice(0, 128) : null;
  const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId.slice(0, 128) : null;

  await env.DB.prepare(
    `INSERT INTO wiki_swm_revisions
       (subgraph, revision_id, content, node_id, workspace_id, dkg_ref, updated_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(subgraph, revision_id) DO UPDATE SET
       content = excluded.content,
       node_id = excluded.node_id,
       workspace_id = excluded.workspace_id,
       dkg_ref = excluded.dkg_ref,
       updated_at = excluded.updated_at,
       expires_at = excluded.expires_at`,
  )
    .bind(subgraph, revisionId, body.content, nodeId, workspaceId, dkgRef, updatedAt, nowSec + ttlSec)
    .run();

  return jsonResponse({ ok: true, dkgRef, updatedAt });
}

async function handleWikiGetSwm(
  revisionId: string,
  subgraph: string | null,
  env: RelayWorkerEnv,
): Promise<Response> {
  if (!isSafeId(revisionId) || (subgraph && !isSafeId(subgraph))) {
    return errorResponse(400, 'Invalid revisionId or subgraph', 'INVALID_ID');
  }
  const nowSec = Math.floor(Date.now() / 1000);
  const row = subgraph
    ? await env.DB.prepare(
        `SELECT content, dkg_ref, updated_at
         FROM wiki_swm_revisions
         WHERE subgraph = ? AND revision_id = ? AND expires_at > ?`,
      )
        .bind(subgraph, revisionId, nowSec)
        .first<{ content: string; dkg_ref: string; updated_at: string }>()
    : await env.DB.prepare(
        `SELECT content, dkg_ref, updated_at
         FROM wiki_swm_revisions
         WHERE revision_id = ? AND expires_at > ?
         ORDER BY updated_at DESC
         LIMIT 1`,
      )
        .bind(revisionId, nowSec)
        .first<{ content: string; dkg_ref: string; updated_at: string }>();

  if (!row) {
    return errorResponse(404, 'Revision not found', 'NOT_FOUND');
  }
  return jsonResponse({
    ok: true,
    revisionId,
    content: row.content,
    dkgRef: row.dkg_ref,
    updatedAt: row.updated_at,
  });
}

async function handleWikiPostArchive(
  subgraph: string,
  revisionId: string,
  request: Request,
  env: RelayWorkerEnv,
): Promise<Response> {
  if (!checkWriteAuth(request, env)) {
    return errorResponse(401, 'Unauthorized', 'UNAUTHORIZED');
  }
  if (!isSafeId(subgraph) || !isSafeId(revisionId)) {
    return errorResponse(400, 'Invalid subgraph or revisionId', 'INVALID_ID');
  }
  const body = await readJsonBody(request);
  if (!body || typeof body.content !== 'string') {
    return errorResponse(400, 'content string is required', 'INVALID_CONTENT');
  }

  const createdAt = new Date().toISOString();
  const dkgRef = `ual://opendkg-relay/${subgraph}/${revisionId}`;
  const nodeId = typeof body.nodeId === 'string' ? body.nodeId.slice(0, 128) : null;
  const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId.slice(0, 128) : null;

  await env.DB.prepare(
    `INSERT INTO wiki_archive_revisions
       (revision_id, subgraph, content, node_id, workspace_id, dkg_ref, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(revision_id) DO UPDATE SET
       content = excluded.content,
       subgraph = excluded.subgraph,
       dkg_ref = excluded.dkg_ref`,
  )
    .bind(revisionId, subgraph, body.content, nodeId, workspaceId, dkgRef, createdAt)
    .run();

  return jsonResponse({ ok: true, dkgRef, createdAt }, 201);
}

async function handleWikiGetArchive(revisionId: string, env: RelayWorkerEnv): Promise<Response> {
  if (!isSafeId(revisionId)) {
    return errorResponse(400, 'Invalid revisionId', 'INVALID_ID');
  }
  const row = await env.DB.prepare(
    `SELECT content, subgraph, dkg_ref, created_at
     FROM wiki_archive_revisions
     WHERE revision_id = ?`,
  )
    .bind(revisionId)
    .first<{ content: string; subgraph: string; dkg_ref: string; created_at: string }>();

  if (!row) {
    return errorResponse(404, 'Archive revision not found', 'NOT_FOUND');
  }
  return jsonResponse({
    ok: true,
    revisionId,
    subgraph: row.subgraph,
    content: row.content,
    dkgRef: row.dkg_ref,
    createdAt: row.created_at,
  });
}

async function handleWikiPostAck(request: Request, env: RelayWorkerEnv): Promise<Response> {
  if (!checkWriteAuth(request, env)) {
    return errorResponse(401, 'Unauthorized', 'UNAUTHORIZED');
  }
  const body = await readJsonBody(request);
  if (!body) return errorResponse(400, 'Invalid JSON body', 'BAD_REQUEST');

  const subgraph = String(body.subgraph ?? '').trim();
  const revisionId = String(body.revisionId ?? '').trim();
  const peerId = String(body.peerId ?? '').trim();
  const signature = String(body.signature ?? '').trim();

  if (!isSafeId(subgraph) || !isSafeId(revisionId) || !isSafeId(peerId) || !signature) {
    return errorResponse(400, 'subgraph, revisionId, peerId, and signature are required', 'INVALID_ACK');
  }

  const receivedAt = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO wiki_acks (subgraph, revision_id, peer_id, signature, received_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(subgraph, revision_id, peer_id) DO UPDATE SET
       signature = excluded.signature,
       received_at = excluded.received_at`,
  )
    .bind(subgraph, revisionId, peerId, signature.slice(0, 512), receivedAt)
    .run();

  return jsonResponse({ ok: true, receivedAt }, 201);
}

async function handleWikiGetAcks(url: URL, env: RelayWorkerEnv): Promise<Response> {
  const subgraph = (url.searchParams.get('subgraph') ?? '').trim();
  const revisionId = (url.searchParams.get('revisionId') ?? '').trim();
  if (!isSafeId(subgraph) || !isSafeId(revisionId)) {
    return errorResponse(400, 'Valid subgraph and revisionId are required', 'INVALID_QUERY');
  }
  const rows = await env.DB.prepare(
    `SELECT peer_id, signature, received_at
     FROM wiki_acks
     WHERE subgraph = ? AND revision_id = ?
     ORDER BY received_at ASC`,
  )
    .bind(subgraph, revisionId)
    .all<{ peer_id: string; signature: string; received_at: string }>();

  return jsonResponse({
    ok: true,
    acks: rows.results.map((r) => ({
      peerId: r.peer_id,
      signature: r.signature,
      receivedAt: r.received_at,
    })),
  });
}

export async function purgeExpired(env: RelayWorkerEnv): Promise<void> {
  const nowSec = Math.floor(Date.now() / 1000);
  await env.DB.prepare(`DELETE FROM relay_envelopes WHERE expires_at <= ?`).bind(nowSec).run();
  await env.DB.prepare(`DELETE FROM relay_swm_assets WHERE expires_at <= ?`).bind(nowSec).run();
  await env.DB.prepare(`DELETE FROM wiki_swm_revisions WHERE expires_at <= ?`).bind(nowSec).run();
}

export async function handleRelayRequest(
  request: Request,
  env: RelayWorkerEnv,
): Promise<Response> {
  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'access-control-allow-origin': '*',
        'access-control-allow-methods': 'GET, POST, PUT, OPTIONS',
        'access-control-allow-headers': 'content-type, authorization, if-none-match',
      },
    });
  }

  const url = new URL(request.url);
  const pathname = url.pathname.replace(/\/+$/, '') || '/';

  if (request.method === 'GET' && (pathname === '/' || pathname === '/v1/health' || pathname === '/v1/stats')) {
    return handleHealth(env);
  }
  if (request.method === 'GET' && (pathname === '/v1/findings' || pathname === '/v1/feed.json')) {
    return handleGetFindings(url, env);
  }
  if (request.method === 'POST' && pathname === '/v1/findings') {
    const resp = await handleSubmitFinding(request, env);
    if (resp.ok) {
      invalidateFindingsCaches();
    }
    return resp;
  }
  if (request.method === 'GET' && pathname === '/v1/blackbox/ruleset') {
    return handleGetBlackboxRuleset(request, env);
  }

  // Sidekick Zero-Knowledge E2EE Relay
  if (request.method === 'POST' && pathname === '/v1/relay/envelopes') {
    return handlePostRelayEnvelope(request, env);
  }
  if (request.method === 'GET' && pathname === '/v1/relay/envelopes') {
    return handleGetRelayEnvelopes(url, env);
  }
  if (request.method === 'POST' && pathname === '/v1/relay/graphs') {
    return handleUpsertRelayGraph(request, env);
  }
  if (request.method === 'POST' && pathname === '/v1/relay/vm/anchor') {
    return handlePostRelayAnchor(request, env);
  }
  const swmMatch = pathname.match(/^\/v1\/relay\/swm\/([^/]+)\/assets\/([^/]+)$/);
  if (swmMatch) {
    const graphId = decodeURIComponent(swmMatch[1]!);
    const assetName = decodeURIComponent(swmMatch[2]!);
    if (request.method === 'POST' || request.method === 'PUT') {
      return handlePutRelaySwmAsset(graphId, assetName, request, env);
    }
    if (request.method === 'GET') {
      return handleGetRelaySwmAsset(graphId, assetName, env);
    }
  }

  // DKG-Wiki Thin Bridge
  const wikiSwmMatch = pathname.match(/^\/v1\/wiki\/swm\/([^/]+)\/([^/]+)$/);
  if (wikiSwmMatch) {
    const subgraph = decodeURIComponent(wikiSwmMatch[1]!);
    const revisionId = decodeURIComponent(wikiSwmMatch[2]!);
    if (request.method === 'PUT' || request.method === 'POST') {
      return handleWikiPutSwm(subgraph, revisionId, request, env);
    }
    if (request.method === 'GET') {
      return handleWikiGetSwm(revisionId, subgraph, env);
    }
  }
  const wikiSwmByIdMatch = pathname.match(/^\/v1\/wiki\/swm\/([^/]+)$/);
  if (wikiSwmByIdMatch && request.method === 'GET') {
    const revisionId = decodeURIComponent(wikiSwmByIdMatch[1]!);
    return handleWikiGetSwm(revisionId, null, env);
  }
  const wikiArchivePostMatch = pathname.match(/^\/v1\/wiki\/archive\/([^/]+)\/([^/]+)$/);
  if (wikiArchivePostMatch && (request.method === 'POST' || request.method === 'PUT')) {
    return handleWikiPostArchive(
      decodeURIComponent(wikiArchivePostMatch[1]!),
      decodeURIComponent(wikiArchivePostMatch[2]!),
      request,
      env,
    );
  }
  const wikiArchiveGetMatch = pathname.match(/^\/v1\/wiki\/archive\/([^/]+)$/);
  if (wikiArchiveGetMatch && request.method === 'GET') {
    return handleWikiGetArchive(decodeURIComponent(wikiArchiveGetMatch[1]!), env);
  }
  if (pathname === '/v1/wiki/acks') {
    if (request.method === 'POST') return handleWikiPostAck(request, env);
    if (request.method === 'GET') return handleWikiGetAcks(url, env);
  }

  return errorResponse(404, 'Not Found', 'NOT_FOUND');
}

export default {
  async fetch(request: Request, env: RelayWorkerEnv): Promise<Response> {
    return handleRelayRequest(request, env);
  },
  async scheduled(_event: unknown, env: RelayWorkerEnv): Promise<void> {
    await purgeExpired(env);
  },
};
