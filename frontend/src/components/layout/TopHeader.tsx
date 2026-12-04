import React from 'react';
import { useNavigate } from 'react-router-dom';
import { BellIcon } from '../common/Icons';
import { getAccessToken, readClaims } from '../../features/auth/lib/session';

interface TopHeaderProps {
  title?: string;
  subtitle?: string;
  courierName?: string;
  courierZone?: string;
  avatarUrl?: string;
}

function getFallbackCourierName(): string {
  try {
    const token = getAccessToken();
    if (!token) return 'Courier Personnel';
    const claims = readClaims(token);
    return claims.name?.trim() || 'Courier Personnel';
  } catch {
    return 'Courier Personnel';
  }
}

export const TopHeader: React.FC<TopHeaderProps> = ({
  title = 'Courier Dashboard',
  subtitle = 'Manage assigned parcels and update delivery progress.',
  courierName,
  courierZone = 'Fleet Operations',
  avatarUrl,
}) => {
  const navigate = useNavigate();

  const resolvedName = courierName?.trim() || getFallbackCourierName();
  const resolvedZone = courierZone?.trim() || 'Fleet Operations';

  const initials = resolvedName
    .split(' ')
    .filter(Boolean)
    .map((n) => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase() || 'CP';

  return (
    <header className="top-header">
      <div className="header-left">
        <span className="header-eyebrow">COURIER / OPERATIONS</span>
        <div className="header-title-row">
          <h1>{title}</h1>
          <div className="header-status-pill" title="Live Courier Dispatch Telemetry Connected">
            <span className="live-status-dot" />
            <span className="live-status-text">ON SHIFT</span>
          </div>
        </div>
        <p>{subtitle}</p>
      </div>

      <div className="header-actions">
        {/* Notification Bell */}
        <button
          type="button"
          className="icon-btn header-notification-btn"
          aria-label="View Notifications"
          title="Notifications & Dispatch Broadcasts"
          onClick={() => navigate('/courier/notifications')}
        >
          <BellIcon size={18} color="var(--text-primary)" />
        </button>

        {/* Profile Chip */}
        <div
          className="profile-chip"
          role="button"
          tabIndex={0}
          title="View Courier Profile & Shift Settings"
          onClick={() => navigate('/courier/profile')}
          onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && navigate('/courier/profile')}
        >
          <div className="avatar">
            {avatarUrl ? (
              <img src={avatarUrl} alt={resolvedName} className="avatar-img" />
            ) : (
              initials
            )}
          </div>
          <div className="profile-info">
            <span className="profile-name">
              {resolvedName}
            </span>
            <span className="profile-role">{resolvedZone}</span>
          </div>
        </div>
      </div>
    </header>
  );
};
