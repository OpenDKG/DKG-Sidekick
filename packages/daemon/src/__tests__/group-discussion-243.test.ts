// SPDX-License-Identifier: GPL-3.0-or-later
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { generateActorId, type DaemonWsEvent, type GroupMessage } from '@dkg-mini/shared';
import { runAiAssist } from '../ai/assist.js';
import { GroupDiscussionOrchestrator } from '../ai/group-discussion.js';
import { loadConfig } from '../config.js';
import { DaemonStore } from '../db.js';
import { ReminderScheduler } from '../scheduler.js';
import type { BlackboxGuard } from '../security/blackbox.js';
import { createDaemonApp } from './helpers/authed-daemon.js';

// Issue #243: group discussion attribution, stale running state, abort, reminders, stmt cache.

const stores: DaemonStore[] = [];

afterEach(() => {
  vi.restoreAllMocks();
  while (stores.length > 0) stores.pop()!.close();
});

const allowGuard = {
  scan: async () => ({ action: 'allow', findings: [] }),
} as unknown as BlackboxGuard;

function setup(opts: { remoteAgent: boolean; seedMessages?: number }) {
  const store = new DaemonStore(':memory:');
  stores.push(store);
  const self = store.getSelfIdentity();
  const group = store.createGroup({ name: 'Team 243', allowAgentDiscussion: false });

  const remoteHuman = generateActorId('human');
  const agentId = generateActorId('agent');
  const now = new Date().toISOString();
  const insert = store.db.prepare(
    `INSERT INTO group_members
     (group_id, actor_id, handle, display_name, kind, role, muted, joined_at, added_by_actor_id)
     VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)`,
  );
  insert.run(group.id, remoteHuman, '@peer', 'Peer', 'human', 'member', now, self.actorId);
  insert.run(
    group.id,
    agentId,
    '@peer/bot',
    'Peer Bot',
    'agent',
    'agent',
    now,
    opts.remoteAgent ? remoteHuman : self.actorId,
  );

  for (let i = 0; i < (opts.seedMessages ?? 0); i += 1) {
    store.createGroupMessage(group.id, {
      senderActorId: self.actorId,
      senderHandle: self.handle,
      senderDisplayName: self.displayName,
      senderKind: 'human',
      body: `seed message ${i}`,
    });
  }
  return { store, groupId: group.id, agentId };
}

function makeOrchestrator(
  store: DaemonStore,
  extra: Partial<ConstructorParameters<typeof GroupDiscussionOrchestrator>[0]> = {},
) {
  const events: DaemonWsEvent[] = [];
  const orchestrator = new GroupDiscussionOrchestrator({
    store,
    config: loadConfig({ AI_PROVIDER: 'heuristic', DKG_MINI_DATA_DIR: ':memory:' }),
    guard: allowGuard,
    broadcast: (ev) => events.push(ev),
    resolveAiApiKey: () => undefined,
    remoteReplyPollMs: 5,
    remoteReplyMaxPolls: 4,
    ...extra,
  });
  return { orchestrator, events };
}

function messagesFrom(store: DaemonStore, groupId: string, actorId: string): GroupMessage[] {
  return store.listGroupMessages(groupId, 500).filter((m) => m.senderActorId === actorId);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitFor(cond: () => boolean, timeoutMs = 3000): Promise<void> {
  const start = Date.now();
  while (!cond()) {
    if (Date.now() - start > timeoutMs) throw new Error('waitFor timed out');
    await sleep(2);
  }
}

describe('group discussion remote-agent turns (#243 item 1)', () => {
  it('never writes a local message as a remote agent when it does not reply (60 messages)', async () => {
    const { store, groupId, agentId } = setup({ remoteAgent: true, seedMessages: 60 });
    const { orchestrator } = makeOrchestrator(store);

    await orchestrator.triggerDiscussion({ groupId });

    expect(messagesFrom(store, groupId, agentId)).toHaveLength(0);
  });

  it('detects a remote reply even when the group already holds 60 messages', async () => {
    const { store, groupId, agentId } = setup({ remoteAgent: true, seedMessages: 60 });
    const { orchestrator, events } = makeOrchestrator(store, {
      remoteReplyPollMs: 10,
      remoteReplyMaxPolls: 50,
    });

    const run = orchestrator.triggerDiscussion({ groupId });
    await sleep(15);
    store.createGroupMessage(groupId, {
      senderActorId: agentId,
      senderHandle: '@peer/bot',
      senderDisplayName: 'Peer Bot',
      senderKind: 'agent',
      body: 'remote reply',
    });
    await run;

    // Only the remote agent's own reply exists; the local AI did not add one under its name.
    const fromAgent = messagesFrom(store, groupId, agentId);
    expect(fromAgent.map((m) => m.body)).toEqual(['remote reply']);
    expect(events.some((e) => e.type === 'group_message')).toBe(false);
  });
});

describe('group discussion running state (#243 item 2)', () => {
  it('an old run finishing does not broadcast running:false over a newer run', async () => {
    const { store, groupId } = setup({ remoteAgent: true, seedMessages: 2 });
    const { orchestrator, events } = makeOrchestrator(store, {
      remoteReplyPollMs: 20,
      remoteReplyMaxPolls: 100,
    });
    const states = () =>
      events.filter(
        (e): e is Extract<DaemonWsEvent, { type: 'group_discussion_state' }> =>
          e.type === 'group_discussion_state',
      );

    const first = orchestrator.triggerDiscussion({ groupId });
    await waitFor(() => states().some((s) => s.running));
    const second = orchestrator.triggerDiscussion({ groupId });
    await first;
    await sleep(30);

    expect(orchestrator.isRunning(groupId)).toBe(true);
    expect(states().at(-1)?.running).toBe(true);

    orchestrator.stop(groupId);
    await second;
    expect(states().at(-1)?.running).toBe(false);
    expect(orchestrator.isRunning(groupId)).toBe(false);
  });
});

describe('group discussion abort (#243 item 3)', () => {
  it('stopping a discussion aborts the in-flight AI request', async () => {
    const { store, groupId, agentId } = setup({ remoteAgent: false, seedMessages: 1 });
    store.updateRuntimeSettings(
      { aiProvider: 'openrouter' },
      loadConfig({ AI_PROVIDER: 'heuristic', DKG_MINI_DATA_DIR: ':memory:' }),
    );
    let seenSignal: AbortSignal | undefined;
    const fetchFn = vi.fn((_url: string, init?: { signal?: AbortSignal | null }) => {
      seenSignal = init?.signal ?? undefined;
      return new Promise<Response>((_resolve, reject) => {
        seenSignal?.addEventListener('abort', () => reject(new Error('aborted')));
      });
    });
    const { orchestrator } = makeOrchestrator(store, {
      resolveAiApiKey: () => 'sk-or-v1-test',
      fetchFn: fetchFn as never,
    });

    const run = orchestrator.triggerDiscussion({ groupId });
    await waitFor(() => fetchFn.mock.calls.length > 0);
    const started = Date.now();
    orchestrator.stop(groupId);
    await run;

    expect(seenSignal?.aborted).toBe(true);
    expect(Date.now() - started).toBeLessThan(2000);
    expect(messagesFrom(store, groupId, agentId)).toHaveLength(0);
  });

  it('runAiAssist with an aborted signal throws instead of falling back to the heuristic', async () => {
    const controller = new AbortController();
    controller.abort();
    const fetchFn = vi.fn();
    await expect(
      runAiAssist(
        { mode: 'note', action: 'custom', prompt: 'hi', currentBody: 'x', tone: 'concise' },
        {
          config: loadConfig({ AI_PROVIDER: 'openrouter', DKG_MINI_DATA_DIR: ':memory:' }),
          apiKeyOverride: 'sk-or-v1-test',
          fetchFn: fetchFn as never,
          signal: controller.signal,
        },
      ),
    ).rejects.toThrow(/aborted/);
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

describe('reminders with no connected client (#243 item 4)', () => {
  it('keeps a due reminder unmarked until a listener is connected', () => {
    const store = new DaemonStore(':memory:');
    stores.push(store);
    let connected = false;
    const events: DaemonWsEvent[] = [];
    const scheduler = new ReminderScheduler({
      store,
      broadcast: (ev) => events.push(ev),
      hasListeners: () => connected,
    });
    const reminder = store.createItem({
      mode: 'reminder',
      title: 'Ship #243',
      body: '',
      dueAt: new Date(Date.now() - 60_000).toISOString(),
      visibility: 'private',
    });

    expect(scheduler.checkDueReminders()).toEqual([]);
    expect(events).toHaveLength(0);
    expect(store.getDueReminders().map((i) => i.id)).toEqual([reminder.id]);

    connected = true;
    expect(scheduler.checkDueReminders().map((i) => i.id)).toEqual([reminder.id]);
    expect(events.some((e) => e.type === 'reminder_alert' && e.item.id === reminder.id)).toBe(true);
    expect(scheduler.checkDueReminders()).toEqual([]);
  });
});

describe('daemon reminder wiring (#243 item 4)', () => {
  it('does not mark reminders notified while no WebSocket client is connected', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dkg-mini-243-'));
    const app = createDaemonApp({
      config: loadConfig({ DKG_MINI_DATA_DIR: dir, DAEMON_PORT: '0', AI_PROVIDER: 'heuristic' }),
      dataDir: dir,
      startSchedulers: false,
    });
    try {
      const reminder = app.store.createItem({
        mode: 'reminder',
        title: 'Nobody listening',
        body: '',
        dueAt: new Date(Date.now() - 60_000).toISOString(),
        visibility: 'private',
      });
      expect(app.wsHub.clientCount).toBe(0);
      expect(app.scheduler.checkDueReminders()).toEqual([]);
      expect(app.store.getDueReminders().map((i) => i.id)).toEqual([reminder.id]);
    } finally {
      await app.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('prepared statement cache (#243 item 6)', () => {
  it('reuses prepared statements for the scheduler and group hot paths', () => {
    const { store, groupId } = setup({ remoteAgent: true, seedMessages: 3 });
    // Warm the cache, then count fresh prepares.
    store.getDueReminders();
    store.getGroupById(groupId);
    store.listGroups();
    store.listGroupMessages(groupId, 50);
    const prepare = vi.spyOn(store.db, 'prepare');
    for (let i = 0; i < 5; i += 1) {
      store.getDueReminders();
      store.getGroupById(groupId);
      store.listGroups();
      store.listGroupMessages(groupId, 50);
    }
    expect(prepare).not.toHaveBeenCalled();
  });
});
