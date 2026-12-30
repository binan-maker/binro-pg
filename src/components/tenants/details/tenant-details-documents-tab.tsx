import { FileBadge, FileSignature, Files } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Colors, Spacing } from '@/constants/theme';

export type TenantDocumentSectionKey =
  | 'aadhaar_card'
  | 'agreement_pdf'
  | 'other_documents';

type TenantDetailsDocumentsTabProps = {
  hasAgreementPeriod: boolean;
  onPressDocument: (key: TenantDocumentSectionKey) => void;
};

type DocumentCardProps = {
  icon: ReactNode;
  title: string;
  subtitle: string;
  actionLabel: string;
  onPressAction: () => void;
};

function DocumentRowCard({
  icon,
  title,
  subtitle,
  actionLabel,
  onPressAction,
}: DocumentCardProps) {
  return (
    <View style={styles.card}>
      <View style={styles.iconBadge}>{icon}</View>
      <View style={styles.cardText}>
        <Text style={styles.cardTitle} numberOfLines={1}>
          {title}
        </Text>
        <Text style={styles.cardSubtitle} numberOfLines={1}>
          {subtitle}
        </Text>
      </View>
      <Pressable
        onPress={onPressAction}
        accessibilityRole="button"
        accessibilityLabel={`${actionLabel} ${title}`}
        style={({ pressed }) => [styles.actionBtn, pressed && styles.pressed]}>
        <Text style={styles.actionBtnText}>{actionLabel}</Text>
      </Pressable>
    </View>
  );
}

/**
 * Tenant Documents tab matching Screenshot 5.
 * Persisted cloud uploads are intentionally NOT simulated because no Supabase
 * Storage bucket or tenant documents table exists in the repository yet.
 */
export function TenantDetailsDocumentsTab({
  hasAgreementPeriod,
  onPressDocument,
}: TenantDetailsDocumentsTabProps) {
  return (
    <View style={styles.container}>
      {/* ID Proof */}
      <View style={styles.section}>
        <Text style={styles.sectionHeading}>ID PROOF ( Any Govt Id )</Text>
        <DocumentRowCard
          icon={<FileBadge size={26} color={Colors.light.primary} strokeWidth={1.7} />}
          title="Aadhaar Card"
          subtitle="Not uploaded yet"
          actionLabel="View"
          onPressAction={() => onPressDocument('aadhaar_card')}
        />
      </View>

      {/* Rental Agreement */}
      <View style={styles.section}>
        <Text style={styles.sectionHeading}>RENTAL AGREEMENT</Text>
        <DocumentRowCard
          icon={<FileSignature size={26} color="#C84B5B" strokeWidth={1.7} />}
          title="Agreement Pdf"
          subtitle={hasAgreementPeriod ? 'System Generated (Summary)' : 'Not uploaded yet'}
          actionLabel="Upload"
          onPressAction={() => onPressDocument('agreement_pdf')}
        />
      </View>

      {/* Other Documents */}
      <View style={styles.section}>
        <Text style={styles.sectionHeading}>OTHER DOCUMENTS</Text>
        <DocumentRowCard
          icon={<Files size={26} color="#C84B5B" strokeWidth={1.7} />}
          title="Other Documents"
          subtitle="Any Other ID or Proof"
          actionLabel="View"
          onPressAction={() => onPressDocument('other_documents')}
        />
      </View>

      <Text style={styles.infraNote}>
        Document storage is not connected yet. Uploading PDFs and images requires Supabase Storage and a tenant documents table.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 20,
  },
  section: {
    gap: 10,
  },
  sectionHeading: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
    letterSpacing: 0.25,
    color: Colors.light.text,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: Colors.light.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.border,
    paddingHorizontal: 16,
    paddingVertical: 16,
  },
  iconBadge: {
    width: 52,
    height: 52,
    borderRadius: 12,
    backgroundColor: Colors.light.background,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.light.border,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  cardText: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  cardTitle: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
    color: Colors.light.text,
  },
  cardSubtitle: {
    fontSize: 13,
    lineHeight: 18,
    color: Colors.light.textSecondary,
  },
  actionBtn: {
    minWidth: 88,
    minHeight: 40,
    paddingHorizontal: 18,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.light.borderStrong,
    backgroundColor: Colors.light.surface,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  actionBtnText: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '500',
    color: Colors.light.text,
  },
  infraNote: {
    fontSize: 12.5,
    lineHeight: 18,
    color: Colors.light.textMuted,
    textAlign: 'center',
    paddingHorizontal: Spacing.two,
  },
  pressed: {
    opacity: 0.72,
  },
});
