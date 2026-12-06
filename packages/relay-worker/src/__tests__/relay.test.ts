// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import {
  handleRelayRequest,
  purgeExpired,
  type D1Database,
  type D1PreparedStatement,
  type RelayWorkerEnv,
} from '../index.js';

/** Minimal in-memory D1 mock supporting the SQL queries in relay-worker. */
function createMemoryD1(): D1Database {
  const findings: Array<Record<string, unknown>> = [];
  const envelopes: Array<Record<string, unknown>> = [];
  let nextEnvelopeId = 1;
  const swmAssets = new Map<string, Record<string, unknown>>();
  const graphs = new Map<string, Record<string, unknown>>();
  const wikiSwm = new Map<string, Record<string, unknown>>();
  const wikiArchive = new Map<string, Record<string, unknown>>();
  const wikiAcks = new Map<string, Record<string, unknown>>();

  return {
    prepare(query: string): D1PreparedStatement {
      let bound: unknown[] = [];
      const stmt: D1PreparedStatement = {
        bind(...values: unknown[]) {
          bound = values;
          return stmt;
        },
        async first<T = Record<string, unknown>>() {
          const all = await stmt.all<T>();
          return all.results[0] ?? null;
        },
        async all<T = Record<string, unknown>>() {
          const q = query.replace(/\s+/g, ' ').trim();
          if (q.startsWith('SELECT COUNT(*) AS total')) {
            const queued = findings.filter((f) => f.dkg_status === 'queued').length;
            return { success: true, results: [{ total: findings.length, queued } as T] };
          }
          if (q.startsWith('SELECT id, context_graph_id, indicator')) {
            const limit = Number(bound[0] ?? 100);
            return { success: true, results: findings.slice(0, limit) as T[] };
          }
          if (q.startsWith('SELECT id, dkg_status, ual FROM findings WHERE dedupe_key = ?')) {
            const hit = findings.find((f) => f.dedupe_key === bound[0]);
            return { success: true, results: hit ? [hit as T] : [] };
          }
          if (q.startsWith('SELECT indicator, indicator_type, category, severity, summary, received_utc FROM findings')) {
            return { success: true, results: findings.slice(0, 500) as T[] };
          }
          if (q.startsWith('SELECT id, from_peer_id, to_peer_id, context_graph_id, envelope_json, created_at FROM relay_envelopes')) {
            const [peer, sinceId, nowSec, limit] = bound as [string, number, number, number];
            const hits = envelopes
              .filter(
                (e) =>
                  e.to_peer_id === peer &&
                  Number(e.id) > sinceId &&
                  Number(e.expires_at) > nowSec,
              )
              .slice(0, limit);
            return { success: true, results: hits as T[] };
          }
          if (q.startsWith('SELECT quads_json, updated_at FROM relay_swm_assets')) {
            const [graphId, assetName, nowSec] = bound as [string, string, number];
            const hit = swmAssets.get(`${graphId}::${assetName}`);
            if (!hit || Number(hit.expires_at) <= nowSec) return { success: true, results: [] };
            return { success: true, results: [hit as T] };
          }
          if (q.startsWith('SELECT content, dkg_ref, updated_at FROM wiki_swm_revisions WHERE subgraph = ?')) {
            const [subgraph, revisionId, nowSec] = bound as [string, string, number];
            const hit = wikiSwm.get(`${subgraph}::${revisionId}`);
            if (!hit || Number(hit.expires_at) <= nowSec) return { success: true, results: [] };
            return { success: true, results: [hit as T] };
          }
          if (q.startsWith('SELECT content, dkg_ref, updated_at FROM wiki_swm_revisions WHERE revision_id = ?')) {
            const [revisionId, nowSec] = bound as [string, number];
            const hit = [...wikiSwm.values()].find(
              (r) => r.revision_id === revisionId && Number(r.expires_at) > nowSec,
            );
            return { success: true, results: hit ? [hit as T] : [] };
          }
          if (q.startsWith('SELECT content, subgraph, dkg_ref, created_at FROM wiki_archive_revisions')) {
            const hit = wikiArchive.get(String(bound[0]));
            return { success: true, results: hit ? [hit as T] : [] };
          }
          if (q.startsWith('SELECT peer_id, signature, received_at FROM wiki_acks')) {
            const [subgraph, revisionId] = bound as [string, string];
            const hits = [...wikiAcks.values()].filter(
              (a) => a.subgraph === subgraph && a.revision_id === revisionId,
            );
            return { success: true, results: hits as T[] };
          }
          return { success: true, results: [] };
        },
        async run() {
          const q = query.replace(/\s+/g, ' ').trim();
          if (q.startsWith('INSERT INTO findings')) {
            const [
              id,
              dedupe_key,
              context_graph_id,
              indicator,
              indicator_type,
              category,
              severity,
              summary,
              source_component,
              observed_utc,
              received_utc,
            ] = bound;
            findings.unshift({
              id,
              dedupe_key,
              context_graph_id,
              indicator,
              indicator_type,
              category,
              severity,
              summary,
              source_component,
              observed_utc,
              received_utc,
              dkg_status: 'queued',
            });
            return { success: true, meta: { changes: 1 } };
          }
          if (q.startsWith('INSERT INTO relay_envelopes')) {
            const [to_peer_id, from_peer_id, context_graph_id, envelope_json, created_at, expires_at] = bound;
            const id = nextEnvelopeId++;
            envelopes.push({
              id,
              to_peer_id,
              from_peer_id,
              context_graph_id,
              envelope_json,
              created_at,
              expires_at,
            });
            return { success: true, meta: { changes: 1, last_row_id: id } };
          }
          if (q.startsWith('INSERT INTO relay_graphs')) {
            const [graph_id, name, description, allowed_peers_json, updated_at] = bound;
            graphs.set(String(graph_id), { graph_id, name, description, allowed_peers_json, updated_at });
            return { success: true, meta: { changes: 1 } };
          }
          if (q.startsWith('INSERT INTO relay_swm_assets')) {
            const [graph_id, asset_name, quads_json, updated_at, expires_at] = bound;
            swmAssets.set(`${graph_id}::${asset_name}`, {
              graph_id,
              asset_name,
              quads_json,
              updated_at,
              expires_at,
            });
            return { success: true, meta: { changes: 1 } };
          }
          if (q.startsWith('INSERT INTO wiki_swm_revisions')) {
            const [subgraph, revision_id, content, node_id, workspace_id, dkg_ref, updated_at, expires_at] = bound;
            wikiSwm.set(`${subgraph}::${revision_id}`, {
              subgraph,
              revision_id,
              content,
              node_id,
              workspace_id,
              dkg_ref,
              updated_at,
              expires_at,
            });
            return { success: true, meta: { changes: 1 } };
          }
          if (q.startsWith('INSERT INTO wiki_archive_revisions')) {
            const [revision_id, subgraph, content, node_id, workspace_id, dkg_ref, created_at] = bound;
            wikiArchive.set(String(revision_id), {
              revision_id,
              subgraph,
              content,
              node_id,
              workspace_id,
              dkg_ref,
              created_at,
            });
            return { success: true, meta: { changes: 1 } };
          }
          if (q.startsWith('INSERT INTO wiki_acks')) {
            const [subgraph, revision_id, peer_id, signature, received_at] = bound;
            wikiAcks.set(`${subgraph}::${revision_id}::${peer_id}`, {
              subgraph,
              revision_id,
              peer_id,
              signature,
              received_at,
            });
            return { success: true, meta: { changes: 1 } };
          }
          if (q.startsWith('DELETE FROM relay_envelopes')) {
            const nowSec = Number(bound[0]);
            for (let i = envelopes.length - 1; i >= 0; i--) {
              if (Number(envelopes[i]!.expires_at) <= nowSec) envelopes.splice(i, 1);
            }
            return { success: true };
          }
          if (q.startsWith('DELETE FROM relay_swm_assets')) {
            const nowSec = Number(bound[0]);
            for (const [k, v] of swmAssets.entries()) {
              if (Number(v.expires_at) <= nowSec) swmAssets.delete(k);
            }
            return { success: true };
          }
          if (q.startsWith('DELETE FROM wiki_swm_revisions')) {
            const nowSec = Number(bound[0]);
            for (const [k, v] of wikiSwm.entries()) {
              if (Number(v.expires_at) <= nowSec) wikiSwm.delete(k);
            }
            return { success: true };
          }
          return { success: true };
        },
      };
      return stmt;
    },
  };
}

describe('opendkg-relay worker', () => {
  it('serves Axiom health, findings deduplication, and Blackbox ETag ruleset', async () => {
    const env: RelayWorkerEnv = { DB: createMemoryD1() };

    const healthRes = await handleRelayRequest(new Request('https://relay.opendkg.org/v1/health'), env);
    expect(healthRes.status).toBe(200);
    const health = (await healthRes.json()) as Record<string, unknown>;
    expect(health.ok).toBe(true);
    expect(health.capabilities).toContain('sidekick-e2ee-relay');
    expect(health.capabilities).toContain('wiki-swm-relay');

    const post1 = await handleRelayRequest(
      new Request('https://relay.opendkg.org/v1/findings', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          indicator: 'bad.example.invalid',
          indicatorType: 'domain',
          severity: 'high',
          summary: 'Verified malicious host',
        }),
      }),
      env,
    );
    expect(post1.status).toBe(201);
    const body1 = (await post1.json()) as Record<string, unknown>;
    expect(body1.deduplicated).toBe(false);

    const post2 = await handleRelayRequest(
      new Request('https://relay.opendkg.org/v1/findings', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          indicator: 'bad.example.invalid',
          indicatorType: 'domain',
          severity: 'high',
          summary: 'Duplicate',
        }),
      }),
      env,
    );
    const body2 = (await post2.json()) as Record<string, unknown>;
    expect(body2.deduplicated).toBe(true);

    const rules1 = await handleRelayRequest(
      new Request('https://relay.opendkg.org/v1/blackbox/ruleset'),
      env,
    );
    expect(rules1.status).toBe(200);
    const etag = rules1.headers.get('etag');
    expect(etag).toBeTruthy();

    const rules304 = await handleRelayRequest(
      new Request('https://relay.opendkg.org/v1/blackbox/ruleset', {
        headers: { 'if-none-match': etag! },
      }),
      env,
    );
    expect(rules304.status).toBe(304);
  });

  it('routes Sidekick opaque E2EE envelopes and SWM quads without inspecting ciphertext', async () => {
    const env: RelayWorkerEnv = { DB: createMemoryD1() };
    const opaqueCiphertext = JSON.stringify({
      type: 'dm',
      ciphertextB64: 'YWJjZGVmMTIzNDU2',
      sig: 'ed25519_sig_demo',
    });

    const sendRes = await handleRelayRequest(
      new Request('https://relay.opendkg.org/v1/relay/envelopes', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          toPeerId: 'dkgm_u_bob',
          fromPeerId: 'dkgm_u_alice',
          text: opaqueCiphertext,
        }),
      }),
      env,
    );
    expect(sendRes.status).toBe(201);

    const pollRes = await handleRelayRequest(
      new Request('https://relay.opendkg.org/v1/relay/envelopes?peer=dkgm_u_bob&sinceId=0'),
      env,
    );
    expect(pollRes.status).toBe(200);
    const polled = (await pollRes.json()) as { ok: boolean; items: Array<{ text: string; fromPeerId: string }> };
    expect(polled.items).toHaveLength(1);
    expect(polled.items[0]!.text).toBe(opaqueCiphertext);
    expect(polled.items[0]!.fromPeerId).toBe('dkgm_u_alice');

    const swmPut = await handleRelayRequest(
      new Request('https://relay.opendkg.org/v1/relay/swm/team-alpha/assets/msg-1', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          quads: [{ subject: 'urn:msg:1', predicate: 'urn:ct', object: '"opaque"' }],
        }),
      }),
      env,
    );
    expect(swmPut.status).toBe(200);

    const swmGet = await handleRelayRequest(
      new Request('https://relay.opendkg.org/v1/relay/swm/team-alpha/assets/msg-1'),
      env,
    );
    const swmData = (await swmGet.json()) as { quads: unknown[] };
    expect(swmData.quads).toHaveLength(1);
  });

  it('stores and retrieves DKG-Wiki SWM revisions, archive UALs, and signed ACKs', async () => {
    const env: RelayWorkerEnv = { DB: createMemoryD1() };

    const putSwm = await handleRelayRequest(
      new Request('https://relay.opendkg.org/v1/wiki/swm/ws-core/rev-101', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ content: 'e2ee:v1:opaque-page-revision', workspaceId: 'ws-core' }),
      }),
      env,
    );
    expect(putSwm.status).toBe(200);
    const swmBody = (await putSwm.json()) as { dkgRef: string };
    expect(swmBody.dkgRef).toBe('swm://ws-core/rev-101');

    const getSwm = await handleRelayRequest(
      new Request('https://relay.opendkg.org/v1/wiki/swm/rev-101'),
      env,
    );
    expect(getSwm.status).toBe(200);
    expect(((await getSwm.json()) as { content: string }).content).toBe('e2ee:v1:opaque-page-revision');

    const postArchive = await handleRelayRequest(
      new Request('https://relay.opendkg.org/v1/wiki/archive/ws-core/rev-101', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ content: 'archived-content' }),
      }),
      env,
    );
    expect(postArchive.status).toBe(201);
    const archiveBody = (await postArchive.json()) as { dkgRef: string };
    expect(archiveBody.dkgRef).toBe('ual://opendkg-relay/ws-core/rev-101');

    const getArchive = await handleRelayRequest(
      new Request('https://relay.opendkg.org/v1/wiki/archive/rev-101'),
      env,
    );
    expect(getArchive.status).toBe(200);
    expect(((await getArchive.json()) as { content: string }).content).toBe('archived-content');

    const ackPost = await handleRelayRequest(
      new Request('https://relay.opendkg.org/v1/wiki/acks', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          subgraph: 'ws-core',
          revisionId: 'rev-101',
          peerId: 'peer-1',
          signature: 'sig_abc',
        }),
      }),
      env,
    );
    expect(ackPost.status).toBe(201);

    const ackGet = await handleRelayRequest(
      new Request('https://relay.opendkg.org/v1/wiki/acks?subgraph=ws-core&revisionId=rev-101'),
      env,
    );
    const acks = (await ackGet.json()) as { acks: Array<{ peerId: string }> };
    expect(acks.acks).toHaveLength(1);
    expect(acks.acks[0]!.peerId).toBe('peer-1');

    await purgeExpired(env);
  });
});
