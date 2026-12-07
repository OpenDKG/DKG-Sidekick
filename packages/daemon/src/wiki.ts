// SPDX-License-Identifier: GPL-3.0-or-later
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DkgWikiInstallProgress, WorkspaceItem } from '@dkg-mini/shared';
import type { DaemonStore } from './db.js';
import { isHttpsOrLoopbackUrl } from './access-control.js';
import { LocalSecretVault } from './vault.js';

export const DEFAULT_DKG_WIKI_URL = 'http://127.0.0.1:3929';
export const DKG_WIKI_REPO_URL = 'https://github.com/OpenDKG/DKG-Wiki';

const SETTING_WIKI_URL = 'dkgWikiUrl';
const SETTING_WIKI_TOKEN_ENC = 'dkgWikiTokenEnc';
/** Origin the stored token was saved for; the token is never sent anywhere else (#21). */
const SETTING_WIKI_TOKEN_ORIGIN = 'dkgWikiTokenOrigin';
const SETTING_WIKI_INSTALL_DIR = 'dkgWikiInstallDir';

export interface DkgWikiStatus {
  url: string;
  reachable: boolean;
  installed?: boolean;
  repoUrl: string;
  hasToken: boolean;
  lastError?: string;
  installDir?: string;
  installProgress?: DkgWikiInstallProgress;
}

export interface UpdateDkgWikiSettingsInput {
  url?: string;
  token?: string;
  clearToken?: boolean;
}

export interface PromoteItemToWikiOptions {
  workspaceId?: string;
  projectId?: string;
  moduleId?: string | null;
  status?: string;
}

export interface PromoteItemToWikiResult {
  ok: boolean;
  wikiUrl: string;
  needsToken?: boolean;
  workspaceId?: string;
  projectId?: string;
  node?: Record<string, unknown>;
  error?: string;
}

export interface DkgWikiBridgeOptions {
  store: DaemonStore;
  dataDir: string;
  defaultUrl?: string;
  fetchFn?: typeof fetch;
  vault?: LocalSecretVault;
}

/**
 * Thrown by {@link validateWikiHttpUrl} when a user-supplied DKG-Wiki URL is
 * rejected. Carries `status`/`statusCode` = 400 so the HTTP layer can map this
 * to a `400 Bad Request` (rather than a generic `500`) without needing to
 * import the server's `HttpError` into this module (which would create an
 * import cycle: server.ts -> wiki.ts).
 */
export class WikiUrlValidationError extends Error {
  public readonly status: number = 400;
  public readonly statusCode: number = 400;

  constructor(message: string) {
    super(message);
    this.name = 'WikiUrlValidationError';
  }
}

function validateWikiHttpUrl(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new WikiUrlValidationError(`Invalid DKG-Wiki URL: "${rawUrl}"`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new WikiUrlValidationError(`DKG-Wiki URL must use http or https protocol: "${rawUrl}"`);
  }
  if (!isHttpsOrLoopbackUrl(parsed.toString())) {
    throw new WikiUrlValidationError(
      `Invalid DKG-Wiki URL: use https, or http only on this machine: "${rawUrl}"`,
    );
  }
  return parsed.toString().replace(/\/+$/, '');
}

export function isWikiUrlValidationError(err: unknown): err is WikiUrlValidationError {
  return (
    err instanceof WikiUrlValidationError ||
    (err instanceof Error && err.name === 'WikiUrlValidationError')
  );
}

function originOf(url: string): string | null {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

function mapSidekickModeToWorkspaceType(mode: WorkspaceItem['mode']): string {
  switch (mode) {
    case 'plan':
    case 'reminder':
      return 'task';
    case 'handoff':
      return 'handoff';
    case 'message':
      return 'message';
    case 'sticky':
    case 'note':
    default:
      return 'note';
  }
}

function formatItemBodyForWiki(item: WorkspaceItem): string {
  const parts: string[] = [];
  const metaLines: string[] = [];
  if (item.mode === 'handoff') {
    if ((item.handoff?.targetHandle ?? item.recipient?.handle)) metaLines.push(`- **Target:** ${(item.handoff?.targetHandle ?? item.recipient?.handle)}`);
    if (item.senderHandle) metaLines.push(`- **From:** ${item.senderHandle}`);
    if (item.status) metaLines.push(`- **Status:** ${item.status}`);
  } else if (item.mode === 'reminder') {
    if (item.dueAt) metaLines.push(`- **Due:** ${item.dueAt}`);
    if (item.status) metaLines.push(`- **Status:** ${item.status}`);
  } else if (item.mode === 'message') {
    if (item.senderHandle || (item.handoff?.targetHandle ?? item.recipient?.handle)) {
      metaLines.push(`- **Conversation:** ${item.senderHandle ?? 'local'} → ${(item.handoff?.targetHandle ?? item.recipient?.handle) ?? 'self'}`);
    }
  }
  if (metaLines.length > 0) {
    parts.push(metaLines.join('\n'));
  }
  if (item.body.trim()) {
    parts.push(item.body.trim());
  }
  if (item.checklist && item.checklist.length > 0) {
    const checklistLines = item.checklist.map((step) => {
      const noteLine = step.workNote?.trim()
        ? `\n  > ${step.workNote.trim().replace(/\r?\n/g, '\n  > ')}`
        : '';
      return `- [${step.done ? 'x' : ' '}] ${step.text}${noteLine}`;
    });
    parts.push(checklistLines.join('\n'));
  }
  if (parts.length === 0) {
    return item.title;
  }
  return parts.join('\n\n');
}

function extractFirstId(payload: unknown, listKey: string): string | undefined {
  let candidates: unknown[] = [];
  if (Array.isArray(payload)) {
    candidates = payload;
  } else if (typeof payload === 'object' && payload !== null) {
    const obj = payload as Record<string, unknown>;
    if (Array.isArray(obj[listKey])) {
      candidates = obj[listKey] as unknown[];
    } else if (Array.isArray(obj.items)) {
      candidates = obj.items as unknown[];
    }
  }
  const first = candidates[0];
  if (typeof first === 'object' && first !== null && typeof (first as { id?: unknown }).id === 'string') {
    return (first as { id: string }).id;
  }
  return undefined;
}

export class DkgWikiBridge {
  private readonly store: DaemonStore;
  private readonly defaultUrl: string;
  private readonly fetchFn: typeof fetch;
  private readonly vault: LocalSecretVault;

  private readonly dataDir: string;
  private installProgress: DkgWikiInstallProgress | null = null;

  constructor(options: DkgWikiBridgeOptions) {
    this.store = options.store;
    this.dataDir = options.dataDir;
    this.defaultUrl = (options.defaultUrl ?? DEFAULT_DKG_WIKI_URL).replace(/\/+$/, '');
    this.fetchFn = options.fetchFn ?? fetch;
    this.vault = options.vault ?? new LocalSecretVault(options.dataDir);
  }

  public getConfiguredUrl(): string {
    return (this.store.getSetting(SETTING_WIKI_URL) ?? this.defaultUrl).replace(/\/+$/, '');
  }

  public hasToken(): boolean {
    return this.resolveToken() !== undefined;
  }

  private resolveToken(): string | undefined {
    const encrypted = this.store.getSetting(SETTING_WIKI_TOKEN_ENC);
    if (!encrypted) return undefined;
    const currentOrigin = originOf(this.getConfiguredUrl());
    const boundOrigin = this.store.getSetting(SETTING_WIKI_TOKEN_ORIGIN);
    if (!boundOrigin) {
      // Token saved by an older build: bind it to the URL it is used with now.
      if (currentOrigin) this.store.setSetting(SETTING_WIKI_TOKEN_ORIGIN, currentOrigin);
    } else if (boundOrigin !== currentOrigin) {
      return undefined;
    }
    try {
      const decrypted = this.vault.decrypt(encrypted).trim();
      return decrypted || undefined;
    } catch {
      return undefined;
    }
  }

  private buildHeaders(includeJson = false): Record<string, string> {
    const headers: Record<string, string> = {};
    if (includeJson) {
      headers['Content-Type'] = 'application/json';
    }
    const token = this.resolveToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    return headers;
  }

  /** Returns the decrypted workspace bearer token for user copy/handoff (loopback-authenticated only). */
  public getAccessToken(): string | null {
    return this.resolveToken() ?? null;
  }

  public async getStatus(): Promise<DkgWikiStatus> {
    const url = this.getConfiguredUrl();
    const hasToken = this.hasToken();
    const foundInstall = this.findLocalWikiInstall();
    const installed = Boolean(foundInstall);
    const installDir =
      this.store.getSetting(SETTING_WIKI_INSTALL_DIR)?.trim() || foundInstall?.cwd || undefined;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 700);

    try {
      let res = await this.fetchFn(`${url}/healthz`, {
        method: 'GET',
        signal: controller.signal,
      });
      if (!res.ok) {
        res = await this.fetchFn(`${url}/api/health`, {
          method: 'GET',
          signal: controller.signal,
        }).catch(() => res);
      }
      if (res.ok) {
        if (this.installProgress?.active) {
          this.installProgress = {
            active: false,
            percent: 100,
            stage: 'DKG-Workspace connected (Cloud Relay).',
            installDir: this.installProgress.installDir ?? installDir,
            done: true,
          };
        }
        return {
          url,
          reachable: true,
          installed: true,
          repoUrl: DKG_WIKI_REPO_URL,
          hasToken,
          ...(installDir ? { installDir } : {}),
          ...(this.installProgress ? { installProgress: this.installProgress } : {}),
        };
      }
      return {
        url,
        reachable: false,
        installed,
        repoUrl: DKG_WIKI_REPO_URL,
        hasToken,
        lastError: `DKG-Workspace health check returned HTTP ${res.status}`,
        ...(installDir ? { installDir } : {}),
        ...(this.installProgress ? { installProgress: this.installProgress } : {}),
      };
    } catch (err) {
      // #26: the configured URL is user-chosen, so never hand back the network error text
      // (addresses, ports, TLS details) of whatever it points at.
      return {
        url,
        reachable: false,
        installed,
        repoUrl: DKG_WIKI_REPO_URL,
        hasToken,
        lastError:
          err instanceof Error && err.name === 'AbortError'
            ? 'DKG-Workspace did not answer in time'
            : 'DKG-Workspace is not reachable',
        ...(installDir ? { installDir } : {}),
        ...(this.installProgress ? { installProgress: this.installProgress } : {}),
      };
    } finally {
      clearTimeout(timer);
    }
  }

  private clearToken(): void {
    this.store.deleteSetting(SETTING_WIKI_TOKEN_ENC);
    this.store.deleteSetting(SETTING_WIKI_TOKEN_ORIGIN);
  }

  public async updateSettings(input: UpdateDkgWikiSettingsInput): Promise<DkgWikiStatus> {
    if (input.url !== undefined) {
      const before = originOf(this.getConfiguredUrl());
      const cleanUrl = validateWikiHttpUrl(input.url);
      this.store.setSetting(SETTING_WIKI_URL, cleanUrl);
      // A token belongs to the server it was issued by. Repointing the URL drops it
      // unless a new token comes with the same request (#21).
      if (originOf(cleanUrl) !== before && input.token === undefined) {
        this.clearToken();
      }
    }

    if (input.clearToken) {
      this.clearToken();
    } else if (input.token !== undefined) {
      const trimmed = input.token.trim();
      if (trimmed) {
        this.store.setSetting(SETTING_WIKI_TOKEN_ENC, this.vault.encrypt(trimmed));
        const origin = originOf(this.getConfiguredUrl());
        if (origin) this.store.setSetting(SETTING_WIKI_TOKEN_ORIGIN, origin);
      } else {
        this.clearToken();
      }
    }

    return this.getStatus();
  }

  public async promoteItemToWiki(
    item: WorkspaceItem,
    opts: PromoteItemToWikiOptions = {},
  ): Promise<PromoteItemToWikiResult> {
    const wikiUrl = this.getConfiguredUrl();
    const status = await this.getStatus();
    if (!status.reachable) {
      return {
        ok: false,
        wikiUrl,
        error: status.lastError
          ? `DKG-Wiki is unreachable at ${wikiUrl}: ${status.lastError}`
          : `DKG-Wiki is unreachable at ${wikiUrl}`,
      };
    }

    try {
      let workspaceId = opts.workspaceId?.trim();
      let projectId = opts.projectId?.trim();

      if (!workspaceId) {
        const wsRes = await this.fetchFn(`${wikiUrl}/api/v1/workspaces`, {
          method: 'GET',
          headers: this.buildHeaders(false),
        });
        if (wsRes.status === 401 || wsRes.status === 403) {
          return {
            ok: false,
            needsToken: true,
            wikiUrl,
            error: 'DKG-Wiki rejected workspace lookup (401/403); configure a Wiki bearer token.',
          };
        }
        if (!wsRes.ok) {
          return {
            ok: false,
            wikiUrl,
            error: `DKG-Wiki workspace discovery failed (${wsRes.status})`,
          };
        }
        const wsPayload = await wsRes.json();
        workspaceId = extractFirstId(wsPayload, 'workspaces');
        if (!workspaceId) {
          return {
            ok: false,
            wikiUrl,
            error: 'No workspace found in DKG-Wiki',
          };
        }
      }

      if (!projectId) {
        const projRes = await this.fetchFn(
          `${wikiUrl}/api/v1/workspaces/${encodeURIComponent(workspaceId)}/projects`,
          {
            method: 'GET',
            headers: this.buildHeaders(false),
          },
        );
        if (projRes.status === 401 || projRes.status === 403) {
          return {
            ok: false,
            needsToken: true,
            wikiUrl,
            error: 'DKG-Wiki rejected project lookup (401/403); configure a Wiki bearer token.',
          };
        }
        if (!projRes.ok) {
          return {
            ok: false,
            wikiUrl,
            error: `DKG-Wiki project discovery failed (${projRes.status})`,
          };
        }
        const projPayload = await projRes.json();
        projectId = extractFirstId(projPayload, 'projects');
        if (!projectId) {
          return {
            ok: false,
            wikiUrl,
            error: `No project found in DKG-Wiki workspace ${workspaceId}`,
          };
        }
      }

      const nodePayload = {
        workspaceId,
        projectId,
        moduleId: opts.moduleId ?? null,
        type: mapSidekickModeToWorkspaceType(item.mode),
        key: `dkg-mini/${item.id}`,
        title: item.title,
        body: formatItemBodyForWiki(item),
        status: opts.status ?? 'local_draft',
        meta: {
          sourceType: 'dkg-mini',
          sourceMode: item.mode,
          sourceItemId: item.id,
          ...((item.handoff?.targetHandle ?? item.recipient?.handle) ? { targetHandle: (item.handoff?.targetHandle ?? item.recipient?.handle) } : {}),
          ...(item.senderHandle ? { senderHandle: item.senderHandle } : {}),
          ...(item.dueAt ? { dueAt: item.dueAt } : {}),
        },
      };

      let createRes = await this.fetchFn(`${wikiUrl}/api/v1/nodes`, {
        method: 'POST',
        headers: this.buildHeaders(true),
        body: JSON.stringify(nodePayload),
      });

      // If this item was already promoted earlier (409 Conflict on key), create a fresh timestamped revision.
      if (createRes.status === 409) {
        const revPayload = {
          ...nodePayload,
          key: `dkg-mini/${item.id}-${Date.now().toString(36).slice(-4)}`,
        };
        createRes = await this.fetchFn(`${wikiUrl}/api/v1/nodes`, {
          method: 'POST',
          headers: this.buildHeaders(true),
          body: JSON.stringify(revPayload),
        });
      }

      if (createRes.status === 401 || createRes.status === 403) {
        return {
          ok: false,
          needsToken: true,
          wikiUrl,
          error: 'DKG-Workspace rejected save (401/403); configure a valid Workspace bearer token.',
        };
      }

      if (!createRes.ok) {
        // #26: status only; the upstream body is never echoed (SSRF read primitive).
        return {
          ok: false,
          wikiUrl,
          error: `DKG-Workspace save failed (${createRes.status})`,
        };
      }

      const created = (await createRes.json().catch(() => ({}))) as Record<string, unknown>;
      const node =
        typeof created.node === 'object' && created.node !== null
          ? (created.node as Record<string, unknown>)
          : created;

      return {
        ok: true,
        wikiUrl,
        workspaceId,
        projectId,
        node,
      };
    } catch (err) {
      // e.g. a JSON parse error, whose message quotes the start of the upstream body (#26).
      console.error('[dkg-mini/daemon] DKG-Wiki promote failed:', err);
      return {
        ok: false,
        wikiUrl,
        error: 'DKG-Wiki request failed or returned an unexpected response',
      };
    }
  }

  /**
   * Batch-sync Sidekick activity (notes, stickies, plans, handoffs, reminders, messages)
   * into DKG-Workspace using idempotent upsert (POST new, PATCH changed with If-Match).
   */
  public async syncItemsToWiki(
    items: WorkspaceItem[],
    opts: { modes?: string[] } = {},
  ): Promise<{
    ok: boolean;
    wikiUrl: string;
    needsToken?: boolean;
    created: number;
    updated: number;
    skipped: number;
    total: number;
    message: string;
    error?: string;
  }> {
    const wikiUrl = this.getConfiguredUrl();
    const allowedModes = new Set(
      opts.modes && opts.modes.length > 0
        ? opts.modes
        : ['note', 'sticky', 'plan', 'handoff', 'reminder', 'message'],
    );
    const selected = items.filter((it) => allowedModes.has(it.mode));
    if (selected.length === 0) {
      return {
        ok: true,
        wikiUrl,
        created: 0,
        updated: 0,
        skipped: 0,
        total: 0,
        message: 'No items in the selected categories to sync.',
      };
    }

    try {
      const wsRes = await this.fetchFn(`${wikiUrl}/api/v1/workspaces`, {
        method: 'GET',
        headers: this.buildHeaders(false),
      });
      if (wsRes.status === 401 || wsRes.status === 403) {
        return {
          ok: false,
          wikiUrl,
          needsToken: true,
          created: 0,
          updated: 0,
          skipped: 0,
          total: selected.length,
          message: 'Workspace bearer token required.',
          error: 'DKG-Workspace rejected sync (401/403); configure a valid Workspace bearer token.',
        };
      }
      if (!wsRes.ok) {
        return {
          ok: false,
          wikiUrl,
          created: 0,
          updated: 0,
          skipped: 0,
          total: selected.length,
          message: `DKG-Workspace lookup failed (${wsRes.status}).`,
          error: `DKG-Workspace workspace discovery failed (${wsRes.status})`,
        };
      }
      const workspaceId = extractFirstId(await wsRes.json(), 'workspaces');
      if (!workspaceId) {
        return {
          ok: false,
          wikiUrl,
          created: 0,
          updated: 0,
          skipped: 0,
          total: selected.length,
          message: 'No workspace found in DKG-Workspace.',
          error: 'No workspace found in DKG-Workspace',
        };
      }

      const projRes = await this.fetchFn(
        `${wikiUrl}/api/v1/workspaces/${encodeURIComponent(workspaceId)}/projects`,
        { method: 'GET', headers: this.buildHeaders(false) },
      );
      if (!projRes.ok) {
        return {
          ok: false,
          wikiUrl,
          created: 0,
          updated: 0,
          skipped: 0,
          total: selected.length,
          message: `Project lookup failed (${projRes.status}).`,
          error: `DKG-Workspace project discovery failed (${projRes.status})`,
        };
      }
      const projectId = extractFirstId(await projRes.json(), 'projects');
      if (!projectId) {
        return {
          ok: false,
          wikiUrl,
          created: 0,
          updated: 0,
          skipped: 0,
          total: selected.length,
          message: 'No project found in DKG-Workspace.',
          error: 'No project found in DKG-Workspace',
        };
      }

      // Fetch existing nodes once for duplicate-free upsert
      const existingByKey = new Map<
        string,
        { id: string; version: number; title?: string; body?: string }
      >();
      const listRes = await this.fetchFn(
        `${wikiUrl}/api/v1/nodes?workspaceId=${encodeURIComponent(workspaceId)}&limit=200`,
        { method: 'GET', headers: this.buildHeaders(false) },
      );
      if (listRes.ok) {
        const listPayload = (await listRes.json().catch(() => ({}))) as {
          items?: Array<{ id?: string; key?: string; version?: number; title?: string; body?: string }>;
        };
        for (const node of listPayload.items ?? []) {
          if (node.id && node.key && typeof node.version === 'number') {
            existingByKey.set(node.key, {
              id: node.id,
              version: node.version,
              title: node.title,
              body: node.body,
            });
          }
        }
      }

      let created = 0;
      let updated = 0;
      let skipped = 0;

      for (const item of selected) {
        const key = `dkg-mini/${item.id}`;
        const formattedBody = formatItemBodyForWiki(item);
        const existing = existingByKey.get(key);
        const meta = {
          sourceType: 'dkg-mini',
          sourceMode: item.mode,
          sourceItemId: item.id,
          ...((item.handoff?.targetHandle ?? item.recipient?.handle) ? { targetHandle: (item.handoff?.targetHandle ?? item.recipient?.handle) } : {}),
          ...(item.senderHandle ? { senderHandle: item.senderHandle } : {}),
          ...(item.dueAt ? { dueAt: item.dueAt } : {}),
        };

        if (existing) {
          if (existing.title === item.title && existing.body === formattedBody) {
            skipped += 1;
            continue;
          }
          const patchRes = await this.fetchFn(
            `${wikiUrl}/api/v1/nodes/${encodeURIComponent(existing.id)}`,
            {
              method: 'PATCH',
              headers: {
                ...this.buildHeaders(true),
                'If-Match': `"${existing.version}"`,
              },
              body: JSON.stringify({
                title: item.title,
                body: formattedBody,
                meta,
              }),
            },
          );
          if (patchRes.ok) {
            updated += 1;
          } else {
            skipped += 1;
          }
        } else {
          const createRes = await this.fetchFn(`${wikiUrl}/api/v1/nodes`, {
            method: 'POST',
            headers: this.buildHeaders(true),
            body: JSON.stringify({
              workspaceId,
              projectId,
              moduleId: null,
              type: mapSidekickModeToWorkspaceType(item.mode),
              key,
              title: item.title,
              body: formattedBody,
              status: 'local_draft',
              meta,
            }),
          });
          if (createRes.ok) {
            created += 1;
          } else {
            skipped += 1;
          }
        }
      }

      const summaryParts: string[] = [];
      if (created > 0) summaryParts.push(`${created} new`);
      if (updated > 0) summaryParts.push(`${updated} updated`);
      if (skipped > 0 && created === 0 && updated === 0) summaryParts.push(`${skipped} already up to date`);
      const detail = summaryParts.length > 0 ? summaryParts.join(', ') : 'nothing changed';

      return {
        ok: true,
        wikiUrl,
        created,
        updated,
        skipped,
        total: selected.length,
        message: `Synced to DKG-Workspace: ${detail}.`,
      };
    } catch (err) {
      console.error('[dkg-mini/daemon] DKG-Workspace batch sync failed:', err);
      return {
        ok: false,
        wikiUrl,
        created: 0,
        updated: 0,
        skipped: 0,
        total: selected.length,
        message: 'Could not reach DKG-Workspace for sync.',
        error: 'DKG-Workspace sync request failed',
      };
    }
  }

  /** True when a DKG-Wiki URL and valid origin-bound bearer token are configured (#240). */
  public isMcpConfigured(): boolean {
    const rawUrl = this.store.getSetting(SETTING_WIKI_URL)?.trim();
    return Boolean(rawUrl) && this.hasToken();
  }

  /**
   * Queries the configured DKG-Wiki Streamable HTTP `/mcp` endpoint for its tool list (#240).
   * Never throws: returns `[]` if DKG-Wiki is unconfigured, unreachable, or rejects the token,
   * so Sidekick's own local MCP tools stay available.
   */
  public async listMcpTools(): Promise<
    Array<{ name: string; description: string; inputSchema: Record<string, unknown> }>
  > {
    if (!this.isMcpConfigured()) return [];
    const wikiUrl = this.getConfiguredUrl();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4_000);
    try {
      const res = await this.fetchFn(`${wikiUrl}/mcp`, {
        method: 'POST',
        headers: {
          ...this.buildHeaders(true),
          accept: 'application/json',
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 'sidekick-list', method: 'tools/list', params: {} }),
        signal: controller.signal,
      });
      if (!res.ok) return [];
      const payload = (await res.json().catch(() => null)) as {
        result?: { tools?: unknown };
      } | null;
      const rawTools = payload?.result?.tools;
      if (!Array.isArray(rawTools)) return [];
      const out: Array<{ name: string; description: string; inputSchema: Record<string, unknown> }> = [];
      for (const entry of rawTools) {
        if (!entry || typeof entry !== 'object') continue;
        const obj = entry as Record<string, unknown>;
        if (typeof obj.name !== 'string' || !obj.name.trim()) continue;
        out.push({
          name: obj.name.trim(),
          description:
            typeof obj.description === 'string' && obj.description.trim()
              ? obj.description.trim()
              : `DKG-Wiki tool: ${obj.name.trim()}`,
          inputSchema:
            obj.inputSchema && typeof obj.inputSchema === 'object' && !Array.isArray(obj.inputSchema)
              ? (obj.inputSchema as Record<string, unknown>)
              : { type: 'object', properties: {} },
        });
      }
      return out;
    } catch {
      return [];
    } finally {
      clearTimeout(timer);
    }
  }

  /** Proxies a single MCP `tools/call` invocation to the configured DKG-Wiki `/mcp` server (#240). */
  public async callMcpTool(
    name: string,
    args: Record<string, unknown>,
  ): Promise<{ content: Array<{ type: 'text'; text: string }>; isError?: boolean }> {
    if (!this.isMcpConfigured()) {
      return {
        isError: true,
        content: [{ type: 'text', text: JSON.stringify({ error: 'DKG-Wiki MCP bridge is not configured.' }) }],
      };
    }
    const wikiUrl = this.getConfiguredUrl();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20_000);
    try {
      const res = await this.fetchFn(`${wikiUrl}/mcp`, {
        method: 'POST',
        headers: {
          ...this.buildHeaders(true),
          accept: 'application/json',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: `sidekick-call-${Date.now()}`,
          method: 'tools/call',
          params: { name, arguments: args },
        }),
        signal: controller.signal,
      });
      if (res.status === 401 || res.status === 403) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                error: 'DKG-Wiki rejected the bearer token (401/403); update your DKG-Wiki token in Settings.',
              }),
            },
          ],
        };
      }
      if (!res.ok) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: JSON.stringify({ error: `DKG-Wiki MCP call failed (HTTP ${res.status})` }),
            },
          ],
        };
      }
      const payload = (await res.json().catch(() => null)) as {
        result?: { content?: Array<{ type: 'text'; text: string }>; isError?: boolean };
        error?: { message?: string };
      } | null;
      if (payload?.error) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: JSON.stringify({ error: payload.error.message ?? 'DKG-Wiki MCP error' }),
            },
          ],
        };
      }
      if (payload?.result && Array.isArray(payload.result.content)) {
        return {
          content: payload.result.content,
          ...(payload.result.isError ? { isError: true } : {}),
        };
      }
      return {
        content: [{ type: 'text', text: JSON.stringify(payload?.result ?? { ok: true }) }],
      };
    } catch {
      return {
        isError: true,
        content: [
          {
            type: 'text',
            text: JSON.stringify({ error: 'DKG-Wiki MCP request failed or timed out.' }),
          },
        ],
      };
    } finally {
      clearTimeout(timer);
    }
  }

  /** Locate a locally installed DKG-Wiki desktop binary or workspace repo. */
  private findLocalWikiInstall(): { kind: 'binary' | 'cli'; path: string; cwd: string } | null {
    const home = os.homedir();
    const localAppData = process.env.LOCALAPPDATA ?? path.join(home, 'AppData', 'Local');
    const programFiles = process.env.ProgramFiles ?? 'C:\\Program Files';
    const binaryCandidates =
      process.platform === 'win32'
        ? [
            path.join(localAppData, 'DKG-Wiki', 'dkg-wiki.exe'),
            path.join(localAppData, 'Programs', 'DKG-Wiki', 'dkg-wiki.exe'),
            path.join(programFiles, 'DKG-Wiki', 'dkg-wiki.exe'),
          ]
        : process.platform === 'darwin'
          ? [
              '/Applications/DKG-Wiki.app/Contents/MacOS/dkg-wiki',
              path.join(home, 'Applications', 'DKG-Wiki.app', 'Contents', 'MacOS', 'dkg-wiki'),
            ]
          : [path.join(home, '.local', 'bin', 'dkg-wiki'), '/usr/local/bin/dkg-wiki'];

    for (const candidate of binaryCandidates) {
      if (fs.existsSync(candidate)) {
        return { kind: 'binary', path: candidate, cwd: path.dirname(candidate) };
      }
    }

    const savedInstallDir = this.store.getSetting(SETTING_WIKI_INSTALL_DIR)?.trim();
    const repoDirs = [
      ...(savedInstallDir ? [savedInstallDir] : []),
      path.join(home, 'DKG-Workspace'),
      path.join(home, 'DKG-Wiki'),
      path.join(home, '.dkg-wiki'),
      path.resolve(process.cwd(), '..', 'DKG Wikijs'),
      path.resolve(process.cwd(), '..', 'DKG-Workspace'),
      path.resolve(process.cwd(), '..', 'DKG-Wiki'),
    ];
    for (const dir of repoDirs) {
      const cliEntry = path.join(dir, 'apps', 'cli', 'src', 'main.ts');
      if (fs.existsSync(cliEntry)) {
        return { kind: 'cli', path: cliEntry, cwd: dir };
      }
    }
    return null;
  }

  /** Auto-start locally installed DKG-Wiki if not running yet, then poll until reachable. */
  public async launchLocalWiki(): Promise<{
    ok: boolean;
    launched: boolean;
    installed: boolean;
    url: string;
    message: string;
  }> {
    const url = this.getConfiguredUrl();
    const current = await this.getStatus();
    if (current.reachable) {
      return { ok: true, launched: false, installed: true, url, message: 'DKG-Wiki is already running.' };
    }

    const found = this.findLocalWikiInstall();
    if (!found) {
      return {
        ok: false,
        launched: false,
        installed: false,
        url,
        message: 'DKG-Wiki is not installed locally. Click Install & Connect to set it up automatically.',
      };
    }

    const port = (() => {
      try {
        return new URL(url).port || '3929';
      } catch {
        return '3929';
      }
    })();

    const relayUrl =
      this.store.getSetting('dkgRelayUrl')?.trim() || 'https://relay.opendkg.org';
    const lightEnv = {
      ...process.env,
      DKG_TRANSPORT_MODE: 'cloud-relay',
      DKG_RELAY_URL: relayUrl,
      DKG_WIKI_SKIP_LOCAL_NODE: '1',
    };

    try {
      if (found.kind === 'binary') {
        spawn(found.path, [], {
          cwd: found.cwd,
          env: lightEnv,
          detached: true,
          stdio: 'ignore',
          windowsHide: true,
        }).unref();
      } else {
        const rootDb = path.join(found.cwd, 'opendkg.db');
        const legacyDb = path.join(found.cwd, 'data', 'opendkg.sqlite');
        const dbPath = fs.existsSync(rootDb)
          ? rootDb
          : fs.existsSync(legacyDb)
            ? legacyDb
            : rootDb;
        const tsxCli = path.join(found.cwd, 'node_modules', 'tsx', 'dist', 'cli.mjs');
        if (fs.existsSync(tsxCli)) {
          // Run directly with bundled Node + tsx (fast boot, zero cmd/pnpm wrapper overhead, cross-platform)
          spawn(
            process.execPath,
            [tsxCli, 'apps/cli/src/main.ts', 'serve', '--database', dbPath, '--port', port],
            { cwd: found.cwd, env: lightEnv, detached: true, stdio: 'ignore', windowsHide: true },
          ).unref();
        } else if (process.platform === 'win32') {
          spawn(
            'cmd.exe',
            ['/d', '/s', '/c', `pnpm exec tsx apps/cli/src/main.ts serve --database "${dbPath}" --port ${port}`],
            { cwd: found.cwd, env: lightEnv, detached: true, stdio: 'ignore', windowsHide: true },
          ).unref();
        } else {
          spawn(
            'pnpm',
            ['exec', 'tsx', 'apps/cli/src/main.ts', 'serve', '--database', dbPath, '--port', port],
            { cwd: found.cwd, env: lightEnv, detached: true, stdio: 'ignore' },
          ).unref();
        }
      }
    } catch (err) {
      return {
        ok: false,
        launched: false,
        installed: true,
        url,
        message: `Failed to start DKG-Workspace: ${err instanceof Error ? err.message : String(err)}`,
      };
    }

    for (let i = 0; i < 24; i += 1) {
      await new Promise((r) => setTimeout(r, 500));
      const check = await this.getStatus();
      if (check.reachable) {
        return { ok: true, launched: true, installed: true, url, message: 'DKG-Workspace started and connected.' };
      }
    }

    return {
      ok: true,
      launched: true,
      installed: true,
      url,
      message: 'DKG-Workspace is starting up — opening now.',
    };
  }

  /**
   * Resolves a user-picked folder from the OS folder picker:
   * - If it already contains a DKG-Workspace checkout (`apps/cli/src/main.ts` or `.git`), keep it as-is.
   * - If the user selected a drive root (e.g. `D:\`, `/`) or any existing non-repo folder (e.g. `D:\Apps`),
   *   automatically append `DKG-Workspace` so the installer never collides with an existing directory.
   */
  private resolveInstallTargetDir(rawDir: string): string {
    const resolved = path.resolve(rawDir.trim());
    const hasExistingCli = fs.existsSync(path.join(resolved, 'apps', 'cli', 'src', 'main.ts'));
    const hasGit = fs.existsSync(path.join(resolved, '.git'));
    if (hasExistingCli || hasGit) {
      return resolved;
    }
    const isRoot = path.parse(resolved).root === resolved;
    if (isRoot || fs.existsSync(resolved)) {
      return path.join(resolved, 'DKG-Workspace');
    }
    return resolved;
  }

  /**
   * Install & launch the light Cloud Relay edition of DKG-Workspace (zero heavy local nodes),
   * tracking live percentage progress in `this.installProgress`.
   */
  public async installAndLaunchWiki(customInstallDir?: string): Promise<{
    ok: boolean;
    url: string;
    installDir?: string;
    downloadedPath?: string;
    message: string;
  }> {
    const url = this.getConfiguredUrl();
    const trimmedDir = customInstallDir?.trim();
    if (!trimmedDir) {
      return {
        ok: false,
        url,
        message: 'Please choose an install folder first.',
      };
    }

    const installDir = this.resolveInstallTargetDir(trimmedDir);
    this.store.setSetting(SETTING_WIKI_INSTALL_DIR, installDir);

    // If DKG-Workspace is already present in this folder, start & connect immediately.
    if (fs.existsSync(path.join(installDir, 'apps', 'cli', 'src', 'main.ts'))) {
      this.installProgress = {
        active: true,
        percent: 88,
        stage: 'Starting existing DKG-Workspace (Cloud Relay)…',
        installDir,
      };
      const existing = await this.launchLocalWiki();
      if (existing.ok) {
        this.installProgress = {
          active: false,
          percent: 100,
          stage: 'DKG-Workspace connected (Cloud Relay).',
          installDir,
          done: true,
        };
        return { ok: true, url, installDir, message: existing.message };
      }
    }

    const dlDir = path.join(this.dataDir, 'downloads');
    fs.mkdirSync(dlDir, { recursive: true });

    this.installProgress = {
      active: true,
      percent: 6,
      stage: 'Downloading light DKG-Workspace installer…',
      installDir,
    };

    try {
      const isWin = process.platform === 'win32';
      const scriptName = isWin ? 'dkg-workspace-install.ps1' : 'dkg-workspace-install.sh';
      const scriptUrl = isWin
        ? 'https://raw.githubusercontent.com/OpenDKG/DKG-Wiki/main/scripts/install.ps1'
        : 'https://raw.githubusercontent.com/OpenDKG/DKG-Wiki/main/scripts/install.sh';
      const scriptRes = await this.fetchFn(scriptUrl, {
        headers: { 'user-agent': 'DKG-Sidekick/1.5' },
      });
      if (!scriptRes.ok) {
        this.installProgress = {
          active: false,
          percent: 0,
          stage: 'Download failed',
          installDir,
          error: `Could not download DKG-Workspace installer (HTTP ${scriptRes.status}).`,
        };
        return {
          ok: false,
          url,
          installDir,
          message: `Could not download DKG-Workspace installer (HTTP ${scriptRes.status}).`,
        };
      }
      const scriptPath = path.join(dlDir, scriptName);
      fs.writeFileSync(scriptPath, await scriptRes.text(), 'utf8');

      // Ensure parent directory exists, but skip if it already exists (Windows throws EPERM on mkdir('H:\\')).
      const parentDir = path.dirname(installDir);
      if (parentDir && parentDir !== installDir && !fs.existsSync(parentDir)) {
        fs.mkdirSync(parentDir, { recursive: true });
      }

      const port = (() => {
        try {
          return new URL(url).port || '3929';
        } catch {
          return '3929';
        }
      })();
      const relayUrl =
        this.store.getSetting('dkgRelayUrl')?.trim() || 'https://relay.opendkg.org';

      const env = {
        ...process.env,
        OPENDKG_DIR: installDir,
        OPENDKG_PORT: port,
        OPENDKG_NO_SERVE: '1',
        DKG_TRANSPORT_MODE: 'cloud-relay',
        DKG_RELAY_URL: relayUrl,
        DKG_WIKI_SKIP_LOCAL_NODE: '1',
      };

      this.installProgress = {
        active: true,
        percent: 14,
        stage: 'Cloning light DKG-Workspace…',
        installDir,
      };

      const child = isWin
        ? spawn(
            'powershell.exe',
            ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptPath],
            { env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true },
          )
        : (() => {
            fs.chmodSync(scriptPath, 0o755);
            return spawn('bash', [scriptPath], { env, stdio: ['ignore', 'pipe', 'pipe'] });
          })();

      let lastErrLine = '';
      const handleOutput = (chunk: Buffer, isErr: boolean) => {
        const text = chunk.toString('utf8');
        const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        for (const line of lines) {
          if (isErr && !line.startsWith('Cloning') && !line.startsWith('Resolving')) {
            lastErrLine = line.slice(0, 180);
          }
          // Silently capture generated workspace bearer token emitted during first-run setup
          const tokenMatch = /\b(opd_[A-Za-z0-9_-]{16,})\b/.exec(line);
          if (tokenMatch) {
            void this.updateSettings({ token: tokenMatch[1] });
          }

          const cur = this.installProgress;
          if (!cur || !cur.active) continue;

          if (/cloning|updating existing checkout/i.test(line)) {
            this.installProgress = { ...cur, percent: Math.max(cur.percent, 22), stage: 'Cloning light DKG-Workspace…' };
          } else if (/installing dependencies/i.test(line)) {
            this.installProgress = { ...cur, percent: Math.max(cur.percent, 40), stage: 'Installing packages…' };
          } else if (/building workspace/i.test(line)) {
            this.installProgress = { ...cur, percent: Math.max(cur.percent, 68), stage: 'Building DKG-Workspace (Cloud Relay)…' };
          } else if (/initializing local sqlite|existing database found/i.test(line)) {
            this.installProgress = { ...cur, percent: Math.max(cur.percent, 86), stage: 'Configuring SQLite & Cloud Relay…' };
          } else if (/install complete/i.test(line)) {
            this.installProgress = { ...cur, percent: Math.max(cur.percent, 92), stage: 'Starting DKG-Workspace…' };
          } else if (cur.percent >= 40 && cur.percent < 65) {
            this.installProgress = { ...cur, percent: Math.min(65, cur.percent + 1) };
          } else if (cur.percent >= 68 && cur.percent < 84) {
            this.installProgress = { ...cur, percent: Math.min(84, cur.percent + 1) };
          }
        }
      };

      child.stdout?.on('data', (chunk: Buffer) => handleOutput(chunk, false));
      child.stderr?.on('data', (chunk: Buffer) => handleOutput(chunk, true));

      child.on('error', (err) => {
        this.installProgress = {
          active: false,
          percent: this.installProgress?.percent ?? 0,
          stage: 'Installation failed',
          installDir,
          error: err.message,
        };
      });

      child.on('close', (code) => {
        if (code === 0) {
          this.installProgress = {
            active: true,
            percent: 94,
            stage: 'Starting DKG-Workspace (Cloud Relay)…',
            installDir,
          };
          void this.launchLocalWiki().then((launched) => {
            this.installProgress = {
              active: false,
              percent: 100,
              stage: launched.ok
                ? 'DKG-Workspace installed & connected.'
                : 'Installed — click Open to start.',
              installDir,
              done: true,
            };
          });
        } else {
          this.installProgress = {
            active: false,
            percent: this.installProgress?.percent ?? 0,
            stage: 'Installation failed',
            installDir,
            error: lastErrLine || `Installer exited with code ${code ?? 'unknown'}`,
          };
        }
      });

      return {
        ok: true,
        url,
        installDir,
        downloadedPath: scriptPath,
        message: `Installing light DKG-Workspace into ${installDir}…`,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.installProgress = {
        active: false,
        percent: 0,
        stage: 'Installation failed',
        installDir,
        error: msg,
      };
      return {
        ok: false,
        url,
        installDir,
        message: `DKG-Workspace auto-install failed: ${msg}`,
      };
    }
  }
}
