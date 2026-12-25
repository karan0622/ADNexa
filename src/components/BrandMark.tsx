import React from 'react';

/** Default studio mark, used until a logo is uploaded in Settings. */
export function BrandMark({ className = 'w-8 h-8' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={`shrink-0 ${className}`} aria-hidden="true">
      <rect width="32" height="32" rx="7" fill="var(--accent)" />
      <path
        d="M13.1 7h5.8L26 25h-5.3l-1.2-3.4h-7.1L11.2 25H6zm.7 10.6h4.3L16 11.4z"
        fill="var(--accent-ink)"
        fillRule="evenodd"
      />
    </svg>
  );
}
