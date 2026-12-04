import React from 'react';

function getInitials(name, handle) {
  const src = (name || handle || '?').replace(/^Sample:\s*/i, '').trim();
  const parts = src.split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return src.slice(0, 2).toUpperCase();
}

export function PunterAvatar({ name, handle, avatarUrl, size = 34 }) {
  const [imgError, setImgError] = React.useState(false);

  React.useEffect(() => {
    setImgError(false);
  }, [avatarUrl]);

  const showImg = Boolean(avatarUrl) && !imgError;

  return (
    <div
      className="avatar"
      style={{
        width: size,
        height: size,
        fontSize: size <= 28 ? 11 : 12.5
      }}
    >
      {showImg ? (
        <img
          src={avatarUrl}
          alt={name || `@${handle}`}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setImgError(true)}
        />
      ) : (
        getInitials(name, handle)
      )}
    </div>
  );
}
