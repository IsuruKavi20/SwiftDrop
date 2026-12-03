import React, { useEffect, useState } from 'react';
import { NavLink } from 'react-router-dom';
import logoMark from '../../assets/brand/logo-mark.svg';
import { navigate, routes } from '../../app/router';
import { logOut } from '../../features/auth/api/authApi';
import { otherAreas } from '../../features/auth/lib/areas';
import { courierService } from '../../services/courier/courierService';
import type { CourierProfile } from '../../types/courier';
import {
  TruckIcon,
  HomeIcon,
  PackageIcon,
  ClockIcon,
  BellIcon,
  UserIcon,
  LogoutIcon,
  ShieldCheckIcon,
  ChevronRightIcon,
} from '../common/Icons';

export const DesktopSidebar: React.FC = () => {
  const [profile, setProfile] = useState<CourierProfile | null>(null);

  useEffect(() => {
    let isMounted = true;
    courierService.getCourierProfile()
      .then((p) => {
        if (isMounted) setProfile(p);
      })
      .catch(() => {});

    return () => {
      isMounted = false;
    };
  }, []);

  const handleLogout = async () => {
    try {
      await logOut();
    } catch {
      // Continue navigation even if revoke fails
    }
    navigate(routes.login, { replace: true });
  };

  const switchableAreas = otherAreas('courier');

  const displayName = profile?.fullName || 'Courier Personnel';
  const displayZone = profile?.assignedZone || 'Fleet Operations';
  const initials = displayName
    .split(' ')
    .filter(Boolean)
    .map((n) => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase() || 'CP';

  return (
    <aside className="sidebar" aria-label="Main Navigation">
      {/* Brand Header */}
      <div className="brand-header">
        <div className="brand-logo-icon">
          <img src={logoMark} width={22} height={22} alt="" />
        </div>
        <div className="brand-title-wrap">
          <span className="brand-title">SwiftDrop</span>
          <span className="brand-subtitle">FLEET LOGISTICS</span>
        </div>
        <span className="brand-role-chip">COURIER</span>
      </div>

      {/* Courier Portal Status Badge */}
      <div className="portal-pill" title="Connected to Dispatch Telemetry">
        <div className="portal-pill-left">
          <TruckIcon size={15} color="var(--primary-active)" />
          <span>Courier Portal</span>
        </div>
        <span className="portal-live-pill">
          <span className="portal-live-dot" title="Operational Connection Active" />
          <span>Live</span>
        </span>
      </div>

      {/* Navigation Links */}
      <nav className="sidebar-nav">
        <div className="nav-section">
          <span className="nav-section-label">Operations</span>
          <ul className="nav-list">
            <li>
              <NavLink
                to="/courier/dashboard"
                className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
              >
                <span className="nav-icon-box"><HomeIcon size={18} className="nav-icon" /></span>
                <span className="nav-item-label">Dashboard</span>
              </NavLink>
            </li>
            <li>
              <NavLink
                to="/courier/deliveries"
                className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
              >
                <span className="nav-icon-box"><PackageIcon size={18} className="nav-icon" /></span>
                <span className="nav-item-label">My Deliveries</span>
              </NavLink>
            </li>
            <li>
              <NavLink
                to="/courier/history"
                className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
              >
                <span className="nav-icon-box"><ClockIcon size={18} className="nav-icon" /></span>
                <span className="nav-item-label">History</span>
              </NavLink>
            </li>
            <li>
              <NavLink
                to="/courier/notifications"
                className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
              >
                <span className="nav-icon-box"><BellIcon size={18} className="nav-icon" /></span>
                <span className="nav-item-label">Notifications</span>
              </NavLink>
            </li>
            <li>
              <NavLink
                to="/courier/profile"
                className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
              >
                <span className="nav-icon-box"><UserIcon size={18} className="nav-icon" /></span>
                <span className="nav-item-label">Profile</span>
              </NavLink>
            </li>
          </ul>
        </div>

        {switchableAreas.length > 0 && (
          <div className="nav-section nav-section-secondary">
            <span className="nav-section-label">Other Areas</span>
            <ul className="nav-list">
              {switchableAreas.map((area) => (
                <li key={area.id}>
                  <button
                    type="button"
                    onClick={() => navigate(area.path)}
                    className="nav-item nav-item-button"
                    title={area.description}
                  >
                    <span className="nav-icon-box"><PackageIcon size={17} className="nav-icon" /></span>
                    <span className="nav-item-label">{area.label}</span>
                    <ChevronRightIcon size={14} className="nav-item-arrow" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </nav>

      <div className="sidebar-footer">
        <div className="sidebar-courier-card" title={`Service Territory: ${displayZone}`}>
          <div className="courier-avatar-mini">{initials}</div>
          <div className="courier-card-details">
            <span className="courier-card-name">{displayName}</span>
            <span className="courier-card-badge">
              <ShieldCheckIcon size={12} color="var(--success)" />
              <span>Verified Driver</span>
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={handleLogout}
          className="sidebar-logout-btn"
          title="Sign out of Courier Portal"
        >
          <span className="nav-icon-box"><LogoutIcon size={17} /></span>
          <span>Sign Out</span>
        </button>
      </div>
    </aside>
  );
};
