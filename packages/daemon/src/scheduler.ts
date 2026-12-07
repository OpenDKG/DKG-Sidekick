// SPDX-License-Identifier: GPL-3.0-or-later
import type { DaemonWsEvent, WorkspaceItem } from '@dkg-mini/shared';
import type { DaemonStore } from './db.js';

export interface ReminderSchedulerOptions {
  store: DaemonStore;
  broadcast: (event: DaemonWsEvent) => void;
  intervalMs?: number;
  /**
   * Whether anyone can receive the alert right now (e.g. a UI WebSocket client is connected).
   * While false, due reminders stay unmarked so they fire once a client is back (#243).
   */
  hasListeners?: () => boolean;
}

/**
 * Checks SQLite every 3 seconds for due active reminders and broadcasts alert events.
 */
export class ReminderScheduler {
  private readonly store: DaemonStore;
  private readonly broadcast: (event: DaemonWsEvent) => void;
  private readonly intervalMs: number;
  private readonly hasListeners: () => boolean;
  private timer: NodeJS.Timeout | undefined;

  constructor(options: ReminderSchedulerOptions) {
    this.store = options.store;
    this.broadcast = options.broadcast;
    this.intervalMs = options.intervalMs ?? 3_000;
    this.hasListeners = options.hasListeners ?? (() => true);
  }

  public start(): void {
    if (this.timer) return;
    this.checkDueReminders();
    this.timer = setInterval(() => {
      this.checkDueReminders();
    }, this.intervalMs);
    this.timer.unref();
  }

  public stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }

  public checkDueReminders(referenceDate: Date = new Date()): WorkspaceItem[] {
    if (!this.hasListeners()) return [];
    const nowIso = referenceDate.toISOString();
    const due = this.store.getDueReminders(nowIso);
    for (const item of due) {
      this.store.markReminderNotified(item.id, nowIso);
      this.broadcast({ type: 'reminder_alert', item });
      this.broadcast({
        type: 'bot_mood',
        mood: 'alert',
        reason: `Reminder due: ${item.title}`,
      });
    }
    return due;
  }
}
