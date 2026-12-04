import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { TopHeader } from '../../components/layout/TopHeader';
import { navigate, routes } from '../../app/router';
import { logOut } from '../../features/auth/api/authApi';
import { courierService } from '../../services/courier/courierService';
import type { CourierProfile, DashboardStats } from '../../types/courier';
import {
  TruckIcon,
  PhoneIcon,
  ShieldCheckIcon,
  CheckCircleIcon,
  AlertCircleIcon,
  LocationPinIcon,
  CopyIcon,
  CheckIcon,
  ArrowRightIcon,
  LogoutIcon,
  PackageIcon,
  ClockIcon,
  UserIcon,
} from '../../components/common/Icons';

function formatVehicleLabel(vehicleType?: string): string {
  if (!vehicleType) return 'Unassigned';
  return vehicleType
    .trim()
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export const ProfilePage: React.FC = () => {
  const [profile, setProfile] = useState<CourierProfile | null>(null);
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  // Editable contact phone state
  const [phoneNumber, setPhoneNumber] = useState<string>('');
  const [saving, setSaving] = useState<boolean>(false);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<boolean>(false);
  const [avatarFailed, setAvatarFailed] = useState<boolean>(false);

  useEffect(() => {
    let isMounted = true;
    Promise.all([
      courierService.getCourierProfile(),
      courierService.getDashboardStats(),
    ])
      .then(([p, s]) => {
        if (isMounted) {
          setProfile(p);
          setStats(s);
          setPhoneNumber(p.phoneNumber || '');
          setAvatarFailed(false);
          setError(null);
        }
      })
      .catch((err: unknown) => {
        if (isMounted) {
          setError(err instanceof Error ? err.message : 'Failed to retrieve profile data.');
        }
      })
      .finally(() => {
        if (isMounted) {
          setLoading(false);
        }
      });

    return () => {
      isMounted = false;
    };
  }, []);

  const initialPhone = profile?.phoneNumber || '';
  const hasChanges = phoneNumber.trim() !== initialPhone.trim();

  const handleResetForm = () => {
    setPhoneNumber(initialPhone);
    setSaveError(null);
  };

  const handleSaveContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;

    const trimmedPhone = phoneNumber.trim();

    if (!trimmedPhone) {
      setSaveError('Contact phone number cannot be blank.');
      return;
    }
    if (trimmedPhone.length > 30) {
      setSaveError('Phone number must be 30 characters or fewer.');
      return;
    }

    try {
      setSaving(true);
      setSaveError(null);
      setSaveSuccess(null);
      const updated = await courierService.updateCourierProfile({
        phoneNumber: trimmedPhone,
        vehicleType: profile.vehicleType,
      });
      setProfile(updated);
      setPhoneNumber(updated.phoneNumber || trimmedPhone);
      setSaveSuccess('Contact phone number updated successfully.');
      setTimeout(() => setSaveSuccess(null), 4000);
    } catch (err: unknown) {
      setSaveError(err instanceof Error ? err.message : 'Failed to update contact number.');
    } finally {
      setSaving(false);
    }
  };

  const handleCopyId = () => {
    if (!profile?.id) return;
    navigator.clipboard.writeText(profile.id);
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 2000);
  };

  const handleLogout = async () => {
    try {
      await logOut();
    } catch {
      // Proceed to login even if token revocation fails
    }
    navigate(routes.login, { replace: true });
  };

  if (loading && !profile) {
    return (
      <div className="profile-skeleton-view">
        <div className="skeleton-row shimmer" style={{ height: '124px', marginBottom: '20px' }} />
        <div className="skeleton-stats-grid">
          <div className="skeleton-card shimmer" style={{ height: '360px' }} />
          <div className="skeleton-card shimmer" style={{ height: '360px' }} />
        </div>
      </div>
    );
  }

  if (error || !profile) {
    return (
      <div className="dashboard-error-card">
        <div className="dashboard-error-icon">
          <AlertCircleIcon size={32} color="var(--danger)" />
        </div>
        <h2 className="dashboard-error-title">Profile Data Unavailable</h2>
        <p className="dashboard-error-text">
          {error || 'Unable to retrieve your operational profile from the server.'}
        </p>
        <button
          type="button"
          className="btn-action primary"
          onClick={() => window.location.reload()}
        >
          Retry Connection
        </button>
      </div>
    );
  }

  const displayName = profile.fullName?.trim() || 'Authorized Courier';
  const displayZone = profile.assignedZone?.trim() || 'Unassigned';
  const displayEmail = profile.email?.trim() || 'Managed via SwiftDrop Auth';
  const displayVehicle = formatVehicleLabel(profile.vehicleType);
  const shortCourierId = profile.id ? `${profile.id.slice(0, 8).toUpperCase()}…` : 'N/A';

  const initials = displayName
    .split(' ')
    .filter(Boolean)
    .map((n) => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase() || 'CP';

  const totalWorkload = stats?.assignedToday ?? 0;
  const deliveredCount = stats?.delivered ?? 0;
  const inProgressCount = stats?.inProgress ?? 0;
  const failedCount = stats?.failed ?? 0;
  const completionPct = Math.min(100, Math.max(0, stats?.completionPercentage ?? 0));

  const pctOf = (count: number) =>
    totalWorkload > 0 ? Math.min(100, Math.round((count / totalWorkload) * 100)) : 0;

  // SVG Donut math (radius = 38)
  const ringRadius = 38;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference - (completionPct / 100) * ringCircumference;

  return (
    <>
      <TopHeader
        title="Courier Profile & Settings"
        subtitle="Operational credentials, contact number, fleet assignment, and shift telemetry."
        courierName={displayName}
        courierZone={displayZone}
        avatarUrl={!avatarFailed ? profile.avatarUrl : undefined}
      />

      {saveSuccess && (
        <div className="detail-toast-alert success">
          <div className="toast-left">
            <CheckCircleIcon size={18} color="var(--success)" />
            <span>{saveSuccess}</span>
          </div>
          <button
            type="button"
            className="toast-close-btn"
            onClick={() => setSaveSuccess(null)}
            aria-label="Dismiss notification"
          >
            ✕
          </button>
        </div>
      )}

      {saveError && (
        <div className="detail-toast-alert error">
          <div className="toast-left">
            <AlertCircleIcon size={18} color="var(--danger)" />
            <span>{saveError}</span>
          </div>
          <button
            type="button"
            className="toast-close-btn"
            onClick={() => setSaveError(null)}
            aria-label="Dismiss error"
          >
            ✕
          </button>
        </div>
      )}

      {/* Modern Hero Identity Banner */}
      <section className="content-card profile-hero-card" aria-label="Courier identity overview">
        <div className="profile-hero-main">
          <div className="profile-avatar-frame">
            {profile.avatarUrl && !avatarFailed ? (
              <img
                src={profile.avatarUrl}
                alt={displayName}
                className="profile-large-avatar-img"
                onError={() => setAvatarFailed(true)}
              />
            ) : (
              <div className="profile-large-avatar">{initials}</div>
            )}
            <span
              className={`profile-avatar-dot ${profile.isActive ? 'online' : 'offline'}`}
              title={profile.isActive ? 'Dispatch eligible' : 'Inactive / awaiting activation'}
            />
          </div>

          <div className="profile-hero-meta">
            <div className="profile-name-row">
              <h2 className="profile-name-lg">{displayName}</h2>
              <span className="profile-verified-chip" title="Verified SwiftDrop Courier">
                <ShieldCheckIcon size={13} color="var(--success)" />
                <span>Verified Courier</span>
              </span>
              <span className={`profile-status-pill ${profile.isActive ? 'active' : 'inactive'}`}>
                <span className="profile-status-dot" />
                <span>{profile.isActive ? 'Dispatch Eligible' : 'Inactive / Pending'}</span>
              </span>
            </div>

            <div className="profile-hero-subrow">
              <span className="profile-hero-chip">
                <LocationPinIcon size={13} color="var(--primary-active)" />
                <span>{displayZone}</span>
              </span>
              <span className="profile-hero-chip">
                <TruckIcon size={13} color="var(--primary-active)" />
                <span>{displayVehicle}</span>
              </span>
              <button
                type="button"
                className="profile-id-copy-btn"
                onClick={handleCopyId}
                title={`Copy full Courier ID: ${profile.id}`}
              >
                {copiedId ? (
                  <>
                    <CheckIcon size={12} color="var(--success)" />
                    <span>ID Copied</span>
                  </>
                ) : (
                  <>
                    <CopyIcon size={12} />
                    <span>ID: {shortCourierId}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>

        <div className="profile-hero-actions">
          <Link to="/courier/deliveries" className="btn-action primary">
            <PackageIcon size={15} />
            <span>Active Route</span>
          </Link>
          <Link to="/courier/history" className="btn-action secondary">
            <ClockIcon size={15} />
            <span>Shift History</span>
          </Link>
        </div>
      </section>

      {/* Main Two-Column Settings & Performance Grid */}
      <div className="profile-grid">
        {/* Left Column: Contact Settings + Account & Fleet Assignment */}
        <div className="profile-left-stack">
          {/* Editable Contact Settings Card */}
          <section className="content-card profile-section-card" aria-label="Contact settings">
            <div className="profile-section-head">
              <div>
                <h3 className="card-title">Contact Settings</h3>
                <p className="card-subtitle-small">
                  Keep your contact phone updated for dispatcher and customer coordination.
                </p>
              </div>
              <span className="profile-section-tag editable">Self-Service</span>
            </div>

            <form onSubmit={handleSaveContact} className="profile-settings-form">
              <div className="profile-field-block">
                <label htmlFor="courier-phone-input" className="profile-field-label">
                  Contact Phone Number
                </label>
                <div className="phone-input-wrap">
                  <PhoneIcon size={16} color="var(--text-muted)" className="phone-icon" />
                  <input
                    id="courier-phone-input"
                    type="tel"
                    required
                    maxLength={30}
                    placeholder="+94 77 123 4567"
                    value={phoneNumber}
                    onChange={(e) => setPhoneNumber(e.target.value)}
                    className="profile-phone-input"
                  />
                </div>
                <span className="profile-field-hint">
                  Shared with dispatchers and recipients for smooth parcel handover coordination.
                </span>
              </div>

              <div className="profile-form-footer">
                <span className="profile-dirty-hint">
                  {hasChanges ? 'You have unsaved changes' : 'Contact number is up to date'}
                </span>
                <div className="profile-form-actions">
                  {hasChanges && (
                    <button
                      type="button"
                      className="btn-action secondary"
                      onClick={handleResetForm}
                      disabled={saving}
                    >
                      Discard
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={saving || !hasChanges}
                    className="btn-action primary"
                  >
                    {saving ? 'Saving Contact...' : 'Save Contact'}
                  </button>
                </div>
              </div>
            </form>
          </section>

          {/* Account Credentials & Fleet Assignment Card (Read-Only) */}
          <section className="content-card profile-section-card" aria-label="Account and fleet assignment details">
            <div className="profile-section-head">
              <div>
                <h3 className="card-title">Account Identity & Fleet Assignment</h3>
                <p className="card-subtitle-small">
                  Official credentials synced from SwiftDrop Auth and fleet dispatch controls.
                </p>
              </div>
              <span className="profile-section-tag readonly">Managed</span>
            </div>

            <div className="profile-info-grid">
              <div className="profile-info-tile">
                <span className="profile-tile-label">
                  <UserIcon size={13} />
                  <span>Full Name</span>
                </span>
                <span className="profile-tile-value">{displayName}</span>
                <span className="profile-tile-meta">Synced from SwiftDrop Auth</span>
              </div>

              <div className="profile-info-tile">
                <span className="profile-tile-label">Email Address</span>
                <span className="profile-tile-value profile-tile-truncate" title={displayEmail}>
                  {displayEmail}
                </span>
                <span className="profile-tile-meta">Account sign-in identifier</span>
              </div>

              <div className="profile-info-tile">
                <span className="profile-tile-label">
                  <TruckIcon size={13} />
                  <span>Assigned Vehicle</span>
                </span>
                <span className="profile-tile-value">{displayVehicle}</span>
                <span className="profile-tile-meta">Managed by Fleet Dispatch</span>
              </div>

              <div className="profile-info-tile">
                <span className="profile-tile-label">
                  <LocationPinIcon size={13} />
                  <span>Assigned Zone</span>
                </span>
                <span className="profile-tile-value">{displayZone}</span>
                <span className="profile-tile-meta">Assigned by Dispatcher</span>
              </div>

              <div className="profile-info-tile profile-info-tile-wide">
                <span className="profile-tile-label">
                  <ShieldCheckIcon size={13} />
                  <span>Dispatch Eligibility</span>
                </span>
                <span className={`profile-tile-value ${profile.isActive ? 'text-success' : 'text-muted'}`}>
                  {profile.isActive ? 'Active & Eligible for Assignments' : 'Inactive / Awaiting Activation'}
                </span>
                <span className="profile-tile-meta">Controlled by Fleet Administration</span>
              </div>
            </div>

            <div className="profile-security-notice">
              <span className="notice-headline">Operational Fleet & Territory Policy</span>
              <p className="notice-body">
                Your name and email are managed centrally by SwiftDrop Auth, while your assigned vehicle, delivery zone, and dispatch eligibility are controlled exclusively by SwiftDrop Dispatcher operations. Contact your fleet administrator to request changes.
              </p>
            </div>

            <div className="profile-account-actions">
              <button
                type="button"
                className="btn-action secondary"
                onClick={() => navigate(routes.forgotPassword)}
              >
                <span>Change / Reset Password</span>
                <ArrowRightIcon size={14} />
              </button>
              <button
                type="button"
                className="btn-action profile-signout-btn"
                onClick={handleLogout}
              >
                <LogoutIcon size={15} />
                <span>Sign Out</span>
              </button>
            </div>
          </section>
        </div>

        {/* Right Column: Shift Performance Telemetry */}
        <aside className="profile-right-stack">
          <div className="content-card profile-perf-card">
            <div className="card-header-row">
              <div>
                <h3 className="card-title">Shift Performance</h3>
                <span className="card-subtitle-small">Live fulfillment telemetry</span>
              </div>
              <span className="perf-rate-pill">{completionPct}% Complete</span>
            </div>

            {/* Circular Completion Ring Summary */}
            <div className="profile-perf-ring-row">
              <div className="profile-ring-wrap">
                <svg width="96" height="96" viewBox="0 0 96 96" className="profile-ring-svg">
                  <circle
                    cx="48"
                    cy="48"
                    r={ringRadius}
                    fill="none"
                    stroke="rgba(227, 220, 203, 0.55)"
                    strokeWidth="8"
                  />
                  <circle
                    cx="48"
                    cy="48"
                    r={ringRadius}
                    fill="none"
                    stroke="var(--primary-active)"
                    strokeWidth="8"
                    strokeLinecap="round"
                    strokeDasharray={ringCircumference}
                    strokeDashoffset={ringOffset}
                    transform="rotate(-90 48 48)"
                    className="profile-ring-progress"
                  />
                </svg>
                <div className="profile-ring-center">
                  <span className="profile-ring-pct">{completionPct}%</span>
                  <span className="profile-ring-sub">DONE</span>
                </div>
              </div>
              <div className="profile-ring-summary">
                <span className="profile-ring-headline">
                  {deliveredCount} of {totalWorkload} delivered
                </span>
                <p className="profile-ring-desc">
                  {inProgressCount > 0
                    ? `${inProgressCount} parcel${inProgressCount === 1 ? '' : 's'} currently active on your route.`
                    : totalWorkload > 0
                    ? 'All active parcels are awaiting pickup or completed.'
                    : 'No parcels assigned yet for this shift.'}
                </p>
              </div>
            </div>

            <div className="perf-metric-stack">
              <div className="perf-metric-box gold">
                <div className="perf-box-header">
                  <span>Total Workload</span>
                  <span className="perf-box-val">{totalWorkload}</span>
                </div>
                <div className="perf-box-bar-track">
                  <div
                    className="perf-box-bar-fill gold"
                    style={{ width: totalWorkload > 0 ? '100%' : '0%' }}
                  />
                </div>
              </div>

              <div className="perf-metric-box green">
                <div className="perf-box-header">
                  <span>Successful Handover</span>
                  <span className="perf-box-val">{deliveredCount}</span>
                </div>
                <div className="perf-box-bar-track">
                  <div
                    className="perf-box-bar-fill green"
                    style={{ width: `${pctOf(deliveredCount)}%` }}
                  />
                </div>
              </div>

              <div className="perf-metric-box blue">
                <div className="perf-box-header">
                  <span>Currently En Route</span>
                  <span className="perf-box-val">{inProgressCount}</span>
                </div>
                <div className="perf-box-bar-track">
                  <div
                    className="perf-box-bar-fill blue"
                    style={{ width: `${pctOf(inProgressCount)}%` }}
                  />
                </div>
              </div>

              <div className="perf-metric-box red">
                <div className="perf-box-header">
                  <span>Attempt Failures</span>
                  <span className="perf-box-val">{failedCount}</span>
                </div>
                <div className="perf-box-bar-track">
                  <div
                    className="perf-box-bar-fill red"
                    style={{ width: `${pctOf(failedCount)}%` }}
                  />
                </div>
              </div>
            </div>

            <Link to="/courier/history" className="profile-perf-footer-link">
              <span>Inspect Completed Delivery Log</span>
              <ArrowRightIcon size={14} />
            </Link>
          </div>
        </aside>
      </div>
    </>
  );
};
