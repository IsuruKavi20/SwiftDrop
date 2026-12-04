import { useState } from 'react';
import {
  createCourierProfile,
  findUserByEmail,
  listCourierAccountsWithoutProfile,
  listCourierApplications,
  listCourierProfiles,
  provisionApprovedCourierProfile,
  updateCourierProfile,
} from '../api/adminApi';
import type { AdminUser, CourierApplication, CourierProfile, CourierProfileInput } from '../api/adminTypes';
import type { CourierAvailability } from '../api/dispatcherTypes';
import { AvailabilityBadge, ToneBadge } from '../components/Badges';
import { DispatcherIcon } from '../components/DispatcherIcon';
import { PageHeader } from '../components/DispatcherLayout';
import { Dropdown } from '../components/Dropdown';
import { FormDialog } from '../components/FormDialog';
import { availabilityLabels } from '../lib/format';
import { useDispatchData } from '../lib/useDispatchData';
import { useToast, type ToastOptions } from '../lib/useToast';
import { EmptyState, LoadError } from '../components/States';
import { SortHeader } from '../components/SortHeader';
import { useSort } from '../lib/useSort';
import { PersonName } from '../components/PersonName';
import { personName } from '../lib/names';
import { Email } from '../components/Email';
import { useFlash } from '../lib/useFlash';
import styles from '../components/Dispatcher.module.css';

const AVAILABILITIES = Object.keys(availabilityLabels) as CourierAvailability[];
const withEmail = (name: string, email: string) => {
  const { display } = personName(name, email);
  return email ? `${display} · ${email}` : display;
};

/** Add (courier undefined) or edit a courier's work profile: the courier table's phone, vehicle and availability. */
function CourierDialog({ courier, onClose, onSaved }: { courier?: CourierProfile; onClose: () => void; onSaved: (message: string, options?: ToastOptions, changed?: string) => void }) {
  const { data: listed } = useDispatchData(listCourierAccountsWithoutProfile, []);
  const [userId, setUserId] = useState('');
  // A Courier account the backend hasn't seen yet, found in the auth service by email
  const [found, setFound] = useState<AdminUser>();
  const [email, setEmail] = useState('');
  const [lookup, setLookup] = useState<{ busy: boolean; message?: string }>({ busy: false });
  const accounts = found && !listed?.some((a) => a.id === found.id) ? [...(listed ?? []), found] : listed;

  async function lookUp() {
    setLookup({ busy: true });
    try {
      const person = await findUserByEmail(email);
      if (!person) setLookup({ busy: false, message: `No SwiftDrop account uses ${email.trim()}.` });
      else if (!person.roles.includes('COURIER')) setLookup({ busy: false, message: `${person.name} doesn't have the Courier role. Give it in Users and Roles first.` });
      else if (!person.active) setLookup({ busy: false, message: `${person.name}'s account is blocked.` });
      else {
        setFound(person);
        setUserId(person.id);
        setLookup({ busy: false });
      }
    } catch (failure) {
      setLookup({ busy: false, message: failure instanceof Error ? failure.message : 'The lookup failed. Please try again.' });
    }
  }
  const [form, setForm] = useState<CourierProfileInput>({
    phoneNumber: courier?.phoneNumber ?? '',
    vehicleType: courier?.vehicleType ?? '',
    vehicleNumber: courier?.vehicleNumber ?? '',
    availability: courier?.availability ?? 'OFFLINE',
  });
  const set = (field: keyof CourierProfileInput) => (value: string) => setForm((f) => ({ ...f, [field]: value }));
  const adding = !courier;

  return (
    <FormDialog title={adding ? 'Add courier' : 'Edit courier'} subtitle={courier ? withEmail(courier.name, courier.email) : 'Create the work profile for a Courier account.'}
      submitLabel={adding ? 'Add courier' : 'Save'} canSubmit={(!adding || userId !== '') && form.phoneNumber.trim() !== ''} onClose={onClose}
      onSubmit={async () => {
        if (courier) {
          await updateCourierProfile(courier.courierId, form);
          // Undo saves what the profile held before
          const previous: CourierProfileInput = {
            phoneNumber: courier.phoneNumber, vehicleType: courier.vehicleType ?? '',
            vehicleNumber: courier.vehicleNumber ?? '', availability: courier.availability,
          };
          onSaved(`${personName(courier.name, courier.email).display}'s profile is saved.`, { undo: () => updateCourierProfile(courier.courierId, previous) }, courier.userId);
        } else {
          await createCourierProfile(userId, form);
          onSaved(`${accounts?.find((a) => a.id === userId)?.name ?? 'The courier'} can now be assigned deliveries when Available.`, undefined, userId);
        }
      }}>
      <div className={styles.formGrid}>
        {adding && (
          <label className={`${styles.field} ${styles.wide}`}>
            <span>Courier account</span>
            <Dropdown value={userId} onChange={setUserId} placeholder="Choose an account…"
              emptyMessage={listed ? 'Every Courier account already has a profile. Find another one by email below.' : 'Loading accounts…'}
              options={(accounts ?? []).map((a) => ({ value: a.id, label: withEmail(a.name, a.email) }))} />
          </label>
        )}
        {adding && (
          <div className={`${styles.field} ${styles.wide}`}>
            <label htmlFor="courier-email">Not in the list? Find a Courier account by email</label>
            <span className={styles.lookupRow}>
              <input id="courier-email" type="email" value={email} placeholder="courier@example.com"
                onChange={(e) => { setEmail(e.target.value); setLookup({ busy: false }); }} />
              <button className={styles.secondaryButton} type="button" disabled={lookup.busy || !email.includes('@')}
                onClick={() => void lookUp()}>
                {lookup.busy ? 'Looking up…' : 'Find'}
              </button>
            </span>
            {lookup.message && <small role="alert">{lookup.message}</small>}
          </div>
        )}
        <label className={styles.field}>
          <span>Phone number</span>
          <input type="tel" value={form.phoneNumber} onChange={(e) => set('phoneNumber')(e.target.value)} maxLength={20} required placeholder="0771234567" />
        </label>
        <label className={styles.field}>
          <span>Availability</span>
          <Dropdown value={form.availability} onChange={set('availability')}
            options={AVAILABILITIES.map((a) => ({ value: a, label: availabilityLabels[a] }))} />
        </label>
        <label className={styles.field}>
          <span>Vehicle type</span>
          <input value={form.vehicleType} onChange={(e) => set('vehicleType')(e.target.value)} maxLength={30} placeholder="Motorbike" />
        </label>
        <label className={styles.field}>
          <span>Vehicle number</span>
          <input value={form.vehicleNumber} onChange={(e) => set('vehicleNumber')(e.target.value)} maxLength={30} placeholder="WP BCD-4521" />
        </label>
      </div>
    </FormDialog>
  );
}

async function loadCouriersAndApproved() {
  const [couriers, approved] = await Promise.all([
    listCourierProfiles(),
    listCourierApplications('APPROVED').catch(() => [] as CourierApplication[]),
  ]);
  const missingApproved = approved.filter((app) => {
    const email = app.applicantEmail.trim().toLowerCase();
    return !couriers.some(
      (c) => (app.userId && c.userId === app.userId) || (email && c.email.trim().toLowerCase() === email),
    );
  });
  return { couriers, missingApproved };
}

export function CouriersPage() {
  const { data: loaded, error, loading, reload } = useDispatchData(loadCouriersAndApproved, []);
  const data = loaded?.couriers;
  const missingApproved = loaded?.missingApproved ?? [];
  const { rows, sort, toggle } = useSort(data, {
    courier: (c) => personName(c.name, c.email).display, account: (c) => c.email, vehicle: (c) => c.vehicleType, availability: (c) => ({ AVAILABLE: 0, BUSY: 1, OFFLINE: 2 })[c.availability], active: (c) => c.activeDeliveries,
  });
  const [editing, setEditing] = useState<CourierProfile | 'new'>();
  const [provisioningId, setProvisioningId] = useState<string | null>(null);
  const { showToast, toast } = useToast();
  const { mark, flashOf, withFlash } = useFlash();

  async function handleQuickAddApproved(app: CourierApplication) {
    setProvisioningId(app.applicationId);
    try {
      await provisionApprovedCourierProfile(app, undefined, true);
      const label = app.applicantName || app.applicantEmail || 'The courier';
      showToast(`${label} was added to the Couriers list and is ready for dispatch.`);
      if (app.userId) mark(app.userId);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not add courier profile. Try "+ Add courier".');
    } finally {
      setProvisioningId(null);
    }
  }

  return (
    <>
      <PageHeader title="Couriers" subtitle="Work profiles of people with the Courier role. Block an account in Users and Roles."
        action={(
          <button className={styles.primaryButton} type="button" onClick={() => setEditing('new')}>
            <DispatcherIcon name="plus" size={18} /> Add courier
          </button>
        )} />
      {error && <LoadError message={error} onRetry={reload} />}

      {missingApproved.map((app) => (
        <div key={app.applicationId} className={styles.banner} role="status">
          <DispatcherIcon name="truck" />
          <div>
            <strong>
              {app.applicantName || app.applicantEmail || 'Approved courier'} was approved and isn&apos;t in the Couriers list yet
            </strong>
            <span>
              {[app.applicantEmail, app.phoneNumber, [app.vehicleType, app.vehicleNumber].filter(Boolean).join(' · ')]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </div>
          <button
            type="button"
            className={styles.primaryButton}
            disabled={provisioningId === app.applicationId}
            onClick={() => void handleQuickAddApproved(app)}
          >
            {provisioningId === app.applicationId ? 'Adding…' : 'Add to Couriers'}
          </button>
        </div>
      ))}

      <div className={styles.tableCard} aria-busy={loading}>
        <div className={styles.tableScroll}>
          <table className={styles.table}>
            <thead>
              <tr>
                <SortHeader label="Courier" column="courier" sort={sort} onSort={toggle} />
                <SortHeader label="Account" column="account" sort={sort} onSort={toggle} />
                <SortHeader label="Vehicle" column="vehicle" sort={sort} onSort={toggle} />
                <SortHeader label="Availability" column="availability" sort={sort} onSort={toggle} />
                <SortHeader label="Active deliveries" column="active" sort={sort} onSort={toggle} numeric />
                <th scope="col"><span className={styles.visuallyHidden}>Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {rows?.map((c) => (
                <tr key={c.courierId} data-flash={flashOf(c.userId)}>
                  <td>
                    <PersonName name={c.name} email={c.email} id={c.userId}>
                      {(!c.accountActive || !c.courierRole) && (
                        <span className={styles.badgeRow}>
                          {!c.accountActive && <ToneBadge tone="grey">Account blocked</ToneBadge>}
                          {!c.courierRole && <ToneBadge tone="amber">No Courier role</ToneBadge>}
                        </span>
                      )}
                    </PersonName>
                  </td>
                  <td>{c.email ? <Email address={c.email} /> : <span className={styles.muted}>Email unavailable</span>}<a className={styles.cellSub} href={`tel:${c.phoneNumber}`}>{c.phoneNumber}</a></td>
                  <td>
                    {c.vehicleType ?? <span className={styles.muted}>—</span>}
                    {c.vehicleNumber && <small className={styles.cellSub}>{c.vehicleNumber}</small>}
                  </td>
                  <td><AvailabilityBadge availability={c.availability} /></td>
                  <td className={`${styles.numeric} ${styles.strongNumber}`}>{c.activeDeliveries}</td>
                  <td className={styles.actionCell}>
                    <button className={styles.secondaryButton} type="button" onClick={() => setEditing(c)}>
                      <DispatcherIcon name="edit" size={16} /> Edit
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {data?.length === 0 && (
          <EmptyState icon="truck" title="No couriers yet"
            action={<button className={styles.primaryButton} type="button" onClick={() => setEditing('new')}><DispatcherIcon name="plus" size={18} /> Add courier</button>}>
            Give someone the Courier role in Users and Roles, then add their phone and vehicle here.
          </EmptyState>
        )}
      </div>

      {editing && (
        <CourierDialog courier={editing === 'new' ? undefined : editing} onClose={() => setEditing(undefined)}
          onSaved={(message, options, changed) => { setEditing(undefined); showToast(message, withFlash(options, changed)); mark(changed); }} />
      )}
      {toast}
    </>
  );
}
