import React, { useEffect, useState } from 'react';

export type AvatarSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl' | '2xl';

interface AvatarProps {
  src?: string | null;
  name?: string | null;
  alt?: string;
  size?: AvatarSize;
  ring?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<AvatarSize, string> = {
  xs: 'w-7 h-7 text-[11px]',
  sm: 'w-8 h-8 text-xs',
  md: 'w-10 h-10 text-sm',
  lg: 'w-12 h-12 text-base',
  xl: 'w-16 h-16 text-2xl',
  '2xl': 'w-20 h-20 sm:w-24 sm:h-24 text-3xl sm:text-4xl',
};

function sanitizeAvatarUrl(raw?: string | null): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('data:image/') ||
    trimmed.startsWith('blob:')
  ) {
    return trimmed;
  }
  return '';
}

export const Avatar: React.FC<AvatarProps> = ({
  src,
  name,
  alt,
  size = 'md',
  ring = false,
  className = '',
}) => {
  const cleanSrc = sanitizeAvatarUrl(src);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [cleanSrc]);

  const label = (name || alt || 'Explorer').trim() || 'Explorer';
  const initial = (label.charAt(0) || 'E').toUpperCase();
  const sizeClass = SIZE_CLASSES[size];
  const ringClass = ring ? 'ring-2 ring-primary-fixed' : '';

  if (cleanSrc && !imgFailed) {
    return (
      <img
        src={cleanSrc}
        alt={alt || label}
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className={`${sizeClass} rounded-full object-cover shrink-0 bg-surface-container ${ringClass} ${className}`.trim()}
      />
    );
  }

  return (
    <div
      role="img"
      aria-label={alt || label}
      className={`${sizeClass} rounded-full bg-primary-container text-on-primary-container font-bold flex items-center justify-center shrink-0 select-none ${ringClass} ${className}`.trim()}
    >
      {initial}
    </div>
  );
};
