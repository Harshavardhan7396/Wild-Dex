import React from 'react';
import { Link } from 'react-router-dom';
import type { AskAuthor } from '../../services/askService';
import { Avatar } from '../common/Avatar';

interface AskAuthorLinkProps {
  author: AskAuthor;
  sizeClass?: string;
}

export const AskAuthorLink: React.FC<AskAuthorLinkProps> = ({
  author,
  sizeClass = 'w-7 h-7',
}) => {
  const label = author.displayName || author.username || 'Explorer';
  const hasProfileRoute = Boolean(author.username && author.username.trim());

  const content = (
    <>
      <Avatar
        src={author.avatarUrl}
        name={label}
        size="xs"
        className={sizeClass}
      />
      <span className="font-label-md text-xs text-on-surface font-medium truncate">
        {label}
      </span>
    </>
  );

  if (!hasProfileRoute) {
    return (
      <span className="inline-flex items-center gap-2 min-w-0">
        {content}
      </span>
    );
  }

  return (
    <Link
      to={`/u/${encodeURIComponent(author.username)}`}
      onClick={(e) => e.stopPropagation()}
      className="inline-flex items-center gap-2 min-w-0 rounded-full hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary transition-colors"
    >
      {content}
    </Link>
  );
};
