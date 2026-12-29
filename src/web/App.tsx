import { Building2, Home, Users, Wallet, type LucideIcon } from 'lucide-react';

import { AddPropertyModalHost } from '@/web/components/AddPropertyModal';
import { ActionNoticeModal } from '@/web/components/ui';
import { AppStateProvider, useAppState } from '@/web/context/AppStateContext';
import {
  AddDueScreen,
  AddExpenseScreen,
  FinanceScreen,
  RecordPaymentScreen,
} from '@/web/screens/FinanceScreens';
import { HomeScreen } from '@/web/screens/HomeScreen';
import {
  PropertyScreen,
  RoomDetailScreen,
  RoomFormScreen,
} from '@/web/screens/PropertyScreens';
import {
  GeneralSettingsSubScreen,
  SettingsScreen,
  SettingsSubScreen,
} from '@/web/screens/SettingsScreens';
import { AddTenantScreen, TenantsScreen } from '@/web/screens/TenantsScreens';
import { getActiveTabForRoute, isSubRoute, type MainTab } from '@/web/types';

const NAV_ITEMS: readonly { id: MainTab; label: string; icon: LucideIcon }[] = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'finance', label: 'Finance', icon: Wallet },
  { id: 'tenants', label: 'Tenants', icon: Users },
  { id: 'property', label: 'Property', icon: Building2 },
];

function AppShell() {
  const { route, navigate, notice, setNotice } = useAppState();
  const activeTab = getActiveTabForRoute(route);
  const showBottomTabs = !isSubRoute(route);

  const renderRoute = () => {
    switch (route.name) {
      case 'home':
        return <HomeScreen />;
      case 'finance':
        return <FinanceScreen />;
      case 'finance-add-due':
        return <AddDueScreen />;
      case 'finance-record-payment':
        return <RecordPaymentScreen />;
      case 'finance-add-expense':
        return <AddExpenseScreen />;
      case 'tenants':
        return <TenantsScreen />;
      case 'tenants-add':
        return (
          <AddTenantScreen
            initialPropertyId={route.propertyId}
            initialRoomId={route.roomId}
          />
        );
      case 'property':
        return <PropertyScreen />;
      case 'property-add-room':
        return <RoomFormScreen mode="create" />;
      case 'property-room-detail':
        return <RoomDetailScreen roomId={route.roomId} />;
      case 'property-edit-room':
        return <RoomFormScreen mode="edit" roomId={route.roomId} />;
      case 'settings':
        return <SettingsScreen />;
      case 'settings-page':
        return <SettingsSubScreen page={route.page} />;
      case 'settings-general-page':
        return <GeneralSettingsSubScreen page={route.page} />;
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-canvas text-ink">
      <main className={`flex-1 ${showBottomTabs ? 'pb-[72px]' : ''}`}>
        {renderRoute()}
      </main>

      {showBottomTabs && (
        <nav
          aria-label="Primary navigation"
          className="fixed bottom-0 left-0 right-0 z-40 bg-surface border-t border-line"
        >
          <div className="max-w-[800px] mx-auto grid grid-cols-4 h-[64px] px-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigate({ name: item.id })}
                  className={`flex flex-col items-center justify-center gap-0.5 text-[11.5px] transition cursor-pointer ${
                    active ? 'text-primary font-semibold' : 'text-ink-muted font-medium hover:text-ink'
                  }`}
                >
                  <span
                    className={`w-10 h-6 rounded-full flex items-center justify-center transition ${
                      active ? 'bg-primary-muted' : ''
                    }`}
                  >
                    <Icon className="w-5 h-5" />
                  </span>
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      )}

      <AddPropertyModalHost />
      <ActionNoticeModal notice={notice} onClose={() => setNotice(null)} />
    </div>
  );
}

export function App() {
  return (
    <AppStateProvider>
      <AppShell />
    </AppStateProvider>
  );
}
