import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  ArrowLeft,
  BookOpen,
  CalendarPlus,
  Files,
  User,
} from 'lucide-react-native';
import { useMemo, useRef, useState } from 'react';
import {
  Linking,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  ActionNoticeModal,
  type ActionNotice,
} from '@/components/home/action-notice-modal';
import { DepositAdjustmentDetailsSheet } from '@/components/tenants/details/deposit-adjustment-details-sheet';
import { RecordDuePaymentSheet } from '@/components/tenants/details/record-due-payment-sheet';
import { RefundToTenantSheet } from '@/components/tenants/details/refund-to-tenant-sheet';
import {
  EditTenantDueSheet,
  ShiftTenantRoomSheet,
  TenantConfirmModal,
} from '@/components/tenants/details/tenant-details-modals';
import {
  TenantDetailsDocumentsTab,
  type TenantDocumentSectionKey,
} from '@/components/tenants/details/tenant-details-documents-tab';
import { TenantDetailsProfileTab } from '@/components/tenants/details/tenant-details-profile-tab';
import { TenantDetailsRentbookTab } from '@/components/tenants/details/tenant-details-rentbook-tab';
import { TenantDueActionSheet } from '@/components/tenants/details/tenant-due-action-sheet';
import { UseDepositSheet } from '@/components/tenants/details/use-deposit-sheet';
import { BillingCycleSheet } from '@/components/tenants/tenant-picker-sheets';
import { SectionTabs, type SectionTabOption } from '@/components/ui/section-tabs';
import { BrandedScreenBackground } from '@/components/ui/branded-screen-background';
import { BrandedBackground, Colors, MaxContentWidth, Spacing } from '@/constants/theme';
import { useAuth } from '@/context/auth-context';
import { usePropertySelection } from '@/context/property-context';
import { MOCK_TENANTS } from '@/data/mock-home-data';
import { formatInrAmount } from '@/lib/room-form';
import type { DepositPaymentMode, MockFinancialRecord } from '@/types/home';
import type {
  DepositDueAllocationInput,
  TenantDetailsTab,
  TenantRentbookFilter,
} from '@/types/tenants';
import { formatShortDate } from '@/utils/finance';
import {
  buildCollectionReceiptText,
  buildWhatsAppOnboardingReminderUrl,
  buildWhatsAppPaymentReminderUrl,
  computeTenantDepositBook,
  computeTenantRentbookData,
  formatDatePeriodRange,
  formatReceiptNumber,
  getRentCycleEditStatus,
  getTenantDisplayPhone,
  sanitizePhoneForDial,
  sanitizePhoneForWhatsApp,
  type DepositHistoryEntry,
} from '@/utils/tenant-details';

const MOCK_TENANT_IDS = new Set(MOCK_TENANTS.map((tenant) => tenant.id));

const DETAIL_TAB_OPTIONS: readonly SectionTabOption<TenantDetailsTab>[] = [
  { id: 'profile', label: 'Profile', icon: User },
  { id: 'rentbook', label: 'Rentbook', icon: BookOpen },
  { id: 'documents', label: 'Documents', icon: Files },
];

export default function TenantDetailsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ tenantId?: string; tab?: string }>();
  const tenantId = typeof params.tenantId === 'string' ? params.tenantId : '';
  const initialTab: TenantDetailsTab =
    params.tab === 'rentbook' || params.tab === 'documents'
      ? params.tab
      : 'profile';

  const { profile, user } = useAuth();
  const {
    isDemoMode,
    properties,
    rooms,
    tenants,
    movedOutTenants,
    financialRecords,
    updateTenant,
    deleteTenant,
    checkOutTenant,
    moveTenantToRoom,
    recordPaymentForDue,
    updateMockDue,
    deleteMockDue,
    adjustDepositForDues,
    recordDepositRefund,
  } = usePropertySelection();

  const [activeTab, setActiveTab] = useState<TenantDetailsTab>(initialTab);
  const [rentbookFilter, setRentbookFilter] = useState<TenantRentbookFilter>('dues');
  const [notice, setNotice] = useState<ActionNotice | null>(null);

  // Modal & sheet states
  const [rentCycleOpen, setRentCycleOpen] = useState(false);
  const [shiftRoomOpen, setShiftRoomOpen] = useState(false);
  const [confirmCheckOutOpen, setConfirmCheckOutOpen] = useState(false);
  const [confirmDeleteTenantOpen, setConfirmDeleteTenantOpen] = useState(false);

  // Rentbook & Deposit sheets & confirmations
  const [selectedDueId, setSelectedDueId] = useState<string | null>(null);
  const [editingDueId, setEditingDueId] = useState<string | null>(null);
  const [recordPayDueId, setRecordPayDueId] = useState<string | null>(null);
  const [confirmDeleteDueId, setConfirmDeleteDueId] = useState<string | null>(null);
  const [useDepositOpen, setUseDepositOpen] = useState(false);
  const [refundSheetOpen, setRefundSheetOpen] = useState(false);
  const [selectedAdjustment, setSelectedAdjustment] = useState<DepositHistoryEntry | null>(null);

  const actionBusyRef = useRef(false);

  const ownerName = useMemo(() => {
    const profileName = [profile?.first_name, profile?.middle_name, profile?.last_name]
      .filter((part): part is string => Boolean(part && part.trim()))
      .map((part) => part.trim())
      .join(' ');
    if (profileName) return profileName;
    const metaName =
      typeof user?.user_metadata?.full_name === 'string'
        ? user.user_metadata.full_name.trim()
        : '';
    if (metaName) return metaName;
    return user?.email?.split('@')[0]?.trim() || undefined;
  }, [
    profile?.first_name,
    profile?.last_name,
    profile?.middle_name,
    user?.email,
    user?.user_metadata,
  ]);

  const tenant = useMemo(() => {
    if (!tenantId) return null;
    if (!isDemoMode && MOCK_TENANT_IDS.has(tenantId)) return null;
    return tenants.find((item) => item.id === tenantId) ?? null;
  }, [isDemoMode, tenantId, tenants]);

  const propertyMap = useMemo(
    () => new Map(properties.map((property) => [property.id, property.name])),
    [properties]
  );

  const propertyName = tenant ? (propertyMap.get(tenant.propertyId) ?? 'Property') : '';

  const rentbook = useMemo(
    () =>
      tenant
        ? computeTenantRentbookData(tenant, financialRecords)
        : {
            dueRecords: [],
            collectionRecords: [],
            depositRecords: [],
            adjustmentRecords: [],
            refundRecords: [],
            duesPendingTotal: 0,
            collectionsTotal: 0,
            securityDepositPaid: 0,
            securityDepositTotal: 0,
            securityDepositStillDue: 0,
            depositAdjustedTotal: 0,
            depositRemainingHeld: 0,
            refundsTotal: 0,
          },
    [financialRecords, tenant]
  );

  const depositBook = useMemo(
    () => (tenant ? computeTenantDepositBook(tenant, financialRecords) : null),
    [financialRecords, tenant]
  );

  const rentCycleLock = useMemo(
    () => (tenant ? getRentCycleEditStatus(tenant) : { locked: false }),
    [tenant]
  );

  const selectedDue = useMemo(
    () =>
      selectedDueId
        ? (rentbook.dueRecords.find((record) => record.id === selectedDueId) ?? null)
        : null,
    [rentbook.dueRecords, selectedDueId]
  );

  const editingDue = useMemo(
    () =>
      editingDueId
        ? (rentbook.dueRecords.find((record) => record.id === editingDueId) ?? null)
        : null,
    [editingDueId, rentbook.dueRecords]
  );

  const recordPayDue = useMemo(
    () =>
      recordPayDueId
        ? (rentbook.dueRecords.find((record) => record.id === recordPayDueId) ?? null)
        : null,
    [recordPayDueId, rentbook.dueRecords]
  );

  const confirmDeleteDue = useMemo(
    () =>
      confirmDeleteDueId
        ? (rentbook.dueRecords.find((record) => record.id === confirmDeleteDueId) ?? null)
        : null,
    [confirmDeleteDueId, rentbook.dueRecords]
  );

  const openExternalUrl = async (url: string, errorTitle: string, errorMessage: string) => {
    try {
      const supported = await Linking.canOpenURL(url);
      if (!supported) {
        setNotice({ title: errorTitle, message: errorMessage });
        return;
      }
      await Linking.openURL(url);
    } catch {
      setNotice({ title: errorTitle, message: errorMessage });
    }
  };

  if (!tenant) {
    return (
      <SafeAreaView edges={['top', 'left', 'right', 'bottom']} style={styles.safeArea}>
        <BrandedScreenBackground gradientId="tenantDetailsEmptyBgGrad" />
        <View style={styles.missingHeader}>
          <Pressable
            onPress={() => router.back()}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Go back"
            style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}>
            <ArrowLeft size={22} color={Colors.light.text} strokeWidth={2.2} />
          </Pressable>
          <Text style={styles.headerTitle} numberOfLines={1}>
            Tenant Details
          </Text>
        </View>
        <View style={styles.missingBody}>
          <User size={40} color={Colors.light.primary} strokeWidth={1.6} />
          <Text style={styles.missingTitle}>Tenant not found</Text>
          <Text style={styles.missingText}>
            This tenant may have been deleted, checked out, or is unavailable in the current workspace.
          </Text>
          <Pressable
            onPress={() => router.replace('/(tabs)/tenants')}
            accessibilityRole="button"
            style={({ pressed }) => [styles.missingBackBtn, pressed && styles.pressed]}>
            <Text style={styles.missingBackBtnText}>Back to Tenants</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  const displayPhone = getTenantDisplayPhone(tenant);

  const handleCall = () => {
    const dialNumber = sanitizePhoneForDial(displayPhone);
    if (!dialNumber) {
      setNotice({
        title: 'Phone Number Unavailable',
        message: 'Add a valid mobile number for this tenant before placing a call.',
      });
      return;
    }
    void openExternalUrl(
      `tel:${dialNumber}`,
      'Cannot Place Call',
      'Phone calling is not supported on this device.'
    );
  };

  const handleWhatsApp = () => {
    const waNumber = sanitizePhoneForWhatsApp(displayPhone);
    if (!waNumber) {
      setNotice({
        title: 'Phone Number Unavailable',
        message: 'Add a valid mobile number for this tenant before opening WhatsApp.',
      });
      return;
    }
    void openExternalUrl(
      `https://wa.me/${waNumber}`,
      'WhatsApp Unavailable',
      'WhatsApp could not be opened on this device.'
    );
  };

  const handleRemindOnboarding = () => {
    const url = buildWhatsAppOnboardingReminderUrl({
      phone: displayPhone,
      tenantName: tenant.name,
      propertyName,
      roomNumber: tenant.roomNumber,
    });
    if (!url) {
      setNotice({
        title: 'Phone Number Unavailable',
        message: 'Add a valid phone number for this tenant to send an onboarding reminder on WhatsApp.',
      });
      return;
    }
    void openExternalUrl(
      url,
      'WhatsApp Unavailable',
      'WhatsApp could not be opened on this device.'
    );
  };

  const handleSendDueReminder = (record: MockFinancialRecord) => {
    const url = buildWhatsAppPaymentReminderUrl({
      phone: displayPhone,
      tenantName: tenant.name,
      category: record.category || 'Rent',
      amountFormatted: formatInrAmount(record.amount),
      dueTo: record.dueTo,
      propertyName,
    });
    if (!url) {
      setNotice({
        title: 'Phone Number Unavailable',
        message: 'Add a valid phone number for this tenant to send a WhatsApp payment reminder.',
      });
      return;
    }
    setSelectedDueId(null);
    void openExternalUrl(
      url,
      'WhatsApp Unavailable',
      'WhatsApp could not be opened on this device.'
    );
  };

  const handlePressEditRentCycle = () => {
    if (rentCycleLock.locked) {
      setNotice({
        title: 'Rent Cycle Locked',
        message: `Editing the rent cycle is locked near the rent day. It will open again on ${rentCycleLock.unlockDateLabel ?? 'the next day'}.`,
      });
      return;
    }
    setRentCycleOpen(true);
  };

  const handlePressDocument = (docKey: TenantDocumentSectionKey) => {
    if (docKey === 'agreement_pdf') {
      setNotice({
        title: 'Agreement Storage Required',
        message: 'Uploading signed PDF agreements is not connected yet.',
        note: 'Requires a Supabase Storage bucket, tenant_documents table, and expo-document-picker for PDF selection.',
      });
      return;
    }
    setNotice({
      title: 'Document Upload Not Configured',
      message:
        'No Supabase Storage bucket or tenant documents table exists in this repository yet, so uploads and saved document viewing are disabled.',
      note: 'Apply the proposed tenant_documents migration and create a private Storage bucket to enable real uploads.',
    });
  };

  const handleSaveDuePayment = (payload: {
    dueId: string;
    amount: number;
    paymentDate: string;
    paymentMode: DepositPaymentMode;
    referenceNumber: string;
    note: string;
  }) => {
    const result = recordPaymentForDue({
      ...payload,
      recordedBy: ownerName,
    });
    if (!result.ok) {
      return { ok: false, message: result.message };
    }
    setNotice({
      title: 'Payment Recorded',
      message: `${formatInrAmount(payload.amount)} recorded via ${payload.paymentMode}.`,
    });
    return { ok: true };
  };

  const handleShareCollectionReceipt = async (record: MockFinancialRecord) => {
    try {
      const receiptNumber = formatReceiptNumber(record);
      const message = buildCollectionReceiptText({
        receiptNumber,
        amount: record.amount,
        category: record.category,
        paidOn: record.recordedAt || record.dueTo,
        tenantName: tenant.name,
        roomNumber: tenant.roomNumber,
        propertyName,
        paymentMode: record.paymentMode,
        referenceNumber: record.referenceNumber,
        collectedBy: record.recordedBy,
        billingPeriod:
          record.dueFrom || record.dueTo
            ? formatDatePeriodRange(record.dueFrom, record.dueTo)
            : undefined,
        remainingDueAfter: record.remainingDueAfter,
        note: record.description,
      });
      await Share.share({
        title: `Receipt ${receiptNumber}`,
        message,
      });
    } catch {
      setNotice({
        title: 'Could Not Share Receipt',
        message: 'Unable to open the share menu right now. Please try again.',
      });
    }
  };

  const handleApplyDepositAdjustment = (payload: {
    allocations: readonly DepositDueAllocationInput[];
    reason: string;
  }) => {
    const result = adjustDepositForDues({
      tenantId: tenant.id,
      allocations: payload.allocations,
      reason: payload.reason,
      recordedBy: ownerName,
    });
    if (!result.ok) {
      return { ok: false, message: result.message };
    }
    setNotice({
      title: 'Deposit Adjusted',
      message: `Security deposit adjusted on selected dues. Remaining held: ${formatInrAmount(result.remainingHeld)}.`,
    });
    return { ok: true };
  };

  const handleSaveRefund = (payload: {
    amount: number;
    refundDate: string;
    paymentMode: DepositPaymentMode;
    note: string;
  }) => {
    const result = recordDepositRefund({
      tenantId: tenant.id,
      amount: payload.amount,
      refundDate: payload.refundDate,
      paymentMode: payload.paymentMode,
      note: payload.note,
      recordedBy: ownerName,
    });
    if (!result.ok) {
      return { ok: false, message: result.message };
    }
    if (result.refundId) {
      router.push({
        pathname: '/tenants/refund-details/[refundId]',
        params: { refundId: result.refundId },
      });
    } else {
      setNotice({
        title: 'Refund Recorded',
        message: `${formatInrAmount(payload.amount)} refunded to ${tenant.name} via ${payload.paymentMode}.`,
      });
    }
    return { ok: true, refundId: result.refundId };
  };

  const handlePressDepositHistoryEntry = (entry: DepositHistoryEntry) => {
    if (entry.type === 'refund') {
      router.push({
        pathname: '/tenants/refund-details/[refundId]',
        params: { refundId: entry.id },
      });
      return;
    }
    if (entry.type === 'received') {
      router.push({
        pathname: '/tenants/collection-details/[collectionId]',
        params: { collectionId: entry.id },
      });
      return;
    }
    setSelectedAdjustment(entry);
  };

  const handleConfirmDeleteDue = () => {
    if (!confirmDeleteDue) return;
    const result = deleteMockDue(confirmDeleteDue.id);
    setConfirmDeleteDueId(null);
    setSelectedDueId(null);
    if (!result.ok) {
      setNotice({ title: 'Could Not Delete Due', message: result.message });
    }
  };

  const handleConfirmCheckOut = () => {
    if (actionBusyRef.current) return;
    actionBusyRef.current = true;
    const result = checkOutTenant(tenant.id);
    setConfirmCheckOutOpen(false);
    if (!result.ok) {
      actionBusyRef.current = false;
      setNotice({ title: 'Check Out Failed', message: result.message });
      return;
    }
    router.replace('/(tabs)/tenants');
  };

  const handleConfirmDeleteTenant = () => {
    if (actionBusyRef.current) return;
    actionBusyRef.current = true;
    const result = deleteTenant(tenant.id);
    setConfirmDeleteTenantOpen(false);
    if (!result.ok) {
      actionBusyRef.current = false;
      setNotice({ title: 'Delete Failed', message: result.message });
      return;
    }
    router.replace('/(tabs)/tenants');
  };

  const handleOpenAddDue = () => {
    router.push({
      pathname: '/finance/add-due',
      params: {
        tenantId: tenant.id,
        propertyId: tenant.propertyId,
        roomId: tenant.roomId ?? '',
        returnTo: 'tenant',
      },
    });
  };

  const fabBottomOffset = Math.max(insets.bottom, 16) + 12;

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
      <BrandedScreenBackground gradientId="tenantDetailsBgGrad" />
      <View style={styles.container}>
        {/* Sticky White Header & 4-Tab Bar */}
        <View style={styles.stickyHeader}>
          <View style={styles.headerInner}>
            <View style={styles.headerRow}>
              <Pressable
                onPress={() => router.back()}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel="Back to Tenants"
                style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}>
                <ArrowLeft size={22} color={Colors.light.text} strokeWidth={2.1} />
              </Pressable>
              <Text style={styles.headerTitle} numberOfLines={1} ellipsizeMode="tail">
                {tenant.name}
              </Text>
            </View>

            <SectionTabs
              options={DETAIL_TAB_OPTIONS}
              activeId={activeTab}
              onChange={setActiveTab}
              accessibilityLabelSuffix="section"
            />
          </View>
        </View>

        {/* Scrollable Tab Content */}
        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={[
            styles.scrollContent,
            {
              paddingBottom:
                activeTab === 'rentbook'
                  ? fabBottomOffset + 76
                  : Math.max(insets.bottom, Spacing.three) + 28,
            },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}>
          <View style={styles.bodyInner}>
            {activeTab === 'profile' ? (
              <TenantDetailsProfileTab
                tenant={tenant}
                propertyName={propertyName}
                rentCycleLock={rentCycleLock}
                onRemindOnboarding={handleRemindOnboarding}
                onEditProfile={() =>
                  router.push({
                    pathname: '/tenants/edit-profile/[tenantId]',
                    params: { tenantId: tenant.id },
                  })
                }
                onCall={handleCall}
                onWhatsApp={handleWhatsApp}
                onEditRentalDetails={() =>
                  router.push({
                    pathname: '/tenants/edit-rental-details/[tenantId]',
                    params: { tenantId: tenant.id },
                  })
                }
                onEditRentCycle={handlePressEditRentCycle}
                onShiftRooms={() => setShiftRoomOpen(true)}
                onRefundDeposit={() =>
                  router.push({
                    pathname: '/tenants/deposit-book/[tenantId]',
                    params: { tenantId: tenant.id },
                  })
                }
                onCheckOut={() => setConfirmCheckOutOpen(true)}
                onDeleteTenant={() => setConfirmDeleteTenantOpen(true)}
              />
            ) : null}

            {activeTab === 'rentbook' && depositBook ? (
              <TenantDetailsRentbookTab
                tenant={tenant}
                rentbook={rentbook}
                depositBook={depositBook}
                activeFilter={rentbookFilter}
                onChangeFilter={setRentbookFilter}
                onOpenDueActions={(record) => setSelectedDueId(record.id)}
                onRecordPayment={(record) =>
                  router.push({
                    pathname: '/finance/record-payment',
                    params: {
                      tenantId: tenant.id,
                      propertyId: tenant.propertyId,
                      dueId: record.id,
                    },
                  })
                }
                onSendReminder={handleSendDueReminder}
                onOpenCollectionDetails={(collectionId) =>
                  router.push({
                    pathname: '/tenants/collection-details/[collectionId]',
                    params: { collectionId },
                  })
                }
                onShareCollectionReceipt={(record) => {
                  void handleShareCollectionReceipt(record);
                }}
                onOpenAdjustDeposit={() => {
                  if (depositBook.remainingHeldPaise <= 0) {
                    setNotice({
                      title: 'No Deposit Available',
                      message: `${tenant.name} has no available security deposit balance to adjust.`,
                    });
                    return;
                  }
                  setUseDepositOpen(true);
                }}
                onOpenRefundDeposit={() => {
                  if (depositBook.remainingHeldPaise <= 0) {
                    setNotice({
                      title: 'No Deposit Available',
                      message: `${tenant.name} has no remaining security deposit balance to refund.`,
                    });
                    return;
                  }
                  setRefundSheetOpen(true);
                }}
                onOpenDepositBook={() =>
                  router.push({
                    pathname: '/tenants/deposit-book/[tenantId]',
                    params: { tenantId: tenant.id },
                  })
                }
                onPressDepositHistoryEntry={handlePressDepositHistoryEntry}
              />
            ) : null}

            {activeTab === 'documents' ? (
              <TenantDetailsDocumentsTab
                hasAgreementPeriod={Boolean(tenant.agreementPeriod)}
                onPressDocument={handlePressDocument}
              />
            ) : null}
          </View>
        </ScrollView>

        {/* Rentbook Floating Add Due Button (Screenshot 4) */}
        {activeTab === 'rentbook' ? (
          <Pressable
            onPress={handleOpenAddDue}
            accessibilityRole="button"
            accessibilityLabel={`Add Due for ${tenant.name}`}
            style={({ pressed }) => [
              styles.fab,
              { bottom: fabBottomOffset },
              pressed && styles.pressed,
            ]}>
            <CalendarPlus size={19} color={Colors.light.surface} strokeWidth={2.1} />
            <Text style={styles.fabText}>Add Due</Text>
          </Pressable>
        ) : null}
      </View>

      {/* Rentbook Due Action Bottom Sheet (Screenshot 3) */}
      <TenantDueActionSheet
        visible={selectedDue !== null}
        tenant={tenant}
        record={selectedDue}
        onClose={() => setSelectedDueId(null)}
        onRecordPayment={(record) => {
          setSelectedDueId(null);
          router.push({
            pathname: '/finance/record-payment',
            params: {
              tenantId: tenant.id,
              propertyId: tenant.propertyId,
              dueId: record.id,
            },
          });
        }}
        onViewDetails={(record) => {
          setSelectedDueId(null);
          setNotice({
            title: record.category || 'Due Details',
            message: `${formatInrAmount(record.amount)} · ${record.description || 'No description added.'}`,
            note: `Period: ${record.dueFrom ? formatShortDate(record.dueFrom) : '—'} to ${record.dueTo ? formatShortDate(record.dueTo) : '—'}`,
          });
        }}
        onSendReminder={handleSendDueReminder}
        onEditDue={(record) => {
          setSelectedDueId(null);
          setEditingDueId(record.id);
        }}
        onDeleteDue={(record) => {
          setSelectedDueId(null);
          setConfirmDeleteDueId(record.id);
        }}
      />

      {/* Rental / Room / Agreement / Refund Modals */}
      <BillingCycleSheet
        visible={rentCycleOpen}
        cycleType={tenant.rentBillingCycleType ?? ''}
        cycleDay={tenant.rentBillingCycleDay ?? null}
        joiningDate={tenant.joiningDate ?? ''}
        onSelectDay={(day) => {
          updateTenant(tenant.id, {
            rentBillingCycleType: 'day_of_month',
            rentBillingCycleDay: day,
          });
        }}
        onSelectMonthEnd={() => {
          updateTenant(tenant.id, {
            rentBillingCycleType: 'month_end',
            rentBillingCycleDay: null,
          });
        }}
        onClose={() => setRentCycleOpen(false)}
      />

      <ShiftTenantRoomSheet
        visible={shiftRoomOpen}
        tenant={tenant}
        properties={properties}
        rooms={rooms}
        tenants={tenants}
        movedOutTenants={movedOutTenants}
        excludedTenantIds={isDemoMode ? undefined : MOCK_TENANT_IDS}
        propertyNames={propertyMap}
        onClose={() => setShiftRoomOpen(false)}
        onShiftRoom={(targetRoomId, targetPropertyId) => {
          const result = moveTenantToRoom(tenant.id, targetRoomId, targetPropertyId);
          if (!result.ok) {
            return { ok: false, message: result.message };
          }
          const destinationPropertyName =
            propertyMap.get(result.tenant.propertyId) ?? 'Property';
          setNotice({
            title: 'Tenant Shifted',
            message: `${tenant.name} has been moved to Room ${result.tenant.roomNumber} · ${destinationPropertyName} (${result.tenant.bedLabel}).`,
          });
          return { ok: true };
        }}
      />

      <EditTenantDueSheet
        visible={editingDue !== null}
        record={editingDue}
        onClose={() => setEditingDueId(null)}
        onSave={(dueId, patch) => {
          const result = updateMockDue(dueId, patch);
          if (!result.ok) {
            setNotice({ title: 'Could Not Update Due', message: result.message });
          }
        }}
      />

      <RecordDuePaymentSheet
        visible={recordPayDue !== null}
        tenant={tenant}
        due={recordPayDue}
        onClose={() => setRecordPayDueId(null)}
        onSavePayment={handleSaveDuePayment}
      />

      {depositBook ? (
        <UseDepositSheet
          visible={useDepositOpen}
          tenantName={tenant.name}
          availableDeposit={depositBook.remainingHeld}
          pendingDues={depositBook.pendingDues}
          onClose={() => setUseDepositOpen(false)}
          onApplyAdjustment={handleApplyDepositAdjustment}
        />
      ) : null}

      {depositBook ? (
        <RefundToTenantSheet
          visible={refundSheetOpen}
          tenantName={tenant.name}
          availableDeposit={depositBook.remainingHeld}
          onClose={() => setRefundSheetOpen(false)}
          onSaveRefund={handleSaveRefund}
        />
      ) : null}

      <DepositAdjustmentDetailsSheet
        visible={selectedAdjustment !== null}
        tenant={tenant}
        propertyName={propertyName}
        entry={selectedAdjustment}
        onClose={() => setSelectedAdjustment(null)}
      />

      {/* Confirmation Dialogs */}

      <TenantConfirmModal
        visible={confirmDeleteDue !== null}
        title="Delete Due?"
        message={
          confirmDeleteDue
            ? `Permanently delete ${formatInrAmount(confirmDeleteDue.amount)} (${confirmDeleteDue.category ?? 'Due'}) for ${tenant.name}?`
            : ''
        }
        confirmLabel="Delete Due"
        destructive
        onCancel={() => setConfirmDeleteDueId(null)}
        onConfirm={handleConfirmDeleteDue}
      />

      <TenantConfirmModal
        visible={confirmCheckOutOpen}
        title="Check Out Tenant?"
        message={`Move ${tenant.name} out of Room ${tenant.roomNumber} (${tenant.bedLabel})? Their bed will become available again.`}
        confirmLabel="Check Out"
        destructive
        onCancel={() => setConfirmCheckOutOpen(false)}
        onConfirm={handleConfirmCheckOut}
      />

      <TenantConfirmModal
        visible={confirmDeleteTenantOpen}
        title="Delete Tenant?"
        message={`Remove ${tenant.name} and any pending dues from this workspace? This action cannot be undone.`}
        confirmLabel="Delete Tenant"
        destructive
        onCancel={() => setConfirmDeleteTenantOpen(false)}
        onConfirm={handleConfirmDeleteTenant}
      />

      <ActionNoticeModal notice={notice} onClose={() => setNotice(null)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: BrandedBackground.baseColor,
  },
  container: {
    flex: 1,
    backgroundColor: 'transparent',
    position: 'relative',
  },
  stickyHeader: {
    backgroundColor: 'transparent',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'transparent',
    alignItems: 'center',
    zIndex: 10,
  },
  headerInner: {
    width: '100%',
    maxWidth: MaxContentWidth,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: Spacing.three,
    paddingTop: 10,
    paddingBottom: 6,
    minHeight: 52,
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: -6,
    flexShrink: 0,
  },
  headerTitle: {
    flex: 1,
    minWidth: 0,
    fontSize: 19,
    lineHeight: 24,
    fontWeight: '600',
    color: Colors.light.text,
  },
  scrollView: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  scrollContent: {
    alignItems: 'center',
  },
  bodyInner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    paddingHorizontal: Spacing.three,
    paddingTop: 14,
  },
  fab: {
    position: 'absolute',
    right: Spacing.three,
    minHeight: 50,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 25,
    backgroundColor: Colors.light.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    ...Platform.select({
      ios: {
        shadowColor: Colors.light.shadow,
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.22,
        shadowRadius: 12,
      },
      android: {
        elevation: 6,
      },
      web: {
        boxShadow: '0 6px 16px rgba(15, 23, 42, 0.2)',
      },
    }),
  },
  fabText: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
    color: Colors.light.surface,
  },
  missingHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: Spacing.three,
    paddingVertical: 12,
    backgroundColor: 'transparent',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'transparent',
  },
  missingBody: {
    flex: 1,
    backgroundColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.four,
    gap: 10,
  },
  missingTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: Colors.light.text,
  },
  missingText: {
    fontSize: 14,
    lineHeight: 20,
    color: Colors.light.textSecondary,
    textAlign: 'center',
    maxWidth: 300,
  },
  missingBackBtn: {
    marginTop: 8,
    minHeight: 46,
    paddingHorizontal: 22,
    borderRadius: 12,
    backgroundColor: Colors.light.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  missingBackBtnText: {
    fontSize: 14.5,
    fontWeight: '600',
    color: Colors.light.surface,
  },
  pressed: {
    opacity: 0.72,
  },
});
