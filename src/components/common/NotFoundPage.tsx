import React from 'react';
import { Link } from 'react-router-dom';

export const NotFoundPage: React.FC = () => {
  return (
    <div className="w-full max-w-md mx-auto px-4 py-14 flex flex-col items-center text-center space-y-4">
      <div className="w-16 h-16 rounded-full bg-surface-container-high text-on-surface-variant flex items-center justify-center">
        <span className="material-symbols-outlined text-[32px]" aria-hidden="true">
          explore_off
        </span>
      </div>
      <div className="space-y-1.5">
        <h1 className="font-headline-sm text-xl sm:text-2xl text-on-surface font-bold">
          Page not found
        </h1>
        <p className="font-body-sm text-sm text-on-surface-variant leading-relaxed">
          The page you are looking for does not exist or cannot be viewed.
        </p>
      </div>
      <Link
        to="/"
        className="px-6 py-2.5 min-h-[44px] rounded-full bg-primary text-on-primary font-label-md text-sm font-semibold shadow-sm hover:opacity-95 inline-flex items-center justify-center"
      >
        Back to Home
      </Link>
    </div>
  );
};
