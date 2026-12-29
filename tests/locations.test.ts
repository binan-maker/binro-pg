import {
  INDIA_LOCATION_METADATA,
  INDIA_STATES,
  SUPPORTED_COUNTRY_CODE,
  SUPPORTED_COUNTRY_NAME,
  findCanonicalCityInState,
  getAllIndianStates,
  getCitiesForState,
  getIndianStateByCode,
  getIndianStateByName,
  isCityInState,
  searchCitiesForState,
  searchIndianStates,
} from '../src/lib/locations';

type TestCase = {
  name: string;
  run: () => void;
};

const tests: TestCase[] = [];

function test(name: string, run: () => void) {
  tests.push({ name, run });
}

function assertEqual<T>(actual: T, expected: T, message?: string) {
  if (!Object.is(actual, expected)) {
    throw new Error(
      `${message ?? 'Assertion failed'}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`
    );
  }
}

function assertTrue(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(message);
  }
}

test('supported country defaults to India (IN)', () => {
  assertEqual(SUPPORTED_COUNTRY_NAME, 'India');
  assertEqual(SUPPORTED_COUNTRY_CODE, 'IN');
  assertEqual(INDIA_LOCATION_METADATA.country, 'India');
  assertEqual(INDIA_LOCATION_METADATA.countryCode, 'IN');
  assertTrue(INDIA_LOCATION_METADATA.officialPortal.includes('lgdirectory.gov.in'), 'Expected LGD portal URL');
  assertTrue(INDIA_LOCATION_METADATA.snapshotDate.length > 0, 'Expected snapshot date');
});

test('includes all 28 Indian states and 8 Union Territories with no duplicates', () => {
  const all = getAllIndianStates();
  assertEqual(all.length, 36, 'Total states + UTs');
  assertEqual(all.length, INDIA_STATES.length);

  const states = all.filter((s) => s.type === 'State');
  const uts = all.filter((s) => s.type === 'UT');
  assertEqual(states.length, 28, 'States count');
  assertEqual(uts.length, 8, 'UTs count');

  const codes = new Set<string>();
  const names = new Set<string>();
  for (const item of all) {
    assertTrue(item.code.trim().length > 0, `Empty code for ${item.name}`);
    assertTrue(item.name.trim().length > 0, `Empty name for code ${item.code}`);
    assertTrue(!codes.has(item.code), `Duplicate state code: ${item.code}`);
    assertTrue(!names.has(item.name.toLowerCase()), `Duplicate state name: ${item.name}`);
    codes.add(item.code);
    names.add(item.name.toLowerCase());
  }
});

test('uses official LGD state codes and standardized English names', () => {
  assertEqual(getIndianStateByCode('32')?.name, 'Kerala');
  assertEqual(getIndianStateByCode('29')?.name, 'Karnataka');
  assertEqual(getIndianStateByCode('27')?.name, 'Maharashtra');
  assertEqual(getIndianStateByCode('33')?.name, 'Tamil Nadu');
  assertEqual(getIndianStateByCode('36')?.name, 'Telangana');
  assertEqual(getIndianStateByCode('7')?.name, 'Delhi');
  assertEqual(getIndianStateByCode('37')?.name, 'Ladakh');
  assertEqual(getIndianStateByCode('31')?.name, 'Lakshadweep');
  assertEqual(getIndianStateByCode('35')?.name, 'Andaman and Nicobar Islands');
  assertEqual(getIndianStateByCode('1')?.name, 'Jammu and Kashmir');
  assertEqual(getIndianStateByCode('38')?.name, 'Dadra and Nagar Haveli and Daman and Diu');
  assertEqual(getIndianStateByName('  kerala  ')?.code, '32');
  assertEqual(getIndianStateByCode('999'), null);
});

test('every state/UT has non-empty, unique, boilerplate-free city/town lists', () => {
  const boilerplateRegex =
    /municipal|muncipal|nagar\s+(panchayat|palika|parishad|nigam)|town\s+(council|committee)|city\s+corporation|\(gba\)|\(np\)|\(m corp/i;

  let totalCities = 0;
  for (const state of getAllIndianStates()) {
    const cities = getCitiesForState(state.code);
    assertTrue(cities.length > 0, `Expected at least 1 city for ${state.name} (${state.code})`);

    const seen = new Set<string>();
    for (const city of cities) {
      assertTrue(city.trim().length > 0, `Empty city in ${state.name}`);
      const key = city.toLowerCase();
      assertTrue(!seen.has(key), `Duplicate city "${city}" in ${state.name}`);
      assertTrue(!boilerplateRegex.test(city), `Unexpected municipal boilerplate in "${city}" (${state.name})`);
      seen.add(key);
    }
    totalCities += cities.length;
  }

  assertEqual(totalCities, INDIA_LOCATION_METADATA.counts.uniqueCityTownEntries);
  assertTrue(totalCities >= 4500, `Expected comprehensive ULB dataset (>=4500), got ${totalCities}`);
});

test('major metros, Kerala ULBs, and UT capitals are present under their correct states', () => {
  assertTrue(isCityInState('32', 'Kochi'), 'Kochi in Kerala');
  assertTrue(isCityInState('32', 'Kozhikode'), 'Kozhikode in Kerala');
  assertTrue(isCityInState('32', 'Thiruvananthapuram'), 'Thiruvananthapuram in Kerala');
  assertTrue(isCityInState('32', 'Thrissur'), 'Thrissur in Kerala');
  assertTrue(isCityInState('32', 'Aluva'), 'Aluva in Kerala');
  assertEqual(isCityInState('32', 'Bengaluru'), false);

  assertTrue(isCityInState('29', 'Bengaluru'), 'Bengaluru in Karnataka');
  assertTrue(isCityInState('29', 'Mysuru'), 'Mysuru in Karnataka');
  assertTrue(isCityInState('27', 'Mumbai'), 'Mumbai in Maharashtra');
  assertTrue(isCityInState('27', 'Pune'), 'Pune in Maharashtra');
  assertTrue(isCityInState('33', 'Chennai'), 'Chennai in Tamil Nadu');
  assertTrue(isCityInState('36', 'Hyderabad'), 'Hyderabad in Telangana');
  assertTrue(isCityInState('19', 'Kolkata'), 'Kolkata in West Bengal');
  assertTrue(isCityInState('24', 'Ahmedabad'), 'Ahmedabad in Gujarat');
  assertTrue(isCityInState('7', 'New Delhi'), 'New Delhi in Delhi');
  assertTrue(isCityInState('7', 'Delhi'), 'Delhi in Delhi');
  assertTrue(isCityInState('31', 'Kavaratti'), 'Kavaratti in Lakshadweep');
  assertTrue(isCityInState('37', 'Leh'), 'Leh in Ladakh');
  assertTrue(isCityInState('37', 'Kargil'), 'Kargil in Ladakh');
  assertTrue(isCityInState('35', 'Port Blair'), 'Port Blair in Andaman & Nicobar');
  assertTrue(isCityInState('38', 'Silvassa'), 'Silvassa in DNH&DD');
  assertTrue(isCityInState('38', 'Daman'), 'Daman in DNH&DD');
  assertTrue(isCityInState('38', 'Diu'), 'Diu in DNH&DD');

  assertEqual(findCanonicalCityInState('32', '  kochi '), 'Kochi');
  assertEqual(findCanonicalCityInState('29', 'BENGALURU'), 'Bengaluru');
  assertEqual(findCanonicalCityInState('999', 'Kochi'), null);
});

test('searchIndianStates is case-insensitive, trims whitespace, and ranks prefix matches first', () => {
  assertEqual(searchIndianStates('   ').length, 36);
  const keralaMatches = searchIndianStates('  ker ');
  assertEqual(keralaMatches.length, 1);
  assertEqual(keralaMatches[0].name, 'Kerala');

  const pradeshMatches = searchIndianStates('pradesh');
  assertTrue(pradeshMatches.length >= 4, 'Expected Andhra, Arunachal, Himachal, Madhya, Uttar Pradesh');

  const karMatches = searchIndianStates('kar');
  assertEqual(karMatches[0].name, 'Karnataka');

  assertEqual(searchIndianStates('nonexistentstatexyz').length, 0);
});

test('searchCitiesForState changes results by state and supports case-insensitive partial search', () => {
  const keralaKochi = searchCitiesForState('32', '  koc ');
  assertEqual(keralaKochi.includes('Kochi'), true);

  const karnatakaKochi = searchCitiesForState('29', 'kochi');
  assertEqual(karnatakaKochi.length, 0);

  const upCount = getCitiesForState('9').length;
  assertTrue(upCount > 500, 'Expected UP to have >500 ULBs');
  assertEqual(searchCitiesForState('9', 'luck').includes('Lucknow'), true);
  assertEqual(searchCitiesForState('9', 'notacityxyz').length, 0);
  assertEqual(searchCitiesForState('', 'kochi').length, 0);
});

let passed = 0;
for (const tc of tests) {
  tc.run();
  passed += 1;
}
console.log(`locations.test.ts: ${passed}/${tests.length} passed`);
