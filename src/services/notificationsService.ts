import { supabase, isSupabaseConfigured } from '../lib/supabase';

export const NOTIFICATIONS_REFRESH_EVENT = 'wilddex:notifications-refresh';

export function emitNotificationsRefresh(count?: number): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent(NOTIFICATIONS_REFRESH_EVENT, {
      detail: typeof count === 'number' ? { count } : undefined,
    })
  );
}

export type NotificationType =
  | 'follow_request'
  | 'new_follower'
  | 'request_accepted';

export interface AppNotification {
  id: string;
  type: NotificationType;
  actorId: string;
  username: string;
  displayName: string;
  avatarUrl: string;
  createdAt: string;
  readAt: string | null;
  iFollow: boolean;
  requestPending: boolean;
  /** Client-tracked pending outgoing follow status when Follow back returns 'requested' */
  outgoingRequested?: boolean;
}

export interface FollowRequestItem {
  requesterId: string;
  username: string;
  displayName: string;
  avatarUrl: string;
  createdAt: string;
}

function normalizeCount(val: unknown): number {
  if (typeof val === 'number' && Number.isFinite(val)) {
    return Math.max(0, Math.floor(val));
  }
  if (typeof val === 'string' && val.trim() !== '') {
    const parsed = Number(val);
    if (Number.isFinite(parsed)) return Math.max(0, Math.floor(parsed));
  }
  if (Array.isArray(val) && val.length > 0) {
    const first = val[0];
    if (typeof first === 'number') return normalizeCount(first);
    if (first && typeof first === 'object') {
      return normalizeCount(
        (first as any).unread_notifications ?? (first as any).count ?? 0
      );
    }
  }
  if (val && typeof val === 'object') {
    return normalizeCount(
      (val as any).unread_notifications ?? (val as any).count ?? 0
    );
  }
  return 0;
}

/**
 * Fetch unread notification count via supabase.rpc('unread_notifications').
 */
export async function fetchUnreadNotificationsCount(): Promise<number> {
  if (!isSupabaseConfigured) return 0;

  try {
    const { data, error } = await supabase.rpc('unread_notifications');
    if (error) {
      console.warn('Error calling unread_notifications:', error);
      return 0;
    }
    return normalizeCount(data);
  } catch (err) {
    console.warn('Error fetching unread notifications count:', err);
    return 0;
  }
}

/**
 * List notifications via supabase.rpc('list_notifications', { p_limit, p_offset }).
 */
export async function listNotifications(
  limit = 30,
  offset = 0
): Promise<AppNotification[]> {
  if (!isSupabaseConfigured) {
    throw new Error('Supabase is not configured.');
  }

  try {
    const { data, error } = await supabase.rpc('list_notifications', {
      p_limit: limit,
      p_offset: offset,
    });

    if (error) {
      throw new Error(error.message || 'Could not load notifications.');
    }

    if (!Array.isArray(data)) return [];

    return data
      .filter((row: any) => Boolean(row && (row.id || row.actor_id)))
      .map((row: any) => {
        const rawType = String(row.type || 'new_follower');
        const type: NotificationType =
          rawType === 'follow_request' ||
          rawType === 'new_follower' ||
          rawType === 'request_accepted'
            ? rawType
            : 'new_follower';

        return {
          id: String(row.id || `${rawType}-${row.actor_id}-${row.created_at}`),
          type,
          actorId: String(row.actor_id || row.requester_id || ''),
          username: String(row.username || row.display_name || 'Explorer'),
          displayName: String(row.display_name || ''),
          avatarUrl: String(row.avatar_url || ''),
          createdAt: String(row.created_at || ''),
          readAt: row.read_at ? String(row.read_at) : null,
          iFollow: Boolean(row.i_follow),
          requestPending: Boolean(row.request_pending),
        };
      });
  } catch (err: any) {
    console.error('Error calling list_notifications:', err);
    throw err instanceof Error ? err : new Error('Could not load notifications.');
  }
}

/**
 * List incoming pending follow requests via supabase.rpc('list_follow_requests').
 */
export async function listFollowRequests(): Promise<FollowRequestItem[]> {
  if (!isSupabaseConfigured) {
    throw new Error('Supabase is not configured.');
  }

  try {
    const { data, error } = await supabase.rpc('list_follow_requests');

    if (error) {
      throw new Error(error.message || 'Could not load follow requests.');
    }

    if (!Array.isArray(data)) return [];

    return data
      .filter((row: any) => Boolean(row && (row.requester_id || row.username)))
      .map((row: any) => ({
        requesterId: String(row.requester_id || row.id || ''),
        username: String(row.username || row.display_name || 'Explorer'),
        displayName: String(row.display_name || ''),
        avatarUrl: String(row.avatar_url || ''),
        createdAt: String(row.created_at || ''),
      }));
  } catch (err: any) {
    console.error('Error calling list_follow_requests:', err);
    throw err instanceof Error ? err : new Error('Could not load follow requests.');
  }
}

/**
 * Confirm or delete a follow request via supabase.rpc('respond_follow_request', { p_requester, p_accept }).
 */
export async function respondFollowRequest(
  requesterId: string,
  accept: boolean
): Promise<void> {
  if (!isSupabaseConfigured) {
    throw new Error('Supabase is not configured.');
  }
  if (!requesterId) {
    throw new Error('Invalid requester.');
  }

  try {
    const { error } = await supabase.rpc('respond_follow_request', {
      p_requester: requesterId,
      p_accept: accept,
    });

    if (error) {
      throw new Error(error.message || 'Could not respond to follow request.');
    }
  } catch (err: any) {
    console.error('Error calling respond_follow_request:', err);
    throw err instanceof Error
      ? err
      : new Error('Could not respond to follow request.');
  }
}

/**
 * Mark all notifications read via supabase.rpc('mark_notifications_read').
 */
export async function markNotificationsRead(): Promise<void> {
  if (!isSupabaseConfigured) return;

  try {
    const { error } = await supabase.rpc('mark_notifications_read');
    if (error) {
      console.warn('Error calling mark_notifications_read:', error);
    }
  } catch (err) {
    console.warn('Error marking notifications read:', err);
  }
}
