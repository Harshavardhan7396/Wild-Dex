import React from 'react';
import { Link } from 'react-router-dom';
import { Check } from 'lucide-react';
import { InterestGroupItem } from '../../services/groupsService';
import { GroupIcon } from './GroupIcon';

interface GroupCardProps {
  group: InterestGroupItem;
  busy?: boolean;
  onJoin: (group: InterestGroupItem) => void;
  onRequestLeave: (group: InterestGroupItem) => void;
}

export const GroupCard: React.FC<GroupCardProps> = ({
  group,
  busy = false,
  onJoin,
  onRequestLeave,
}) => {
  const memberLabel = group.memberCount === 1 ? '1 member' : `${group.memberCount} members`;
  const postLabel = group.postCount === 1 ? '1 post' : `${group.postCount} posts`;
  const groupPath = `/groups/${encodeURIComponent(group.slug)}`;

  return (
    <article className="p-4 rounded-2xl bg-surface-container-lowest border border-outline-variant/25 shadow-sm hover:border-primary/40 transition-colors flex flex-col justify-between gap-3.5 min-w-0">
      <div className="flex items-start gap-3 min-w-0">
        <Link
          to={groupPath}
          aria-label={`Open ${group.name}`}
          className="w-11 h-11 rounded-xl bg-secondary-container/45 text-primary flex items-center justify-center shrink-0 hover:bg-secondary-container/70 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <GroupIcon icon={group.icon} className="w-5 h-5" />
        </Link>

        <div className="flex-1 min-w-0">
          <Link
            to={groupPath}
            className="block font-headline-sm text-base sm:text-[17px] text-on-surface hover:text-primary font-bold leading-snug break-words transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded"
          >
            {group.name}
          </Link>

          {group.description && (
            <p className="font-body-sm text-xs sm:text-sm text-on-surface-variant mt-1 line-clamp-2 leading-relaxed break-words">
              {group.description}
            </p>
          )}
        </div>
      </div>

      <div className="flex items-center justify-between gap-3 pt-2 border-t border-outline-variant/20 min-w-0">
        <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 text-xs text-on-surface-variant font-medium tabular-nums min-w-0">
          <span>{memberLabel}</span>
          <span aria-hidden="true">·</span>
          <span>{postLabel}</span>
        </div>

        <button
          type="button"
          disabled={busy}
          onClick={() => (group.isMember ? onRequestLeave(group) : onJoin(group))}
          aria-label={group.isMember ? `Joined ${group.name}, click to leave` : `Join ${group.name}`}
          aria-pressed={group.isMember}
          className={`px-4 py-2 min-h-[44px] rounded-full font-label-md text-xs font-semibold whitespace-nowrap shrink-0 inline-flex items-center justify-center gap-1.5 transition-all active:scale-[0.98] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
            group.isMember
              ? 'bg-secondary-container text-on-secondary-container border border-secondary/30 hover:bg-secondary-container/80'
              : 'bg-primary text-on-primary shadow-sm hover:opacity-95'
          }`}
        >
          {group.isMember && <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
          <span>{group.isMember ? 'Joined' : 'Join'}</span>
        </button>
      </div>
    </article>
  );
};
