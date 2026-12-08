import React, { useEffect, useState } from 'react';
import { isSafeRemotePhotoUrl } from '../utils/customerValidation';

interface CustomerAvatarProps {
  name?: string | null;
  src?: string | null;
  fallbackSrc?: string | null;
  className?: string;
  sizeClassName?: string;
  roundedClassName?: string;
  title?: string;
}

function getInitials(name?: string | null): string {
  const clean = String(name || '').trim();
  if (!clean) return 'C';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}

export const CustomerAvatar: React.FC<CustomerAvatarProps> = ({
  name,
  src,
  fallbackSrc,
  className = '',
  sizeClassName = 'w-9 h-9',
  roundedClassName = 'rounded-full',
  title,
}) => {
  const safeFallback = fallbackSrc && isSafeRemotePhotoUrl(fallbackSrc) ? fallbackSrc : '';
  const safeDirect = src && isSafeRemotePhotoUrl(src) ? src : '';
  const initialPrimary = safeFallback || safeDirect;

  const [activeSrc, setActiveSrc] = useState<string>(initialPrimary);
  const [triedProxy, setTriedProxy] = useState(false);

  useEffect(() => {
    setActiveSrc(initialPrimary);
    setTriedProxy(false);
  }, [initialPrimary]);

  const handleImageError = () => {
    if (
      !triedProxy &&
      activeSrc &&
      /^https:\/\//i.test(activeSrc)
    ) {
      setTriedProxy(true);
      setActiveSrc(`/api/erp/storage/proxy-image?url=${encodeURIComponent(activeSrc)}`);
      return;
    }
    if (safeDirect && activeSrc === safeFallback && safeDirect !== safeFallback) {
      setActiveSrc(safeDirect);
      return;
    }
    setActiveSrc('');
  };

  if (activeSrc) {
    return (
      <img
        src={activeSrc}
        alt={name || 'Customer'}
        title={title || name || 'Customer'}
        referrerPolicy="no-referrer"
        loading="lazy"
        onError={handleImageError}
        className={`${sizeClassName} ${roundedClassName} object-cover object-center border border-neutral-200 dark:border-neutral-700 bg-neutral-100 dark:bg-neutral-800 shrink-0 ${className}`}
      />
    );
  }

  return (
    <div
      title={title || name || 'Customer'}
      className={`${sizeClassName} ${roundedClassName} bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 flex items-center justify-center text-xs font-semibold text-neutral-700 dark:text-neutral-200 shrink-0 select-none ${className}`}
    >
      {getInitials(name)}
    </div>
  );
};
