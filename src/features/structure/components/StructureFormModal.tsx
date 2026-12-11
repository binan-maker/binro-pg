import { useContext, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';

import { AppButton, AppIcon, AppInput, AppText } from '@/components/ui';
import { LayoutConstants, Radii, Spacing } from '@/constants/theme';
import { useResponsiveLayout } from '@/hooks/use-responsive-layout';
import { useTheme } from '@/hooks/use-theme';

import { StructureContext } from '../structure-context-core';
import type {
  BedRecord,
  BuildingRecord,
  FloorRecord,
  RoomRecord,
  StructureActionResult,
} from '../types';
import {
  BED_LABEL_MAX_LENGTH,
  BUILDING_NAME_MAX_LENGTH,
  FLOOR_LABEL_MAX_LENGTH,
  INITIAL_ROOM_BEDS_MAX,
  ROOM_LABEL_MAX_LENGTH,
  validateBedInput,
  validateBuildingInput,
  validateFloorInput,
  validateRoomCapacityCount,
  validateRoomInput,
} from '../validation';

export type StructureFormModalConfig =
  | {
      kind: 'building';
      mode: 'create';
    }
  | {
      kind: 'building';
      mode: 'edit';
      building: BuildingRecord;
    }
  | {
      kind: 'floor';
      mode: 'create';
      building: BuildingRecord;
      suggestedSortOrder: number;
    }
  | {
      kind: 'floor';
      mode: 'edit';
      floor: FloorRecord;
      availableBuildings: BuildingRecord[];
      hasActiveStayInFloor: boolean;
    }
  | {
      kind: 'room';
      mode: 'create';
      floor: FloorRecord;
      buildingName: string;
    }
  | {
      kind: 'room';
      mode: 'edit';
      room: RoomRecord;
      availableFloors: {
        floor: FloorRecord;
        buildingName: string;
      }[];
      hasActiveStayInRoom: boolean;
    }
  | {
      kind: 'bed';
      mode: 'create';
      room: RoomRecord;
      suggestedBedLabel: string;
    }
  | {
      kind: 'bed';
      mode: 'edit';
      bed: BedRecord;
      availableRooms: {
        room: RoomRecord;
        floorLabel: string;
      }[];
      hasActiveStayInBed: boolean;
    };

export interface StructureFormModalProps {
  visible: boolean;
  config: StructureFormModalConfig | null;
  onClose: () => void;
  onSubmitBuilding: (values: {
    mode: 'create' | 'edit';
    buildingId?: string;
    name: string;
  }) => Promise<StructureActionResult<BuildingRecord>>;
  onSubmitFloor: (values: {
    mode: 'create' | 'edit';
    floorId?: string;
    buildingId: string;
    floorLabel: string;
    sortOrder: string;
  }) => Promise<StructureActionResult<FloorRecord>>;
  onSubmitRoom: (values: {
    mode: 'create' | 'edit';
    roomId?: string;
    floorId: string;
    roomLabel: string;
    initialBedCount?: string;
  }) => Promise<StructureActionResult<RoomRecord>>;
  onSubmitBed: (values: {
    mode: 'create' | 'edit';
    bedId?: string;
    roomId: string;
    bedLabel: string;
  }) => Promise<StructureActionResult<BedRecord>>;
}

function getInitialFormState(config: StructureFormModalConfig): {
  primaryText: string;
  secondaryText: string;
  selectedParentId: string;
  instanceKey: string;
} {
  switch (config.kind) {
    case 'building':
      return config.mode === 'edit'
        ? {
            primaryText: config.building.name,
            secondaryText: '',
            selectedParentId: '',
            instanceKey: `building:edit:${config.building.id}:${config.building.updatedAt}`,
          }
        : {
            primaryText: '',
            secondaryText: '',
            selectedParentId: '',
            instanceKey: 'building:create',
          };
    case 'floor':
      return config.mode === 'create'
        ? {
            primaryText: '',
            secondaryText: String(config.suggestedSortOrder),
            selectedParentId: config.building.id,
            instanceKey: `floor:create:${config.building.id}:${config.suggestedSortOrder}`,
          }
        : {
            primaryText: config.floor.floorLabel,
            secondaryText: String(config.floor.sortOrder),
            selectedParentId: config.floor.buildingId,
            instanceKey: `floor:edit:${config.floor.id}:${config.floor.updatedAt}`,
          };
    case 'room':
      return config.mode === 'create'
        ? {
            primaryText: '',
            secondaryText: '0',
            selectedParentId: config.floor.id,
            instanceKey: `room:create:${config.floor.id}`,
          }
        : {
            primaryText: config.room.roomLabel,
            secondaryText: '',
            selectedParentId: config.room.floorId,
            instanceKey: `room:edit:${config.room.id}:${config.room.updatedAt}`,
          };
    case 'bed':
      return config.mode === 'create'
        ? {
            primaryText: config.suggestedBedLabel,
            secondaryText: '',
            selectedParentId: config.room.id,
            instanceKey: `bed:create:${config.room.id}:${config.suggestedBedLabel}`,
          }
        : {
            primaryText: config.bed.bedLabel,
            secondaryText: '',
            selectedParentId: config.bed.roomId,
            instanceKey: `bed:edit:${config.bed.id}:${config.bed.updatedAt}`,
          };
  }
}

interface StructureFormModalContentProps
  extends Omit<StructureFormModalProps, 'visible' | 'config'> {
  config: StructureFormModalConfig;
}

function StructureFormModalContent({
  config,
  onClose,
  onSubmitBuilding,
  onSubmitFloor,
  onSubmitRoom,
  onSubmitBed,
}: StructureFormModalContentProps) {
  const { colors } = useTheme();
  const layout = useResponsiveLayout();
  const structureCtx = useContext(StructureContext);
  const submitGuardRef = useRef(false);

  const initial = getInitialFormState(config);
  const [primaryText, setPrimaryText] = useState(initial.primaryText);
  const [secondaryText, setSecondaryText] = useState(initial.secondaryText);
  const [selectedParentId, setSelectedParentId] = useState(
    initial.selectedParentId
  );
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [secondaryError, setSecondaryError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleRequestClose = () => {
    if (isSubmitting || submitGuardRef.current) {
      return;
    }
    onClose();
  };

  const title = (() => {
    switch (config.kind) {
      case 'building':
        return config.mode === 'create' ? 'Add Building' : 'Edit Building';
      case 'floor':
        return config.mode === 'create' ? 'Add Floor' : 'Edit Floor';
      case 'room':
        return config.mode === 'create' ? 'Add Room' : 'Edit Room';
      case 'bed':
        return config.mode === 'create' ? 'Add Bed' : 'Edit Bed';
    }
  })();

  const subtitle = (() => {
    switch (config.kind) {
      case 'building':
        return 'Buildings group floors and rooms inside your active property.';
      case 'floor':
        return config.mode === 'create'
          ? `Building: ${config.building.name}`
          : 'Update floor label, display order, or building assignment.';
      case 'room':
        return config.mode === 'create'
          ? `${config.buildingName} · ${config.floor.floorLabel}`
          : 'Update room label or floor assignment.';
      case 'bed':
        return config.mode === 'create'
          ? `Room ${config.room.roomLabel}`
          : 'Update bed label or move to another active room.';
    }
  })();

  const handleSave = async () => {
    if (submitGuardRef.current || isSubmitting) {
      return;
    }

    setFieldError(null);
    setSecondaryError(null);
    setSubmitError(null);

    if (config.kind === 'building') {
      const check = validateBuildingInput(
        { name: primaryText },
        structureCtx?.buildings ?? [],
        config.mode === 'edit' ? config.building.id : undefined
      );
      if (!check.isValid) {
        setFieldError(check.fieldErrors.name ?? check.summaryError);
        return;
      }
      submitGuardRef.current = true;
      setIsSubmitting(true);
      try {
        const res = await onSubmitBuilding({
          mode: config.mode,
          buildingId: config.mode === 'edit' ? config.building.id : undefined,
          name: check.value.name,
        });
        if (res.ok) {
          onClose();
        } else {
          setSubmitError(res.error);
        }
      } finally {
        submitGuardRef.current = false;
        setIsSubmitting(false);
      }
      return;
    }

    if (config.kind === 'floor') {
      const propertyId =
        structureCtx?.propertyId ??
        (config.mode === 'create'
          ? config.building.propertyId
          : config.floor.propertyId);
      const buildings =
        structureCtx?.buildings ??
        (config.mode === 'create'
          ? [config.building]
          : config.availableBuildings);

      const check = validateFloorInput(
        {
          buildingId: selectedParentId,
          floorLabel: primaryText,
          sortOrder: secondaryText,
        },
        {
          propertyId,
          buildings,
          floors:
            structureCtx?.floors ?? (config.mode === 'edit' ? [config.floor] : []),
          rooms: structureCtx?.rooms ?? [],
          beds: structureCtx?.beds ?? [],
          activeStays: structureCtx?.activeStays ?? [],
          occupancyStatus: structureCtx?.occupancyStatus ?? 'ready',
          editingFloorId: config.mode === 'edit' ? config.floor.id : undefined,
        }
      );
      if (!check.isValid) {
        if (check.fieldErrors.floorLabel) {
          setFieldError(check.fieldErrors.floorLabel);
        }
        if (check.fieldErrors.sortOrder) {
          setSecondaryError(check.fieldErrors.sortOrder);
        }
        if (check.fieldErrors.buildingId) {
          setSubmitError(check.fieldErrors.buildingId);
        } else if (!check.fieldErrors.floorLabel && !check.fieldErrors.sortOrder) {
          setFieldError(check.summaryError);
        }
        return;
      }

      submitGuardRef.current = true;
      setIsSubmitting(true);
      try {
        const res = await onSubmitFloor({
          mode: config.mode,
          floorId: config.mode === 'edit' ? config.floor.id : undefined,
          buildingId: check.value.buildingId,
          floorLabel: check.value.floorLabel,
          sortOrder: String(check.value.sortOrder),
        });
        if (res.ok) {
          onClose();
        } else {
          setSubmitError(res.error);
        }
      } finally {
        submitGuardRef.current = false;
        setIsSubmitting(false);
      }
      return;
    }

    if (config.kind === 'room') {
      const propertyId =
        structureCtx?.propertyId ??
        (config.mode === 'create' ? config.floor.propertyId : config.room.propertyId);
      const floors =
        structureCtx?.floors ??
        (config.mode === 'create'
          ? [config.floor]
          : config.availableFloors.map((item) => item.floor));

      const roomCheck = validateRoomInput(
        {
          floorId: selectedParentId,
          roomLabel: primaryText,
          initialBedCount: config.mode === 'create' ? secondaryText : undefined,
        },
        {
          propertyId,
          buildings: structureCtx?.buildings ?? [],
          floors,
          rooms: structureCtx?.rooms ?? (config.mode === 'edit' ? [config.room] : []),
          beds: structureCtx?.beds ?? [],
          activeStays: structureCtx?.activeStays ?? [],
          occupancyStatus: structureCtx?.occupancyStatus ?? 'ready',
          editingRoomId: config.mode === 'edit' ? config.room.id : undefined,
        }
      );

      if (!roomCheck.isValid && structureCtx) {
        if (roomCheck.fieldErrors.roomLabel) {
          setFieldError(roomCheck.fieldErrors.roomLabel);
        }
        if (roomCheck.fieldErrors.initialBedCount) {
          setSecondaryError(roomCheck.fieldErrors.initialBedCount);
        }
        if (roomCheck.fieldErrors.floorId) {
          setSubmitError(roomCheck.fieldErrors.floorId);
        } else if (
          !roomCheck.fieldErrors.roomLabel &&
          !roomCheck.fieldErrors.initialBedCount
        ) {
          setFieldError(roomCheck.summaryError);
        }
        return;
      }

      const trimmedLabel = primaryText.trim();
      if (!trimmedLabel) {
        setFieldError('Room label is required.');
        return;
      }
      if (trimmedLabel.length > ROOM_LABEL_MAX_LENGTH) {
        setFieldError(
          `Room label must be ${ROOM_LABEL_MAX_LENGTH} characters or less.`
        );
        return;
      }
      if (config.mode === 'create') {
        const bedCheck = validateRoomCapacityCount(secondaryText);
        if (!bedCheck.ok) {
          setSecondaryError(bedCheck.error);
          return;
        }
      }

      submitGuardRef.current = true;
      setIsSubmitting(true);
      try {
        const res = await onSubmitRoom({
          mode: config.mode,
          roomId: config.mode === 'edit' ? config.room.id : undefined,
          floorId: selectedParentId,
          roomLabel: trimmedLabel,
          initialBedCount: config.mode === 'create' ? secondaryText : undefined,
        });
        if (res.ok) {
          onClose();
        } else {
          setSubmitError(res.error);
        }
      } finally {
        submitGuardRef.current = false;
        setIsSubmitting(false);
      }
      return;
    }

    const propertyId =
      structureCtx?.propertyId ??
      (config.mode === 'create' ? config.room.propertyId : config.bed.propertyId);
    const rooms =
      structureCtx?.rooms ??
      (config.mode === 'create'
        ? [config.room]
        : config.availableRooms.map((item) => item.room));

    if (structureCtx) {
      const bedCheck = validateBedInput(
        {
          roomId: selectedParentId,
          bedLabel: primaryText,
        },
        {
          propertyId,
          floors: structureCtx.floors,
          rooms,
          beds: structureCtx.beds,
          activeStays: structureCtx.activeStays,
          occupancyStatus: structureCtx.occupancyStatus,
          editingBedId: config.mode === 'edit' ? config.bed.id : undefined,
        }
      );
      if (!bedCheck.isValid) {
        if (bedCheck.fieldErrors.bedLabel) {
          setFieldError(bedCheck.fieldErrors.bedLabel);
        }
        if (bedCheck.fieldErrors.roomId) {
          setSubmitError(bedCheck.fieldErrors.roomId);
        } else if (!bedCheck.fieldErrors.bedLabel) {
          setFieldError(bedCheck.summaryError);
        }
        return;
      }
    }

    const trimmedBedLabel = primaryText.trim();
    if (!trimmedBedLabel) {
      setFieldError('Bed label is required.');
      return;
    }
    if (trimmedBedLabel.length > BED_LABEL_MAX_LENGTH) {
      setFieldError(
        `Bed label must be ${BED_LABEL_MAX_LENGTH} characters or less.`
      );
      return;
    }

    submitGuardRef.current = true;
    setIsSubmitting(true);
    try {
      const res = await onSubmitBed({
        mode: config.mode,
        bedId: config.mode === 'edit' ? config.bed.id : undefined,
        roomId: selectedParentId,
        bedLabel: trimmedBedLabel,
      });
      if (res.ok) {
        onClose();
      } else {
        setSubmitError(res.error);
      }
    } finally {
      submitGuardRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Close form"
        onPress={handleRequestClose}
        style={[
          styles.backdrop,
          {
            backgroundColor: colors.overlayBackdrop,
            padding: layout.modalBackdropPadding,
          },
        ]}>
        <Pressable
          onPress={(event) => event.stopPropagation()}
          style={[
            styles.card,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              maxWidth: layout.modalMaxWidth,
              padding: layout.modalCardPadding,
            },
          ]}>
          <View style={styles.headerRow}>
            <View style={styles.titleBlock}>
              <AppText variant="heading" color="textPrimary">
                {title}
              </AppText>
              <AppText variant="caption" color="textSecondary">
                {subtitle}
              </AppText>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close modal"
              disabled={isSubmitting}
              onPress={handleRequestClose}
              style={styles.closeButton}>
              <AppIcon name="close" size="md" color={colors.textSecondary} />
            </Pressable>
          </View>

          <ScrollView
            style={styles.scrollArea}
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            showsVerticalScrollIndicator={false}>
            {submitError ? (
              <View
                style={[
                  styles.errorBanner,
                  {
                    backgroundColor: colors.errorSurface,
                    borderColor: colors.errorBorder,
                  },
                ]}>
                <AppIcon name="error" size="sm" color={colors.error} />
                <AppText variant="caption" color="error" style={styles.flex}>
                  {submitError}
                </AppText>
              </View>
            ) : null}

            {config.kind === 'building' ? (
              <AppInput
                label="Building Name"
                required
                placeholder="e.g. Main Block, Block A"
                value={primaryText}
                onChangeText={(value) => {
                  setPrimaryText(value);
                  if (fieldError) setFieldError(null);
                  if (submitError) setSubmitError(null);
                }}
                maxLength={BUILDING_NAME_MAX_LENGTH}
                editable={!isSubmitting}
                errorText={fieldError ?? undefined}
                helperText="Building names must be unique within this property."
                autoCapitalize="words"
              />
            ) : null}

            {config.kind === 'floor' ? (
              <>
                {config.mode === 'edit' ? (
                  <View style={styles.selectorGroup}>
                    <AppText variant="label" color="textPrimary">
                      Building
                    </AppText>
                    <View style={styles.chipRow}>
                      {config.availableBuildings.map((b) => {
                        const isSelected = b.id === selectedParentId;
                        const canChange =
                          !config.hasActiveStayInFloor && !isSubmitting;
                        return (
                          <Pressable
                            key={b.id}
                            accessibilityRole="button"
                            accessibilityState={{
                              selected: isSelected,
                              disabled: !canChange && !isSelected,
                            }}
                            disabled={!canChange}
                            onPress={() => {
                              setSelectedParentId(b.id);
                              if (submitError) setSubmitError(null);
                            }}
                            style={[
                              styles.parentChip,
                              {
                                backgroundColor: isSelected
                                  ? colors.primarySurface
                                  : colors.surfaceSubtle,
                                borderColor: isSelected
                                  ? colors.primary
                                  : colors.border,
                                opacity: !canChange && !isSelected ? 0.5 : 1,
                              },
                            ]}>
                            <AppText
                              variant="caption"
                              color={isSelected ? 'primary' : 'textPrimary'}>
                              {b.name}
                              {!b.isActive ? ' (Inactive)' : ''}
                            </AppText>
                          </Pressable>
                        );
                      })}
                    </View>
                    {config.hasActiveStayInFloor ? (
                      <AppText variant="caption" color="warning">
                        Floor cannot be moved to another building while any bed on this floor has an active stay.
                      </AppText>
                    ) : null}
                  </View>
                ) : null}

                <AppInput
                  label="Floor Label"
                  required
                  placeholder="e.g. Ground Floor, 1st Floor"
                  value={primaryText}
                  onChangeText={(value) => {
                    setPrimaryText(value);
                    if (fieldError) setFieldError(null);
                    if (submitError) setSubmitError(null);
                  }}
                  maxLength={FLOOR_LABEL_MAX_LENGTH}
                  editable={!isSubmitting}
                  errorText={fieldError ?? undefined}
                  helperText="Must be unique within the selected building."
                  autoCapitalize="words"
                />

                <AppInput
                  label="Display Order"
                  placeholder="0"
                  value={secondaryText}
                  onChangeText={(value) => {
                    setSecondaryText(value);
                    if (secondaryError) setSecondaryError(null);
                    if (submitError) setSubmitError(null);
                  }}
                  keyboardType="numbers-and-punctuation"
                  editable={!isSubmitting}
                  errorText={secondaryError ?? undefined}
                  helperText="Lower numbers appear first (e.g. 0 for Ground, 1 for 1st Floor)."
                />
              </>
            ) : null}

            {config.kind === 'room' ? (
              <>
                {config.mode === 'edit' ? (
                  <View style={styles.selectorGroup}>
                    <AppText variant="label" color="textPrimary">
                      Floor
                    </AppText>
                    <View style={styles.chipRow}>
                      {config.availableFloors.map(({ floor, buildingName }) => {
                        const isSelected = floor.id === selectedParentId;
                        const canChange =
                          !config.hasActiveStayInRoom && !isSubmitting;
                        return (
                          <Pressable
                            key={floor.id}
                            accessibilityRole="button"
                            accessibilityState={{
                              selected: isSelected,
                              disabled: !canChange && !isSelected,
                            }}
                            disabled={!canChange}
                            onPress={() => {
                              setSelectedParentId(floor.id);
                              if (submitError) setSubmitError(null);
                            }}
                            style={[
                              styles.parentChip,
                              {
                                backgroundColor: isSelected
                                  ? colors.primarySurface
                                  : colors.surfaceSubtle,
                                borderColor: isSelected
                                  ? colors.primary
                                  : colors.border,
                                opacity: !canChange && !isSelected ? 0.5 : 1,
                              },
                            ]}>
                            <AppText
                              variant="caption"
                              color={isSelected ? 'primary' : 'textPrimary'}>
                              {buildingName} · {floor.floorLabel}
                              {!floor.isActive ? ' (Inactive)' : ''}
                            </AppText>
                          </Pressable>
                        );
                      })}
                    </View>
                    {config.hasActiveStayInRoom ? (
                      <AppText variant="caption" color="warning">
                        Room cannot be moved to another floor while any bed in this room has an active stay.
                      </AppText>
                    ) : null}
                  </View>
                ) : null}

                <AppInput
                  label="Room Label / Number"
                  required
                  placeholder="e.g. 101, G-02, Dorm A"
                  value={primaryText}
                  onChangeText={(value) => {
                    setPrimaryText(value);
                    if (fieldError) setFieldError(null);
                    if (submitError) setSubmitError(null);
                  }}
                  maxLength={ROOM_LABEL_MAX_LENGTH}
                  editable={!isSubmitting}
                  errorText={fieldError ?? undefined}
                  helperText="Must be unique within the selected floor."
                  autoCapitalize="characters"
                />

                {config.mode === 'create' ? (
                  <AppInput
                    label="Initial Beds (Optional Capacity Setup)"
                    placeholder="0"
                    value={secondaryText}
                    onChangeText={(value) => {
                      setSecondaryText(value);
                      if (secondaryError) setSecondaryError(null);
                      if (submitError) setSubmitError(null);
                    }}
                    keyboardType="number-pad"
                    editable={!isSubmitting}
                    errorText={secondaryError ?? undefined}
                    helperText={`Enter 0 to ${INITIAL_ROOM_BEDS_MAX} to auto-create Bed 1, Bed 2... Room capacity comes from its bed records.`}
                  />
                ) : null}
              </>
            ) : null}

            {config.kind === 'bed' ? (
              <>
                {config.mode === 'edit' ? (
                  <View style={styles.selectorGroup}>
                    <AppText variant="label" color="textPrimary">
                      Room
                    </AppText>
                    <View style={styles.chipRow}>
                      {config.availableRooms.map(({ room, floorLabel }) => {
                        const isSelected = room.id === selectedParentId;
                        const canChange =
                          !config.hasActiveStayInBed && !isSubmitting;
                        return (
                          <Pressable
                            key={room.id}
                            accessibilityRole="button"
                            accessibilityState={{
                              selected: isSelected,
                              disabled: !canChange && !isSelected,
                            }}
                            disabled={!canChange}
                            onPress={() => {
                              setSelectedParentId(room.id);
                              if (submitError) setSubmitError(null);
                            }}
                            style={[
                              styles.parentChip,
                              {
                                backgroundColor: isSelected
                                  ? colors.primarySurface
                                  : colors.surfaceSubtle,
                                borderColor: isSelected
                                  ? colors.primary
                                  : colors.border,
                                opacity: !canChange && !isSelected ? 0.5 : 1,
                              },
                            ]}>
                            <AppText
                              variant="caption"
                              color={isSelected ? 'primary' : 'textPrimary'}>
                              {room.roomLabel} ({floorLabel})
                              {!room.isActive ? ' (Inactive)' : ''}
                            </AppText>
                          </Pressable>
                        );
                      })}
                    </View>
                    {config.hasActiveStayInBed ? (
                      <AppText variant="caption" color="warning">
                        Occupied beds cannot be moved to another room while an active stay exists.
                      </AppText>
                    ) : null}
                  </View>
                ) : null}

                <AppInput
                  label="Bed Label"
                  required
                  placeholder="e.g. Bed 1, A1, Window"
                  value={primaryText}
                  onChangeText={(value) => {
                    setPrimaryText(value);
                    if (fieldError) setFieldError(null);
                    if (submitError) setSubmitError(null);
                  }}
                  maxLength={BED_LABEL_MAX_LENGTH}
                  editable={!isSubmitting}
                  errorText={fieldError ?? undefined}
                  helperText="Must be unique within the room."
                  autoCapitalize="words"
                />
              </>
            ) : null}
          </ScrollView>

          <View
            style={[
              styles.actions,
              layout.isSmallPhone ? styles.actionsStacked : styles.actionsRow,
            ]}>
            <AppButton
              label="Cancel"
              variant="outline"
              disabled={isSubmitting}
              onPress={handleRequestClose}
              fullWidth={layout.isSmallPhone}
              style={layout.isSmallPhone ? undefined : styles.actionButton}
            />
            <AppButton
              label={config.mode === 'create' ? 'Create' : 'Save Changes'}
              variant="primary"
              loading={isSubmitting}
              disabled={isSubmitting}
              onPress={() => {
                void handleSave();
              }}
              fullWidth={layout.isSmallPhone}
              style={layout.isSmallPhone ? undefined : styles.actionButton}
            />
          </View>
        </Pressable>
      </Pressable>
    </KeyboardAvoidingView>
  );
}

export function StructureFormModal({
  visible,
  config,
  onClose,
  onSubmitBuilding,
  onSubmitFloor,
  onSubmitRoom,
  onSubmitBed,
}: StructureFormModalProps) {
  if (!visible || !config) {
    return null;
  }

  const initial = getInitialFormState(config);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}>
      <StructureFormModalContent
        key={initial.instanceKey}
        config={config}
        onClose={onClose}
        onSubmitBuilding={onSubmitBuilding}
        onSubmitFloor={onSubmitFloor}
        onSubmitRoom={onSubmitRoom}
        onSubmitBed={onSubmitBed}
      />
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  backdrop: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  card: {
    width: '100%',
    maxHeight: '88%',
    borderRadius: Radii.xl,
    borderWidth: LayoutConstants.borderWidth,
    gap: Spacing.md,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Spacing.md,
  },
  titleBlock: {
    flex: 1,
    gap: Spacing.xxs,
  },
  closeButton: {
    padding: Spacing.xs,
    marginRight: -Spacing.xs,
    marginTop: -Spacing.xs,
  },
  scrollArea: {
    flexGrow: 0,
  },
  scrollContent: {
    gap: Spacing.md,
    paddingBottom: Spacing.xs,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
    padding: Spacing.md,
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
  },
  selectorGroup: {
    gap: Spacing.xs,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.xs,
  },
  parentChip: {
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
  },
  actions: {
    gap: Spacing.sm,
    paddingTop: Spacing.xs,
  },
  actionsRow: {
    flexDirection: 'row',
  },
  actionsStacked: {
    flexDirection: 'column-reverse',
  },
  actionButton: {
    flex: 1,
  },
});
