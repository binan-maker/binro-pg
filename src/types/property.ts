export type RoomTab = 'all' | 'vacant' | 'occupied';

export type RoomOccupancyStatus = 'vacant' | 'occupied' | 'full';

export type RoomListItem = {
  id: string;
  propertyId: string;
  propertyName: string;
  roomNumber: string;
  floor: string;
  totalBeds: number;
  occupiedBeds: number;
  status: RoomOccupancyStatus;
  rentPerBed?: number;
  hasIndividualMeter?: boolean;
  isAC?: boolean;
  amenities?: readonly string[];
  photos?: readonly string[];
  createdAt?: string;
};

export type RoomsSummaryData = {
  totalRoomsCount: number;
  vacantRoomsCount: number;
  fullRoomsCount: number;
};
