import indiaLocationsData from '@/data/india-locations.json';

export const SUPPORTED_COUNTRY_CODE = 'IN' as const;
export const SUPPORTED_COUNTRY_NAME = 'India' as const;
export const SUPPORTED_COUNTRY_FLAG = '🇮🇳' as const;

export const OTHER_CITY_OPTION = '__OTHER__' as const;
export const OTHER_CITY_LABEL = 'Other' as const;

export type CountryOption = {
  code: string;
  name: string;
  flag: string;
};

export const SUPPORTED_COUNTRY: CountryOption = {
  code: SUPPORTED_COUNTRY_CODE,
  name: SUPPORTED_COUNTRY_NAME,
  flag: SUPPORTED_COUNTRY_FLAG,
};

export type AdministrativeDivisionType = 'State' | 'UT';

export type LocationState = {
  code: string;
  name: string;
  type: AdministrativeDivisionType;
};

export type LocationDatasetMetadata = {
  country: string;
  countryCode: string;
  source: string;
  officialPortal: string;
  dataGovCatalog: string;
  archiveSource: string;
  snapshotDate: string;
  syncedAt: string;
  stateCodeFormat: string;
  counts: {
    states: number;
    unionTerritories: number;
    totalStatesAndUTs: number;
    rawUrbanLocalBodies: number;
    uniqueCityTownEntries: number;
  };
  notes: readonly string[];
};

type RawIndiaLocationsDataset = {
  metadata: LocationDatasetMetadata;
  states: LocationState[];
  citiesByState: Record<string, string[]>;
};

const dataset = indiaLocationsData as RawIndiaLocationsDataset;

export const INDIA_LOCATION_METADATA: LocationDatasetMetadata = dataset.metadata;

export const INDIA_STATES: readonly LocationState[] = dataset.states;

const STATE_BY_CODE = new Map<string, LocationState>(
  INDIA_STATES.map((state) => [state.code, state])
);

const STATE_BY_NAME_LOWER = new Map<string, LocationState>(
  INDIA_STATES.map((state) => [state.name.toLowerCase(), state])
);

const CITIES_BY_STATE: ReadonlyMap<string, readonly string[]> = new Map(
  Object.entries(dataset.citiesByState)
);

type IndexedStateEntry = {
  readonly state: LocationState;
  readonly lowerName: string;
};

type IndexedCityEntry = {
  readonly name: string;
  readonly lowerName: string;
};

// Precomputed once for the 36 States/UTs.
const INDEXED_STATES: readonly IndexedStateEntry[] = INDIA_STATES.map((state) => ({
  state,
  lowerName: state.name.toLowerCase(),
}));

// Built lazily per state only when that state's cities are opened or searched,
// avoiding upfront processing of all 5,013 cities across India.
const CITY_SEARCH_INDEX_BY_STATE = new Map<string, readonly IndexedCityEntry[]>();

function getOrBuildCitySearchIndex(stateCode: string): readonly IndexedCityEntry[] {
  const cached = CITY_SEARCH_INDEX_BY_STATE.get(stateCode);
  if (cached) {
    return cached;
  }
  const cities = CITIES_BY_STATE.get(stateCode);
  if (!cities || cities.length === 0) {
    return [];
  }
  const indexed: IndexedCityEntry[] = new Array(cities.length);
  for (let i = 0; i < cities.length; i += 1) {
    const name = cities[i];
    indexed[i] = { name, lowerName: name.toLowerCase() };
  }
  CITY_SEARCH_INDEX_BY_STATE.set(stateCode, indexed);
  return indexed;
}

const CITY_LOOKUP_BY_STATE: ReadonlyMap<string, ReadonlyMap<string, string>> = new Map(
  Object.entries(dataset.citiesByState).map(([stateCode, cities]) => [
    stateCode,
    new Map(cities.map((city) => [city.toLowerCase(), city])),
  ])
);

function normalizeQuery(query: string): string {
  return query.trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Returns all 28 Indian states and 8 Union Territories with official LGD codes.
 */
export function getAllIndianStates(): readonly LocationState[] {
  return INDIA_STATES;
}

/**
 * Looks up a verified Indian state or UT by its official LGD state code.
 */
export function getIndianStateByCode(stateCode: string | null | undefined): LocationState | null {
  const code = stateCode?.trim();
  if (!code) {
    return null;
  }
  return STATE_BY_CODE.get(code) ?? null;
}

/**
 * Looks up a verified Indian state or UT by its standardized English name (case-insensitive).
 */
export function getIndianStateByName(name: string | null | undefined): LocationState | null {
  const normalized = normalizeQuery(name ?? '');
  if (!normalized) {
    return null;
  }
  return STATE_BY_NAME_LOWER.get(normalized) ?? null;
}

/**
 * Lazily warms the normalized search index for a single state.
 * Safe to call when a state is selected or before typing in City search.
 */
export function warmCitiesIndexForState(stateCode: string | null | undefined): void {
  const code = stateCode?.trim();
  if (!code) {
    return;
  }
  getOrBuildCitySearchIndex(code);
}

/**
 * Filters Indian states and UTs by case-insensitive partial match.
 * Prefix matches are prioritized ahead of substring matches.
 */
export function searchIndianStates(query: string): readonly LocationState[] {
  const normalized = normalizeQuery(query);
  if (!normalized) {
    return INDIA_STATES;
  }

  const prefixMatches: LocationState[] = [];
  const partialMatches: LocationState[] = [];

  for (let i = 0; i < INDEXED_STATES.length; i += 1) {
    const entry = INDEXED_STATES[i];
    if (entry.lowerName.startsWith(normalized)) {
      prefixMatches.push(entry.state);
    } else if (entry.lowerName.includes(normalized)) {
      partialMatches.push(entry.state);
    }
  }

  return [...prefixMatches, ...partialMatches];
}

/**
 * Returns the deduplicated list of verified city/town entries (from LGD ULBs)
 * for the given LGD state code.
 */
export function getCitiesForState(stateCode: string | null | undefined): readonly string[] {
  const code = stateCode?.trim();
  if (!code) {
    return [];
  }
  return CITIES_BY_STATE.get(code) ?? [];
}

/**
 * Searches cities/towns belonging to the given LGD state code.
 * Case-insensitive, trimmed, partial matching, prefix matches ranked first.
 */
export function searchCitiesForState(
  stateCode: string | null | undefined,
  query: string
): readonly string[] {
  const code = stateCode?.trim();
  if (!code) {
    return [];
  }

  const cities = CITIES_BY_STATE.get(code);
  if (!cities || cities.length === 0) {
    return [];
  }

  const normalized = normalizeQuery(query);
  if (!normalized) {
    return cities;
  }

  const indexed = getOrBuildCitySearchIndex(code);
  const prefixMatches: string[] = [];
  const partialMatches: string[] = [];

  for (let i = 0; i < indexed.length; i += 1) {
    const entry = indexed[i];
    if (entry.lowerName.startsWith(normalized)) {
      prefixMatches.push(entry.name);
    } else if (entry.lowerName.includes(normalized)) {
      partialMatches.push(entry.name);
    }
  }

  return [...prefixMatches, ...partialMatches];
}

/**
 * Finds the canonical city/town display name within a state's verified dataset.
 * Returns null if the city does not exist in that state's list.
 */
export function findCanonicalCityInState(
  stateCode: string | null | undefined,
  cityName: string | null | undefined
): string | null {
  const code = stateCode?.trim();
  const normalized = normalizeQuery(cityName ?? '');
  if (!code || !normalized) {
    return null;
  }
  return CITY_LOOKUP_BY_STATE.get(code)?.get(normalized) ?? null;
}

/**
 * Returns true if the given city/town name exists in the selected state's verified list.
 */
export function isCityInState(
  stateCode: string | null | undefined,
  cityName: string | null | undefined
): boolean {
  return findCanonicalCityInState(stateCode, cityName) !== null;
}
