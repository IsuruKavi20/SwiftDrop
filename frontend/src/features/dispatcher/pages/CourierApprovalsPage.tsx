import { useState } from 'react';
import { COURIER_VEHICLE_TYPES } from '../../courier/api/courierRoleApplications';
import {
  decideCourierApplication,
  listCourierApplications,
  listCourierProfiles,
  provisionApprovedCourierProfile,
} from '../api/adminApi';
import type {
  CourierApplication,
  CourierApplicationStatus,
  CourierApprovalProfileInput,
  CourierProfile,
} from '../api/adminTypes';
import { ToneBadge, type Tone } from '../components/Badges';
import { PageHeader } from '../components/DispatcherLayout';
import { FormDialog, ReasonField } from '../components/FormDialog';
import { EmptyState, LoadError } from '../components/States';
import { courierApplicationStatusLabels, formatDateTime } from '../lib/format';
import { useDispatchData } from '../lib/useDispatchData';
import { useToast } from '../lib/useToast';
import styles from '../components/Dispatcher.module.css';

const statusTones: Record<CourierApplicationStatus, Tone> = {
  PENDING: 'amber',
  APPROVED: 'green',
  REJECTED: 'red',
  WITHDRAWN: 'grey',
};

function ApplicationStatusBadge({ status }: { status: CourierApplicationStatus }) {
  return <ToneBadge tone={statusTones[status]}>{courierApplicationStatusLabels[status]}</ToneBadge>;
}

type PendingAction = { application: CourierApplication; action: 'APPROVE' | 'REJECT' | 'PROVISION' };

function DecisionDialog({
  pending,
  onClose,
  onSaved,
}: {
  pending: PendingAction;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const { application: app, action } = pending;
  const applicantLabel = app.applicantName || app.applicantEmail || 'Applicant';
  const [reason, setReason] = useState('');
  const [profile, setProfile] = useState<CourierApprovalProfileInput>({
    phoneNumber: app.phoneNumber || '',
    vehicleType: app.vehicleType || 'Motorcycle',
    vehicleNumber: app.vehicleNumber || '',
    assignedZone: app.preferredZone || '',
  });

  const isApprove = action === 'APPROVE';
  const isProvision = action === 'PROVISION';
  const showsProfileFields = isApprove || isProvision;
  const canSubmit = isProvision
    ? profile.phoneNumber.trim().length > 0
    : isApprove
      ? true
      : reason.trim().length > 0;

  return (
    <FormDialog
      title={isProvision ? 'Add courier to fleet' : isApprove ? 'Approve courier' : 'Reject courier application'}
      subtitle={app.applicantEmail ? `${applicantLabel} · ${app.applicantEmail}` : applicantLabel}
      submitLabel={isProvision ? 'Add to Couriers' : isApprove ? 'Approve' : 'Reject'}
      danger={!showsProfileFields}
      canSubmit={canSubmit}
      onClose={onClose}
      onSubmit={async () => {
        if (isProvision) {
          await provisionApprovedCourierProfile(app, profile, true);
          onSaved(`${applicantLabel} has been added to the Couriers list and is ready for dispatch.`);
          return;
        }
        const result = await decideCourierApplication(
          app,
          action,
          reason,
          isApprove ? profile : undefined,
        );
        if (!isApprove) {
          onSaved(`${applicantLabel}'s courier application was rejected.`);
          return;
        }
        if (result.warning) {
          onSaved(`${applicantLabel} is approved as a courier. ${result.warning}`);
        } else if (result.provisioned) {
          onSaved(`${applicantLabel} is approved and ready for dispatch assignments.`);
        } else {
          onSaved(`${applicantLabel} is approved as a courier.`);
        }
      }}
    >
      <p className={styles.infoBox}>
        {isProvision
          ? 'Verify the phone and vehicle details below to create their work profile in the Couriers list.'
          : isApprove
            ? 'Approving grants the Courier role immediately and provisions their work profile in the existing courier tables.'
            : 'The applicant will see your reason and can submit a new courier application after 7 days.'}
      </p>

      {showsProfileFields ? (
        <div className={styles.formGrid}>
          <label className={styles.field}>
            <span>Phone number</span>
            <input
              type="tel"
              maxLength={20}
              placeholder="0771234567"
              value={profile.phoneNumber}
              onChange={(e) => setProfile((p) => ({ ...p, phoneNumber: e.target.value }))}
            />
          </label>
          <label className={styles.field}>
            <span>Vehicle type</span>
            <input
              list="courier-approval-vehicle-types"
              maxLength={30}
              placeholder="Motorcycle"
              value={profile.vehicleType}
              onChange={(e) => setProfile((p) => ({ ...p, vehicleType: e.target.value }))}
            />
            <datalist id="courier-approval-vehicle-types">
              {COURIER_VEHICLE_TYPES.map((type) => (
                <option key={type} value={type} />
              ))}
            </datalist>
          </label>
          <label className={styles.field}>
            <span>Vehicle number</span>
            <input
              maxLength={30}
              placeholder="WP ABC-1234"
              value={profile.vehicleNumber}
              onChange={(e) => setProfile((p) => ({ ...p, vehicleNumber: e.target.value }))}
            />
          </label>
          <label className={styles.field}>
            <span>Assigned zone</span>
            <input
              maxLength={100}
              placeholder="Colombo"
              value={profile.assignedZone}
              onChange={(e) => setProfile((p) => ({ ...p, assignedZone: e.target.value }))}
            />
          </label>
        </div>
      ) : (
        <ReasonField
          label="Reason shown to the applicant"
          value={reason}
          onChange={setReason}
          placeholder="e.g. Vehicle registration details could not be verified"
        />
      )}
    </FormDialog>
  );
}

async function loadCourierApprovalsData(): Promise<{
  applications: CourierApplication[];
  couriers: CourierProfile[];
}> {
  const [applications, couriers] = await Promise.all([
    listCourierApplications(),
    listCourierProfiles().catch(() => [] as CourierProfile[]),
  ]);
  return { applications, couriers };
}

function hasCourierProfile(app: CourierApplication, couriers: readonly CourierProfile[]): boolean {
  const email = app.applicantEmail.trim().toLowerCase();
  return couriers.some(
    (c) => (app.userId && c.userId === app.userId) || (email && c.email.trim().toLowerCase() === email),
  );
}

export function CourierApprovalsPage() {
  const { data, error, loading, reload } = useDispatchData(loadCourierApprovalsData, []);
  const [pending, setPending] = useState<PendingAction>();
  const { showToast, toast } = useToast();

  const applications = data?.applications;
  const couriers = data?.couriers ?? [];
  const waiting = applications?.filter((a) => a.status === 'PENDING') ?? [];
  const reviewed = applications?.filter((a) => a.status !== 'PENDING') ?? [];

  return (
    <>
      <PageHeader
        title="Courier Approvals"
        subtitle="Review courier registrations, verify vehicle details, and approve access to the Courier Portal."
      />
      {error && <LoadError message={error} onRetry={reload} />}

      <h2 className={styles.sectionTitle}>Waiting for a decision{data ? ` (${waiting.length})` : ''}</h2>
      {data && waiting.length === 0 && (
        <EmptyState icon="check" title="All caught up" positive compact>
          No courier applications are waiting for a decision.
        </EmptyState>
      )}
      <div className={styles.cardGrid} aria-busy={loading}>
        {waiting.map((app) => (
          <article key={app.applicationId} className={styles.appCard}>
            <header>
              <div>
                <h3>{app.applicantName || app.applicantEmail || 'Courier Applicant'}</h3>
                {app.submittedAt && <small>Applied {formatDateTime(app.submittedAt)}</small>}
              </div>
              <ApplicationStatusBadge status={app.status} />
            </header>
            <dl>
              <dt>Email</dt>
              <dd>
                {app.applicantEmail ? (
                  <a href={`mailto:${app.applicantEmail}`}>{app.applicantEmail}</a>
                ) : (
                  <span className={styles.muted}>Not given</span>
                )}
              </dd>
              <dt>Phone</dt>
              <dd>
                {app.phoneNumber ? (
                  <a href={`tel:${app.phoneNumber}`}>{app.phoneNumber}</a>
                ) : (
                  <span className={styles.muted}>Not given</span>
                )}
              </dd>
              <dt>Vehicle</dt>
              <dd>
                {app.vehicleType || app.vehicleNumber ? (
                  <span>
                    {app.vehicleType || 'Vehicle'}
                    {app.vehicleNumber ? ` · ` : ''}
                    {app.vehicleNumber && <span className={styles.mono}>{app.vehicleNumber}</span>}
                  </span>
                ) : (
                  <span className={styles.muted}>Not given</span>
                )}
              </dd>
              <dt>Preferred zone</dt>
              <dd>{app.preferredZone || <span className={styles.muted}>Not given</span>}</dd>
              {app.additionalNote && (
                <>
                  <dt>Notes</dt>
                  <dd>{app.additionalNote}</dd>
                </>
              )}
            </dl>
            <div className={styles.cardActions}>
              <button
                className={styles.primaryButton}
                type="button"
                onClick={() => setPending({ application: app, action: 'APPROVE' })}
              >
                Approve
              </button>
              <button
                className={styles.dangerButton}
                type="button"
                onClick={() => setPending({ application: app, action: 'REJECT' })}
              >
                Reject
              </button>
            </div>
          </article>
        ))}
      </div>

      <h2 className={styles.sectionTitle}>Reviewed</h2>
      <div className={styles.tableCard} aria-busy={loading}>
        <div className={styles.tableScroll}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">Applicant</th>
                <th scope="col">Vehicle &amp; Phone</th>
                <th scope="col">Decided</th>
                <th scope="col">Status</th>
                <th scope="col">Note</th>
                <th scope="col"><span className={styles.visuallyHidden}>Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {reviewed.map((app) => {
                const needsProfile = app.status === 'APPROVED' && !hasCourierProfile(app, couriers);
                return (
                  <tr key={app.applicationId}>
                    <td>
                      <strong>{app.applicantName || 'Courier Applicant'}</strong>
                      <small className={styles.cellSub}>{app.applicantEmail || app.userId}</small>
                    </td>
                    <td>
                      {app.vehicleType || '—'}
                      {app.vehicleNumber ? ` · ${app.vehicleNumber}` : ''}
                      <small className={styles.cellSub}>{app.phoneNumber || 'No phone'}</small>
                    </td>
                    <td className={styles.dateCell}>{app.decidedAt ? formatDateTime(app.decidedAt) : '—'}</td>
                    <td>
                      <ApplicationStatusBadge status={app.status} />
                      {needsProfile && (
                        <small className={styles.cellSub}>Not in Couriers list yet</small>
                      )}
                    </td>
                    <td className={styles.reasonCell}>
                      {app.reason ?? app.additionalNote ?? <span className={styles.muted}>—</span>}
                    </td>
                    <td className={styles.actionCell}>
                      {needsProfile && (
                        <button
                          className={styles.primaryButton}
                          type="button"
                          onClick={() => setPending({ application: app, action: 'PROVISION' })}
                        >
                          Add to Couriers
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {data && reviewed.length === 0 && (
          <EmptyState icon="truck" title="No decisions yet">
            Approved, rejected, and withdrawn courier applications are listed here.
          </EmptyState>
        )}
      </div>

      {pending && (
        <DecisionDialog
          pending={pending}
          onClose={() => setPending(undefined)}
          onSaved={(message) => {
            setPending(undefined);
            showToast(message);
          }}
        />
      )}
      {toast}
    </>
  );
}
