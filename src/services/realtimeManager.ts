import { RealtimeChannel, RealtimePostgresChangesPayload } from '@supabase/supabase-js';
import { getSupabaseClient, isSupabaseConfigured, SyncConnectionStatus } from './supabaseClient';

export type RealtimeScope =
  | 'public_menu'
  | 'order_tracking'
  | 'kitchen'
  | 'counter'
  | 'admin_owner';

export interface RealtimeTableEvent {
  table: string;
  eventType: 'INSERT' | 'UPDATE' | 'DELETE';
  recordId: string;
  commitTimestamp: string;
}

// Strict principle of least privilege: each screen only subscribes to tables it actually needs.
const SCOPE_TABLES: Record<RealtimeScope, readonly string[]> = {
  public_menu: [
    'restaurant_settings',
    'menu_categories',
    'menu_items',
    'tables',
    'table_sessions',
  ],
  order_tracking: [
    'orders',
    'kitchen_item_assignments',
    'order_status_history',
  ],
  kitchen: [
    'menu_items',
    'kitchen_stations',
    'orders',
    'order_items',
    'kitchen_item_assignments',
  ],
  counter: [
    'menu_items',
    'tables',
    'table_sessions',
    'orders',
    'bills',
    'payments',
    'waiter_calls',
  ],
  admin_owner: [
    'restaurant_settings',
    'menu_categories',
    'menu_items',
    'tables',
    'customers',
    'table_sessions',
    'orders',
    'order_items',
    'order_status_history',
    'kitchen_stations',
    'kitchen_item_assignments',
    'staff',
    'staff_sessions',
    'waiter_calls',
    'bills',
    'payments',
    'payment_status_history',
    'audit_logs',
    'onboarding_progress',
  ],
};

interface ManagedChannel {
  key: string;
  channel: RealtimeChannel;
  refCount: number;
  listeners: Set<(event: RealtimeTableEvent) => void>;
  reconnectTimer: number | null;
  retryAttempt: number;
}

/**
 * Reusable global real-time connection manager for Intrahelp Dine.
 * - Subscribes on screen enter and unsubscribes cleanly on leave (ref-counted).
 * - Filters every table subscription by `restaurant_id=eq.${restaurantId}` (never unfiltered).
 * - Deduplicates rapid identical events and protects against stale overwrites.
 * - Tracks Online / Reconnecting / Offline state and triggers authoritative re-fetch after reconnect.
 */
class RealtimeConnectionManager {
  private channels = new Map<string, ManagedChannel>();
  private statusListeners = new Set<(status: SyncConnectionStatus) => void>();
  private reconnectListeners = new Set<() => void>();
  private currentStatus: SyncConnectionStatus =
    typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'online';
  private seenEvents = new Map<string, number>();
  private networkBound = false;

  constructor() {
    this.bindNetworkListeners();
  }

  private bindNetworkListeners() {
    if (this.networkBound || typeof window === 'undefined') return;
    this.networkBound = true;

    window.addEventListener('online', () => {
      this.setStatus('reconnecting');
      this.triggerReconnectSync();
      // Re-subscribe any active channels cleanly
      this.channels.forEach((managed) => {
        if (managed.channel.state !== 'joined') {
          managed.channel.subscribe();
        }
      });
      if (!isSupabaseConfigured || this.channels.size === 0) {
        this.setStatus('online');
      }
    });

    window.addEventListener('offline', () => {
      this.setStatus('offline');
    });
  }

  private setStatus(status: SyncConnectionStatus) {
    if (this.currentStatus === status) return;
    this.currentStatus = status;
    this.statusListeners.forEach((cb) => cb(status));
  }

  private triggerReconnectSync() {
    this.reconnectListeners.forEach((cb) => cb());
  }

  public getStatus(): SyncConnectionStatus {
    return this.currentStatus;
  }

  public onStatusChange(listener: (status: SyncConnectionStatus) => void): () => void {
    this.statusListeners.add(listener);
    listener(this.currentStatus);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  public onReconnect(listener: () => void): () => void {
    this.reconnectListeners.add(listener);
    return () => {
      this.reconnectListeners.delete(listener);
    };
  }

  /**
   * Deduplicate identical notifications/events within a 5-second sliding window.
   */
  public isDuplicateEvent(eventKey: string, windowMs = 5000): boolean {
    const now = Date.now();
    // Prune expired entries occasionally
    if (this.seenEvents.size > 250) {
      this.seenEvents.forEach((ts, key) => {
        if (now - ts > windowMs * 2) this.seenEvents.delete(key);
      });
    }
    const previous = this.seenEvents.get(eventKey);
    if (previous && now - previous < windowMs) {
      return true;
    }
    this.seenEvents.set(eventKey, now);
    return false;
  }

  /**
   * Stale-data guard: returns true only if incoming timestamp is newer or equal.
   */
  public isIncomingFresh(incomingIso?: string, currentIso?: string): boolean {
    if (!incomingIso || !currentIso) return true;
    const inMs = new Date(incomingIso).getTime();
    const curMs = new Date(currentIso).getTime();
    if (!Number.isFinite(inMs) || !Number.isFinite(curMs)) return true;
    return inMs >= curMs;
  }

  /**
   * Subscribe a screen/role to its scoped Supabase Realtime channel.
   * Always returns a cleanup function that decrements ref-count and removes channel when unused.
   */
  public subscribeScope(
    scope: RealtimeScope,
    restaurantId: string,
    onEvent: (event: RealtimeTableEvent) => void,
    orderCodeFilter?: string
  ): () => void {
    const client = getSupabaseClient();
    if (!client || !isSupabaseConfigured || !restaurantId) {
      return () => {};
    }

    const channelKey = orderCodeFilter
      ? `dine:${restaurantId}:${scope}:${orderCodeFilter.toLowerCase()}`
      : `dine:${restaurantId}:${scope}`;

    const existing = this.channels.get(channelKey);
    if (existing) {
      existing.refCount += 1;
      existing.listeners.add(onEvent);
      return () => this.releaseChannel(channelKey, onEvent);
    }

    const tables = SCOPE_TABLES[scope];
    const channel = client.channel(channelKey);

    const managed: ManagedChannel = {
      key: channelKey,
      channel,
      refCount: 1,
      listeners: new Set([onEvent]),
      reconnectTimer: null,
      retryAttempt: 0,
    };

    tables.forEach((table) => {
      // Restaurant-scoped filter — never unfiltered public subscription
      let filter =
        table === 'restaurant_settings'
          ? `id=eq.${restaurantId}`
          : `restaurant_id=eq.${restaurantId}`;

      if (scope === 'order_tracking' && table === 'orders' && orderCodeFilter) {
        filter = `order_code=eq.${orderCodeFilter}`;
      }

      channel.on(
        'postgres_changes',
        { event: '*', schema: 'public', table, filter },
        (payload: RealtimePostgresChangesPayload<Record<string, unknown>>) => {
          const newRec = payload.new as Record<string, unknown> | null;
          const oldRec = payload.old as Record<string, unknown> | null;
          const recordId = String(newRec?.id || oldRec?.id || 'unknown');
          const commitTs = payload.commit_timestamp || new Date().toISOString();
          const dedupKey = `${table}:${payload.eventType}:${recordId}:${commitTs}`;

          if (this.isDuplicateEvent(dedupKey, 2500)) return;

          const evt: RealtimeTableEvent = {
            table,
            eventType: payload.eventType as 'INSERT' | 'UPDATE' | 'DELETE',
            recordId,
            commitTimestamp: commitTs,
          };

          managed.listeners.forEach((cb) => cb(evt));
        }
      );
    });

    this.channels.set(channelKey, managed);
    this.setStatus('reconnecting');

    channel.subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        const wasRecovering = managed.retryAttempt > 0 || this.currentStatus !== 'online';
        managed.retryAttempt = 0;
        if (managed.reconnectTimer) {
          window.clearTimeout(managed.reconnectTimer);
          managed.reconnectTimer = null;
        }
        this.setStatus('online');
        if (wasRecovering) {
          this.triggerReconnectSync();
        }
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        this.setStatus(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'reconnecting');
        if (!managed.reconnectTimer && this.channels.has(channelKey)) {
          managed.retryAttempt += 1;
          const delayMs = Math.min(15000, 1500 * Math.pow(1.6, managed.retryAttempt));
          managed.reconnectTimer = window.setTimeout(() => {
            managed.reconnectTimer = null;
            if (this.channels.has(channelKey) && (typeof navigator === 'undefined' || navigator.onLine)) {
              channel.subscribe();
            }
          }, delayMs);
        }
      } else if (status === 'CLOSED') {
        if (this.channels.has(channelKey)) {
          this.setStatus('offline');
        }
      }
    });

    return () => this.releaseChannel(channelKey, onEvent);
  }

  private releaseChannel(channelKey: string, listener: (event: RealtimeTableEvent) => void) {
    const managed = this.channels.get(channelKey);
    if (!managed) return;
    managed.listeners.delete(listener);
    managed.refCount -= 1;

    if (managed.refCount <= 0) {
      if (managed.reconnectTimer) {
        window.clearTimeout(managed.reconnectTimer);
      }
      this.channels.delete(channelKey);
      const client = getSupabaseClient();
      if (client) {
        void client.removeChannel(managed.channel);
      }
    }
  }
}

export const realtimeManager = new RealtimeConnectionManager();
