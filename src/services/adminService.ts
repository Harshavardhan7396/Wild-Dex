import { supabase, isSupabaseConfigured } from '../lib/supabase';

export type ReportStatusFilter = 'open' | 'actioned' | 'dismissed';

export type ReportTargetType =
  | 'community_post'
  | 'question'
  | 'answer'
  | 'group_post'
  | 'group_comment'
  | 'message'
  | 'user'
  | 'other';

export interface AdminStats {
  users: number;
  collectionItems: number;
  communityPosts: number;
  questions: number;
  groupPosts: number;
  openReports: number;
  reportsLast7Days: number;
}

export interface AdminReportItem {
  reportId: string;
  createdAt: string;
  reason: string;
  status: string;
  reporter: string;
  targetType: ReportTargetType;
  targetId: string;
  targetPreview: string;
  targetPhoto: string;
  targetPhotoUrl: string;
  targetAuthorId: string;
  targetAuthor: string;
}

export const ADMIN_REPORTS_PAGE_SIZE = 20;

function toNonNegativeInt(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.floor(n);
}

function normalizeUserLabel(raw: unknown): string {
  if (typeof raw === 'string') return raw.trim();
  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    if (typeof obj.username === 'string' && obj.username.trim()) {
      return obj.username.trim();
    }
    if (typeof obj.display_name === 'string' && obj.display_name.trim()) {
      return obj.display_name.trim();
    }
  }
  return '';
}

function normalizeTargetType(raw: unknown): ReportTargetType {
  const clean = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  switch (clean) {
    case 'community_post':
    case 'question':
    case 'answer':
    case 'group_post':
    case 'group_comment':
    case 'message':
    case 'user':
    case 'other':
      return clean;
    default:
      return 'other';
  }
}

export function formatReportTargetType(targetType: ReportTargetType): string {
  switch (targetType) {
    case 'community_post':
      return 'Community post';
    case 'question':
      return 'Question';
    case 'answer':
      return 'Answer';
    case 'group_post':
      return 'Group post';
    case 'group_comment':
      return 'Group comment';
    case 'message':
      return 'Message';
    case 'user':
      return 'Person';
    case 'other':
    default:
      return 'Other';
  }
}

export function resolveReportPhotoUrl(
  targetPhoto: string,
  targetType: ReportTargetType
): string {
  const clean = targetPhoto.trim();
  if (!clean) return '';

  if (clean.startsWith('https://') || clean.startsWith('http://')) {
    return clean;
  }

  // Block unsafe schemes such as javascript:, data:, vbscript:, etc.
  if (/^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(clean)) {
    return '';
  }

  if (!isSupabaseConfigured) return '';

  const normalizedPath = clean.replace(/^\/+/, '');
  if (!normalizedPath) return '';

  let bucket: 'asks' | 'posts' =
    targetType === 'question' || targetType === 'answer' ? 'asks' : 'posts';
  let objectPath = normalizedPath;

  if (normalizedPath.startsWith('asks/')) {
    bucket = 'asks';
    objectPath = normalizedPath.slice('asks/'.length);
  } else if (normalizedPath.startsWith('posts/')) {
    bucket = 'posts';
    objectPath = normalizedPath.slice('posts/'.length);
  }

  if (!objectPath) return '';

  try {
    const { data } = supabase.storage.from(bucket).getPublicUrl(objectPath);
    return data?.publicUrl || '';
  } catch {
    return '';
  }
}

export async function checkIsAdmin(): Promise<boolean> {
  if (!isSupabaseConfigured) return false;

  try {
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();
    if (authError || !user?.id) {
      return false;
    }

    const { data, error } = await supabase.rpc('is_admin');
    if (error) {
      return false;
    }
    return data === true;
  } catch {
    return false;
  }
}

export async function fetchAdminStats(): Promise<AdminStats> {
  if (!isSupabaseConfigured) {
    throw new Error('Admin service is not configured.');
  }

  try {
    const { data, error } = await supabase.rpc('admin_stats');
    if (error) {
      throw new Error(error.message || 'Could not load moderation stats.');
    }

    const row = (Array.isArray(data) ? data[0] : data) as
      | Record<string, unknown>
      | null
      | undefined;

    return {
      users: toNonNegativeInt(row?.users),
      collectionItems: toNonNegativeInt(row?.collection_items),
      communityPosts: toNonNegativeInt(row?.community_posts),
      questions: toNonNegativeInt(row?.questions),
      groupPosts: toNonNegativeInt(row?.group_posts),
      openReports: toNonNegativeInt(row?.open_reports),
      reportsLast7Days: toNonNegativeInt(row?.reports_last_7_days),
    };
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : 'Could not load moderation stats.';
    throw new Error(message);
  }
}

export async function fetchAdminReports(params: {
  status: ReportStatusFilter;
  limit?: number;
  offset?: number;
}): Promise<{ reports: AdminReportItem[]; hasMore: boolean }> {
  if (!isSupabaseConfigured) {
    throw new Error('Admin service is not configured.');
  }

  const limit = params.limit ?? ADMIN_REPORTS_PAGE_SIZE;
  const offset = params.offset ?? 0;

  try {
    const { data, error } = await supabase.rpc('admin_list_reports', {
      p_status: params.status,
      p_limit: limit,
      p_offset: offset,
    });

    if (error) {
      throw new Error(error.message || 'Could not load reports.');
    }

    const rows: Record<string, unknown>[] = Array.isArray(data) ? data : [];

    const reports: AdminReportItem[] = rows
      .map((row) => {
        const targetType = normalizeTargetType(row.target_type);
        const targetPhoto =
          typeof row.target_photo === 'string' ? row.target_photo.trim() : '';
        return {
          reportId: String(row.report_id ?? ''),
          createdAt: String(row.created_at ?? ''),
          reason: typeof row.reason === 'string' ? row.reason.trim() : '',
          status:
            typeof row.status === 'string'
              ? row.status.trim().toLowerCase()
              : params.status,
          reporter: normalizeUserLabel(row.reporter),
          targetType,
          targetId: String(row.target_id ?? ''),
          targetPreview:
            typeof row.target_preview === 'string' ? row.target_preview : '',
          targetPhoto,
          targetPhotoUrl:
            targetType === 'message'
              ? ''
              : resolveReportPhotoUrl(targetPhoto, targetType),
          targetAuthorId: String(row.target_author_id ?? ''),
          targetAuthor: normalizeUserLabel(row.target_author),
        };
      })
      .filter((r) => Boolean(r.reportId));

    return {
      reports,
      hasMore: rows.length >= limit,
    };
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : 'Could not load reports.';
    throw new Error(message);
  }
}

export async function resolveAdminReport(params: {
  reportId: string;
  action: 'dismiss' | 'delete_content';
  note?: string;
}): Promise<void> {
  if (!isSupabaseConfigured) {
    throw new Error('Admin service is not configured.');
  }

  const cleanNote = (params.note || '').trim();

  try {
    const { error } = await supabase.rpc('admin_resolve_report', {
      p_report: params.reportId,
      p_action: params.action,
      p_note: cleanNote || null,
    });

    if (error) {
      throw new Error(error.message || 'Could not update this report.');
    }
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : 'Could not update this report.';
    throw new Error(message);
  }
}
