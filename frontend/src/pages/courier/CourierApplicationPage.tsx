import { useCallback, useEffect, useState, type FormEvent } from 'react';
import idIcon from '../../assets/auth/icon-id.svg';
import globeIcon from '../../assets/auth/icon-globe.svg';
import userIcon from '../../assets/auth/icon-user.svg';
import { navigate, routes } from '../../app/router';
import { logOut, refresh } from '../../features/auth/api/authApi';
import { withNext } from '../../features/auth/lib/landing';
import { getAccessToken, hasCourierAccess, readClaims } from '../../features/auth/lib/session';
import { AuthLayout } from '../../features/auth/components/AuthLayout';
import { Alert, PrimaryButton, TextField } from '../../features/auth/components/FormControls';
import formStyles from '../../features/auth/components/FormControls.module.css';
import { Icon } from '../../shared/ui/Icon';
import {
  COURIER_NOTE_MAX_LENGTH,
  COURIER_VEHICLE_TYPES,
  CourierApplicationApiError,
  formatCourierApplicationNote,
  getMyCourierApplications,
  selectActiveCourierApplication,
  submitCourierApplication,
  withdrawCourierApplication,
  type CourierRoleApplication,
} from '../../features/courier/api/courierRoleApplications';

const PHONE_REGEX = /^\+?[0-9][0-9 ]{8,19}$/;

function formatSubmittedDate(iso?: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function CourierApplicationPage() {
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  const [alreadyCourier, setAlreadyCourier] = useState(false);
  const [accountName, setAccountName] = useState<string | null>(null);
  const [accountEmail, setAccountEmail] = useState<string | null>(null);
  const [application, setApplication] = useState<CourierRoleApplication | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Application form fields (aligned with existing `courier` & `courier_profile` tables — zero DB migrations)
  const [phoneNumber, setPhoneNumber] = useState('');
  const [vehicleType, setVehicleType] = useState<string>('Motorcycle');
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [preferredZone, setPreferredZone] = useState('');
  const [additionalNote, setAdditionalNote] = useState('');

  const fetchApplicationState = useCallback(async (checkFreshToken: boolean) => {
    if (checkFreshToken) {
      await refresh();
    } else if (!getAccessToken() && !(await refresh())) {
      navigate(withNext(routes.login, routes.courierApply), { replace: true });
      return null;
    }

    const token = getAccessToken();
    if (!token) {
      navigate(withNext(routes.login, routes.courierApply), { replace: true });
      return null;
    }

    const claims = readClaims(token);
    const name = claims.name?.trim() || null;
    const email = claims.email?.trim() || null;

    if (hasCourierAccess(claims.entitlements, claims.roles)) {
      return { name, email, isCourier: true as const, app: null };
    }

    const apps = await getMyCourierApplications();
    return { name, email, isCourier: false as const, app: selectActiveCourierApplication(apps) };
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const result = await fetchApplicationState(false);
        if (cancelled || !result) return;
        setAccountName(result.name);
        setAccountEmail(result.email);
        setAlreadyCourier(result.isCourier);
        setApplication(result.app);
      } catch (err) {
        if (cancelled) return;
        if (err instanceof CourierApplicationApiError && err.status === 401) {
          navigate(withNext(routes.login, routes.courierApply), { replace: true });
          return;
        }
        setError(err instanceof Error ? err.message : 'Unable to load your courier application status.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [fetchApplicationState]);

  async function handleRecheckStatus() {
    setLoading(true);
    setError(null);
    try {
      const result = await fetchApplicationState(true);
      if (!result) return;
      setAccountName(result.name);
      setAccountEmail(result.email);
      setAlreadyCourier(result.isCourier);
      setApplication(result.app);
    } catch (err) {
      if (err instanceof CourierApplicationApiError && err.status === 401) {
        navigate(withNext(routes.login, routes.courierApply), { replace: true });
        return;
      }
      setError(err instanceof Error ? err.message : 'Unable to load your courier application status.');
    } finally {
      setLoading(false);
    }
  }

  const previewNoteLength = formatCourierApplicationNote({
    phoneNumber,
    vehicleType,
    vehicleNumber,
    preferredZone,
    additionalNote,
  }).length;

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setNotice(null);

    const trimmedPhone = phoneNumber.trim();
    const trimmedVehicle = vehicleType.trim();
    const trimmedPlate = vehicleNumber.trim();

    if (!trimmedPhone || !PHONE_REGEX.test(trimmedPhone) || trimmedPhone.length > 20) {
      setError('Enter a valid phone number (9 to 20 digits, e.g. 0771234567 or +94771234567).');
      return;
    }
    if (!trimmedVehicle || trimmedVehicle.length > 30) {
      setError('Select a valid vehicle type.');
      return;
    }
    if (!trimmedPlate || trimmedPlate.length > 30) {
      setError('Enter your vehicle registration number (e.g. WP ABC-1234).');
      return;
    }

    setSubmitting(true);
    try {
      const created = await submitCourierApplication({
        phoneNumber: trimmedPhone,
        vehicleType: trimmedVehicle,
        vehicleNumber: trimmedPlate,
        preferredZone: preferredZone.trim() || undefined,
        additionalNote: additionalNote.trim() || undefined,
      });
      setApplication(created);
    } catch (err) {
      if (err instanceof CourierApplicationApiError) {
        setError(err.message);
      } else {
        setError('Failed to submit your courier application. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleWithdraw() {
    if (!application) return;
    setWithdrawing(true);
    setError(null);
    try {
      await withdrawCourierApplication(application.id);
      setApplication(null);
      setNotice('Your pending courier application has been withdrawn. You can submit a new one anytime.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not withdraw your application.');
    } finally {
      setWithdrawing(false);
    }
  }

  async function handleOpenCourierDashboard() {
    setLoading(true);
    try {
      await refresh();
    } finally {
      navigate(routes.courierDashboard);
    }
  }

  async function handleSwitchAccount() {
    await logOut();
    navigate(withNext(routes.signup, routes.courierApply), { replace: true });
  }

  if (loading) {
    return (
      <AuthLayout
        headline="Deliver with SwiftDrop."
        tagline="Join our island-wide courier fleet and manage deliveries on the go."
        eyebrow="COURIERS"
        title="Courier Application"
        subtitle="Checking your courier application status…"
      >
        <p className={formStyles.hint}>Loading your account and application details…</p>
      </AuthLayout>
    );
  }

  if (alreadyCourier || application?.status === 'APPROVED') {
    return (
      <AuthLayout
        headline="Welcome to the Fleet."
        tagline="Your courier account is ready for dispatch assignments."
        eyebrow="APPLICATION APPROVED"
        title="You're a SwiftDrop Courier!"
        subtitle="Your courier role has been approved by our operations team."
      >
        <div className={formStyles.form}>
          <Alert kind="success">
            Congratulations{accountName ? `, ${accountName}` : ''}! Your account is approved as a verified SwiftDrop
            Courier.
          </Alert>
          <p className={formStyles.hint}>
            Open your Courier Dashboard to view assigned deliveries, update parcel statuses, and manage your profile.
          </p>
          <PrimaryButton type="button" onClick={() => void handleOpenCourierDashboard()}>
            Open Courier Dashboard
          </PrimaryButton>
        </div>
      </AuthLayout>
    );
  }

  if (application?.status === 'REJECTED') {
    return (
      <AuthLayout
        headline="Deliver with SwiftDrop."
        tagline="Join our island-wide courier fleet."
        eyebrow="APPLICATION UPDATE"
        title="Application Not Approved"
        subtitle="Our operations team reviewed your courier application."
      >
        <div className={formStyles.form}>
          {error && <Alert kind="error">{error}</Alert>}
          <Alert kind="error">
            {application.rejectionReason
              ? `Reason: ${application.rejectionReason}`
              : 'Your courier application could not be approved at this time.'}
          </Alert>
          <p className={formStyles.hint}>
            You can submit a new application after the 7-day cooldown period, or continue using your SwiftDrop customer
            account in the meantime.
          </p>
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
            <button
              type="button"
              className={`${formStyles.button} ${formStyles.secondary}`}
              style={{ flex: 1 }}
              onClick={() => {
                const details = application.parsedDetails;
                if (details.phoneNumber) setPhoneNumber(details.phoneNumber);
                if (details.vehicleType) setVehicleType(details.vehicleType);
                if (details.vehicleNumber) setVehicleNumber(details.vehicleNumber);
                if (details.preferredZone) setPreferredZone(details.preferredZone);
                if (details.additionalNote) setAdditionalNote(details.additionalNote);
                setApplication(null);
                setError(null);
              }}
            >
              Submit New Application
            </button>
            <button
              type="button"
              className={`${formStyles.button} ${formStyles.secondary}`}
              style={{ flex: 1 }}
              onClick={() => navigate(routes.account)}
            >
              Go to My Account
            </button>
          </div>
        </div>
      </AuthLayout>
    );
  }

  if (application?.status === 'PENDING') {
    const details = application.parsedDetails;
    const submittedText = formatSubmittedDate(application.createdAt);
    return (
      <AuthLayout
        headline="Deliver with SwiftDrop."
        tagline="Join our island-wide courier fleet."
        eyebrow="APPLICATION UNDER REVIEW"
        title="We're reviewing your application"
        subtitle="An administrator is verifying your courier details and vehicle information."
      >
        <div className={formStyles.form}>
          {error && <Alert kind="error">{error}</Alert>}
          <div
            style={{
              padding: '14px 16px',
              borderRadius: '14px',
              background: 'var(--color-page, #fcf9f0)',
              border: '1px solid var(--color-border, #e3dccb)',
              display: 'grid',
              gap: '6px',
              fontSize: '13.5px',
            }}
          >
            {accountName && (
              <div>
                <strong>Applicant:</strong> {accountName}
              </div>
            )}
            {accountEmail && (
              <div>
                <strong>Email:</strong> {accountEmail}
              </div>
            )}
            {details.phoneNumber && (
              <div>
                <strong>Phone:</strong> {details.phoneNumber}
              </div>
            )}
            {details.vehicleType && (
              <div>
                <strong>Vehicle:</strong> {details.vehicleType}
                {details.vehicleNumber ? ` · ${details.vehicleNumber}` : ''}
              </div>
            )}
            {details.preferredZone && (
              <div>
                <strong>Preferred Zone:</strong> {details.preferredZone}
              </div>
            )}
            {details.additionalNote && (
              <div>
                <strong>Notes:</strong> {details.additionalNote}
              </div>
            )}
            {submittedText && (
              <div style={{ color: 'var(--color-text-muted)' }}>
                <strong>Submitted:</strong> {submittedText}
              </div>
            )}
            <div style={{ color: '#856019', fontWeight: 700, marginTop: '4px' }}>
              Status: PENDING ADMIN APPROVAL
            </div>
          </div>

          <p className={formStyles.hint}>
            Once an admin approves your application, click <strong>Check Status Again</strong> below to open your
            Courier Dashboard immediately — no re-registration needed.
          </p>

          <PrimaryButton type="button" onClick={() => void handleRecheckStatus()}>
            Check Status Again
          </PrimaryButton>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '4px' }}>
            <button
              type="button"
              className={formStyles.link}
              onClick={() => navigate(routes.account)}
            >
              Continue to my account
            </button>
            <button
              type="button"
              className={formStyles.link}
              style={{ color: 'var(--color-error)' }}
              disabled={withdrawing}
              onClick={() => void handleWithdraw()}
            >
              {withdrawing ? 'Withdrawing…' : 'Withdraw application'}
            </button>
          </div>
        </div>
      </AuthLayout>
    );
  }

  // Screen 1: Courier Application Form
  return (
    <AuthLayout
      headline="Deliver with SwiftDrop."
      tagline="Apply to join our verified courier network and get approved by operations."
      eyebrow="COURIERS"
      title="Register as a courier"
      subtitle="Provide your contact and vehicle details. An admin will review and approve your courier access."
    >
      <form className={formStyles.form} onSubmit={handleSubmit} noValidate>
        {error && <Alert kind="error">{error}</Alert>}
        {notice && <Alert kind="success">{notice}</Alert>}

        {(accountName || accountEmail) && (
          <div
            style={{
              padding: '10px 14px',
              borderRadius: '12px',
              background: 'var(--color-page, #fcf9f0)',
              border: '1px solid var(--color-border, #e3dccb)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '10px',
              fontSize: '12.5px',
            }}
          >
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 700, color: 'var(--color-text)' }}>{accountName || 'Signed-in account'}</div>
              {accountEmail && (
                <div style={{ color: 'var(--color-text-muted)', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {accountEmail}
                </div>
              )}
            </div>
            <button type="button" className={formStyles.link} onClick={() => void handleSwitchAccount()}>
              Switch account
            </button>
          </div>
        )}

        <TextField
          id="courierPhone"
          label="Contact Phone Number"
          icon={userIcon}
          type="tel"
          autoComplete="tel"
          required
          maxLength={20}
          placeholder="e.g. 0771234567 or +94771234567"
          value={phoneNumber}
          onChange={(e) => setPhoneNumber(e.target.value)}
          disabled={submitting}
        />

        <label className={formStyles.field} htmlFor="courierVehicleType">
          <span className={formStyles.label}>Vehicle Type</span>
          <span className={formStyles.inputBox}>
            <span className={formStyles.iconBubble}>
              <Icon name="truck" size={16} />
            </span>
            <select
              id="courierVehicleType"
              className={formStyles.input}
              value={vehicleType}
              onChange={(e) => setVehicleType(e.target.value)}
              disabled={submitting}
              required
            >
              {COURIER_VEHICLE_TYPES.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </select>
          </span>
        </label>

        <TextField
          id="courierVehicleNumber"
          label="Vehicle Registration Number"
          icon={idIcon}
          required
          maxLength={30}
          placeholder="e.g. WP ABC-1234"
          value={vehicleNumber}
          onChange={(e) => setVehicleNumber(e.target.value)}
          disabled={submitting}
        />

        <TextField
          id="courierZone"
          label="Preferred Delivery Zone / City (Optional)"
          icon={globeIcon}
          maxLength={100}
          placeholder="e.g. Colombo, Kandy, Gampaha"
          value={preferredZone}
          onChange={(e) => setPreferredZone(e.target.value)}
          disabled={submitting}
        />

        <label className={formStyles.field} htmlFor="courierNote">
          <span className={formStyles.label}>Driving License / Experience Note (Optional)</span>
          <textarea
            id="courierNote"
            rows={2}
            maxLength={250}
            placeholder="e.g. Valid Sri Lankan riding license, 2 years parcel delivery experience"
            value={additionalNote}
            onChange={(e) => setAdditionalNote(e.target.value)}
            disabled={submitting}
            style={{
              width: '100%',
              padding: '12px 14px',
              borderRadius: 'var(--radius-input)',
              border: '1px solid var(--color-border)',
              background: 'var(--color-surface)',
              color: 'var(--color-text)',
              font: 'inherit',
              fontSize: '14px',
              resize: 'vertical',
              outline: 'none',
            }}
          />
          <span className={formStyles.hint}>
            Application summary length: {previewNoteLength}/{COURIER_NOTE_MAX_LENGTH} characters.
          </span>
        </label>

        <PrimaryButton type="submit" disabled={submitting}>
          {submitting ? 'Submitting Application…' : 'Submit Courier Application'}
        </PrimaryButton>

        <p className={formStyles.footer}>
          Not applying right now?{' '}
          <button type="button" className={formStyles.link} onClick={() => navigate(routes.account)}>
            Go to my account
          </button>
        </p>
      </form>
    </AuthLayout>
  );
}
