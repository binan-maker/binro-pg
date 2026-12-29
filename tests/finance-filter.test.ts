import { MOCK_FINANCIAL_RECORDS } from '../src/data/mock-home-data';
import type { FinanceSection } from '../src/types/home';
import { computeFinanceMetrics, filterFinanceCardsByCategory } from '../src/utils/finance';

const SAMPLE_CARDS: readonly { key: string; section: FinanceSection }[] = [
  { key: 'thisMonthDue', section: 'due' },
  { key: 'previousMonthDue', section: 'due' },
  { key: 'totalDue', section: 'due' },
  { key: 'todayCollection', section: 'collection' },
  { key: 'thisMonthCollection', section: 'collection' },
  { key: 'previousMonthCollection', section: 'collection' },
  { key: 'totalCollection', section: 'collection' },
  { key: 'thisMonthExpenses', section: 'expenses' },
  { key: 'previousMonthExpenses', section: 'expenses' },
  { key: 'totalExpenses', section: 'expenses' },
];

let passed = 0;

function assertEqual<T>(actual: T, expected: T, message?: string) {
  if (!Object.is(actual, expected)) {
    throw new Error(
      `${message ?? 'Assertion failed'}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`
    );
  }
}

function assertDeepEqual(actual: unknown, expected: unknown, message?: string) {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a !== b) {
    throw new Error(`${message ?? 'Assertion failed'}: expected ${b}, got ${a}`);
  }
}

function assertOk(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(message);
  }
}

function test(name: string, fn: () => void) {
  try {
    fn();
    passed += 1;
  } catch (error) {
    throw new Error(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

test('selecting due returns only due cards', () => {
  const result = filterFinanceCardsByCategory(SAMPLE_CARDS, 'due');
  assertEqual(result.length, 3);
  assertOk(
    result.every((card) => card.section === 'due'),
    'expected every card to have section due'
  );
  assertDeepEqual(
    result.map((c) => c.key),
    ['thisMonthDue', 'previousMonthDue', 'totalDue']
  );
});

test('selecting collection returns only collection cards', () => {
  const result = filterFinanceCardsByCategory(SAMPLE_CARDS, 'collection');
  assertEqual(result.length, 4);
  assertOk(
    result.every((card) => card.section === 'collection'),
    'expected every card to have section collection'
  );
  assertDeepEqual(
    result.map((c) => c.key),
    ['todayCollection', 'thisMonthCollection', 'previousMonthCollection', 'totalCollection']
  );
});

test('selecting expenses returns only expenses cards', () => {
  const result = filterFinanceCardsByCategory(SAMPLE_CARDS, 'expenses');
  assertEqual(result.length, 3);
  assertOk(
    result.every((card) => card.section === 'expenses'),
    'expected every card to have section expenses'
  );
  assertDeepEqual(
    result.map((c) => c.key),
    ['thisMonthExpenses', 'previousMonthExpenses', 'totalExpenses']
  );
});

test('selecting all returns all ten cards', () => {
  const result = filterFinanceCardsByCategory(SAMPLE_CARDS, 'all');
  assertEqual(result.length, 10);
});

test('switching sequentially across categories never leaks prior items', () => {
  const due = filterFinanceCardsByCategory(SAMPLE_CARDS, 'due');
  const collection = filterFinanceCardsByCategory(SAMPLE_CARDS, 'collection');
  const expenses = filterFinanceCardsByCategory(SAMPLE_CARDS, 'expenses');

  const dueKeys = new Set(due.map((c) => c.key));
  const collectionKeys = new Set(collection.map((c) => c.key));
  const expensesKeys = new Set(expenses.map((c) => c.key));

  for (const key of collectionKeys) {
    assertEqual(dueKeys.has(key), false);
    assertEqual(expensesKeys.has(key), false);
  }
  for (const key of expensesKeys) {
    assertEqual(dueKeys.has(key), false);
  }
});

test('empty category returns empty array cleanly', () => {
  const onlyDue = SAMPLE_CARDS.filter((c) => c.section === 'due');
  assertDeepEqual(filterFinanceCardsByCategory(onlyDue, 'collection'), []);
  assertDeepEqual(filterFinanceCardsByCategory(onlyDue, 'expenses'), []);
  assertDeepEqual(filterFinanceCardsByCategory([], 'due'), []);
});

test('computeFinanceMetrics keeps due, collection, and expense totals isolated', () => {
  const prop1 = computeFinanceMetrics(MOCK_FINANCIAL_RECORDS, 'mock-prop-1');
  assertEqual(prop1.thisMonthDue, 9700);
  assertEqual(prop1.previousMonthDue, 4500);
  assertEqual(prop1.totalDue, 14200);
  assertEqual(prop1.todayCollection, 9000);
  assertEqual(prop1.thisMonthCollection, 45000);
  assertEqual(prop1.previousMonthCollection, 42000);
  assertEqual(prop1.totalCollection, 171000);
  assertEqual(prop1.thisMonthExpenses, 11500);
  assertEqual(prop1.previousMonthExpenses, 13200);
  assertEqual(prop1.totalExpenses, 49500);
});

console.log(`finance-filter.test.ts: ${passed}/${passed} passed`);
