import {
  ArrowLeft,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  Plus,
  Search,
  X,
  type LucideIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { formatPropertySubtitle } from '@/lib/property-form';
import { ALL_PROPERTIES_ID, type MockProperty } from '@/types/home';
import type { ActionNotice } from '@/web/context/AppStateContext';

export function WhatsAppLogo({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="11" fill="#25D366" />
      <path
        d="M17.2 14.35c-.28-.14-1.64-.81-1.9-.9-.25-.1-.44-.14-.62.14-.18.28-.72.9-.88 1.09-.16.18-.32.2-.6.07-.28-.14-1.18-.44-2.25-1.39-.83-.74-1.39-1.65-1.55-1.93-.16-.28-.02-.43.12-.57.13-.12.28-.32.42-.48.14-.16.18-.28.28-.46.09-.19.05-.35-.02-.49-.07-.14-.62-1.5-.86-2.06-.22-.54-.45-.47-.62-.47h-.53c-.19 0-.49.07-.74.35-.26.28-.98.95-.98 2.32 0 1.37 1 2.7 1.13 2.88.14.19 1.96 2.99 4.74 4.19.66.29 1.18.46 1.58.59.67.21 1.27.18 1.75.11.53-.08 1.64-.67 1.87-1.32.23-.65.23-1.2.16-1.32-.07-.12-.25-.19-.53-.33z"
        fill="#FFFFFF"
      />
    </svg>
  );
}

export function BottomSheetModal({
  open,
  title,
  onClose,
  children,
  maxWidthClass = 'max-w-[540px]',
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  maxWidthClass?: string;
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#0F172A]/42"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className={`w-full ${maxWidthClass} max-h-[88vh] flex flex-col bg-surface rounded-t-[24px] sm:rounded-[22px] shadow-xl overflow-hidden`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-center pt-2.5 sm:hidden">
          <div className="w-10 h-1 rounded-full bg-primary/70" />
        </div>
        <div className="flex items-center justify-between gap-3 px-4 py-3.5 border-b border-line">
          <h2 className="text-[18px] font-semibold text-ink truncate">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={`Close ${title}`}
            className="w-8 h-8 rounded-full bg-surface-alt flex items-center justify-center text-ink-secondary hover:bg-line/70 transition cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

export function PropertySelectionSheet({
  open,
  properties,
  selectedPropertyId,
  onClose,
  onSelect,
  onAddNewProperty,
}: {
  open: boolean;
  properties: readonly MockProperty[];
  selectedPropertyId: string;
  onClose: () => void;
  onSelect: (propertyId: string) => void;
  onAddNewProperty: () => void;
}) {
  return (
    <BottomSheetModal open={open} title="Select Property" onClose={onClose}>
      <div className="p-4 flex flex-col gap-2.5">
        {properties.length > 0 && (
          <button
            type="button"
            onClick={() => {
              onSelect(ALL_PROPERTIES_ID);
              onClose();
            }}
            className={`w-full flex items-center gap-3 p-3.5 rounded-[14px] border text-left transition cursor-pointer ${
              selectedPropertyId === ALL_PROPERTIES_ID
                ? 'bg-primary-muted border-primary'
                : 'bg-surface border-line hover:bg-canvas'
            }`}
          >
            <div
              className={`w-10 h-10 rounded-[12px] flex items-center justify-center shrink-0 ${
                selectedPropertyId === ALL_PROPERTIES_ID
                  ? 'bg-primary text-white'
                  : 'bg-primary-muted text-primary'
              }`}
            >
              <Building2 className="w-5 h-5" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-[15px] font-semibold text-ink truncate">All Properties</div>
              <div className="text-[12.5px] text-ink-secondary">
                Combined view across {properties.length}{' '}
                {properties.length === 1 ? 'property' : 'properties'}
              </div>
            </div>
            <RadioDot checked={selectedPropertyId === ALL_PROPERTIES_ID} />
          </button>
        )}

        {properties.map((property) => {
          const active = selectedPropertyId === property.id;
          return (
            <button
              key={property.id}
              type="button"
              onClick={() => {
                onSelect(property.id);
                onClose();
              }}
              className={`w-full flex items-center gap-3 p-3.5 rounded-[14px] border text-left transition cursor-pointer ${
                active
                  ? 'bg-primary-muted border-primary'
                  : 'bg-surface border-line hover:bg-canvas'
              }`}
            >
              <div
                className={`w-10 h-10 rounded-[12px] flex items-center justify-center shrink-0 ${
                  active ? 'bg-primary text-white' : 'bg-primary-muted text-primary'
                }`}
              >
                <Building2 className="w-5 h-5" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-[15px] font-semibold text-ink truncate">{property.name}</div>
                <div className="text-[12.5px] text-ink-secondary truncate">
                  {formatPropertySubtitle(property)}
                </div>
              </div>
              <RadioDot checked={active} />
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => {
            onClose();
            onAddNewProperty();
          }}
          className="mt-2 w-full min-h-[48px] flex items-center justify-center gap-2 rounded-[14px] bg-primary text-white text-[15px] font-semibold hover:bg-primary-accent transition cursor-pointer"
        >
          <Plus className="w-4.5 h-4.5" />
          Add New Property
        </button>
      </div>
    </BottomSheetModal>
  );
}

export function RadioDot({ checked }: { checked: boolean }) {
  return (
    <span
      className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${
        checked ? 'border-primary' : 'border-line-strong'
      }`}
    >
      {checked && <span className="w-2.5 h-2.5 rounded-full bg-primary" />}
    </span>
  );
}

export type SelectionOption = {
  value: string;
  label: string;
  subtitle?: string;
};

export function SelectionSheet({
  open,
  title,
  options,
  selectedValue,
  onSelect,
  onClose,
  emptyTitle = 'No options available',
  emptyMessage = 'There are no items to select right now.',
}: {
  open: boolean;
  title: string;
  options: readonly SelectionOption[];
  selectedValue: string | null;
  onSelect: (value: string) => void;
  onClose: () => void;
  emptyTitle?: string;
  emptyMessage?: string;
}) {
  return (
    <BottomSheetModal open={open} title={title} onClose={onClose}>
      <div className="p-4 flex flex-col gap-2">
        {options.length === 0 ? (
          <div className="py-8 px-4 text-center">
            <p className="text-[15px] font-semibold text-ink">{emptyTitle}</p>
            <p className="mt-1.5 text-[13.5px] leading-relaxed text-ink-secondary">
              {emptyMessage}
            </p>
          </div>
        ) : (
          options.map((opt) => {
            const active = selectedValue === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  onSelect(opt.value);
                  onClose();
                }}
                className={`w-full flex items-center justify-between gap-3 px-3.5 py-3 rounded-[13px] border text-left transition cursor-pointer ${
                  active
                    ? 'bg-primary-muted border-primary'
                    : 'bg-surface border-line hover:bg-canvas'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div
                    className={`text-[14.5px] truncate ${
                      active ? 'font-semibold text-primary' : 'font-medium text-ink'
                    }`}
                  >
                    {opt.label}
                  </div>
                  {opt.subtitle && (
                    <div className="text-[12.5px] text-ink-secondary truncate mt-0.5">
                      {opt.subtitle}
                    </div>
                  )}
                </div>
                {active && <Check className="w-4.5 h-4.5 text-primary shrink-0" />}
              </button>
            );
          })
        )}
      </div>
    </BottomSheetModal>
  );
}

export function ActionNoticeModal({
  notice,
  onClose,
}: {
  notice: ActionNotice | null;
  onClose: () => void;
}) {
  if (!notice) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0F172A]/42"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="w-full max-w-[400px] bg-surface rounded-[20px] p-5 shadow-xl border border-line"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="text-[17px] font-semibold text-ink">{notice.title}</h3>
        <p className="mt-2 text-[14px] leading-relaxed text-ink-secondary whitespace-pre-line">
          {notice.message}
        </p>
        {notice.note && (
          <p className="mt-2.5 text-[12.5px] leading-relaxed text-ink-muted bg-canvas p-2.5 rounded-[10px] border border-line">
            {notice.note}
          </p>
        )}
        <button
          type="button"
          onClick={onClose}
          className="mt-4 w-full min-h-[44px] rounded-[12px] bg-primary text-white text-[14.5px] font-semibold hover:bg-primary-accent transition cursor-pointer"
        >
          OK
        </button>
      </div>
    </div>
  );
}

export function SuccessModal({
  open,
  title,
  message,
  buttonLabel = 'Done',
  onConfirm,
}: {
  open: boolean;
  title: string;
  message: string;
  buttonLabel?: string;
  onConfirm: () => void;
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0F172A]/42"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-[380px] bg-surface rounded-[22px] p-6 text-center shadow-xl border border-line">
        <div className="w-12 h-12 mx-auto rounded-full bg-success-muted flex items-center justify-center text-success">
          <CheckCircle2 className="w-7 h-7" />
        </div>
        <h3 className="mt-3 text-[18px] font-semibold text-ink">{title}</h3>
        <p className="mt-1.5 text-[14px] leading-relaxed text-ink-secondary">{message}</p>
        <button
          type="button"
          onClick={onConfirm}
          className="mt-5 w-full min-h-[46px] rounded-[14px] bg-primary text-white text-[15px] font-semibold hover:bg-primary-accent transition cursor-pointer"
        >
          {buttonLabel}
        </button>
      </div>
    </div>
  );
}

export function PropertyPillButton({
  label,
  onClick,
}: {
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex items-center justify-end gap-2 max-w-[60%] min-w-0 shrink min-h-[40px] px-4 py-2 rounded-full bg-surface border border-primary-border hover:bg-primary-muted/60 transition cursor-pointer"
    >
      <span className="min-w-0 text-[13.5px] leading-[18px] font-semibold text-ink truncate">
        {label}
      </span>
      <ChevronDown className="w-[15px] h-[15px] text-ink-secondary shrink-0" />
    </button>
  );
}

export function SearchBar({
  value,
  onChange,
  placeholder,
  ariaLabel,
}: {
  value: string;
  onChange: (val: string) => void;
  placeholder: string;
  ariaLabel?: string;
}) {
  return (
    <div className="relative flex items-center">
      <Search className="w-4.5 h-4.5 text-ink-muted absolute left-3.5 pointer-events-none" />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel ?? placeholder}
        className="w-full min-h-[46px] pl-10 pr-9 py-2.5 rounded-[14px] bg-surface border border-line text-[14.5px] text-ink placeholder:text-ink-muted focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/15 transition"
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label="Clear search"
          className="absolute right-2.5 w-6 h-6 rounded-full bg-surface-alt flex items-center justify-center text-ink-secondary hover:bg-line cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}

export function SectionTabs<T extends string>({
  tabs,
  activeTab,
  onChange,
}: {
  tabs: readonly { id: T; label: string; icon?: LucideIcon }[];
  activeTab: T;
  onChange: (id: T) => void;
}) {
  const hasIcons = tabs.some((tab) => Boolean(tab.icon));

  return (
    <div
      role="tablist"
      className="flex items-end border-b border-primary-border/70 -mb-px"
    >
      {tabs.map((tab) => {
        const active = tab.id === activeTab;
        const Icon = tab.icon;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(tab.id)}
            className={`relative flex flex-col items-center justify-center min-w-0 transition cursor-pointer ${
              hasIcons ? 'flex-1 gap-1.5 pt-2 pb-[9px] px-0.5' : 'px-3.5 py-2.5 shrink-0'
            } ${
              active
                ? 'font-semibold text-primary'
                : 'font-medium text-ink-secondary hover:text-ink'
            }`}
          >
            {Icon && (
              <Icon
                className={`w-[23px] h-[23px] shrink-0 ${
                  active ? 'text-primary' : 'text-ink-secondary'
                }`}
                strokeWidth={active ? 2.2 : 1.8}
              />
            )}
            <span
              className={`max-w-full truncate whitespace-nowrap leading-[18px] ${
                hasIcons ? 'text-[13.5px]' : 'text-[14px]'
              }`}
            >
              {tab.label}
            </span>
            <span
              className={`h-[3px] rounded-t-[3px] absolute bottom-0 left-1/2 -translate-x-1/2 ${
                hasIcons ? 'w-[56%]' : 'w-[calc(100%-16px)]'
              } ${active ? 'bg-primary' : 'bg-transparent'}`}
            />
          </button>
        );
      })}
    </div>
  );
}

export function SubScreenHeader({
  title,
  subtitle,
  onBack,
  rightAction,
}: {
  title: string;
  subtitle?: string;
  onBack: () => void;
  rightAction?: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-3 py-3 border-b border-line bg-background sticky top-0 z-20 -mx-4 px-4 bg-canvas">
      <div className="flex items-center gap-2.5 min-w-0">
        <button
          type="button"
          onClick={onBack}
          aria-label="Go back"
          className="w-9 h-9 rounded-full bg-surface border border-line flex items-center justify-center text-ink hover:bg-surface-alt transition cursor-pointer shrink-0"
        >
          <ArrowLeft className="w-4.5 h-4.5" />
        </button>
        <div className="min-w-0">
          <h1 className="text-[19px] font-semibold text-ink truncate leading-tight">{title}</h1>
          {subtitle && (
            <p className="text-[12.5px] text-ink-secondary truncate mt-0.5">{subtitle}</p>
          )}
        </div>
      </div>
      {rightAction}
    </div>
  );
}
