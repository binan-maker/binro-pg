export { ALL_PROPERTIES_ID } from '@/types/home';
export type {
  AddTenantInput,
  DueCategory,
  HomeDataset,
  MockFinancialRecord,
  MockProperty,
  MockRoom,
  MockStaffMember,
  MockTenant,
  TenantGender,
  TenantRentalType,
} from '@/types/home';

export type AddDueInputLike = {
  propertyId: string;
  tenantId: string;
  category: import('@/types/home').DueCategory;
  amount: number;
  dueFrom: string;
  dueTo: string;
  description: string;
};
