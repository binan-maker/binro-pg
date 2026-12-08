import { type Href, router } from 'expo-router';

import {
  FoundationBanner,
  PlannedCapabilityList,
  ScreenContainer,
  ScreenHeader,
} from '@/components/layout';
import {
  type AppIconName,
  EmptyState,
  ListRow,
  SectionHeader,
  StatusBadge,
  SurfaceCard,
} from '@/components/ui';
import { useAccess, usePermissions } from '@/features/access';
import { REPORTS_PLANNED_CAPABILITIES } from '@/features/modules';
import { APP_ROUTES } from '@/types/navigation';

interface OperationalReportEntry {
  id: string;
  title: string;
  subtitle: string;
  icon: AppIconName;
  route: Href;
  accessibilityLabel: string;
}

const OPERATIONAL_REPORT_ENTRIES: readonly OperationalReportEntry[] = [
  {
    id: 'monthly-collection',
    title: 'Monthly Rent Collection Register',
    subtitle:
      'Active rent allocations by payment month, date range, building, and floor with CSV export',
    icon: 'rupee',
    route: APP_ROUTES.REPORTS_MONTHLY_COLLECTION,
    accessibilityLabel: 'Open Monthly Rent Collection Register',
  },
  {
    id: 'pending-rent',
    title: 'Pending Rent & Overdue Report',
    subtitle:
      'Outstanding and past-due billing period balances computed with IST due-date boundaries',
    icon: 'schedule',
    route: APP_ROUTES.REPORTS_PENDING_RENT,
    accessibilityLabel: 'Open Pending Rent and Overdue Report',
  },
  {
    id: 'occupancy',
    title: 'Occupancy & Vacant Bed Report',
    subtitle:
      'Valid bed capacity, occupancy rates, and vacant beds across buildings, floors, and rooms',
    icon: 'bed',
    route: APP_ROUTES.REPORTS_OCCUPANCY,
    accessibilityLabel: 'Open Occupancy and Vacant Bed Report',
  },
  {
    id: 'active-tenants',
    title: 'Active Tenant & Stay Register',
    subtitle:
      'Current resident stays, bed locations, and rent agreement statuses with CSV export',
    icon: 'tenants',
    route: APP_ROUTES.REPORTS_ACTIVE_TENANTS,
    accessibilityLabel: 'Open Active Tenant and Stay Register',
  },
  {
    id: 'security-deposits',
    title: 'Security Deposit Register',
    subtitle:
      'Held balances, receipts, deductions, refunds, and open or settled deposit status',
    icon: 'payments',
    route: APP_ROUTES.REPORTS_SECURITY_DEPOSITS,
    accessibilityLabel: 'Open Security Deposit Register',
  },
];

export default function ReportsScreen() {
  const { activeProperty } = useAccess();
  const permissions = usePermissions();

  const canOpenOperationalReports =
    permissions.hasPropertyAccess &&
    permissions.canViewReports &&
    activeProperty?.status === 'active';

  const canOpenAuditHistory =
    permissions.canViewAuditReports &&
    activeProperty?.role === 'owner' &&
    activeProperty.status === 'active';

  const visibleCapabilities = permissions.canViewAuditReports
    ? REPORTS_PLANNED_CAPABILITIES
    : REPORTS_PLANNED_CAPABILITIES.filter((item) => !item.ownerOnly);

  return (
    <ScreenContainer
      header={
        <ScreenHeader
          title="Reports"
          subtitle={
            activeProperty
              ? `${activeProperty.name} · Registers & CSV exports`
              : 'Registers, occupancy & exports'
          }
          showBack
          rightAction={
            <StatusBadge
              label={permissions.canViewAuditReports ? 'Owner' : 'Operational'}
              tone={permissions.canViewAuditReports ? 'success' : 'info'}
            />
          }
        />
      }>
      <FoundationBanner
        message={
          permissions.canViewAuditReports
            ? 'Read-only collection registers, occupancy reports, CSV exports, and financial audit logs are scoped strictly to the active PG property (IST).'
            : 'Read-only operational registers and CSV exports are scoped strictly to this property (IST). Financial audit logs are restricted to the property owner.'
        }
      />

      {canOpenOperationalReports ? (
        <>
          <SectionHeader
            title="Operational Reports"
            subtitle="Filterable read-only registers with CSV export"
          />
          <SurfaceCard padded={false}>
            {OPERATIONAL_REPORT_ENTRIES.map((entry, index) => (
              <ListRow
                key={entry.id}
                leadingIcon={entry.icon}
                title={entry.title}
                subtitle={entry.subtitle}
                showChevron
                showDivider={index < OPERATIONAL_REPORT_ENTRIES.length - 1}
                onPress={() => router.push(entry.route)}
                accessibilityLabel={entry.accessibilityLabel}
              />
            ))}
          </SurfaceCard>
        </>
      ) : (
        <EmptyState
          icon="reports"
          title="Operational Reports Unavailable"
          description="Select an active PG property with reporting permissions to view operational registers and exports."
        />
      )}

      {canOpenAuditHistory ? (
        <>
          <SectionHeader
            title="Audit & Oversight"
            subtitle="Owner-only chronological trail of financial events"
          />
          <SurfaceCard padded={false}>
            <ListRow
              leadingIcon="shield"
              title="Financial Audit History"
              subtitle="Inspect rent payments, allocations, security deposits, and billing updates in IST"
              showChevron
              onPress={() => router.push(APP_ROUTES.REPORTS_AUDIT)}
              accessibilityLabel="Open Financial Audit History"
            />
          </SurfaceCard>
        </>
      ) : null}

      <PlannedCapabilityList
        title="Reporting Scope"
        subtitle={
          permissions.canViewAuditReports
            ? 'Full register and audit visibility for property owners'
            : 'Operational reporting scope for active wardens'
        }
        items={visibleCapabilities}
      />
    </ScreenContainer>
  );
}
