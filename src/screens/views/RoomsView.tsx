import React, { useState } from 'react';
import {
  StyleSheet,
  Text,
  View,
  ScrollView,
  TouchableOpacity,
  Platform,
  Modal,
  TextInput,
  Image,
  RefreshControl,
  KeyboardAvoidingView,
  Switch,
  TouchableWithoutFeedback,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import Svg, { Circle, G, Defs, LinearGradient, Stop } from 'react-native-svg';
import { Palette, Radius, Typography } from '../../constants/theme';
import { useAppData } from '../../context/AppDataContext';
import { RoomsBedIcon } from '../../components/CustomIcons';
import { ListPageSkeleton, SkeletonList, useShimmerGate } from '../../components/ShimmerLoader';
import type { UnitCategory } from '../../types/appData';
import {
  parseRoomsCsvImport,
  ParsedRoomsCsvImportResult,
  ROOMS_CSV_TEMPLATE,
} from '../../utils/importExport';

const roomsHeroBg = require('../../../assets/rooms-hero-bg.png');

export interface RoomsViewProps {
  rooms?: RoomItem[];
  setRooms?: React.Dispatch<React.SetStateAction<RoomItem[]>>;
  roomTypes?: string[];
  floors?: string[];
  onBack?: () => void;
}

export type FurnishedStatus = 'Fully Furnished' | 'Semi-Furnished' | 'Unfurnished';
export type BookingType = 'Family' | 'Bachelor' | 'Business' | 'Individual';
export type { UnitCategory };

export interface RoomMember {
  id: string;
  name: string;
  role: string;
  phone: string;
  imageUri?: string;
  documentName?: string;
  documentUri?: string;
}

export interface RoomItem {
  id: string;
  roomNumber: string;
  unitCategory?: UnitCategory;
  floor?: string;
  wing: string;
  type: string;
  monthlyRent: string;
  depositAmount: string;
  pendingBalance?: string;
  /** Monthly maintenance the owner or staff set for this unit. */
  maintenanceAmount?: string;
  status: 'Occupied' | 'Rent due' | 'Vacant';
  joinedDate?: string;
  roomsCount?: number;
  bathrooms?: number;
  balconies?: number;
  furnished?: FurnishedStatus;
  furnishings?: string[];
  areaSqFt?: string;
  bookingType?: BookingType;
  members: RoomMember[];
}

export interface ResolvedRoomSpecs {
  roomsCount: number;
  bathrooms: number;
  balconies: number;
  furnished: FurnishedStatus | 'Not set';
  furnishings: string[];
  areaSqFt: string;
}

export const FURNISHED_OPTIONS: FurnishedStatus[] = ['Fully Furnished', 'Semi-Furnished', 'Unfurnished'];

const COMMERCIAL_TYPE_KEYWORDS = [
  'shop',
  'showroom',
  'office',
  'godown',
  'kiosk',
  'stall',
  'store',
  'commercial',
  'warehouse',
  'boutique',
  'clinic',
  'salon',
];

export const isCommercialType = (typeName?: string): boolean => {
  if (!typeName) return false;
  const lower = typeName.trim().toLowerCase();
  return COMMERCIAL_TYPE_KEYWORDS.some((kw) => lower.includes(kw));
};

export const isShopUnit = (
  unit: Pick<RoomItem, 'unitCategory' | 'type' | 'floor' | 'wing'>,
  places: string[] = []
): boolean => {
  if (unit.unitCategory === 'shop') return true;
  if (unit.unitCategory === 'room') return false;
  if (places.length > 0) {
    const unitLoc = (unit.floor || unit.wing?.split('·')[0] || '').trim().toLowerCase();
    if (unitLoc && places.some((p) => p.trim().toLowerCase() === unitLoc)) {
      return true;
    }
  }
  return isCommercialType(unit.type);
};

/** Room details exactly as the owner or staff entered them; 0 / "Not set" otherwise. */
export const getRoomSpecs = (room: RoomItem): ResolvedRoomSpecs => ({
  roomsCount: room.roomsCount ?? 0,
  bathrooms: room.bathrooms ?? 0,
  balconies: room.balconies ?? 0,
  furnished: room.furnished ?? 'Not set',
  furnishings: room.furnishings ?? [],
  areaSqFt: room.areaSqFt?.trim() ? room.areaSqFt : 'Not set',
});

export const INITIAL_ROOM_TYPES: string[] = [
  '1 BHK',
  '2 BHK',
  '3 BHK',
  'Studio / 1 RK',
];

export const INITIAL_FLOORS: string[] = [
  'Floor 1',
  'Floor 2',
  'Floor 3',
];

export const formatFloorLabel = (rawInput: string): string => {
  const trimmed = rawInput.trim();
  if (!trimmed) return '';
  if (/^\d+$/.test(trimmed)) {
    return `Floor ${parseInt(trimmed, 10)}`;
  }
  const ordinalMatch = trimmed.match(/^(\d+)(?:st|nd|rd|th)?\s*floor$/i);
  if (ordinalMatch) {
    return `Floor ${parseInt(ordinalMatch[1], 10)}`;
  }
  const floorPrefixMatch = trimmed.match(/^floor\s*(\d+)$/i);
  if (floorPrefixMatch) {
    return `Floor ${parseInt(floorPrefixMatch[1], 10)}`;
  }
  if (/^ground(\s*floor)?$/i.test(trimmed)) {
    return 'Ground Floor';
  }
  return trimmed;
};

export const extractFloorNumber = (floorName: string): number | null => {
  const trimmed = floorName.trim();
  if (/ground/i.test(trimmed)) return 0;
  const numMatch = trimmed.match(/(\d+)/);
  if (numMatch) {
    return parseInt(numMatch[1], 10);
  }
  return null;
};

export const matchesFloorName = (a?: string, b?: string): boolean => {
  if (!a || !b) return false;
  const normA = formatFloorLabel(a).toLowerCase();
  const normB = formatFloorLabel(b).toLowerCase();
  if (normA === normB) return true;
  const isFloorStyle = (val: string) =>
    /^(ground(\s*floor)?|floor\s*\d+|\d+(?:st|nd|rd|th)?(\s*floor)?)$/i.test(val.trim());
  if (isFloorStyle(a) && isFloorStyle(b)) {
    const numA = extractFloorNumber(a);
    const numB = extractFloorNumber(b);
    if (numA !== null && numB !== null) return numA === numB;
  }
  return false;
};

/**
 * The wing part of a room's location, without the floor. Owner-made rooms store
 * "Floor 1 · A Wing"; dev-portal and imported rooms store just "A Wing".
 */
export const getRoomWingSuffix = (room: RoomItem): string => {
  const floor = getRoomFloor(room).toLowerCase();
  const rawFloor = (room.floor || '').trim().toLowerCase();
  return (room.wing || '')
    .split('·')
    .map((part) => part.trim())
    .filter((part) => {
      if (!part) return false;
      const lower = part.toLowerCase();
      return lower !== floor && lower !== rawFloor && formatFloorLabel(part).toLowerCase() !== floor;
    })
    .join(' · ');
};

export const getRoomFloor = (room: RoomItem): string => {
  if (room.floor && room.floor.trim()) {
    return formatFloorLabel(room.floor);
  }
  if (room.wing) {
    const floorMatch = room.wing.match(/(ground\s*floor|floor\s*\d+|\d+(?:st|nd|rd|th)?\s*floor)/i);
    if (floorMatch) {
      return formatFloorLabel(floorMatch[1]);
    }
    const primarySegment = room.wing.split('·')[0].trim();
    if (primarySegment) return formatFloorLabel(primarySegment);
  }
  const digits = parseInt(room.roomNumber.replace(/[^0-9]/g, ''), 10);
  if (!Number.isNaN(digits) && digits >= 100) {
    return `Floor ${Math.floor(digits / 100)}`;
  }
  return 'Floor 1';
};

export const getDefaultNextRoomNumber = (
  floorName: string,
  rooms: RoomItem[],
  floorIndexFallback = 0
): string => {
  const floorNum = extractFloorNumber(floorName);
  const effectiveLevel =
    floorNum !== null ? (floorNum === 0 ? 0 : floorNum) : floorIndexFallback + 1;

  const floorRooms = rooms.filter((r) => matchesFloorName(getRoomFloor(r), floorName));
  const existingNumbersOnFloor = new Set(
    floorRooms
      .map((r) => parseInt(r.roomNumber.replace(/[^0-9]/g, ''), 10))
      .filter((n) => !Number.isNaN(n))
  );
  const existingAllNumbers = new Set(
    rooms
      .map((r) => parseInt(r.roomNumber.replace(/[^0-9]/g, ''), 10))
      .filter((n) => !Number.isNaN(n))
  );

  if (effectiveLevel === 0) {
    let idx = floorRooms.length + 1;
    const existingLabels = new Set(rooms.map((r) => r.roomNumber.trim().toLowerCase()));
    while (
      existingLabels.has(`room g${String(idx).padStart(2, '0')}`) ||
      existingLabels.has(`g${String(idx).padStart(2, '0')}`)
    ) {
      idx += 1;
    }
    return `Room G${String(idx).padStart(2, '0')}`;
  }

  const base = effectiveLevel * 100;
  let candidate = base + floorRooms.length + 1;
  while (existingNumbersOnFloor.has(candidate) || existingAllNumbers.has(candidate)) {
    candidate += 1;
  }
  return `Room ${candidate}`;
};

export const getDefaultNextShopNumber = (placeName: string, rooms: RoomItem[]): string => {
  const placeShops = rooms.filter(
    (r) => matchesFloorName(getRoomFloor(r), placeName) || isShopUnit(r)
  );
  const existingLabels = new Set(rooms.map((r) => r.roomNumber.trim().toLowerCase()));
  let idx = Math.max(1, placeShops.filter((r) => matchesFloorName(getRoomFloor(r), placeName)).length + 1);
  while (existingLabels.has(`shop ${idx}`)) {
    idx += 1;
  }
  return `Shop ${idx}`;
};

export const sortRoomNumbers = (a: RoomItem, b: RoomItem): number => {
  const numA = parseInt(a.roomNumber.replace(/[^0-9]/g, ''), 10);
  const numB = parseInt(b.roomNumber.replace(/[^0-9]/g, ''), 10);
  if (!Number.isNaN(numA) && !Number.isNaN(numB) && numA !== numB) {
    return numA - numB;
  }
  return a.roomNumber.localeCompare(b.roomNumber);
};

export const matchesRoomType = (roomType?: string, selectedType?: string): boolean => {
  if (!roomType || !selectedType) return false;
  const r = roomType.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  const s = selectedType.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  if (r === s) return true;
  if (r.startsWith(s) || s.startsWith(r)) return true;
  if (r.includes(s) || s.includes(r)) return true;
  return false;
};

export const INITIAL_ROOMS: RoomItem[] = [];

interface BookingMemberDraft {
  name: string;
  phone: string;
  documentName: string;
  documentUri: string;
}

interface BookingReceipt {
  roomNumber: string;
  type: string;
  bookingType: BookingType;
  memberNames: string[];
  monthlyRent: string;
  pendingBalance?: string;
  joinedDate: string;
  isShop?: boolean;
}

interface ConfirmDialogState {
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => void;
}

const createEmptyMemberDraft = (): BookingMemberDraft => ({
  name: '',
  phone: '',
  documentName: '',
  documentUri: '',
});

const createBookedResident = (
  draft: BookingMemberDraft,
  isShop = false
): { member: RoomMember; joinedDate: string } => {
  const now = new Date();
  return {
    joinedDate: now.toLocaleDateString('en-US', {
      month: 'short',
      day: '2-digit',
      year: 'numeric',
    }),
    member: {
      id: `${now.getTime()}-1`,
      name: draft.name.trim(),
      role: isShop ? 'Primary Tenant' : 'Primary Resident',
      phone: draft.phone.trim(),
      documentName: draft.documentName.trim() || undefined,
      documentUri: draft.documentUri || undefined,
    },
  };
};

interface WebDownloadEnv {
  document?: {
    createElement: (tag: string) => {
      href: string;
      download: string;
      click: () => void;
    };
  };
  URL?: {
    createObjectURL: (file: unknown) => string;
    revokeObjectURL?: (url: string) => void;
  };
}

export default function RoomsView({
  rooms: propRooms,
  setRooms: propSetRooms,
  roomTypes: propRoomTypes,
  floors: propFloors,
  onBack,
}: RoomsViewProps) {
  const { refreshWorkspace, settings, updateSettings, isInitialLoading } = useAppData();

  const [localRooms, setLocalRooms] = useState<RoomItem[]>(INITIAL_ROOMS);
  const rooms = propRooms || localRooms;
  const setRooms = propSetRooms || setLocalRooms;

  const [localRoomTypes] = useState<string[]>(INITIAL_ROOM_TYPES);
  const roomTypes = propRoomTypes || localRoomTypes;

  const [localFloors] = useState<string[]>(INITIAL_FLOORS);
  const floors = propFloors || localFloors;
  const places = React.useMemo(() => settings.places ?? [], [settings.places]);

  const [selectedFloor, setSelectedFloor] = useState<string | null>(null);
  const [selectedGroupIsPlace, setSelectedGroupIsPlace] = useState(false);
  const [selectedRoomType, setSelectedRoomType] = useState<string | null>(null);
  const [filter, setFilter] = useState<'All' | 'Occupied' | 'Vacant'>('All');
  const [expandedRoomId, setExpandedRoomId] = useState<string | null>(null);
  const [activeScreen, setActiveScreen] = useState<'main' | 'details' | 'book'>('main');
  const [activeRoomId, setActiveRoomId] = useState<string | null>(null);
  const [bookReturnScreen, setBookReturnScreen] = useState<'main' | 'details'>('main');

  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = React.useCallback(async () => {
    setRefreshing(true);
    try {
      await refreshWorkspace();
    } finally {
      setRefreshing(false);
    }
  }, [refreshWorkspace]);
  const showSkeleton = useShimmerGate(isInitialLoading || refreshing);

  // Financial inline editing state
  const [isEditingFinancials, setIsEditingFinancials] = useState(false);
  const [isEditingFurnishings, setIsEditingFurnishings] = useState(false);
  const [editFurnishings, setEditFurnishings] = useState('');
  const [editRent, setEditRent] = useState('');
  const [editDeposit, setEditDeposit] = useState('');
  const [editPendingBalance, setEditPendingBalance] = useState('0');
  const [editMaintenance, setEditMaintenance] = useState('');
  const [isEditingSpecs, setIsEditingSpecs] = useState(false);
  const [editRoomsCount, setEditRoomsCount] = useState('');
  const [editBathrooms, setEditBathrooms] = useState('');
  const [editBalconies, setEditBalconies] = useState('');
  const [editArea, setEditArea] = useState('');
  const [editFurnished, setEditFurnished] = useState<FurnishedStatus | null>(null);

  // Book Room form state
  const [bookingType, setBookingType] = useState<BookingType>('Family');
  const [bookingMember, setBookingMember] = useState<BookingMemberDraft>(createEmptyMemberDraft);
  const [bookingRentInput, setBookingRentInput] = useState('');
  const [bookingDepositInput, setBookingDepositInput] = useState('');
  const [bookingPendingBalanceInput, setBookingPendingBalanceInput] = useState('0');
  const [bookingError, setBookingError] = useState<string | null>(null);
  const [bookingReceipt, setBookingReceipt] = useState<BookingReceipt | null>(null);

  // Cross-platform notice banner & destructive action confirmation dialog
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null);

  // CSV Upload & Import Modal state
  const [isCsvModalVisible, setIsCsvModalVisible] = useState(false);
  const [csvFileName, setCsvFileName] = useState<string | null>(null);
  const [csvResult, setCsvResult] = useState<ParsedRoomsCsvImportResult | null>(null);
  const [csvError, setCsvError] = useState<string | null>(null);
  const [csvLoading, setCsvLoading] = useState(false);
  const [updateExistingFromCsv, setUpdateExistingFromCsv] = useState(false);

  const activeRoom = rooms.find((r) => r.id === activeRoomId) || null;
  const effectiveScreen = activeScreen !== 'main' && !activeRoom ? 'main' : activeScreen;

  const displayPlaces = React.useMemo(() => [...places], [places]);

  const displayFloors = React.useMemo(
    () => floors.filter((f) => !displayPlaces.some((p) => matchesFloorName(p, f))),
    [floors, displayPlaces]
  );

  const shopUnits = React.useMemo(
    () =>
      rooms.filter(
        (r) =>
          isShopUnit(r, displayPlaces) &&
          displayPlaces.some((p) => matchesFloorName(p, getRoomFloor(r)))
      ),
    [rooms, displayPlaces]
  );
  const roomUnits = React.useMemo(
    () =>
      rooms.filter(
        (r) =>
          !isShopUnit(r, displayPlaces) &&
          displayFloors.some((f) => matchesFloorName(f, getRoomFloor(r)))
      ),
    [rooms, displayPlaces, displayFloors]
  );
  const visibleRooms = React.useMemo(
    () => [...shopUnits, ...roomUnits],
    [shopUnits, roomUnits]
  );

  const totalOccupiedCount = visibleRooms.filter(
    (r) => r.status === 'Occupied' || r.status === 'Rent due'
  ).length;
  const totalVacantCount = visibleRooms.filter((r) => r.status === 'Vacant').length;

  const currentFloorRooms = React.useMemo(() => {
    if (!selectedFloor) return [];
    const pool = selectedGroupIsPlace ? shopUnits : roomUnits;
    return pool.filter((r) => matchesFloorName(getRoomFloor(r), selectedFloor));
  }, [selectedFloor, selectedGroupIsPlace, shopUnits, roomUnits]);
  const floorOccupiedCount = currentFloorRooms.filter(
    (r) => r.status === 'Occupied' || r.status === 'Rent due'
  ).length;
  const floorVacantCount = currentFloorRooms.filter((r) => r.status === 'Vacant').length;

  const floorRoomTypes = React.useMemo(() => {
    if (!selectedFloor || selectedGroupIsPlace) return [];
    const matching = roomTypes.filter((type) =>
      currentFloorRooms.some((r) => matchesRoomType(r.type, type))
    );
    currentFloorRooms.forEach((r) => {
      if (!matching.some((t) => matchesRoomType(r.type, t))) {
        matching.push(r.type);
      }
    });
    return matching;
  }, [selectedFloor, selectedGroupIsPlace, roomTypes, currentFloorRooms]);

  const currentTypeRooms = React.useMemo(() => {
    if (!selectedFloor) return [];
    if (selectedGroupIsPlace) {
      return [...currentFloorRooms].sort(sortRoomNumbers);
    }
    if (!selectedRoomType) return [];
    return currentFloorRooms
      .filter((r) => matchesRoomType(r.type, selectedRoomType))
      .sort(sortRoomNumbers);
  }, [selectedFloor, selectedGroupIsPlace, selectedRoomType, currentFloorRooms]);
  const typeOccupiedCount = currentTypeRooms.filter(
    (r) => r.status === 'Occupied' || r.status === 'Rent due'
  ).length;
  const typeVacantCount = currentTypeRooms.filter((r) => r.status === 'Vacant').length;

  const filteredRooms = currentTypeRooms.filter((room) => {
    if (filter === 'All') return true;
    if (filter === 'Occupied') return room.status === 'Occupied' || room.status === 'Rent due';
    if (filter === 'Vacant') return room.status === 'Vacant';
    return true;
  });

  const handleOpenDetails = (room: RoomItem) => {
    setActiveRoomId(room.id);
    setIsEditingFinancials(false);
    setIsEditingSpecs(false);
    setStatusNotice(null);
    setActiveScreen('details');
  };

  const handleOpenBook = (room: RoomItem, from: 'main' | 'details') => {
    const existingRentDigits = room.monthlyRent.replace(/[^0-9]/g, '');
    const existingDepositDigits = room.depositAmount.replace(/[^0-9]/g, '');
    const existingPendingDigits = (room.pendingBalance || '').replace(/[^0-9]/g, '');
    const existingRentNum = parseInt(existingRentDigits, 10) || 0;
    const existingDepositNum = parseInt(existingDepositDigits, 10) || 0;
    const existingPendingNum = parseInt(existingPendingDigits, 10) || 0;

    setBookingType(isShopUnit(room, displayPlaces) ? 'Business' : 'Family');
    setBookingMember(createEmptyMemberDraft());
    setBookingRentInput(existingRentNum > 0 ? String(existingRentNum) : '');
    setBookingDepositInput(existingDepositNum > 0 ? String(existingDepositNum) : '');
    setBookingPendingBalanceInput(String(existingPendingNum));
    setBookingError(null);
    setStatusNotice(null);
    setActiveRoomId(room.id);
    setBookReturnScreen(from);
    setActiveScreen('book');
  };

  const handleStartEditFinancials = () => {
    if (!activeRoom) return;
    const pendingNum = parseInt((activeRoom.pendingBalance || '').replace(/[^0-9]/g, ''), 10) || 0;
    setEditRent(activeRoom.monthlyRent.replace(/[^0-9]/g, ''));
    setEditDeposit(activeRoom.depositAmount.replace(/[^0-9]/g, ''));
    setEditPendingBalance(String(pendingNum));
    setEditMaintenance((activeRoom.maintenanceAmount || '').replace(/[^0-9]/g, ''));
    setIsEditingFinancials(true);
  };

  const handleSaveFinancials = () => {
    if (!activeRoom) return;
    const cleanRent = editRent.replace(/[^0-9]/g, '');
    const cleanDeposit = editDeposit.replace(/[^0-9]/g, '');
    const cleanPending = editPendingBalance.replace(/[^0-9]/g, '');
    const pendingNum = cleanPending ? Number(cleanPending) : 0;

    const newRentFormatted = cleanRent
      ? `₹${Number(cleanRent).toLocaleString('en-IN')}`
      : activeRoom.monthlyRent;
    const newDepositFormatted = cleanDeposit
      ? `₹${Number(cleanDeposit).toLocaleString('en-IN')}`
      : activeRoom.depositAmount;
    const newPendingFormatted = `₹${pendingNum.toLocaleString('en-IN')}`;
    const cleanMaintenance = editMaintenance.replace(/[^0-9]/g, '');
    const newMaintenanceFormatted = `₹${(cleanMaintenance ? Number(cleanMaintenance) : 0).toLocaleString('en-IN')}`;

    const updatedRoom: RoomItem = {
      ...activeRoom,
      monthlyRent: newRentFormatted,
      depositAmount: newDepositFormatted,
      pendingBalance: newPendingFormatted,
      maintenanceAmount: newMaintenanceFormatted,
    };

    setRooms(rooms.map((r) => (r.id === activeRoom.id ? updatedRoom : r)));
    setIsEditingFinancials(false);
    setStatusNotice(`Updated financial details for ${activeRoom.roomNumber}.`);
  };

  const handleStartEditSpecs = () => {
    if (!activeRoom) return;
    setEditRoomsCount(activeRoom.roomsCount != null ? String(activeRoom.roomsCount) : '');
    setEditBathrooms(activeRoom.bathrooms != null ? String(activeRoom.bathrooms) : '');
    setEditBalconies(activeRoom.balconies != null ? String(activeRoom.balconies) : '');
    setEditArea((activeRoom.areaSqFt || '').replace(/[^0-9]/g, ''));
    setEditFurnished(activeRoom.furnished ?? null);
    setIsEditingSpecs(true);
  };

  const handleSaveSpecs = () => {
    if (!activeRoom) return;
    const toCount = (v: string) => {
      const digits = v.replace(/[^0-9]/g, '');
      return digits ? Number(digits) : undefined;
    };
    const areaDigits = editArea.replace(/[^0-9]/g, '');
    const updatedRoom: RoomItem = {
      ...activeRoom,
      roomsCount: toCount(editRoomsCount),
      bathrooms: toCount(editBathrooms),
      balconies: toCount(editBalconies),
      areaSqFt: areaDigits ? `${Number(areaDigits).toLocaleString('en-IN')} sq ft` : undefined,
      furnished: editFurnished ?? undefined,
    };
    setRooms(rooms.map((r) => (r.id === activeRoom.id ? updatedRoom : r)));
    setIsEditingSpecs(false);
    setStatusNotice(`Updated room details for ${activeRoom.roomNumber}.`);
  };

  const handleStartEditFurnishings = () => {
    if (!activeRoom) return;
    setEditFurnishings((activeRoom.furnishings ?? []).join(', '));
    setIsEditingFurnishings(true);
  };

  const handleSaveFurnishings = () => {
    if (!activeRoom) return;
    const items = Array.from(
      new Set(
        editFurnishings
          .split(/[,\n]/)
          .map((item) => item.trim())
          .filter(Boolean)
      )
    );
    const updatedRoom: RoomItem = { ...activeRoom, furnishings: items };
    setRooms(rooms.map((r) => (r.id === activeRoom.id ? updatedRoom : r)));
    setIsEditingFurnishings(false);
    setStatusNotice(`Updated furnishings for ${activeRoom.roomNumber}.`);
  };

  const updateMemberDraft = (patch: Partial<BookingMemberDraft>) => {
    setBookingMember((prev) => ({ ...prev, ...patch }));
    if (bookingError) setBookingError(null);
  };

  const handlePickDocument = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: [
          'application/pdf',
          'image/*',
          'application/msword',
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        ],
        copyToCacheDirectory: true,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        const asset = result.assets[0];
        updateMemberDraft({
          documentName: asset.name || 'Selected_Document',
          documentUri: asset.uri,
        });
      }
    } catch {
      setBookingError('Could not open file picker. Please try again.');
    }
  };

  const handleConfirmBooking = () => {
    if (!activeRoom) return;

    if (!bookingMember.name.trim()) {
      setBookingError(
        isShopUnit(activeRoom, displayPlaces)
          ? 'Please enter shopkeeper or business name.'
          : 'Please enter resident name.'
      );
      return;
    }
    if (!bookingMember.phone.trim()) {
      setBookingError('Please enter contact number.');
      return;
    }

    const cleanRentDigits = bookingRentInput.replace(/[^0-9]/g, '');
    const cleanDepositDigits = bookingDepositInput.replace(/[^0-9]/g, '');
    const cleanPendingDigits = bookingPendingBalanceInput.replace(/[^0-9]/g, '');
    const pendingBalanceNum = cleanPendingDigits ? Number(cleanPendingDigits) : 0;
    const nextMonthlyRent = cleanRentDigits
      ? `₹${Number(cleanRentDigits).toLocaleString('en-IN')}`
      : activeRoom.monthlyRent;
    const nextDepositAmount = cleanDepositDigits
      ? `₹${Number(cleanDepositDigits).toLocaleString('en-IN')}`
      : activeRoom.depositAmount;
    const nextPendingBalance = `₹${pendingBalanceNum.toLocaleString('en-IN')}`;

    const isPlaceUnit = isShopUnit(activeRoom, displayPlaces);
    const { member, joinedDate } = createBookedResident(
      bookingMember,
      isPlaceUnit
    );
    const newMembers: RoomMember[] = [member];

    const updatedRoom: RoomItem = {
      ...activeRoom,
      monthlyRent: nextMonthlyRent,
      depositAmount: nextDepositAmount,
      pendingBalance: nextPendingBalance,
      status: 'Occupied',
      bookingType,
      joinedDate,
      members: newMembers,
    };

    setRooms(rooms.map((r) => (r.id === activeRoom.id ? updatedRoom : r)));
    setBookingError(null);
    setBookingReceipt({
      roomNumber: activeRoom.roomNumber,
      type: activeRoom.type,
      bookingType,
      memberNames: newMembers.map((m) => m.name),
      monthlyRent: nextMonthlyRent,
      pendingBalance: pendingBalanceNum > 0 ? nextPendingBalance : undefined,
      joinedDate,
      isShop: isPlaceUnit,
    });
  };

  const handleRequestDeleteMember = (member: RoomMember) => {
    if (!activeRoom) return;
    setConfirmDialog({
      title: 'Remove Member',
      message: `Remove ${member.name} from ${activeRoom.roomNumber}?`,
      confirmLabel: 'Remove',
      onConfirm: () => {
        const updatedMembers = activeRoom.members.filter((m) => m.id !== member.id);
        const updatedStatus: RoomItem['status'] =
          updatedMembers.length > 0 ? activeRoom.status : 'Vacant';
        const updatedRoom: RoomItem = {
          ...activeRoom,
          status: updatedStatus,
          pendingBalance: updatedMembers.length > 0 ? activeRoom.pendingBalance : '₹0',
          bookingType: updatedMembers.length > 0 ? activeRoom.bookingType : undefined,
          joinedDate: updatedMembers.length > 0 ? activeRoom.joinedDate : undefined,
          members: updatedMembers,
        };
        setRooms(rooms.map((r) => (r.id === activeRoom.id ? updatedRoom : r)));
        setConfirmDialog(null);
      },
    });
  };

  const handleOpenCsvModal = () => {
    setCsvFileName(null);
    setCsvResult(null);
    setCsvError(null);
    setUpdateExistingFromCsv(false);
    setIsCsvModalVisible(true);
  };

  const handleDownloadOrLoadSampleCsv = () => {
    if (Platform.OS === 'web') {
      const webEnv = globalThis as unknown as WebDownloadEnv;
      if (webEnv.document && webEnv.URL?.createObjectURL && typeof Blob !== 'undefined') {
        const blob = new Blob([ROOMS_CSV_TEMPLATE], { type: 'text/csv;charset=utf-8;' });
        const url = webEnv.URL.createObjectURL(blob);
        const link = webEnv.document.createElement('a');
        link.href = url;
        link.download = 'luvora_rooms_template.csv';
        link.click();
        webEnv.URL.revokeObjectURL?.(url);
        return;
      }
    }
    const sampleParsed = parseRoomsCsvImport(ROOMS_CSV_TEMPLATE, rooms, {
      existingRoomTypes: roomTypes,
    });
    setCsvFileName('luvora_rooms_template.csv');
    setCsvResult(sampleParsed);
    setCsvError(null);
  };

  const handlePickCsvFile = async () => {
    setCsvError(null);
    setCsvLoading(true);
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: ['text/csv', 'text/comma-separated-values', 'application/csv', 'text/plain', '*/*'],
        copyToCacheDirectory: true,
      });
      if (res.canceled || !res.assets?.[0]) {
        return;
      }
      const asset = res.assets[0];
      const name = asset.name || 'rooms.csv';
      let text = '';
      if (asset.file && typeof asset.file.text === 'function') {
        text = await asset.file.text();
      } else if (asset.uri) {
        const response = await fetch(asset.uri);
        text = await response.text();
      }
      if (!text.trim()) {
        setCsvError('The selected CSV file is empty.');
        setCsvResult(null);
        setCsvFileName(name);
        return;
      }
      const parsed = parseRoomsCsvImport(text, rooms, {
        existingRoomTypes: roomTypes,
      });
      setCsvFileName(name);
      setCsvResult(parsed);
      if (parsed.roomsToAdd.length === 0 && parsed.roomsToUpdate.length > 0) {
        setUpdateExistingFromCsv(true);
      }
    } catch {
      setCsvError('Could not read the selected CSV file. Please try again.');
    } finally {
      setCsvLoading(false);
    }
  };

  const handleConfirmCsvImport = () => {
    if (!csvResult) return;
    const toAdd = csvResult.roomsToAdd;
    const toUpdate = updateExistingFromCsv ? csvResult.roomsToUpdate : [];
    if (toAdd.length === 0 && toUpdate.length === 0) {
      setCsvError('No rooms selected to import.');
      return;
    }

    const updatesById = new Map(toUpdate.map((r) => [r.id, r]));
    const nextRooms = [
      ...rooms.map((r) => updatesById.get(r.id) ?? r),
      ...toAdd,
    ].sort(sortRoomNumbers);

    setRooms(nextRooms);

    // Sync any newly discovered floors, places, or unit types into workspace settings
    const importedRooms = [...toAdd, ...toUpdate];
    const nextFloors = [...settings.floors];
    const nextPlaces = [...(settings.places ?? [])];
    const nextRoomTypes = [...settings.roomTypes];
    let floorsChanged = false;
    let placesChanged = false;
    let typesChanged = false;

    importedRooms.forEach((room) => {
      const rf = getRoomFloor(room);
      if (isShopUnit(room, nextPlaces)) {
        if (rf && !nextPlaces.some((p) => matchesFloorName(p, rf))) {
          nextPlaces.push(rf);
          placesChanged = true;
        }
      } else {
        if (rf && !nextFloors.some((f) => matchesFloorName(f, rf))) {
          nextFloors.push(rf);
          floorsChanged = true;
        }
        if (room.type && !nextRoomTypes.some((t) => matchesRoomType(t, room.type))) {
          nextRoomTypes.push(room.type);
          typesChanged = true;
        }
      }
    });

    if (floorsChanged || placesChanged || typesChanged) {
      void updateSettings({
        ...(floorsChanged ? { floors: nextFloors } : {}),
        ...(placesChanged ? { places: nextPlaces } : {}),
        ...(typesChanged ? { roomTypes: nextRoomTypes } : {}),
      });
    }

    setIsCsvModalVisible(false);
    setSelectedFloor(null);
    setSelectedGroupIsPlace(false);
    setSelectedRoomType(null);
    setExpandedRoomId(null);

    const parts: string[] = [];
    if (toAdd.length > 0) {
      parts.push(`added ${toAdd.length} ${toAdd.length === 1 ? 'room' : 'rooms'}`);
    }
    if (toUpdate.length > 0) {
      parts.push(`updated ${toUpdate.length} ${toUpdate.length === 1 ? 'room' : 'rooms'}`);
    }
    setStatusNotice(`CSV imported: ${parts.join(' and ')}.`);
  };

  const renderMemberBookingCard = (isShop = false) => {
    return (
      <View style={styles.memberFormCard}>
        <View style={styles.memberFormHeader}>
          <Text style={styles.memberFormBadgeText}>
            {isShop ? 'TENANT DETAILS' : 'RESIDENT DETAILS'}
          </Text>
          <Text style={styles.memberFormTitle}>
            {isShop ? 'Tenant' : 'Primary Resident'}
          </Text>
        </View>

        <Text style={styles.inputLabel}>
          {isShop ? 'Name *' : 'Name *'}
        </Text>
        <TextInput
          style={styles.inputField}
          placeholder={isShop ? 'Enter Tenant name' : 'Enter resident name'}
          placeholderTextColor={Palette.textMuted}
          value={bookingMember.name}
          onChangeText={(text) => updateMemberDraft({ name: text })}
        />

        <Text style={styles.inputLabel}>Contact Number *</Text>
        <TextInput
          style={styles.inputField}
          placeholder="Enter contact number"
          placeholderTextColor={Palette.textMuted}
          keyboardType="phone-pad"
          value={bookingMember.phone}
          onChangeText={(text) => updateMemberDraft({ phone: text })}
        />

        <View style={styles.financialEditRow}>
          <View style={styles.financialEditCol}>
            <Text style={styles.inputLabel}>Monthly Rent</Text>
            <TextInput
              style={styles.inputField}
              placeholder="e.g. 9000"
              placeholderTextColor={Palette.textMuted}
              keyboardType="numeric"
              value={bookingRentInput}
              onChangeText={(text) => {
                setBookingRentInput(text);
                if (bookingError) setBookingError(null);
              }}
            />
          </View>
          <View style={styles.financialEditCol}>
            <Text style={styles.inputLabel}>Security Deposit</Text>
            <TextInput
              style={styles.inputField}
              placeholder="e.g. 18000"
              placeholderTextColor={Palette.textMuted}
              keyboardType="numeric"
              value={bookingDepositInput}
              onChangeText={(text) => {
                setBookingDepositInput(text);
                if (bookingError) setBookingError(null);
              }}
            />
          </View>
        </View>

        <Text style={styles.inputLabel}>Pending Balance</Text>
        <TextInput
          style={styles.inputField}
          placeholder="0"
          placeholderTextColor={Palette.textMuted}
          keyboardType="numeric"
          value={bookingPendingBalanceInput}
          onChangeText={(text) => {
            setBookingPendingBalanceInput(text);
            if (bookingError) setBookingError(null);
          }}
        />

        <Text style={styles.inputLabel}>Document Upload </Text>
        {bookingMember.documentName ? (
          <View style={styles.uploadedDocContainer}>
            <View style={styles.docIconBox}>
              <Feather name="file-text" size={Typography.iconSize.base} color={Palette.accentText} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.docFileName} numberOfLines={1}>
                {bookingMember.documentName}
              </Text>
              <TouchableOpacity onPress={handlePickDocument}>
                <Text style={styles.changeDocumentText}>Change document</Text>
              </TouchableOpacity>
            </View>
            <TouchableOpacity
              onPress={() => updateMemberDraft({ documentName: '', documentUri: '' })}
            >
              <Feather name="x-circle" size={Typography.iconSize.base} color={Palette.status.overdue.text} />
            </TouchableOpacity>
          </View>
        ) : (
          <TouchableOpacity
            style={styles.uploadBox}
            activeOpacity={0.75}
            onPress={handlePickDocument}
          >
            <Feather name="upload" size={Typography.iconSize.base} color={Palette.accentText} />
            <Text style={styles.uploadBoxText}>Upload Document</Text>
            <Text style={styles.uploadBoxSub}>Select PDF, Image, or Word file from device</Text>
          </TouchableOpacity>
        )}
      </View>
    );
  };

  return (
    <KeyboardAvoidingView
      style={styles.outerScreen}
      behavior="padding"
    >
      <ScrollView
        style={{ flex: 1 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={styles.container}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={Palette.accentText}
            colors={[Palette.accentText]}
          />
        }
      >
        <View style={styles.contentWrapper}>
          {effectiveScreen === 'details' && activeRoom ? (
            /* --- SEPARATE PAGE: FULL UNIT DETAILS --- */
            (() => {
              const specs = getRoomSpecs(activeRoom);
              const isShop = isShopUnit(activeRoom, displayPlaces);
              const isOccupied = activeRoom.status === 'Occupied';
              const isRentDue = activeRoom.status === 'Rent due';
              const isVacant = activeRoom.status === 'Vacant';

              return (
                <>
                  <View style={styles.headerRow}>
                    <View style={styles.headerLeft}>
                      <TouchableOpacity
                        style={styles.backButtonCircle}
                        onPress={() => {
                          setIsEditingFinancials(false);
                          setStatusNotice(null);
                          setActiveScreen('main');
                        }}
                        activeOpacity={0.7}
                        hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                      >
                        <Feather name="chevron-left" size={Typography.iconSize.header} color={Palette.primary} />
                      </TouchableOpacity>
                      <View>
                        <Text style={styles.headerTitle}>{activeRoom.roomNumber} - Details</Text>
                        <Text style={styles.headerSubtitle}>
                          {isShop ? activeRoom.wing : `${activeRoom.wing} · ${activeRoom.type}`}
                        </Text>
                      </View>
                    </View>
                  </View>

                  {statusNotice ? (
                    <View style={styles.noticeBanner}>
                      <Text style={styles.noticeBannerText}>{statusNotice}</Text>
                      <TouchableOpacity onPress={() => setStatusNotice(null)}>
                        <Text style={styles.noticeDismissText}>Dismiss</Text>
                      </TouchableOpacity>
                    </View>
                  ) : null}

                  {/* Overview & Financial Card */}
                  <View style={styles.detailsCard}>
                    <View style={styles.detailsBannerRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.roomNumberText}>{activeRoom.roomNumber}</Text>
                        <Text style={styles.detailsBannerSub}>
                          {isShop ? activeRoom.wing : `${activeRoom.wing} · ${activeRoom.type}`}
                        </Text>
                      </View>
                      <Text
                        style={[
                          styles.statusBadgeText,
                          isOccupied && styles.occupiedText,
                          isRentDue && styles.rentDueText,
                          isVacant && styles.vacantText,
                        ]}
                      >
                        {activeRoom.status}
                      </Text>
                    </View>

                    {isEditingFinancials ? (
                      <View style={styles.financialEditCard}>
                        <View style={styles.financialEditHeader}>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                            <Feather name="edit-3" size={Typography.iconSize.sm} color={Palette.accentText} />
                            <Text style={styles.financialEditTitle}>Edit Rent & Deposit</Text>
                          </View>
                          <TouchableOpacity onPress={() => setIsEditingFinancials(false)}>
                            <Feather name="x" size={Typography.iconSize.base} color={Palette.textSecondary} />
                          </TouchableOpacity>
                        </View>

                        <View style={styles.financialEditRow}>
                          <View style={styles.financialEditCol}>
                            <Text style={styles.finInputLabel}>Monthly Rent</Text>
                            <TextInput
                              style={styles.financialInput}
                              value={editRent}
                              onChangeText={setEditRent}
                              keyboardType="numeric"
                              placeholder="9000"
                              placeholderTextColor={Palette.textMuted}
                              autoFocus
                            />
                          </View>
                          <View style={styles.financialEditCol}>
                            <Text style={styles.finInputLabel}>Deposit (₹)</Text>
                            <TextInput
                              style={styles.financialInput}
                              value={editDeposit}
                              onChangeText={setEditDeposit}
                              keyboardType="numeric"
                              placeholder="20000"
                              placeholderTextColor={Palette.textMuted}
                            />
                          </View>
                        </View>

                        <View style={{ marginTop: 10 }}>
                          <Text style={styles.finInputLabel}>Monthly Maintenance (₹)</Text>
                          <TextInput
                            style={styles.financialInput}
                            value={editMaintenance}
                            onChangeText={setEditMaintenance}
                            keyboardType="numeric"
                            placeholder="0"
                            placeholderTextColor={Palette.textMuted}
                            accessibilityLabel="Monthly maintenance amount"
                          />
                        </View>

                        <View style={{ marginTop: 10 }}>
                          <Text style={styles.finInputLabel}>Pending Balance</Text>
                          <TextInput
                            style={styles.financialInput}
                            value={editPendingBalance}
                            onChangeText={setEditPendingBalance}
                            keyboardType="numeric"
                            placeholder="0"
                            placeholderTextColor={Palette.textMuted}
                          />
                        </View>

                        <View style={styles.financialEditActions}>
                          <TouchableOpacity
                            style={styles.financialCancelBtn}
                            onPress={() => setIsEditingFinancials(false)}
                            activeOpacity={0.7}
                          >
                            <Text style={styles.financialCancelText}>Cancel</Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={styles.financialSaveBtn}
                            onPress={handleSaveFinancials}
                            activeOpacity={0.85}
                          >
                            <Text style={styles.financialSaveText}>Save</Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                    ) : (
                      <View style={styles.financialRow}>
                        <TouchableOpacity
                          style={styles.financialBox}
                          activeOpacity={0.7}
                          onPress={handleStartEditFinancials}
                        >
                          <Text style={styles.finLabel}>Monthly Rent</Text>
                          <Text style={styles.finValue}>{activeRoom.monthlyRent}</Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                          style={styles.financialBox}
                          activeOpacity={0.7}
                          onPress={handleStartEditFinancials}
                        >
                          <Text style={styles.finLabel}>Deposit</Text>
                          <Text style={styles.finValue}>{activeRoom.depositAmount}</Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                          style={styles.financialBox}
                          activeOpacity={0.7}
                          onPress={handleStartEditFinancials}
                          accessibilityLabel="Edit maintenance"
                        >
                          <Text style={styles.finLabel}>Maintenance</Text>
                          <Text style={styles.finValue}>{activeRoom.maintenanceAmount || '₹0'}</Text>
                        </TouchableOpacity>

                        {(parseInt((activeRoom.pendingBalance || '').replace(/[^0-9]/g, ''), 10) || 0) > 0 ? (
                          <TouchableOpacity
                            style={styles.financialBox}
                            activeOpacity={0.7}
                            onPress={handleStartEditFinancials}
                          >
                            <Text style={styles.finLabel}>Old Balance</Text>
                            <Text style={[styles.finValue, { color: Palette.status.due.text }]}>
                              {activeRoom.pendingBalance}
                            </Text>
                          </TouchableOpacity>
                        ) : null}
                      </View>
                    )}

                    {/* Unit Configuration Breakdown (Floors / Room Types only) */}
                    {!isShop && isEditingSpecs ? (
                      <View style={styles.financialEditCard}>
                        <View style={styles.financialEditHeader}>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                            <Feather name="edit-3" size={Typography.iconSize.sm} color={Palette.accentText} />
                            <Text style={styles.financialEditTitle}>Edit Room Details</Text>
                          </View>
                          <TouchableOpacity onPress={() => setIsEditingSpecs(false)} accessibilityLabel="Cancel editing room details">
                            <Feather name="x" size={Typography.iconSize.base} color={Palette.textSecondary} />
                          </TouchableOpacity>
                        </View>
                        <View style={styles.financialEditRow}>
                          <View style={styles.financialEditCol}>
                            <Text style={styles.finInputLabel}>Rooms</Text>
                            <TextInput style={styles.financialInput} value={editRoomsCount} onChangeText={setEditRoomsCount} keyboardType="numeric" placeholder="0" placeholderTextColor={Palette.textMuted} accessibilityLabel="Number of rooms" />
                          </View>
                          <View style={styles.financialEditCol}>
                            <Text style={styles.finInputLabel}>Bathrooms</Text>
                            <TextInput style={styles.financialInput} value={editBathrooms} onChangeText={setEditBathrooms} keyboardType="numeric" placeholder="0" placeholderTextColor={Palette.textMuted} accessibilityLabel="Number of bathrooms" />
                          </View>
                        </View>
                        <View style={[styles.financialEditRow, { marginTop: 10 }]}>
                          <View style={styles.financialEditCol}>
                            <Text style={styles.finInputLabel}>Balconies</Text>
                            <TextInput style={styles.financialInput} value={editBalconies} onChangeText={setEditBalconies} keyboardType="numeric" placeholder="0" placeholderTextColor={Palette.textMuted} accessibilityLabel="Number of balconies" />
                          </View>
                          <View style={styles.financialEditCol}>
                            <Text style={styles.finInputLabel}>Area (sq ft)</Text>
                            <TextInput style={styles.financialInput} value={editArea} onChangeText={setEditArea} keyboardType="numeric" placeholder="0" placeholderTextColor={Palette.textMuted} accessibilityLabel="Area in square feet" />
                          </View>
                        </View>
                        <Text style={[styles.finInputLabel, { marginTop: 10 }]}>Furnishing Status</Text>
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 }}>
                          {FURNISHED_OPTIONS.map((opt) => {
                            const selected = editFurnished === opt;
                            return (
                              <TouchableOpacity
                                key={opt}
                                onPress={() => setEditFurnished(selected ? null : opt)}
                                accessibilityRole="button"
                                accessibilityState={{ selected }}
                                style={{
                                  paddingHorizontal: 12,
                                  paddingVertical: 8,
                                  borderRadius: Radius.pill,
                                  borderWidth: 1,
                                  borderColor: selected ? Palette.primary : Palette.border,
                                  backgroundColor: selected ? Palette.primary : 'transparent',
                                }}
                              >
                                <Text style={{ color: selected ? Palette.onPrimary : Palette.text, fontSize: Typography.fontSize.sm }}>
                                  {opt}
                                </Text>
                              </TouchableOpacity>
                            );
                          })}
                        </View>
                        <View style={styles.financialEditActions}>
                          <TouchableOpacity style={styles.financialCancelBtn} onPress={() => setIsEditingSpecs(false)} activeOpacity={0.7}>
                            <Text style={styles.financialCancelText}>Cancel</Text>
                          </TouchableOpacity>
                          <TouchableOpacity style={styles.financialSaveBtn} onPress={handleSaveSpecs} activeOpacity={0.85}>
                            <Text style={styles.financialSaveText}>Save</Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                    ) : !isShop ? (
                      <>
                        <TouchableOpacity onPress={handleStartEditSpecs} accessibilityRole="button" accessibilityLabel="Edit room details" activeOpacity={0.7} style={{ alignSelf: 'flex-end', marginBottom: 6 }}>
                          <Text style={{ color: Palette.accentText, fontSize: Typography.fontSize.sm }}>Edit details</Text>
                        </TouchableOpacity>
                        <View style={styles.specGrid}>
                          <View style={styles.specTile}>
                            <View style={styles.specTileTop}>
                              <RoomsBedIcon size={17} color={Palette.accentText} />
                              <Text style={styles.specTileLabel}>Rooms</Text>
                            </View>
                            <Text style={styles.specTileValue} numberOfLines={1}>
                              {`${specs.roomsCount} ${specs.roomsCount === 1 ? 'Room' : 'Rooms'}`}
                            </Text>
                          </View>

                          <View style={styles.specTile}>
                            <View style={styles.specTileTop}>
                              <Feather name="droplet" size={Typography.iconSize.sm} color={Palette.accentText} />
                              <Text style={styles.specTileLabel}>Bathrooms</Text>
                            </View>
                            <Text style={styles.specTileValue}>
                              {specs.bathrooms} {specs.bathrooms === 1 ? 'Bathroom' : 'Bathrooms'}
                            </Text>
                          </View>

                          <View style={styles.specTile}>
                            <View style={styles.specTileTop}>
                              <Feather name="sun" size={Typography.iconSize.sm} color={Palette.accentText} />
                              <Text style={styles.specTileLabel}>Balconies</Text>
                            </View>
                            <Text style={styles.specTileValue}>
                              {`${specs.balconies} ${specs.balconies === 1 ? 'Balcony' : 'Balconies'}`}
                            </Text>
                          </View>

                          <View style={styles.specTile}>
                            <View style={styles.specTileTop}>
                              <Feather name="maximize-2" size={Typography.iconSize.sm} color={Palette.accentText} />
                              <Text style={styles.specTileLabel}>Area</Text>
                            </View>
                            <Text style={styles.specTileValue}>{specs.areaSqFt}</Text>
                          </View>
                        </View>

                        <View style={styles.detailMetaList}>
                          <View style={styles.detailMetaRow}>
                            <View style={styles.detailMetaLeft}>
                              <Feather name="package" size={Typography.iconSize.sm} color={Palette.primary} />
                              <Text style={styles.detailMetaLabel}>Furnishing Status</Text>
                            </View>
                            <Text style={styles.detailMetaValue}>{specs.furnished}</Text>
                          </View>

                          <View style={styles.divider} />

                          <View style={styles.detailMetaRow}>
                            <View style={styles.detailMetaLeft}>
                              <Feather name="users" size={Typography.iconSize.sm} color={Palette.primary} />
                              <Text style={styles.detailMetaLabel}>Booking Type</Text>
                            </View>
                            <Text style={styles.detailMetaValue}>
                              {activeRoom.bookingType || (isVacant ? 'Available' : 'Resident')}
                            </Text>
                          </View>

                          <View style={styles.divider} />

                          <View style={styles.detailMetaRow}>
                            <View style={styles.detailMetaLeft}>
                              <Feather name="calendar" size={Typography.iconSize.sm} color={Palette.primary} />
                              <Text style={styles.detailMetaLabel}>Room Joined</Text>
                            </View>
                            <Text style={styles.detailMetaValue}>
                              {activeRoom.joinedDate || 'Not occupied yet'}
                            </Text>
                          </View>
                        </View>
                      </>
                    ) : activeRoom.joinedDate ? (
                      <View style={styles.detailMetaList}>
                        <View style={styles.detailMetaRow}>
                          <View style={styles.detailMetaLeft}>
                            <Feather name="calendar" size={Typography.iconSize.sm} color={Palette.primary} />
                            <Text style={styles.detailMetaLabel}>Joined Date</Text>
                          </View>
                          <Text style={styles.detailMetaValue}>{activeRoom.joinedDate}</Text>
                        </View>
                      </View>
                    ) : null}
                  </View>

                  {/* Features & Fixtures Card (Floors only) */}
                  {!isShop ? (
                    <View style={styles.detailsCard}>
                      <View style={styles.cardHeaderRow}>
                        <Text style={styles.cardHeaderTitle}>FURNITURE & FIXTURES</Text>
                        <TouchableOpacity
                          onPress={isEditingFurnishings ? () => setIsEditingFurnishings(false) : handleStartEditFurnishings}
                          activeOpacity={0.7}
                          accessibilityLabel={isEditingFurnishings ? 'Cancel editing furnishings' : 'Edit furnishings'}
                        >
                          <Text style={styles.cardHeaderCount}>
                            {isEditingFurnishings ? 'Cancel' : `${specs.furnishings.length} Items · Edit`}
                          </Text>
                        </TouchableOpacity>
                      </View>
                      {isEditingFurnishings ? (
                        <View>
                          <Text style={styles.finInputLabel}>Items, separated by commas</Text>
                          <TextInput
                            style={[styles.financialInput, { minHeight: 72, textAlignVertical: 'top' }]}
                            value={editFurnishings}
                            onChangeText={setEditFurnishings}
                            placeholder="Bed, Wardrobe, Geyser"
                            placeholderTextColor={Palette.textMuted}
                            multiline
                            autoFocus
                          />
                          <View style={styles.financialEditActions}>
                            <TouchableOpacity
                              style={styles.financialCancelBtn}
                              onPress={() => setIsEditingFurnishings(false)}
                              activeOpacity={0.7}
                            >
                              <Text style={styles.financialCancelText}>Cancel</Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                              style={styles.financialSaveBtn}
                              onPress={handleSaveFurnishings}
                              activeOpacity={0.85}
                            >
                              <Text style={styles.financialSaveText}>Save</Text>
                            </TouchableOpacity>
                          </View>
                        </View>
                      ) : (
                        <View style={styles.furnitureGrid}>
                          {specs.furnishings.length === 0 ? (
                            <Text style={styles.furnitureChipText}>None added yet. Tap Edit to list them.</Text>
                          ) : null}
                          {specs.furnishings.map((item) => (
                            <View key={item} style={styles.furnitureChip}>
                              <Feather name="check" size={Typography.iconSize.sm} color={Palette.accentText} />
                              <Text style={styles.furnitureChipText}>{item}</Text>
                            </View>
                          ))}
                        </View>
                      )}
                    </View>
                  ) : null}

                  {/* Unit Members / Tenants Card */}
                  <View style={styles.detailsCard}>
                    <View style={styles.cardHeaderRow}>
                      <Text style={styles.cardHeaderTitle}>
                        {isShop
                          ? `SHOP TENANTS (${activeRoom.members.length})`
                          : `ROOM MEMBERS (${activeRoom.members.length})`}
                      </Text>
                    </View>

                    {activeRoom.members.length === 0 ? (
                      <View style={styles.emptyMembersCard}>
                        <Feather name="users" size={Typography.iconSize.lg} color={Palette.primary} />
                        <Text style={styles.emptyMembersTitle}>
                          {isShop ? 'No Shopkeeper Assigned' : 'No Residents Assigned'}
                        </Text>
                        <Text style={styles.emptyMembersSub}>
                          {isShop
                            ? 'This shop is vacant and ready to be rented to a business or individual.'
                            : 'This room is vacant and ready to be booked for Family or Bachelor stay.'}
                        </Text>
                        <TouchableOpacity
                          style={styles.assignResidentBtn}
                          activeOpacity={0.85}
                          onPress={() => handleOpenBook(activeRoom, 'details')}
                        >
                          <Text style={styles.assignResidentBtnText}>
                            {isShop ? 'Rent Shop' : 'Book Room'}
                          </Text>
                        </TouchableOpacity>
                      </View>
                    ) : (
                      activeRoom.members.map((member) => (
                        <View key={member.id} style={styles.memberCard}>
                          <View style={styles.memberTopRow}>
                            <View style={styles.memberAvatarCircle}>
                              {member.imageUri ? (
                                <Image source={{ uri: member.imageUri }} style={styles.memberAvatarImage} />
                              ) : (
                                <Text style={styles.memberAvatarInitial}>{member.name.charAt(0)}</Text>
                              )}
                            </View>
                            <View style={styles.memberInfoCol}>
                              <Text style={styles.memberName}>{member.name}</Text>
                              <Text style={styles.memberRole}>{member.role}</Text>
                              <Text style={styles.memberPhone}>{member.phone}</Text>
                              {member.documentName ? (
                                <View style={styles.memberDocPill}>
                                  <Feather name="file-text" size={Typography.iconSize.sm} color={Palette.accentText} />
                                  <Text style={styles.memberDocPillText} numberOfLines={1}>
                                    {member.documentName}
                                  </Text>
                                </View>
                              ) : null}
                            </View>

                            <View style={styles.memberActionsRow}>
                              <TouchableOpacity
                                style={styles.memberCallBtn}
                                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                                onPress={() => setStatusNotice(`Dialing ${member.name} (${member.phone})`)}
                              >
                                <Feather name="phone" size={Typography.iconSize.base} color={Palette.accentText} />
                              </TouchableOpacity>

                              <TouchableOpacity
                                style={styles.memberDeleteBtn}
                                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                                onPress={() => handleRequestDeleteMember(member)}
                              >
                                <Feather name="trash-2" size={Typography.iconSize.base} color={Palette.status.overdue.text} />
                              </TouchableOpacity>
                            </View>
                          </View>
                        </View>
                      ))
                    )}
                  </View>

                  {/* Bottom Page Actions */}
                  {isVacant ? (
                    <View style={styles.bottomActionsRow}>
                      <TouchableOpacity
                        style={styles.primaryFooterBtn}
                        onPress={() => handleOpenBook(activeRoom, 'details')}
                        activeOpacity={0.85}
                      >
                        <Text style={styles.primaryFooterBtnText}>
                          {isShop ? 'Rent Shop' : 'Book Room'}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  ) : null}
                </>
              );
            })()
          ) : effectiveScreen === 'book' && activeRoom ? (
            /* --- SEPARATE PAGE: BOOK ROOM / RENT SHOP --- */
            (() => {
              const specs = getRoomSpecs(activeRoom);
              const isShop = isShopUnit(activeRoom, displayPlaces);

              return (
                <>
                  <View style={styles.headerRow}>
                    <View style={styles.headerLeft}>
                      <TouchableOpacity
                        style={styles.backButtonCircle}
                        onPress={() => {
                          setBookingError(null);
                          setActiveScreen(bookReturnScreen);
                        }}
                        activeOpacity={0.7}
                        hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                      >
                        <Feather name="chevron-left" size={Typography.iconSize.header} color={Palette.primary} />
                      </TouchableOpacity>
                      <View>
                        <Text style={styles.headerTitle}>
                          {`Book ${activeRoom.roomNumber}`}
                        </Text>
                        <Text style={styles.headerSubtitle}>
                          {isShop ? activeRoom.wing : `${activeRoom.wing} · ${activeRoom.type}`}
                        </Text>
                      </View>
                    </View>
                  </View>

                  {/* Unit Summary Banner */}
                  <View style={styles.bookRoomBanner}>
                    <Text style={styles.bookRoomBannerTitle}>
                      {isShop
                        ? activeRoom.roomNumber
                        : `${activeRoom.roomNumber} · ${activeRoom.type}`}
                    </Text>
                    <Text style={styles.bookRoomBannerSub}>
                      {isShop
                        ? activeRoom.wing
                        : `${specs.roomsCount} Rooms · ${specs.bathrooms} Bath · ${specs.balconies} Balcony · ${specs.furnished}`}
                    </Text>
                    <View style={styles.bookRoomPriceRow}>
                      <Text style={styles.bookRoomPriceText}>
                        Rent:{' '}
                        {bookingRentInput.replace(/[^0-9]/g, '')
                          ? `₹${Number(bookingRentInput.replace(/[^0-9]/g, '')).toLocaleString('en-IN')}`
                          : activeRoom.monthlyRent}
                        /mo · Deposit:{' '}
                        {bookingDepositInput.replace(/[^0-9]/g, '')
                          ? `₹${Number(bookingDepositInput.replace(/[^0-9]/g, '')).toLocaleString('en-IN')}`
                          : activeRoom.depositAmount}
                        {(parseInt(bookingPendingBalanceInput.replace(/[^0-9]/g, ''), 10) || 0) > 0
                          ? ` · Old Bal: ₹${(parseInt(bookingPendingBalanceInput.replace(/[^0-9]/g, ''), 10) || 0).toLocaleString('en-IN')}`
                          : ''}
                      </Text>
                    </View>
                  </View>

                  {/* Booking Type Selector (Floors / Room Types only) */}
                  {!isShop ? (
                    <>
                      <Text style={styles.inputLabel}>Booking Type *</Text>
                      <View style={styles.bookingTypeRow}>
                        <TouchableOpacity
                          style={[
                            styles.bookingTypeCard,
                            bookingType === 'Family' && styles.bookingTypeCardActive,
                          ]}
                          activeOpacity={0.8}
                          onPress={() => {
                            setBookingType('Family');
                            setBookingError(null);
                          }}
                        >
                          <Text
                            style={[
                              styles.bookingTypeTitle,
                              bookingType === 'Family' && styles.bookingTypeTitleActive,
                            ]}
                          >
                            Family
                          </Text>
                          <Text
                            style={[
                              styles.bookingTypeSub,
                              bookingType === 'Family' && styles.bookingTypeSubActive,
                            ]}
                          >
                            Family stay · Doc required
                          </Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                          style={[
                            styles.bookingTypeCard,
                            bookingType === 'Bachelor' && styles.bookingTypeCardActive,
                          ]}
                          activeOpacity={0.8}
                          onPress={() => {
                            setBookingType('Bachelor');
                            setBookingError(null);
                          }}
                        >
                          <Text
                            style={[
                              styles.bookingTypeTitle,
                              bookingType === 'Bachelor' && styles.bookingTypeTitleActive,
                            ]}
                          >
                            Bachelor
                          </Text>
                          <Text
                            style={[
                              styles.bookingTypeSub,
                              bookingType === 'Bachelor' && styles.bookingTypeSubActive,
                            ]}
                          >
                            Single resident · Doc required
                          </Text>
                        </TouchableOpacity>
                      </View>
                    </>
                  ) : null}

                  {/* Resident / Tenant Form */}
                  {renderMemberBookingCard(isShop)}

                  {bookingError ? (
                    <View style={styles.errorBanner}>
                      <Feather name="alert-circle" size={Typography.iconSize.sm} color={Palette.status.overdue.text} />
                      <Text style={styles.errorBannerText}>{bookingError}</Text>
                    </View>
                  ) : null}

                  <TouchableOpacity
                    style={styles.submitBookingBtn}
                    activeOpacity={0.85}
                    onPress={handleConfirmBooking}
                  >
                    <Text style={styles.submitBookingBtnText}>Confirm Booking</Text>
                  </TouchableOpacity>
                </>
              );
            })()
          ) : (
            /* --- MAIN PAGE: FLOOR LIST -> ROOM TYPES IN FLOOR -> ROOMS BY FLOOR & TYPE --- */
            <>
              <View style={styles.headerRow}>
                <View style={styles.headerLeft}>
                  <TouchableOpacity
                    style={styles.backButtonCircle}
                    onPress={
                      selectedRoomType
                        ? () => {
                            setSelectedRoomType(null);
                            setExpandedRoomId(null);
                            setStatusNotice(null);
                          }
                        : selectedFloor
                          ? () => {
                              setSelectedFloor(null);
                              setSelectedGroupIsPlace(false);
                              setExpandedRoomId(null);
                              setStatusNotice(null);
                            }
                          : onBack
                    }
                    activeOpacity={0.7}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  >
                    <Feather name="chevron-left" size={24} color={Palette.text} />
                  </TouchableOpacity>
                  <View>
                    <Text style={styles.headerTitle}>
                      {selectedRoomType ||
                        selectedFloor ||
                        (displayPlaces.length > 0 && roomUnits.length === 0 ? 'Places & Shops' : 'Rooms')}
                    </Text>
                  </View>
                </View>
              </View>

              {statusNotice ? (
                <View style={styles.noticeBanner}>
                  <Text style={styles.noticeBannerText}>{statusNotice}</Text>
                  <TouchableOpacity onPress={() => setStatusNotice(null)}>
                    <Text style={styles.noticeDismissText}>Dismiss</Text>
                  </TouchableOpacity>
                </View>
              ) : null}

              {showSkeleton ? (
                <ListPageSkeleton showSummaryCard showSearch={false} chipCount={3} count={4} />
              ) : selectedFloor === null ? (
                /* --- VIEW 1: FLOORS LIST --- */
                (() => {
                  const totalUnits = visibleRooms.length;
                  const totalOccupied = totalOccupiedCount;
                  const totalVacant = totalVacantCount;
                  const occupancyPercent =
                    totalUnits > 0 ? Math.round((totalOccupied / totalUnits) * 100) : 0;

                  const donutSize = 88;
                  const donutStrokeWidth = 9;
                  const donutRadius = (donutSize - donutStrokeWidth) / 2;
                  const donutCircumference = 2 * Math.PI * donutRadius;
                  const occupancyRatio = totalUnits > 0 ? totalOccupied / totalUnits : 0;
                  const strokeDash = donutCircumference * occupancyRatio;

                  return (
                    <>
                      {/* Hero Card: Occupancy Donut & Unit Stats */}
                      <View style={styles.heroCard}>
                        {/* Background wave cover image */}
                        <Image
                          source={roomsHeroBg}
                          style={styles.heroCardBgImage}
                          resizeMode="stretch"
                        />

                        <View style={styles.heroCardContent}>
                          {/* Donut progress ring */}
                          <View style={styles.donutContainer}>
                            <Svg width={donutSize} height={donutSize} viewBox={`0 0 ${donutSize} ${donutSize}`}>
                              <Defs>
                                <LinearGradient id="occupancyDonutGrad" x1="0" y1="0" x2="1" y2="1">
                                  <Stop offset="0%" stopColor={Palette.secondary} />
                                  <Stop offset="100%" stopColor={Palette.primary} />
                                </LinearGradient>
                              </Defs>
                              <Circle
                                cx={donutSize / 2}
                                cy={donutSize / 2}
                                r={donutRadius}
                                stroke={Palette.border}
                                strokeWidth={donutStrokeWidth}
                                fill="none"
                              />
                              <G rotation="-90" origin={`${donutSize / 2}, ${donutSize / 2}`}>
                                <Circle
                                  cx={donutSize / 2}
                                  cy={donutSize / 2}
                                  r={donutRadius}
                                  stroke="url(#occupancyDonutGrad)"
                                  strokeWidth={donutStrokeWidth}
                                  fill="none"
                                  strokeDasharray={`${strokeDash} ${donutCircumference}`}
                                  strokeDashoffset={0}
                                  strokeLinecap="round"
                                />
                              </G>
                            </Svg>
                            <View style={styles.donutCenterLabelBlock}>
                              <Text style={styles.donutPercentText}>{occupancyPercent}%</Text>
                              <Text style={styles.donutOccupiedText}>Occupied</Text>
                            </View>
                          </View>

                          {/* Center vertical divider */}
                          <View style={styles.heroVerticalDivider} />

                          {/* Right stats column */}
                          <View style={styles.heroStatsColumn}>
                            <View style={styles.heroStatItem}>
                              <Text style={styles.heroStatValue}>{totalUnits}</Text>
                              <Text style={styles.heroStatLabel}>Total Units</Text>
                            </View>
                            <View style={styles.heroStatItem}>
                              <Text style={styles.heroStatValue}>{totalOccupied}</Text>
                              <Text style={styles.heroStatLabel}>Occupied</Text>
                            </View>
                            <View style={styles.heroStatItem}>
                              <Text style={styles.heroStatValue}>{totalVacant}</Text>
                              <Text style={styles.heroStatLabel}>Vacant</Text>
                            </View>
                          </View>
                        </View>
                      </View>

                      <TouchableOpacity
                        style={styles.csvHeroActionBtn}
                        onPress={handleOpenCsvModal}
                        activeOpacity={0.85}
                        accessibilityRole="button"
                        accessibilityLabel="Upload CSV file to import rooms"
                      >
                        <Text style={styles.csvHeroActionBtnText}>Upload CSV</Text>
                      </TouchableOpacity>

                      {displayPlaces.length > 0 ? (
                        <>
                          {/* Place list section (1st on Rooms page) */}
                          <View style={styles.typesSectionHeaderRow}>
                            <Text style={styles.sectionTitle}>Select Place</Text>
                            <Text style={styles.sectionCountText}>
                              {shopUnits.filter((r) => r.status === 'Occupied' || r.status === 'Rent due').length} Occupied ·{' '}
                              {shopUnits.filter((r) => r.status === 'Vacant').length} Vacant
                            </Text>
                          </View>

                          {displayPlaces.map((placeName) => {
                            const matching = shopUnits.filter((r) =>
                              matchesFloorName(getRoomFloor(r), placeName)
                            );
                            const occupied = matching.filter(
                              (r) => r.status === 'Occupied' || r.status === 'Rent due'
                            ).length;
                            const vacant = matching.filter((r) => r.status === 'Vacant').length;

                            return (
                              <TouchableOpacity
                                key={`place-${placeName}`}
                                style={styles.floorCard}
                                activeOpacity={0.75}
                                onPress={() => {
                                  setSelectedFloor(placeName);
                                  setSelectedGroupIsPlace(true);
                                  setSelectedRoomType(null);
                                  setFilter('All');
                                  setExpandedRoomId(null);
                                }}
                              >
                                <View style={styles.floorCardRow}>
                                  <View style={styles.floorCardLeft}>
                                    <Text style={styles.floorCardTitle}>{placeName}</Text>
                                    <Text style={styles.floorCardSubtitle}>
                                      {matching.length} {matching.length === 1 ? 'Room' : 'Rooms'}
                                    </Text>

                                    <View style={styles.floorCardStatsRow}>
                                      <Text style={styles.floorOccupiedText}>
                                        {occupied} Occupied
                                      </Text>
                                      <View style={styles.floorStatDivider} />
                                      <Text style={styles.floorVacantText}>
                                        {vacant} Vacant
                                      </Text>
                                    </View>
                                  </View>

                                  <Feather name="chevron-right" size={Typography.iconSize.sm} color={Palette.primary} />
                                </View>
                              </TouchableOpacity>
                            );
                          })}
                        </>
                      ) : null}

                      {/* Floor section heading */}
                      {(displayPlaces.length === 0 || roomUnits.length > 0 || displayFloors.length > 0) ? (
                        <>
                      <View style={styles.typesSectionHeaderRow}>
                        <Text style={styles.sectionTitle}>
                          {displayPlaces.length > 0 ? 'Select Floor' : 'Select Floor'}
                        </Text>
                        <Text style={styles.sectionCountText}>
                          {roomUnits.filter((r) => r.status === 'Occupied' || r.status === 'Rent due').length} Occupied ·{' '}
                          {roomUnits.filter((r) => r.status === 'Vacant').length} Vacant
                        </Text>
                      </View>

                      {displayFloors.length === 0 ? (
                        <View style={styles.emptyCard}>
                          <Feather name="layers" size={Typography.iconSize.lg} color={Palette.primary} />
                          <Text style={styles.emptyCardTitle}>No Floors Configured</Text>
                          <TouchableOpacity
                            style={styles.emptyCsvBtn}
                            activeOpacity={0.85}
                            onPress={handleOpenCsvModal}
                          >
                            <Text style={styles.emptyCsvBtnText}>Upload Rooms CSV</Text>
                          </TouchableOpacity>
                        </View>
                      ) : (
                        displayFloors.map((floorName) => {
                          const matching = roomUnits.filter((r) =>
                            matchesFloorName(getRoomFloor(r), floorName)
                          );
                          const occupied = matching.filter(
                            (r) => r.status === 'Occupied' || r.status === 'Rent due'
                          ).length;
                          const vacant = matching.filter((r) => r.status === 'Vacant').length;

                          return (
                            <TouchableOpacity
                              key={floorName}
                              style={styles.floorCard}
                              activeOpacity={0.75}
                              onPress={() => {
                                setSelectedFloor(floorName);
                                setSelectedGroupIsPlace(false);
                                setSelectedRoomType(null);
                                setFilter('All');
                                setExpandedRoomId(null);
                              }}
                            >
                              <View style={styles.floorCardRow}>
                                <View style={styles.floorCardLeft}>
                                  <Text style={styles.floorCardTitle}>{floorName}</Text>
                                  <Text style={styles.floorCardSubtitle}>
                                    {matching.length} {matching.length === 1 ? 'Unit' : 'Units'}
                                  </Text>

                                  <View style={styles.floorCardStatsRow}>
                                    <Text style={styles.floorOccupiedText}>
                                      {occupied} Occupied
                                    </Text>
                                    <View style={styles.floorStatDivider} />
                                    <Text style={styles.floorVacantText}>
                                      {vacant} Vacant
                                    </Text>
                                  </View>
                                </View>

                                <Feather name="chevron-right" size={Typography.iconSize.sm} color={Palette.primary} />
                              </View>
                            </TouchableOpacity>
                          );
                        })
                      )}
                        </>
                      ) : null}
                    </>
                  );
                })()
              ) : !selectedGroupIsPlace && selectedRoomType === null ? (
                /* --- VIEW 2: ROOM TYPES ON SELECTED FLOOR --- */
                <>
                  <View style={styles.typesSectionHeaderRow}>
                    <Text style={styles.sectionTitle}>Select Room Type</Text>
                    <Text style={styles.sectionCountText}>
                      {floorOccupiedCount} Occupied · {floorVacantCount} Vacant
                    </Text>
                  </View>

                  {floorRoomTypes.length === 0 ? (
                    <View style={styles.emptyCard}>
                      <Feather name="home" size={Typography.iconSize.lg} color={Palette.primary} />
                      <Text style={styles.emptyCardTitle}>No Rooms on {selectedFloor}</Text>
                      <Text style={styles.emptyCardSub}>
                        Add rooms for {selectedFloor} in Settings to view room types here.
                      </Text>
                    </View>
                  ) : (
                    floorRoomTypes.map((type) => {
                      const matching = currentFloorRooms.filter((r) =>
                        matchesRoomType(r.type, type)
                      );
                      const occupied = matching.filter(
                        (r) => r.status === 'Occupied' || r.status === 'Rent due'
                      ).length;
                      const vacant = matching.filter((r) => r.status === 'Vacant').length;

                      return (
                        <TouchableOpacity
                          key={type}
                          style={styles.floorCard}
                          activeOpacity={0.75}
                          onPress={() => {
                            setSelectedRoomType(type);
                            setFilter('All');
                            setExpandedRoomId(null);
                          }}
                        >
                          <View style={styles.floorCardRow}>
                            <View style={styles.floorCardLeft}>
                              <Text style={styles.floorCardTitle}>{type}</Text>
                              <Text style={styles.floorCardSubtitle}>
                                {matching.length} {matching.length === 1 ? 'Unit' : 'Units'}
                              </Text>

                              <View style={styles.floorCardStatsRow}>
                                <Text style={styles.floorOccupiedText}>
                                  {occupied} Occupied
                                </Text>
                                <View style={styles.floorStatDivider} />
                                <Text style={styles.floorVacantText}>
                                  {vacant} Vacant
                                </Text>
                              </View>
                            </View>

                            <Feather name="chevron-right" size={Typography.iconSize.sm} color={Palette.primary} />
                          </View>
                        </TouchableOpacity>
                      );
                    })
                  )}
                </>
              ) : (
                /* --- VIEW 3: ROOMS OF SELECTED TYPE ON SELECTED FLOOR --- */
                <>
                  <View style={styles.filterRow}>
                    <TouchableOpacity
                      style={[styles.filterPill, filter === 'All' && styles.filterPillActive]}
                      onPress={() => {
                        setFilter('All');
                        setExpandedRoomId(null);
                      }}
                      activeOpacity={0.8}
                    >
                      <Text style={[styles.filterPillText, filter === 'All' && styles.filterPillTextActive]}>
                        All ({currentTypeRooms.length})
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[styles.filterPill, filter === 'Occupied' && styles.filterPillActive]}
                      onPress={() => {
                        setFilter('Occupied');
                        setExpandedRoomId(null);
                      }}
                      activeOpacity={0.8}
                    >
                      <Text
                        style={[
                          styles.filterPillText,
                          filter === 'Occupied' && styles.filterPillTextActive,
                        ]}
                      >
                        Occupied ({typeOccupiedCount})
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[styles.filterPill, filter === 'Vacant' && styles.filterPillActive]}
                      onPress={() => {
                        setFilter('Vacant');
                        setExpandedRoomId(null);
                      }}
                      activeOpacity={0.8}
                    >
                      <Text style={[styles.filterPillText, filter === 'Vacant' && styles.filterPillTextActive]}>
                        Vacant ({typeVacantCount})
                      </Text>
                    </TouchableOpacity>
                  </View>

                  {filteredRooms.length === 0 ? (
                    <View style={styles.emptyCard}>
                      <Feather name="home" size={Typography.iconSize.lg} color={Palette.primary} />
                      <Text style={styles.emptyCardTitle}>No {filter === 'All' ? '' : filter} Rooms</Text>
                      <Text style={styles.emptyCardSub}>
                        {selectedGroupIsPlace
                          ? `No ${filter === 'All' ? '' : `${filter.toLowerCase()} `}rooms found at ${selectedFloor}.`
                          : `No ${filter.toLowerCase()} ${selectedRoomType} rooms found on ${selectedFloor}.`}
                      </Text>
                    </View>
                  ) : (
                    <View style={styles.roomsCard}>
                      {filteredRooms.map((room, index) => {
                        const isLast = index === filteredRooms.length - 1;
                        const isExpanded = expandedRoomId === room.id;
                        const isOccupied = room.status === 'Occupied';
                        const isRentDue = room.status === 'Rent due';
                        const isVacant = room.status === 'Vacant';
                        const primaryMember = room.members[0];
                        const specs = getRoomSpecs(room);
                        const isShop = isShopUnit(room, displayPlaces);
                        const tenantSummary = isVacant
                          ? `Vacant · ${room.monthlyRent}`
                          : `${primaryMember ? primaryMember.name : isShop ? 'Tenant' : 'Resident'} · ${room.monthlyRent}`;

                        return (
                          <View key={room.id}>
                            {isExpanded ? (
                              <View style={styles.expandedRoomBox}>
                                <TouchableOpacity
                                  style={styles.expandedHeaderRow}
                                  activeOpacity={0.75}
                                  onPress={() => setExpandedRoomId(null)}
                                >
                                  <View style={styles.roomInfo}>
                                    <Text style={styles.roomNumberText}>{room.roomNumber}</Text>
                                    <Text style={styles.tenantInfoText}>
                                      {isShop ? room.wing : `${room.wing} · ${room.type}`}
                                    </Text>
                                  </View>

                                  <View style={styles.roomRight}>
                                    <View style={styles.statusBadge}>
                                      <Text
                                        style={[
                                          styles.statusBadgeText,
                                          isOccupied && styles.occupiedText,
                                          isRentDue && styles.rentDueText,
                                          isVacant && styles.vacantText,
                                        ]}
                                      >
                                        {room.status}
                                      </Text>
                                    </View>
                                  </View>
                                </TouchableOpacity>

                                <View style={styles.expandedSpecsBlock}>
                                  {!isShop ? (
                                    <>
                                      <View style={styles.expandedSpecRow}>
                                        <View style={styles.expandedSpecLeft}>
                                          <RoomsBedIcon size={17} color={Palette.primary} />
                                          <Text style={styles.expandedSpecLabel}>Configuration</Text>
                                        </View>
                                        <Text style={styles.expandedSpecValue}>
                                          {specs.roomsCount} Rooms · {specs.bathrooms} Bath · {specs.balconies} Balcony
                                        </Text>
                                      </View>

                                      <View style={styles.expandedSpecRow}>
                                        <View style={styles.expandedSpecLeft}>
                                          <Feather name="package" size={Typography.iconSize.sm} color={Palette.primary} />
                                          <Text style={styles.expandedSpecLabel}>Furnishing</Text>
                                        </View>
                                        <Text style={styles.expandedSpecValue}>{specs.furnished}</Text>
                                      </View>
                                    </>
                                  ) : !isVacant && primaryMember ? (
                                    <View style={styles.expandedSpecRow}>
                                      <View style={styles.expandedSpecLeft}>
                                        <Feather name="user" size={Typography.iconSize.sm} color={Palette.primary} />
                                        <Text style={styles.expandedSpecLabel}>Tenant</Text>
                                      </View>
                                      <Text style={styles.expandedSpecValue}>
                                        {primaryMember.phone
                                          ? `${primaryMember.name} · ${primaryMember.phone}`
                                          : primaryMember.name}
                                      </Text>
                                    </View>
                                  ) : null}

                                  <View style={styles.expandedSpecRow}>
                                    <View style={styles.expandedSpecLeft}>
                                      <Feather name="credit-card" size={Typography.iconSize.sm} color={Palette.primary} />
                                      <Text style={styles.expandedSpecLabel}>Rent & Deposit</Text>
                                    </View>
                                    <Text style={styles.expandedSpecValue}>
                                      {room.monthlyRent} · {room.depositAmount}
                                    </Text>
                                  </View>
                                  {(parseInt((room.pendingBalance || '').replace(/[^0-9]/g, ''), 10) || 0) > 0 ? (
                                    <View style={styles.expandedSpecRow}>
                                      <View style={styles.expandedSpecLeft}>
                                        <Feather name="clock" size={Typography.iconSize.sm} color={Palette.status.due.text} />
                                        <Text style={styles.expandedSpecLabel}>Pending Balance</Text>
                                      </View>
                                      <Text style={[styles.expandedSpecValue, { color: Palette.status.due.text }]}>
                                        {room.pendingBalance}
                                      </Text>
                                    </View>
                                  ) : null}
                                </View>

                                {/* Actions Inside Same Container */}
                                <View style={styles.expandedActionsRow}>
                                  {!isShop || !isVacant ? (
                                    <TouchableOpacity
                                      style={
                                        isVacant ? styles.expandedSecondaryBtn : styles.expandedPrimaryBtn
                                      }
                                      activeOpacity={0.75}
                                      onPress={() => handleOpenDetails(room)}
                                    >
                                      <Text
                                        style={
                                          isVacant
                                            ? styles.expandedSecondaryBtnText
                                            : styles.expandedPrimaryBtnText
                                        }
                                      >
                                        View Details
                                      </Text>
                                    </TouchableOpacity>
                                  ) : null}

                                  {isVacant ? (
                                    <TouchableOpacity
                                      style={styles.expandedPrimaryBtn}
                                      activeOpacity={0.85}
                                      onPress={() => handleOpenBook(room, 'main')}
                                    >
                                      <Text style={styles.expandedPrimaryBtnText}>Book</Text>
                                    </TouchableOpacity>
                                  ) : null}
                                </View>
                              </View>
                            ) : (
                              <TouchableOpacity
                                style={styles.roomItem}
                                activeOpacity={0.7}
                                onPress={() => setExpandedRoomId(room.id)}
                              >
                                <View style={styles.roomInfo}>
                                  <Text style={styles.roomNumberText}>{room.roomNumber}</Text>
                                  <Text style={styles.tenantInfoText}>{tenantSummary}</Text>
                                </View>

                                <View style={styles.roomRight}>
                                  <View style={styles.statusBadge}>
                                    <Text
                                      style={[
                                        styles.statusBadgeText,
                                        isOccupied && styles.occupiedText,
                                        isRentDue && styles.rentDueText,
                                        isVacant && styles.vacantText,
                                      ]}
                                    >
                                      {room.status}
                                    </Text>
                                  </View>
                                </View>
                              </TouchableOpacity>
                            )}

                            {!isLast && <View style={styles.divider} />}
                          </View>
                        );
                      })}
                    </View>
                  )}
                </>
              )}
            </>
          )}
        </View>
      </ScrollView>

      {/* Booking Confirmed Modal */}
      <Modal
        visible={bookingReceipt !== null}
        transparent
        animationType="fade"
        onRequestClose={() => {
          setBookingReceipt(null);
          setActiveScreen('details');
        }}
      >
        <View style={styles.centerModalOverlay}>
          <View style={styles.centerModalBackdrop} />
          {bookingReceipt ? (
            <View style={styles.receiptModalCard}>
              <TouchableOpacity
                style={styles.receiptCloseBtn}
                onPress={() => {
                  setBookingReceipt(null);
                  setActiveScreen('details');
                }}
              >
                <Feather name="x" size={Typography.iconSize.base} color={Palette.textSecondary} />
              </TouchableOpacity>

              <View style={styles.receiptSuccessCircle}>
                <Feather name="check" size={Typography.iconSize.lg} color={Palette.onPrimary} />
              </View>

              <Text style={styles.receiptTitle}>Room Booked</Text>
              <Text style={styles.receiptMessage}>
                {bookingReceipt.roomNumber} has been booked under {bookingReceipt.bookingType} occupancy.
              </Text>

              <View style={styles.receiptSummaryBox}>
                <View style={styles.receiptSummaryRow}>
                  <Text style={styles.receiptSummaryLabel}>Room</Text>
                  <Text style={styles.receiptSummaryValue}>
                    {bookingReceipt.isShop
                      ? bookingReceipt.roomNumber
                      : `${bookingReceipt.roomNumber} (${bookingReceipt.type})`}
                  </Text>
                </View>
                {!bookingReceipt.isShop ? (
                  <View style={styles.receiptSummaryRow}>
                    <Text style={styles.receiptSummaryLabel}>Booking Type</Text>
                    <Text style={styles.receiptSummaryValue}>{bookingReceipt.bookingType}</Text>
                  </View>
                ) : null}
                <View style={styles.receiptSummaryRow}>
                  <Text style={styles.receiptSummaryLabel}>Members</Text>
                  <Text style={styles.receiptSummaryValue}>
                    {bookingReceipt.memberNames.join(', ')}
                  </Text>
                </View>
                <View style={styles.receiptSummaryRow}>
                  <Text style={styles.receiptSummaryLabel}>Monthly Rent</Text>
                  <Text style={styles.receiptSummaryValue}>{bookingReceipt.monthlyRent}</Text>
                </View>
                {bookingReceipt.pendingBalance ? (
                  <View style={styles.receiptSummaryRow}>
                    <Text style={styles.receiptSummaryLabel}>Pending Balance</Text>
                    <Text style={styles.receiptSummaryValue}>{bookingReceipt.pendingBalance}</Text>
                  </View>
                ) : null}
                <View style={styles.receiptSummaryRow}>
                  <Text style={styles.receiptSummaryLabel}>Move-in Date</Text>
                  <Text style={styles.receiptSummaryValue}>{bookingReceipt.joinedDate}</Text>
                </View>
              </View>

              <TouchableOpacity
                style={styles.receiptDoneBtn}
                activeOpacity={0.85}
                onPress={() => {
                  const returnToMain = bookingReceipt.isShop;
                  setBookingReceipt(null);
                  setActiveScreen(returnToMain ? 'main' : 'details');
                }}
              >
                <Text style={styles.receiptDoneBtnText}>Done</Text>
              </TouchableOpacity>
            </View>
          ) : null}
        </View>
      </Modal>

      {/* Destructive Action Confirmation Modal (Cross-platform Web + Native) */}
      <Modal
        visible={confirmDialog !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setConfirmDialog(null)}
      >
        <View style={styles.centerModalOverlay}>
          <View style={styles.centerModalBackdrop} />
          {confirmDialog ? (
            <View style={styles.confirmModalCard}>
              <Text style={styles.confirmModalTitle}>{confirmDialog.title}</Text>
              <Text style={styles.confirmModalMessage}>{confirmDialog.message}</Text>
              <View style={styles.confirmModalActions}>
                <TouchableOpacity
                  style={styles.confirmCancelBtn}
                  onPress={() => setConfirmDialog(null)}
                  activeOpacity={0.75}
                >
                  <Text style={styles.confirmCancelText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.confirmDangerBtn}
                  onPress={confirmDialog.onConfirm}
                  activeOpacity={0.85}
                >
                  <Text style={styles.confirmDangerText}>{confirmDialog.confirmLabel}</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : null}
        </View>
      </Modal>

      {/* Upload Rooms CSV Modal */}
      <Modal
        visible={isCsvModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setIsCsvModalVisible(false)}
      >
        <View style={styles.centerModalOverlay}>
          <TouchableWithoutFeedback onPress={() => setIsCsvModalVisible(false)}>
            <View style={styles.centerModalBackdrop} />
          </TouchableWithoutFeedback>
          <View style={styles.csvModalCard}>
            <View style={styles.csvModalHeader}>
              <View style={{ flex: 1, paddingRight: 10 }}>
                <Text style={styles.csvModalTitle}>Import Rooms from CSV</Text>
              </View>
              <TouchableOpacity
                style={styles.csvCloseBtn}
                onPress={() => setIsCsvModalVisible(false)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityRole="button"
                accessibilityLabel="Close CSV import modal"
              >
                <Feather name="x" size={Typography.iconSize.base} color={Palette.textSecondary} />
              </TouchableOpacity>
            </View>

            <ScrollView
              style={styles.csvModalBody}
              showsVerticalScrollIndicator={false}
              nestedScrollEnabled
            >
              <View style={styles.csvFormatBox}>
                <View style={styles.csvFormatHeaderRow}>
                  <Text style={styles.csvFormatTitle}>SUPPORTED COLUMNS</Text>
                  <TouchableOpacity onPress={handleDownloadOrLoadSampleCsv} activeOpacity={0.75}>
                    <Text style={styles.csvSampleLink}>
                      {Platform.OS === 'web' ? 'Download Sample' : 'Load Sample'}
                    </Text>
                  </TouchableOpacity>
                </View>
                <Text style={styles.csvFormatCols}>
                  roomNumber, floor, wing, type, monthlyRent, depositAmount, status, tenantName, phone, bookingType, furnished, areaSqFt
                </Text>
              </View>

              <TouchableOpacity
                style={styles.csvPickBtn}
                activeOpacity={0.8}
                onPress={() => void handlePickCsvFile()}
                disabled={csvLoading}
              >
                <Feather name="file-plus" size={Typography.iconSize.base} color={Palette.accentText} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.csvPickBtnTitle}>
                    {csvLoading
                      ? 'Reading CSV file...'
                      : csvFileName
                        ? csvFileName
                        : 'Choose CSV File'}
                  </Text>
                  <Text style={styles.csvPickBtnSub}>
                    Tap to select a .csv file from your device
                  </Text>
                </View>
                <Feather name="chevron-right" size={Typography.iconSize.sm} color={Palette.primary} />
              </TouchableOpacity>

              {csvLoading ? <SkeletonList count={2} compact /> : null}

              {csvError ? (
                <View style={styles.errorBanner}>
                  <Feather
                    name="alert-circle"
                    size={Typography.iconSize.sm}
                    color={Palette.status.overdue.text}
                  />
                  <Text style={styles.errorBannerText}>{csvError}</Text>
                </View>
              ) : null}

              {csvResult ? (
                <View style={styles.csvPreviewSection}>
                  <View style={styles.csvStatsRow}>
                    <View style={styles.csvStatChip}>
                      <Text style={styles.csvStatChipValue}>{csvResult.roomsToAdd.length}</Text>
                      <Text style={styles.csvStatChipLabel}>New</Text>
                    </View>
                    <View style={styles.csvStatChip}>
                      <Text style={styles.csvStatChipValue}>{csvResult.roomsToUpdate.length}</Text>
                      <Text style={styles.csvStatChipLabel}>Existing</Text>
                    </View>
                    <View style={styles.csvStatChip}>
                      <Text
                        style={[
                          styles.csvStatChipValue,
                          csvResult.errors.length > 0 && { color: Palette.status.overdue.text },
                        ]}
                      >
                        {csvResult.errors.length}
                      </Text>
                      <Text style={styles.csvStatChipLabel}>Errors</Text>
                    </View>
                  </View>

                  {csvResult.roomsToUpdate.length > 0 ? (
                    <View style={styles.csvUpdateToggleRow}>
                      <View style={{ flex: 1, paddingRight: 10 }}>
                        <Text style={styles.csvUpdateToggleTitle}>Update existing rooms</Text>
                        <Text style={styles.csvUpdateToggleSub}>
                          Overwrite matching room numbers already in your list
                        </Text>
                      </View>
                      <Switch
                        value={updateExistingFromCsv}
                        onValueChange={setUpdateExistingFromCsv}
                        trackColor={{ false: Palette.border, true: Palette.primary }}
                        thumbColor={Palette.surface}
                      />
                    </View>
                  ) : null}

                  {csvResult.previewEntries.length > 0 ? (
                    <View style={styles.csvListBox}>
                      <Text style={styles.csvListHeading}>
                        PARSED ROOMS ({csvResult.previewEntries.length})
                      </Text>
                      {csvResult.previewEntries.slice(0, 25).map((entry) => (
                        <View key={`${entry.rowNumber}-${entry.room.roomNumber}`} style={styles.csvListRow}>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.csvListRoomTitle}>
                              {entry.room.roomNumber} · {entry.room.type}
                            </Text>
                            <Text style={styles.csvListRoomMeta}>
                              {entry.room.floor || entry.room.wing} · {entry.room.monthlyRent}/mo
                              {entry.room.members[0] ? ` · ${entry.room.members[0].name}` : ''}
                            </Text>
                          </View>
                          <View
                            style={[
                              styles.csvRowBadge,
                              entry.isUpdate
                                ? styles.csvRowBadgeUpdate
                                : styles.csvRowBadgeNew,
                            ]}
                          >
                            <Text
                              style={[
                                styles.csvRowBadgeText,
                                entry.isUpdate
                                  ? styles.csvRowBadgeTextUpdate
                                  : styles.csvRowBadgeTextNew,
                              ]}
                            >
                              {entry.isUpdate ? 'Existing' : 'New'}
                            </Text>
                          </View>
                        </View>
                      ))}
                      {csvResult.previewEntries.length > 25 ? (
                        <Text style={styles.csvMoreText}>
                          +{csvResult.previewEntries.length - 25} more rooms in file
                        </Text>
                      ) : null}
                    </View>
                  ) : null}

                  {csvResult.errors.length > 0 ? (
                    <View style={styles.csvErrorListBox}>
                      <Text style={styles.csvErrorListHeading}>
                        SKIPPED ROWS ({csvResult.errors.length})
                      </Text>
                      {csvResult.errors.slice(0, 10).map((err) => (
                        <Text key={`${err.rowNumber}-${err.roomNumber}`} style={styles.csvErrorItemText}>
                          Row {err.rowNumber} ({err.roomNumber}): {err.message}
                        </Text>
                      ))}
                    </View>
                  ) : null}
                </View>
              ) : null}
            </ScrollView>

            <View style={styles.csvModalActions}>
              <TouchableOpacity
                style={styles.confirmCancelBtn}
                onPress={() => setIsCsvModalVisible(false)}
                activeOpacity={0.75}
              >
                <Text style={styles.confirmCancelText}>Cancel</Text>
              </TouchableOpacity>
              {(() => {
                const importCount = csvResult
                  ? csvResult.roomsToAdd.length +
                    (updateExistingFromCsv ? csvResult.roomsToUpdate.length : 0)
                  : 0;
                const disabled = importCount === 0;
                return (
                  <TouchableOpacity
                    style={[styles.csvImportBtn, disabled && styles.csvImportBtnDisabled]}
                    onPress={handleConfirmCsvImport}
                    activeOpacity={0.85}
                    disabled={disabled}
                  >
                    <Text style={styles.csvImportBtnText}>
                      {importCount > 0 ? `Import (${importCount})` : 'Import Rooms'}
                    </Text>
                  </TouchableOpacity>
                );
              })()}
            </View>
          </View>
        </View>
      </Modal>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  outerScreen: {
    flex: 1,
    minHeight: 0,
    backgroundColor: Palette.background,
  },
  container: {
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 24,
    backgroundColor: Palette.background,
  },
  contentWrapper: {
    width: '100%',
    maxWidth: 540,
    alignSelf: 'center',
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  backButtonCircle: {
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 8,
    padding: 4,
  },
  headerTitle: {
    fontSize: Typography.fontSize.xxl,
    fontWeight: '800',
    color: Palette.text,
    letterSpacing: -0.3,
  },
  headerSubtitle: {
    fontSize: Typography.fontSize.sm,
    color: Palette.textSecondary,
    fontWeight: '500',
    marginTop: 2,
  },
  noticeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: 5,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginBottom: 14,
    gap: 10,
  },
  noticeBannerText: {
    flex: 1,
    fontSize: Typography.fontSize.sm,
    color: Palette.text,
    fontWeight: '600',
  },
  noticeDismissText: {
    fontSize: Typography.fontSize.caption,
    color: Palette.accentText,
    fontWeight: '700',
  },
  heroCard: {
    backgroundColor: Palette.surface,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: Palette.border,
    marginBottom: 12,
    position: 'relative',
    overflow: 'hidden',
  },
  heroCardBgImage: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    width: '100%',
    height: '100%',
  },
  heroCardContent: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingLeft: 36,
    paddingRight: 20,
  },
  donutContainer: {
    width: 88,
    height: 88,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  donutCenterLabelBlock: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  donutPercentText: {
    fontSize: Typography.fontSize.lg,
    fontWeight: '800',
    color: Palette.primary,
    letterSpacing: -0.5,
  },
  donutOccupiedText: {
    fontSize: 10,
    fontWeight: '500',
    color: Palette.textSecondary,
    marginTop: 1,
  },
  heroVerticalDivider: {
    width: 1,
    height: 56,
    backgroundColor: Palette.border,
    marginHorizontal: 22,
  },
  heroStatsColumn: {
    flex: 1,
    justifyContent: 'center',
    paddingVertical: 2,
    gap: 5,
  },
  heroStatItem: {
    justifyContent: 'center',
  },
  heroStatValue: {
    fontSize: Typography.fontSize.base,
    fontWeight: '800',
    color: Palette.text,
    lineHeight: 18,
  },
  heroStatLabel: {
    fontSize: 11,
    color: Palette.textSecondary,
    fontWeight: '500',
  },

  typesSectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
    marginTop: 4,
    paddingHorizontal: 2,
  },
  sectionTitle: {
    fontSize: Typography.fontSize.lg,
    fontWeight: '800',
    color: Palette.text,
    letterSpacing: -0.2,
  },
  sectionCountText: {
    fontSize: Typography.fontSize.sm,
    fontWeight: '600',
    color: Palette.textSecondary,
  },
  floorCard: {
    backgroundColor: Palette.surface,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: Palette.border,
    paddingVertical: 8,
    paddingHorizontal: 14,
    marginBottom: 8,
  },
  floorCardRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  floorCardLeft: {
    flex: 1,
  },
  floorCardTitle: {
    fontSize: Typography.fontSize.base,
    fontWeight: '700',
    color: Palette.text,
    lineHeight: 18,
  },
  floorCardSubtitle: {
    fontSize: 11,
    fontWeight: '500',
    color: Palette.textSecondary,
    lineHeight: 14,
    marginTop: 1,
  },
  floorCardStatsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
  },
  floorOccupiedText: {
    fontSize: 11,
    fontWeight: '700',
    color: Palette.primary,
    lineHeight: 14,
  },
  floorStatDivider: {
    width: 1,
    height: 10,
    backgroundColor: Palette.border,
    marginHorizontal: 8,
  },
  floorVacantText: {
    fontSize: 11,
    fontWeight: '600',
    color: Palette.text,
    lineHeight: 14,
  },
  roomTypeItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
  },
  roomTypeLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  roomTypeTitle: {
    fontSize: Typography.fontSize.md,
    fontWeight: '700',
    color: Palette.text,
    marginBottom: 3,
  },
  roomTypeSubtitle: {
    fontSize: Typography.fontSize.sm,
    color: Palette.textSecondary,
    fontWeight: '500',
  },
  emptyCard: {
    backgroundColor: Palette.surface,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: Palette.border,
    paddingVertical: 40,
    paddingHorizontal: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyCardTitle: {
    fontSize: Typography.fontSize.md,
    fontWeight: '700',
    color: Palette.text,
    marginTop: 10,
    marginBottom: 4,
  },
  emptyCardSub: {
    fontSize: Typography.fontSize.sm,
    color: Palette.textSecondary,
    textAlign: 'center',
  },
  filterRow: {
    flexDirection: 'row',
    marginBottom: 18,
    gap: 8,
  },
  filterPill: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: Radius.pill,
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.border,
  },
  filterPillActive: {
    backgroundColor: Palette.primary,
    borderColor: Palette.primary,
  },
  filterPillText: {
    fontSize: Typography.fontSize.sm,
    fontWeight: '600',
    color: Palette.text,
  },
  filterPillTextActive: {
    color: Palette.onPrimary,
    fontWeight: '700',
  },
  roomsCard: {
    backgroundColor: Palette.surface,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: Palette.border,
    paddingHorizontal: 16,
    paddingVertical: 6,
  },
  roomItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 14,
  },
  roomInfo: {
    flex: 1,
    paddingRight: 8,
  },
  roomNumberText: {
    fontSize: Typography.fontSize.md,
    fontWeight: '700',
    color: Palette.text,
    marginBottom: 3,
  },
  tenantInfoText: {
    fontSize: Typography.fontSize.sm,
    color: Palette.textSecondary,
    fontWeight: '500',
  },
  roomRight: {
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  statusBadge: {
    paddingVertical: 2,
  },
  statusBadgeText: {
    fontSize: Typography.fontSize.caption,
    fontWeight: '700',
  },
  occupiedText: {
    color: Palette.status.occupied.text,
  },
  rentDueText: {
    color: Palette.status.due.text,
  },
  vacantText: {
    color: Palette.status.vacant.text,
  },
  divider: {
    height: 1,
    backgroundColor: Palette.divider,
  },
  expandedRoomBox: {
    backgroundColor: Palette.tint,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: 14,
    marginVertical: 8,
  },
  expandedHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  expandedSpecsBlock: {
    borderTopWidth: 1,
    borderTopColor: Palette.divider,
    paddingTop: 10,
    gap: 8,
    marginBottom: 14,
  },
  expandedSpecRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  expandedSpecLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  expandedSpecLabel: {
    fontSize: Typography.fontSize.sm,
    color: Palette.textSecondary,
    fontWeight: '500',
  },
  expandedSpecValue: {
    fontSize: Typography.fontSize.sm,
    color: Palette.text,
    fontWeight: '700',
  },
  expandedActionsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  expandedSecondaryBtn: {
    flex: 1,
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: 5,
    paddingVertical: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  expandedSecondaryBtnText: {
    fontSize: Typography.fontSize.sm,
    fontWeight: '700',
    color: Palette.accentText,
  },
  expandedPrimaryBtn: {
    flex: 1,
    backgroundColor: Palette.primary,
    borderRadius: 5,
    paddingVertical: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  expandedPrimaryBtnText: {
    fontSize: Typography.fontSize.sm,
    fontWeight: '700',
    color: Palette.onPrimary,
  },
  detailsCard: {
    backgroundColor: Palette.surface,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: 16,
    marginBottom: 14,
  },
  detailsBannerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 12,
    marginBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: Palette.divider,
  },
  detailsBannerSub: {
    fontSize: Typography.fontSize.sm,
    color: Palette.textSecondary,
    fontWeight: '500',
  },
  financialRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 14,
  },
  financialBox: {
    flex: 1,
    backgroundColor: Palette.tint,
    borderRadius: 5,
    padding: 12,
    borderWidth: 1,
    borderColor: Palette.border,
  },
  finLabel: {
    fontSize: Typography.fontSize.caption,
    color: Palette.textSecondary,
    fontWeight: '500',
    marginBottom: 3,
  },
  finValue: {
    fontSize: Typography.fontSize.md,
    fontWeight: '800',
    color: Palette.text,
  },
  financialEditCard: {
    backgroundColor: Palette.tint,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: Palette.accentText,
    padding: 14,
    marginBottom: 14,
  },
  financialEditHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  financialEditTitle: {
    fontSize: Typography.fontSize.sm,
    fontWeight: '700',
    color: Palette.accentText,
  },
  financialEditRow: {
    flexDirection: 'row',
    gap: 12,
  },
  financialEditCol: {
    flex: 1,
  },
  finInputLabel: {
    fontSize: Typography.fontSize.caption,
    fontWeight: '600',
    color: Palette.textSecondary,
    marginBottom: 4,
  },
  financialInput: {
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: 5,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: Typography.fontSize.base,
    fontWeight: '700',
    color: Palette.text,
  },
  financialEditActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 12,
  },
  financialCancelBtn: {
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: Palette.border,
    backgroundColor: Palette.surface,
  },
  financialCancelText: {
    fontSize: Typography.fontSize.caption,
    fontWeight: '600',
    color: Palette.textSecondary,
  },
  financialSaveBtn: {
    paddingVertical: 8,
    paddingHorizontal: 18,
    borderRadius: 5,
    backgroundColor: Palette.primary,
  },
  financialSaveText: {
    fontSize: Typography.fontSize.caption,
    fontWeight: '700',
    color: Palette.onPrimary,
  },
  specGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 14,
  },
  specTile: {
    width: '48%',
    backgroundColor: Palette.tint,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: 12,
  },
  specTileTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 4,
  },
  specTileLabel: {
    fontSize: Typography.fontSize.caption,
    color: Palette.textSecondary,
    fontWeight: '600',
  },
  specTileValue: {
    fontSize: Typography.fontSize.base,
    color: Palette.text,
    fontWeight: '700',
  },
  detailMetaList: {
    borderTopWidth: 1,
    borderTopColor: Palette.divider,
  },
  detailMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 11,
  },
  detailMetaLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  detailMetaLabel: {
    fontSize: Typography.fontSize.sm,
    color: Palette.textSecondary,
    fontWeight: '500',
  },
  detailMetaValue: {
    fontSize: Typography.fontSize.sm,
    color: Palette.text,
    fontWeight: '700',
  },
  cardHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  cardHeaderTitle: {
    fontSize: Typography.fontSize.caption,
    fontWeight: '700',
    color: Palette.accentText,
    letterSpacing: 0.8,
  },
  cardHeaderCount: {
    fontSize: Typography.fontSize.caption,
    fontWeight: '600',
    color: Palette.textSecondary,
  },
  furnitureGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  furnitureChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Palette.tint,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  furnitureChipText: {
    fontSize: Typography.fontSize.sm,
    color: Palette.text,
    fontWeight: '600',
  },
  emptyMembersCard: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Palette.tint,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: Palette.border,
    paddingVertical: 22,
    paddingHorizontal: 16,
  },
  emptyMembersTitle: {
    fontSize: Typography.fontSize.base,
    fontWeight: '700',
    color: Palette.text,
    marginTop: 8,
    marginBottom: 4,
  },
  emptyMembersSub: {
    fontSize: Typography.fontSize.caption,
    color: Palette.textSecondary,
    textAlign: 'center',
    marginBottom: 14,
  },
  assignResidentBtn: {
    backgroundColor: Palette.primary,
    paddingHorizontal: 18,
    paddingVertical: 9,
    borderRadius: 5,
  },
  assignResidentBtnText: {
    color: Palette.onPrimary,
    fontSize: Typography.fontSize.sm,
    fontWeight: '700',
  },
  memberCard: {
    backgroundColor: Palette.tint,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: 12,
    marginBottom: 10,
  },
  memberTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  memberAvatarCircle: {
    width: 44,
    height: 44,
    borderRadius: Radius.pill,
    backgroundColor: Palette.iconBg,
    borderWidth: 1,
    borderColor: Palette.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
    overflow: 'hidden',
  },
  memberAvatarInitial: {
    fontSize: Typography.fontSize.md,
    fontWeight: '700',
    color: Palette.accentText,
  },
  memberAvatarImage: {
    width: '100%',
    height: '100%',
    borderRadius: Radius.pill,
  },
  memberInfoCol: {
    flex: 1,
    paddingRight: 8,
  },
  memberName: {
    fontSize: Typography.fontSize.base,
    fontWeight: '700',
    color: Palette.text,
  },
  memberRole: {
    fontSize: Typography.fontSize.caption,
    color: Palette.textSecondary,
    marginTop: 2,
  },
  memberPhone: {
    fontSize: Typography.fontSize.caption,
    color: Palette.textSecondary,
    marginTop: 2,
    fontWeight: '500',
  },
  memberDocPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 6,
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: 5,
    paddingHorizontal: 8,
    paddingVertical: 4,
    alignSelf: 'flex-start',
  },
  memberDocPillText: {
    fontSize: Typography.fontSize.caption,
    color: Palette.text,
    fontWeight: '600',
  },
  memberActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  memberCallBtn: {
    padding: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  memberDeleteBtn: {
    padding: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bottomActionsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  deleteRoomButton: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 13,
    borderRadius: 5,
    backgroundColor: Palette.status.overdue.bg,
    borderWidth: 1,
    borderColor: Palette.border,
  },
  deleteRoomButtonText: {
    fontSize: Typography.fontSize.sm,
    fontWeight: '700',
    color: Palette.status.overdue.text,
  },
  primaryFooterBtn: {
    flex: 1.4,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 13,
    borderRadius: 5,
    backgroundColor: Palette.primary,
  },
  primaryFooterBtnText: {
    fontSize: Typography.fontSize.sm,
    fontWeight: '700',
    color: Palette.onPrimary,
  },
  bookRoomBanner: {
    backgroundColor: Palette.surface,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: 14,
    marginBottom: 14,
  },
  bookRoomBannerTitle: {
    fontSize: Typography.fontSize.md,
    fontWeight: '700',
    color: Palette.text,
    marginBottom: 3,
  },
  bookRoomBannerSub: {
    fontSize: Typography.fontSize.sm,
    color: Palette.textSecondary,
    fontWeight: '500',
  },
  bookRoomPriceRow: {
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: Palette.divider,
  },
  bookRoomPriceText: {
    fontSize: Typography.fontSize.sm,
    fontWeight: '700',
    color: Palette.accentText,
  },
  inputLabel: {
    fontSize: Typography.fontSize.sm,
    fontWeight: '600',
    color: Palette.text,
    marginBottom: 6,
    marginTop: 10,
  },
  bookingTypeRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 16,
  },
  bookingTypeCard: {
    flex: 1,
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: 5,
    padding: 12,
  },
  bookingTypeCardActive: {
    backgroundColor: Palette.primary,
    borderColor: Palette.primary,
  },
  bookingTypeTitle: {
    fontSize: Typography.fontSize.md,
    fontWeight: '700',
    color: Palette.text,
    marginBottom: 4,
  },
  bookingTypeTitleActive: {
    color: Palette.onPrimary,
  },
  bookingTypeSub: {
    fontSize: Typography.fontSize.caption,
    color: Palette.textSecondary,
    fontWeight: '500',
  },
  bookingTypeSubActive: {
    color: Palette.onPrimary,
  },
  memberFormCard: {
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: 5,
    padding: 16,
    marginBottom: 14,
  },
  memberFormHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: 10,
    marginBottom: 4,
    borderBottomWidth: 1,
    borderBottomColor: Palette.divider,
  },
  memberFormBadgeText: {
    fontSize: Typography.fontSize.caption,
    fontWeight: '700',
    color: Palette.accentText,
  },
  memberFormTitle: {
    fontSize: Typography.fontSize.sm,
    fontWeight: '600',
    color: Palette.textSecondary,
  },
  inputField: {
    backgroundColor: Palette.background,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: 5,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: Typography.fontSize.base,
    color: Palette.text,
  },
  uploadBox: {
    borderWidth: 1.5,
    borderColor: Palette.border,
    borderStyle: 'dashed',
    borderRadius: 5,
    padding: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Palette.tint,
    marginTop: 2,
  },
  uploadBoxText: {
    fontSize: Typography.fontSize.sm,
    fontWeight: '700',
    color: Palette.accentText,
    marginTop: 6,
  },
  uploadBoxSub: {
    fontSize: Typography.fontSize.caption,
    color: Palette.textSecondary,
    marginTop: 2,
  },
  changeDocumentText: {
    fontSize: Typography.fontSize.caption,
    color: Palette.accentText,
    fontWeight: '600',
    marginTop: 2,
  },
  uploadedDocContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Palette.tint,
    borderRadius: 5,
    padding: 12,
    marginTop: 2,
    borderWidth: 1,
    borderColor: Palette.border,
    gap: 10,
  },
  docIconBox: {
    width: 38,
    height: 38,
    borderRadius: 5,
    backgroundColor: Palette.iconBg,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: Palette.border,
  },
  docFileName: {
    fontSize: Typography.fontSize.sm,
    fontWeight: '700',
    color: Palette.text,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Palette.status.overdue.bg,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: 5,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 12,
  },
  errorBannerText: {
    flex: 1,
    fontSize: Typography.fontSize.sm,
    color: Palette.status.overdue.text,
    fontWeight: '600',
  },
  submitBookingBtn: {
    backgroundColor: Palette.primary,
    borderRadius: 5,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
    marginBottom: 12,
  },
  submitBookingBtnText: {
    color: Palette.onPrimary,
    fontSize: Typography.fontSize.md,
    fontWeight: '700',
  },
  centerModalOverlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  centerModalBackdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: Palette.backdrop,
  },
  receiptModalCard: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: Palette.surface,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: 22,
    alignItems: 'center',
  },
  receiptCloseBtn: {
    position: 'absolute',
    top: 14,
    right: 14,
    width: 32,
    height: 32,
    borderRadius: Radius.pill,
    backgroundColor: Palette.background,
    borderWidth: 1,
    borderColor: Palette.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  receiptSuccessCircle: {
    width: 56,
    height: 56,
    borderRadius: Radius.pill,
    backgroundColor: Palette.status.occupied.text,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
    marginTop: 6,
  },
  receiptTitle: {
    fontSize: Typography.fontSize.lg,
    fontWeight: '700',
    color: Palette.text,
    marginBottom: 6,
  },
  receiptMessage: {
    fontSize: Typography.fontSize.sm,
    color: Palette.textSecondary,
    textAlign: 'center',
    marginBottom: 16,
  },
  receiptSummaryBox: {
    width: '100%',
    backgroundColor: Palette.status.occupied.bg,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: 14,
    gap: 8,
    marginBottom: 18,
  },
  receiptSummaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
  },
  receiptSummaryLabel: {
    fontSize: Typography.fontSize.sm,
    color: Palette.textSecondary,
    fontWeight: '500',
  },
  receiptSummaryValue: {
    flex: 1,
    textAlign: 'right',
    fontSize: Typography.fontSize.sm,
    color: Palette.text,
    fontWeight: '700',
  },
  receiptDoneBtn: {
    width: '100%',
    backgroundColor: Palette.primary,
    borderRadius: 5,
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  receiptDoneBtnText: {
    color: Palette.onPrimary,
    fontSize: Typography.fontSize.md,
    fontWeight: '700',
  },
  confirmModalCard: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: Palette.surface,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: 20,
  },
  confirmModalTitle: {
    fontSize: Typography.fontSize.lg,
    fontWeight: '700',
    color: Palette.text,
    marginBottom: 8,
  },
  confirmModalMessage: {
    fontSize: Typography.fontSize.sm,
    color: Palette.textSecondary,
    marginBottom: 18,
    lineHeight: Typography.lineHeight.sm,
  },
  confirmModalActions: {
    flexDirection: 'row',
    gap: 10,
  },
  confirmCancelBtn: {
    flex: 1,
    backgroundColor: Palette.background,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: 5,
    paddingVertical: 11,
    alignItems: 'center',
  },
  confirmCancelText: {
    fontSize: Typography.fontSize.sm,
    fontWeight: '700',
    color: Palette.textSecondary,
  },
  confirmDangerBtn: {
    flex: 1,
    backgroundColor: Palette.status.overdue.text,
    borderRadius: 5,
    paddingVertical: 11,
    alignItems: 'center',
  },
  confirmDangerText: {
    fontSize: Typography.fontSize.sm,
    fontWeight: '700',
    color: Palette.onPrimary,
  },
  csvHeroActionBtn: {
    backgroundColor: Palette.primary,
    borderRadius: 5,
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  csvHeroActionBtnText: {
    fontSize: Typography.fontSize.md,
    fontWeight: '700',
    color: Palette.onPrimary,
  },
  emptyCsvBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 14,
    backgroundColor: Palette.primary,
    borderRadius: 5,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  emptyCsvBtnText: {
    fontSize: Typography.fontSize.sm,
    fontWeight: '700',
    color: Palette.onPrimary,
  },
  csvModalCard: {
    width: '100%',
    maxWidth: 460,
    maxHeight: '86%',
    backgroundColor: Palette.surface,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: 18,
  },
  csvModalHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  csvModalTitle: {
    fontSize: Typography.fontSize.lg,
    fontWeight: '800',
    color: Palette.text,
  },
  csvModalSub: {
    fontSize: Typography.fontSize.caption,
    color: Palette.textSecondary,
    marginTop: 2,
  },
  csvCloseBtn: {
    width: 30,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  csvModalBody: {
    maxHeight: 420,
  },
  csvFormatBox: {
    backgroundColor: Palette.tint,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: 5,
    padding: 10,
    marginBottom: 12,
  },
  csvFormatHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  csvFormatTitle: {
    fontSize: 10,
    fontWeight: '800',
    color: Palette.accentText,
    letterSpacing: 0.4,
  },
  csvSampleLink: {
    fontSize: Typography.fontSize.caption,
    fontWeight: '700',
    color: Palette.primary,
  },
  csvFormatCols: {
    fontSize: Typography.fontSize.caption,
    color: Palette.textSecondary,
    lineHeight: 16,
  },
  csvPickBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: Palette.border,
    backgroundColor: Palette.background,
    borderRadius: 5,
    padding: 12,
    marginBottom: 12,
  },
  csvPickBtnTitle: {
    fontSize: Typography.fontSize.sm,
    fontWeight: '700',
    color: Palette.text,
  },
  csvPickBtnSub: {
    fontSize: Typography.fontSize.caption,
    color: Palette.textSecondary,
    marginTop: 2,
  },
  csvPreviewSection: {
    gap: 10,
    marginBottom: 8,
  },
  csvStatsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  csvStatChip: {
    flex: 1,
    backgroundColor: Palette.background,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: 5,
    paddingVertical: 8,
    alignItems: 'center',
  },
  csvStatChipValue: {
    fontSize: Typography.fontSize.md,
    fontWeight: '800',
    color: Palette.primary,
  },
  csvStatChipLabel: {
    fontSize: Typography.fontSize.caption,
    color: Palette.textSecondary,
    fontWeight: '600',
  },
  csvUpdateToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Palette.background,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: 5,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  csvUpdateToggleTitle: {
    fontSize: Typography.fontSize.sm,
    fontWeight: '700',
    color: Palette.text,
  },
  csvUpdateToggleSub: {
    fontSize: Typography.fontSize.caption,
    color: Palette.textSecondary,
    marginTop: 2,
  },
  csvListBox: {
    backgroundColor: Palette.background,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: 5,
    padding: 10,
    gap: 8,
  },
  csvListHeading: {
    fontSize: 10,
    fontWeight: '800',
    color: Palette.textSecondary,
    letterSpacing: 0.4,
  },
  csvListRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: Palette.divider,
  },
  csvListRoomTitle: {
    fontSize: Typography.fontSize.sm,
    fontWeight: '700',
    color: Palette.text,
  },
  csvListRoomMeta: {
    fontSize: Typography.fontSize.caption,
    color: Palette.textSecondary,
    marginTop: 1,
  },
  csvRowBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radius.pill,
  },
  csvRowBadgeNew: {
    backgroundColor: Palette.status.occupied.bg,
  },
  csvRowBadgeUpdate: {
    backgroundColor: Palette.tint,
  },
  csvRowBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  csvRowBadgeTextNew: {
    color: Palette.status.occupied.text,
  },
  csvRowBadgeTextUpdate: {
    color: Palette.accentText,
  },
  csvMoreText: {
    fontSize: Typography.fontSize.caption,
    color: Palette.textSecondary,
    fontWeight: '600',
    textAlign: 'center',
    paddingTop: 4,
  },
  csvErrorListBox: {
    backgroundColor: Palette.status.overdue.bg,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: 5,
    padding: 10,
    gap: 4,
  },
  csvErrorListHeading: {
    fontSize: 10,
    fontWeight: '800',
    color: Palette.status.overdue.text,
    letterSpacing: 0.4,
    marginBottom: 2,
  },
  csvErrorItemText: {
    fontSize: Typography.fontSize.caption,
    color: Palette.status.overdue.text,
  },
  csvModalActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 14,
  },
  csvImportBtn: {
    flex: 1,
    backgroundColor: Palette.primary,
    borderRadius: 5,
    paddingVertical: 11,
    alignItems: 'center',
  },
  csvImportBtnDisabled: {
    opacity: 0.45,
  },
  csvImportBtnText: {
    fontSize: Typography.fontSize.sm,
    fontWeight: '700',
    color: Palette.onPrimary,
  },
});
