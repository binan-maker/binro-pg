import {
  Briefcase,
  ChevronRight,
  Database,
  FileSignature,
  FileText,
  HelpCircle,
  Info,
  LifeBuoy,
  Mail,
  ScrollText,
  Settings,
  Shield,
  ShieldCheck,
  Trash2,
  UserRoundPen,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { useState } from 'react';

import { BINRO_WHATSAPP_SUPPORT_URL } from '@/constants/support';
import { SubScreenHeader, SuccessModal } from '@/web/components/ui';
import { useAppState } from '@/web/context/AppStateContext';
import type { GeneralSettingsPageId, SettingsPageId } from '@/web/types';

type MenuRow = {
  id: string;
  title: string;
  icon: LucideIcon;
  onClick: () => void;
};

function MenuList({ items }: { items: readonly MenuRow[] }) {
  return (
    <div className="bg-surface rounded-[18px] border border-line overflow-hidden divide-y divide-line">
      {items.map((item) => {
        const Icon = item.icon;
        return (
          <button
            key={item.id}
            type="button"
            onClick={item.onClick}
            className="w-full min-h-[56px] px-4 py-3 flex items-center gap-3 text-left hover:bg-canvas transition cursor-pointer"
          >
            <span className="w-9 h-9 rounded-[11px] bg-primary-muted text-primary flex items-center justify-center shrink-0">
              <Icon className="w-4.5 h-4.5" />
            </span>
            <span className="flex-1 text-[15px] font-medium text-ink">{item.title}</span>
            <ChevronRight className="w-4.5 h-4.5 text-ink-muted shrink-0" />
          </button>
        );
      })}
    </div>
  );
}

export function SettingsScreen() {
  const { navigate, goBack, isDemoMode, loadSampleData, resetAllData, setNotice } = useAppState();

  const items: readonly MenuRow[] = [
    { id: 'edit-profile', title: 'Edit Profile', icon: UserRoundPen, onClick: () => navigate({ name: 'settings-page', page: 'edit-profile' }) },
    { id: 'business-profile', title: 'Business Profile', icon: Briefcase, onClick: () => navigate({ name: 'settings-page', page: 'business-profile' }) },
    { id: 'due-payment-settings', title: 'Due Payment Settings', icon: Wallet, onClick: () => navigate({ name: 'settings-page', page: 'due-payment-settings' }) },
    { id: 'agreement-management', title: 'Agreement Management', icon: FileSignature, onClick: () => navigate({ name: 'settings-page', page: 'agreement-management' }) },
    { id: 'rules-and-templates', title: 'Rules and Templates', icon: ScrollText, onClick: () => navigate({ name: 'settings-page', page: 'rules-and-templates' }) },
    { id: 'security-and-activity', title: 'Security and Activity', icon: ShieldCheck, onClick: () => navigate({ name: 'settings-page', page: 'security-and-activity' }) },
    { id: 'general', title: 'General Settings', icon: Settings, onClick: () => navigate({ name: 'settings-page', page: 'general' }) },
  ];

  return (
    <div className="max-w-[800px] mx-auto px-4 pb-8 space-y-4">
      <SubScreenHeader
        title="Settings"
        subtitle="BinRo PG"
        onBack={() => goBack({ name: 'home' })}
      />

      <MenuList items={items} />

      <div className="bg-surface rounded-[18px] border border-line p-4 space-y-2.5">
        <div className="text-[14px] font-semibold text-ink">Local Workspace Data</div>
        <p className="text-[12.5px] leading-relaxed text-ink-secondary">
          All properties, rooms, tenants, and dues are saved in your browser.
          {isDemoMode ? ' Sample data is currently loaded.' : ''}
        </p>
        <div className="flex gap-2.5 pt-1">
          <button
            type="button"
            onClick={() => {
              loadSampleData();
              setNotice({
                title: 'Sample Data Loaded',
                message: 'Sample properties, rooms, tenants, and financial records are now available.',
              });
            }}
            className="flex-1 min-h-[42px] px-3 rounded-[12px] bg-primary-muted border border-primary-border text-primary text-[13.5px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Database className="w-4 h-4" />
            Load Sample Data
          </button>
          <button
            type="button"
            onClick={() => {
              resetAllData();
              setNotice({
                title: 'Workspace Cleared',
                message: 'All local properties, rooms, tenants, and dues have been cleared.',
              });
            }}
            className="flex-1 min-h-[42px] px-3 rounded-[12px] bg-expense-muted border border-expense-border text-expense-text text-[13.5px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
            Clear Data
          </button>
        </div>
      </div>
    </div>
  );
}

const PLACEHOLDER_META: Record<
  Exclude<SettingsPageId, 'edit-profile' | 'business-profile' | 'general'>,
  { title: string; description: string; icon: LucideIcon }
> = {
  'due-payment-settings': {
    title: 'Due Payment Settings',
    description:
      'Configure default due cycles, reminders, and payment preferences once this specification is finalized in PLAN.md.',
    icon: Wallet,
  },
  'agreement-management': {
    title: 'Agreement Management',
    description:
      'Rental agreement templates and management controls are pending product specification in PLAN.md.',
    icon: FileSignature,
  },
  'rules-and-templates': {
    title: 'Rules and Templates',
    description:
      'House rules and message templates will be configurable here once approved in PLAN.md.',
    icon: ScrollText,
  },
  'security-and-activity': {
    title: 'Security and Activity',
    description:
      'Account security settings and activity history are pending backend integration.',
    icon: ShieldCheck,
  },
};

export function SettingsSubScreen({ page }: { page: SettingsPageId }) {
  const { ownerName, businessName, setOwnerName, setBusinessName, goBack, navigate } =
    useAppState();
  const [nameInput, setNameInput] = useState(ownerName);
  const [businessInput, setBusinessInput] = useState(businessName);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  if (page === 'edit-profile') {
    return (
      <div className="max-w-[800px] mx-auto px-4 pb-8">
        <SubScreenHeader title="Edit Profile" onBack={() => goBack({ name: 'settings' })} />
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setOwnerName(nameInput.trim());
            setSavedMsg('Your profile name has been updated.');
          }}
          className="pt-4 space-y-4"
        >
          <div className="bg-surface rounded-[16px] border border-line p-4 space-y-3">
            <div>
              <label className="block text-[13.5px] font-semibold text-ink mb-1.5">
                Owner Full Name
              </label>
              <input
                type="text"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                placeholder="Enter your name"
                className="w-full min-h-[46px] px-3.5 rounded-[12px] bg-canvas border border-line text-[14.5px] text-ink focus:outline-none focus:border-primary"
              />
            </div>
            <button
              type="submit"
              className="w-full min-h-[46px] rounded-[12px] bg-primary text-white text-[15px] font-semibold cursor-pointer"
            >
              Save Profile
            </button>
          </div>
        </form>
        <SuccessModal
          open={savedMsg !== null}
          title="Saved"
          message={savedMsg ?? ''}
          onConfirm={() => {
            setSavedMsg(null);
            goBack({ name: 'settings' });
          }}
        />
      </div>
    );
  }

  if (page === 'business-profile') {
    return (
      <div className="max-w-[800px] mx-auto px-4 pb-8">
        <SubScreenHeader title="Business Profile" onBack={() => goBack({ name: 'settings' })} />
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setBusinessName(businessInput.trim());
            setSavedMsg('Your business profile has been updated.');
          }}
          className="pt-4 space-y-4"
        >
          <div className="bg-surface rounded-[16px] border border-line p-4 space-y-3">
            <div>
              <label className="block text-[13.5px] font-semibold text-ink mb-1.5">
                Business / PG Group Name
              </label>
              <input
                type="text"
                value={businessInput}
                onChange={(e) => setBusinessInput(e.target.value)}
                placeholder="e.g. BinRo Living Spaces"
                className="w-full min-h-[46px] px-3.5 rounded-[12px] bg-canvas border border-line text-[14.5px] text-ink focus:outline-none focus:border-primary"
              />
            </div>
            <button
              type="submit"
              className="w-full min-h-[46px] rounded-[12px] bg-primary text-white text-[15px] font-semibold cursor-pointer"
            >
              Save Business Profile
            </button>
          </div>
        </form>
        <SuccessModal
          open={savedMsg !== null}
          title="Saved"
          message={savedMsg ?? ''}
          onConfirm={() => {
            setSavedMsg(null);
            goBack({ name: 'settings' });
          }}
        />
      </div>
    );
  }

  if (page === 'general') {
    const items: readonly MenuRow[] = [
      { id: 'help', title: 'Help', icon: HelpCircle, onClick: () => navigate({ name: 'settings-general-page', page: 'help' }) },
      { id: 'about-us', title: 'About Us', icon: Info, onClick: () => navigate({ name: 'settings-general-page', page: 'about-us' }) },
      { id: 'contact-us', title: 'Contact Us', icon: Mail, onClick: () => navigate({ name: 'settings-general-page', page: 'contact-us' }) },
      { id: 'privacy-policy', title: 'Privacy Policy', icon: Shield, onClick: () => navigate({ name: 'settings-general-page', page: 'privacy-policy' }) },
      { id: 'help-and-support', title: 'Help and Support', icon: LifeBuoy, onClick: () => navigate({ name: 'settings-general-page', page: 'help-and-support' }) },
      { id: 'terms-and-conditions', title: 'Terms and Conditions', icon: FileText, onClick: () => navigate({ name: 'settings-general-page', page: 'terms-and-conditions' }) },
    ];
    return (
      <div className="max-w-[800px] mx-auto px-4 pb-8">
        <SubScreenHeader title="General Settings" onBack={() => goBack({ name: 'settings' })} />
        <div className="pt-4">
          <MenuList items={items} />
        </div>
      </div>
    );
  }

  const meta = PLACEHOLDER_META[page];
  const Icon = meta.icon;
  return (
    <div className="max-w-[800px] mx-auto px-4 pb-8">
      <SubScreenHeader
        title={meta.title}
        subtitle="Specification pending"
        onBack={() => goBack({ name: 'settings' })}
      />
      <div className="mt-4 bg-surface rounded-[18px] border border-line px-6 py-10 text-center">
        <div className="w-14 h-14 mx-auto rounded-[18px] bg-primary-muted text-primary flex items-center justify-center mb-3">
          <Icon className="w-7 h-7" />
        </div>
        <h2 className="text-[18px] font-semibold text-ink">{meta.title}</h2>
        <p className="mt-2 text-[13.5px] leading-relaxed text-ink-secondary">{meta.description}</p>
        <button
          type="button"
          onClick={() => goBack({ name: 'settings' })}
          className="mt-5 px-5 min-h-[46px] rounded-[14px] bg-primary text-white text-[14.5px] font-semibold cursor-pointer"
        >
          Back to Settings
        </button>
      </div>
    </div>
  );
}

const GENERAL_META: Record<
  GeneralSettingsPageId,
  { title: string; description: string; icon: LucideIcon; showSupportLink?: boolean }
> = {
  help: {
    title: 'Help',
    description: 'Guides and frequently asked questions for managing properties, rooms, and tenants in BinRo PG.',
    icon: HelpCircle,
    showSupportLink: true,
  },
  'about-us': {
    title: 'About Us',
    description: 'BinRo PG helps PG, hostel, and co-living owners manage occupancy, tenants, dues, and property operations effortlessly.',
    icon: Info,
  },
  'contact-us': {
    title: 'Contact Us',
    description: 'Reach out to BinRo PG support directly on WhatsApp for assistance.',
    icon: Mail,
    showSupportLink: true,
  },
  'privacy-policy': {
    title: 'Privacy Policy',
    description: 'In this web app preview, all property, room, tenant, and finance records are stored locally in your browser storage.',
    icon: Shield,
  },
  'help-and-support': {
    title: 'Help and Support',
    description: 'Need help setting up your first property or room? Contact our support team on WhatsApp.',
    icon: LifeBuoy,
    showSupportLink: true,
  },
  'terms-and-conditions': {
    title: 'Terms and Conditions',
    description: 'Terms and conditions for using BinRo PG property management software.',
    icon: FileText,
  },
};

export function GeneralSettingsSubScreen({ page }: { page: GeneralSettingsPageId }) {
  const { goBack } = useAppState();
  const meta = GENERAL_META[page];
  const Icon = meta.icon;

  return (
    <div className="max-w-[800px] mx-auto px-4 pb-8">
      <SubScreenHeader
        title={meta.title}
        onBack={() => goBack({ name: 'settings-page', page: 'general' })}
      />
      <div className="mt-4 bg-surface rounded-[18px] border border-line px-6 py-10 text-center">
        <div className="w-14 h-14 mx-auto rounded-[18px] bg-primary-muted text-primary flex items-center justify-center mb-3">
          <Icon className="w-7 h-7" />
        </div>
        <h2 className="text-[18px] font-semibold text-ink">{meta.title}</h2>
        <p className="mt-2 text-[13.5px] leading-relaxed text-ink-secondary">{meta.description}</p>
        <div className="mt-5 flex flex-wrap justify-center gap-2.5">
          {meta.showSupportLink && (
            <a
              href={BINRO_WHATSAPP_SUPPORT_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="px-5 min-h-[46px] rounded-[14px] bg-primary text-white text-[14.5px] font-semibold inline-flex items-center justify-center"
            >
              WhatsApp Support
            </a>
          )}
          <button
            type="button"
            onClick={() => goBack({ name: 'settings-page', page: 'general' })}
            className="px-5 min-h-[46px] rounded-[14px] border border-line bg-canvas text-ink text-[14.5px] font-semibold cursor-pointer"
          >
            Back
          </button>
        </div>
      </div>
    </div>
  );
}
