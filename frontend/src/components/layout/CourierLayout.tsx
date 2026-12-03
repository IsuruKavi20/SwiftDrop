import React, { useEffect, useState } from 'react';
import { Outlet } from 'react-router-dom';
import { DesktopSidebar } from './DesktopSidebar';
import { MobileBottomNav } from './MobileBottomNav';
import { navigate, routes } from '../../app/router';
import { env } from '../../config/env';
import { claimsWithFreshRoles } from '../../features/auth/lib/freshClaims';
import { hasCourierAccess } from '../../features/auth/lib/session';

export const CourierLayout: React.FC = () => {
  const [authChecked, setAuthChecked] = useState(env.isCourierMockMode);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    if (env.isCourierMockMode) {
      return;
    }

    let isMounted = true;
    void claimsWithFreshRoles('delivery:read-own').then((claims) => {
      if (!isMounted) return;
      if (!claims) {
        navigate(routes.login, { replace: true });
        return;
      }

      const isCourier = hasCourierAccess(claims.entitlements, claims.roles);
      if (!isCourier) {
        setAuthError('Access Denied: Your account does not hold COURIER permissions.');
      }
      setAuthChecked(true);
    });

    return () => {
      isMounted = false;
    };
  }, []);

  if (!authChecked) {
    return (
      <div className="app-container courier-auth-screen">
        <div className="courier-auth-card" role="status">
          <div className="courier-auth-spinner" aria-hidden="true" />
          <p className="courier-auth-title">Verifying Courier Authorization…</p>
          <span className="courier-auth-sub">Syncing your SwiftDrop dispatch session</span>
        </div>
      </div>
    );
  }

  if (authError) {
    return (
      <div className="app-container courier-auth-screen">
        <div className="courier-auth-card">
          <div className="courier-auth-badge">🔒</div>
          <h2 className="courier-auth-heading">Courier Access Control</h2>
          <p className="courier-auth-error">{authError}</p>
          <button
            type="button"
            className="btn-action primary btn-action-lg"
            onClick={() => {
              navigate(routes.account, { replace: true });
            }}
          >
            Go to My Area
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="app-container">
      <div className="dashboard-viewport">
        {/* Fixed Desktop Sidebar */}
        <DesktopSidebar />

        {/* Main Content Viewport */}
        <main className="dashboard-main">
          <Outlet />
        </main>
      </div>

      {/* Mobile Fixed Bottom Navigation */}
      <MobileBottomNav />
    </div>
  );
};
