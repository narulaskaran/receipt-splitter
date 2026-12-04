import Decimal from 'decimal.js';
import { type Person, type Receipt, type ReceiptItem, type PersonItem, type PersonItemAssignment, type StoredReceipt, type ItemAssignments } from '@/types';
import { VALIDATION_LIMITS } from './split-sharing';

export { formatCurrency } from './currency';

/**
 * Detects and corrects the common LLM mis-parse where a multi-quantity line-item's
 * *line total* is returned as `price` instead of the per-unit price.
 *
 * Example: the receipt shows "7 Guinness Dft  $91.00" and the model outputs
 * price=91.00, quantity=7.  The frontend multiplies these, yielding $637 instead
 * of $91.  This function detects the discrepancy via the subtotal cross-check and
 * divides each affected item's price by its quantity to restore the per-unit value.
 *
 * The correction is only applied when:
 *   1. There is at least one item with quantity > 1.
 *   2. The current items total differs from the subtotal by more than 10 %.
 *   3. Dividing all multi-quantity item prices by their quantities brings the total
 *      at least 50 % closer to the subtotal (ensuring we don't over-correct).
 *
 * Note: this assumes all multi-quantity items have the same error. A receipt with
 * a mix of correctly-priced and line-total-priced multi-qty items will not be fixed.
 */
export function fixMultiQuantityPrices(
  items: ReceiptItem[],
  subtotal: number
): { items: ReceiptItem[]; corrected: boolean } {
  if (subtotal <= 0) return { items, corrected: false };

  const hasMultiQty = items.some((item) => (item.quantity || 1) > 1);
  if (!hasMultiQty) return { items, corrected: false };

  const currentTotal = items.reduce(
    (sum, item) => sum + item.price * (item.quantity || 1),
    0
  );
  const currentDiff = Math.abs(currentTotal - subtotal);

  // No meaningful mismatch — nothing to fix (allow 10% tolerance for discounts/rounding)
  if (currentDiff <= subtotal * 0.1) return { items, corrected: false };

  // Try treating every multi-quantity item's price as a line total (divide by qty)
  const candidateItems = items.map((item) => {
    const qty = item.quantity || 1;
    if (qty > 1) {
      return { ...item, price: new Decimal(item.price).dividedBy(qty).toNumber() };
    }
    return item;
  });

  const correctedTotal = candidateItems.reduce(
    (sum, item) => sum + item.price * (item.quantity || 1),
    0
  );
  const correctedDiff = Math.abs(correctedTotal - subtotal);

  // Only apply if correction achieves at least 50% improvement in the mismatch
  if (correctedDiff < currentDiff * 0.5) {
    return { items: candidateItems, corrected: true };
  }

  return { items, corrected: false };
}

/**
 * Distributes equal percentage shares among a list of people.
 * Uses a running sum approach so the last person receives the remainder,
 * ensuring the total is exactly 100%.
 */
export function distributeEqualShares(personIds: string[]): PersonItemAssignment[] {
  if (personIds.length === 0) return [];

  const equalShare = +(100 / personIds.length).toFixed(2);
  const assignments: PersonItemAssignment[] = [];
  let runningSum = 0;

  personIds.forEach((personId, index) => {
    if (index === personIds.length - 1) {
      const lastShare = +(100 - runningSum).toFixed(2);
      assignments.push({ personId, sharePercentage: lastShare });
    } else {
      assignments.push({ personId, sharePercentage: equalShare });
      runningSum += equalShare;
    }
  });

  return assignments;
}

/** An item's line total (price × quantity) as a Decimal. */
function itemLineTotal(item: Pick<ReceiptItem, 'price' | 'quantity'>): Decimal {
  return new Decimal(item.price).mul(item.quantity || 1);
}

/** A person's share of a line total; $0 items are assigned $0 without calculation. */
function shareOfLineTotal(lineTotal: Decimal, sharePercentage: number): Decimal {
  return lineTotal.isZero() ? new Decimal(0) : lineTotal.mul(sharePercentage).div(100);
}

/** True when `difference` exceeds `tolerance`, comparing both rounded to cents. */
function exceedsTolerance(difference: Decimal, tolerance: number): boolean {
  return difference.toDecimalPlaces(2).toNumber() > new Decimal(tolerance).toDecimalPlaces(2).toNumber();
}

/** The total a receipt should have: subtotal + tax + fees + tip. */
export function expectedReceiptTotal(
  receipt: Pick<Receipt, 'subtotal' | 'tax' | 'fees' | 'tip'>
): Decimal {
  return new Decimal(receipt.subtotal || 0)
    .add(receipt.tax || 0)
    .add(receipt.fees || 0)
    .add(receipt.tip || 0);
}

/**
 * Calculates the proportion of tax and tip each person should pay based on their items
 */
export function calculatePersonTotals(
  receipt: Receipt,
  people: Person[],
  assignedItems: Map<number, PersonItemAssignment[]>,
  receiptId?: string
): Person[] {
  // Convert receipt values to Decimal for precision
  const subtotal = new Decimal(receipt.subtotal || 0);
  const tax = new Decimal(receipt.tax || 0);
  const tip = new Decimal(receipt.tip || 0);
  const fees = new Decimal(receipt.fees || 0);
  
  // Calculate each person's items and pre-tax total
  const updatedPeople = people.map((person) => {
    const personItems: PersonItem[] = [];
    let totalBeforeTax = new Decimal(0);
    
    // Go through each item assignment and calculate each person's share
    assignedItems.forEach((assignments, itemIndex) => {
      const item = receipt.items[itemIndex];
      if (!item) return;
      
      // Find this person's assignment for this item
      const assignment = assignments.find(a => a.personId === person.id);
      if (!assignment) return;
      
      const sharePercentage = assignment.sharePercentage;
      const personShare = shareOfLineTotal(itemLineTotal(item), sharePercentage);
      totalBeforeTax = totalBeforeTax.add(personShare);
      
      // Add to person's items
      personItems.push({
        itemId: itemIndex,
        itemName: item.name,
        originalPrice: item.price,
        quantity: item.quantity || 1,
        sharePercentage: sharePercentage,
        amount: personShare.toNumber(),
        receiptName: receipt.restaurant ?? undefined,
        receiptId,
      });
    });
    
    // Calculate proportional tax, fees, and tip
    let personTax = new Decimal(0);
    let personTip = new Decimal(0);
    let personFees = new Decimal(0);
    
    if (!subtotal.isZero()) {
      const proportion = totalBeforeTax.div(subtotal);
      personTax = tax.mul(proportion);
      personTip = tip.mul(proportion);
      personFees = fees.mul(proportion);
    }
    
    const finalTotal = totalBeforeTax.add(personTax).add(personFees).add(personTip);
    
    return {
      ...person,
      items: personItems,
      totalBeforeTax: totalBeforeTax.toNumber(),
      tax: personTax.toNumber(),
      tip: personTip.toNumber(),
      fees: personFees.toNumber(),
      finalTotal: finalTotal.toNumber(),
    };
  });
  
  return updatedPeople;
}

/**
 * Validates if all items have been fully assigned (100%).
 * A receipt with no items is complete — there is nothing left to assign.
 */
export function validateItemAssignments(
  receipt: Receipt,
  assignedItems: Map<number, PersonItemAssignment[]>
): boolean {
  if (!receipt) return false;
  return getUnassignedItems(receipt, assignedItems).length === 0;
}

/**
 * Gets unassigned item indices
 */
export function getUnassignedItems(
  receipt: Receipt,
  assignedItems: Map<number, PersonItemAssignment[]>
): number[] {
  if (!receipt?.items?.length) return [];

  const unassignedItems: number[] = [];

  for (let i = 0; i < receipt.items.length; i++) {
    const assignments = assignedItems.get(i) || [];

    // Sum up all share percentages for this item
    const totalPercentage = assignments.reduce(
      (sum, assignment) => sum + assignment.sharePercentage,
      0
    );

    // If not fully assigned, add to unassigned list
    if (Math.abs(totalPercentage - 100) > 0.01) {
      unassignedItems.push(i);
    }
  }

  return unassignedItems;
}

/**
 * Calculates subtotal using Decimal.js for precision
 */
export function calculateSubtotal(items: Receipt['items']): number {
  return itemsTotal(items).toNumber();
}

function itemsTotal(items: Receipt['items']): Decimal {
  return items.reduce((sum, item) => sum.add(itemLineTotal(item)), new Decimal(0));
}

/**
 * Remaps assignment indices after deleting an item
 * - Removes assignment for deleted item
 * - Shifts down all assignments after deleted index
 */
export function remapAssignmentsAfterDelete(
  assignedItems: Map<number, PersonItemAssignment[]>,
  deletedIndex: number
): Map<number, PersonItemAssignment[]> {
  const newMap = new Map<number, PersonItemAssignment[]>();

  assignedItems.forEach((assignments, itemIndex) => {
    if (itemIndex < deletedIndex) {
      // Items before deleted index stay the same
      newMap.set(itemIndex, assignments);
    } else if (itemIndex > deletedIndex) {
      // Items after deleted index shift down by 1
      newMap.set(itemIndex - 1, assignments);
    }
    // itemIndex === deletedIndex: assignment deleted (not added to map)
  });

  return newMap;
}

/**
 * Enum for amount validation error types
 */
export enum AmountValidationError {
  NEGATIVE_AMOUNT = 'NEGATIVE_AMOUNT',
  RECEIPT_TOTAL_MISMATCH = 'RECEIPT_TOTAL_MISMATCH',
  ITEMS_SUBTOTAL_MISMATCH = 'ITEMS_SUBTOTAL_MISMATCH',
  ITEM_SPLITS_MISMATCH = 'ITEM_SPLITS_MISMATCH',
}

/**
 * Error information for receipt validation
 */
export interface ReceiptValidationError {
  type: AmountValidationError;
  message: string;
  itemId?: string;
  itemName?: string;
  expected?: number;
  actual?: number;
  diff?: number;
  tolerance?: number;
  /** ISO 4217 code of the receipt that produced this error. */
  currency?: string;
}

/**
 * Result of receipt invariant validation
 */
export interface ReceiptValidationResult {
  isValid: boolean;
  errors: ReceiptValidationError[];
}

/**
 * Validates receipt-level invariants to catch state inconsistencies
 *
 * This function checks that:
 * - Items sum to subtotal (within tolerance)
 * - Each item's splits sum to that item's price (within tolerance)
 * - No negative amounts in items or splits
 *
 * @param receipt - The receipt to validate
 * @param assignedItems - Map of item assignments
 * @param people - Array of people with calculated amounts
 * @returns ReceiptValidationResult with detailed error information
 */
export function validateReceiptInvariants(
  receipt: Receipt | null,
  assignedItems: Map<number, PersonItemAssignment[]>,
  people: Person[]
): ReceiptValidationResult {
  const errors: ReceiptValidationError[] = [];

  // Return valid if no receipt
  if (!receipt) {
    return { isValid: true, errors: [] };
  }

  // 1. Validate no negative amounts in receipt
  if (receipt.subtotal < 0) {
    errors.push({
      type: AmountValidationError.NEGATIVE_AMOUNT,
      message: 'Receipt subtotal cannot be negative',
      expected: 0,
      actual: receipt.subtotal,
    });
  }

  if (receipt.tax < 0) {
    errors.push({
      type: AmountValidationError.NEGATIVE_AMOUNT,
      message: 'Receipt tax cannot be negative',
      expected: 0,
      actual: receipt.tax,
    });
  }

  if (receipt.tip !== null && receipt.tip < 0) {
    errors.push({
      type: AmountValidationError.NEGATIVE_AMOUNT,
      message: 'Receipt tip cannot be negative',
      expected: 0,
      actual: receipt.tip,
    });
  }

  if (receipt.fees != null && receipt.fees < 0) {
    errors.push({
      type: AmountValidationError.NEGATIVE_AMOUNT,
      message: 'Receipt fees cannot be negative',
      expected: 0,
      actual: receipt.fees,
    });
  }

  if (receipt.total < 0) {
    errors.push({
      type: AmountValidationError.NEGATIVE_AMOUNT,
      message: 'Receipt total cannot be negative',
      expected: 0,
      actual: receipt.total,
    });
  }

  // 2. Validate that total equals subtotal + tax + fees + tip
  const expectedTotal = expectedReceiptTotal(receipt);
  const actualTotal = new Decimal(receipt.total);
  const totalDifference = expectedTotal.sub(actualTotal).abs();

  // Use same tolerance as other validations (1 cent)
  if (exceedsTolerance(totalDifference, VALIDATION_LIMITS.SPLIT_AMOUNT_DEVIATION_PER_PERSON)) {
    errors.push({
      type: AmountValidationError.RECEIPT_TOTAL_MISMATCH,
      message: 'Receipt total does not equal subtotal + tax + fees + tip',
      expected: expectedTotal.toNumber(),
      actual: actualTotal.toNumber(),
      diff: totalDifference.toNumber(),
      tolerance: VALIDATION_LIMITS.SPLIT_AMOUNT_DEVIATION_PER_PERSON,
    });
  }

  // 3. Validate no negative amounts in items
  receipt.items.forEach((item, index) => {
    if (item.price < 0) {
      errors.push({
        type: AmountValidationError.NEGATIVE_AMOUNT,
        message: `Item "${item.name}" has negative price`,
        itemId: String(index),
        itemName: item.name,
        expected: 0,
        actual: item.price,
      });
    }

    if (item.quantity < 0) {
      errors.push({
        type: AmountValidationError.NEGATIVE_AMOUNT,
        message: `Item "${item.name}" has negative quantity`,
        itemId: String(index),
        itemName: item.name,
        expected: 0,
        actual: item.quantity,
      });
    }
  });

  // 3. Validate items sum to subtotal (within tolerance)
  if (receipt.items.length > 0) {
    const actualItemsTotal = itemsTotal(receipt.items);

    const subtotal = new Decimal(receipt.subtotal);
    const difference = actualItemsTotal.sub(subtotal).abs();

    // Dynamic tolerance: SPLIT_AMOUNT_DEVIATION_PER_PERSON (0.01) per item
    const dynamicTolerance = VALIDATION_LIMITS.SPLIT_AMOUNT_DEVIATION_PER_PERSON * receipt.items.length;

    if (exceedsTolerance(difference, dynamicTolerance)) {
      errors.push({
        type: AmountValidationError.ITEMS_SUBTOTAL_MISMATCH,
        message: 'Sum of item prices does not match subtotal',
        expected: subtotal.toNumber(),
        actual: actualItemsTotal.toNumber(),
        diff: difference.toNumber(),
        tolerance: dynamicTolerance,
      });
    }
  }

  // 4. Validate each item's splits sum to that item's price (within tolerance)
  receipt.items.forEach((item, itemIndex) => {
    const assignments = assignedItems.get(itemIndex) || [];

    if (assignments.length === 0) {
      // Skip unassigned items
      return;
    }

    const totalItemPrice = itemLineTotal(item);

    // Calculate sum of all split amounts for this item
    const splitsTotal = assignments.reduce(
      (sum, assignment) => sum.add(shareOfLineTotal(totalItemPrice, assignment.sharePercentage)),
      new Decimal(0)
    );

    const difference = splitsTotal.sub(totalItemPrice).abs();

    // Dynamic tolerance: SPLIT_AMOUNT_DEVIATION_PER_PERSON (0.01) per person assigned to this item
    const dynamicTolerance = VALIDATION_LIMITS.SPLIT_AMOUNT_DEVIATION_PER_PERSON * assignments.length;

    if (exceedsTolerance(difference, dynamicTolerance)) {
      errors.push({
        type: AmountValidationError.ITEM_SPLITS_MISMATCH,
        message: `Sum of splits for item "${item.name}" does not match item price`,
        itemId: String(itemIndex),
        itemName: item.name,
        expected: totalItemPrice.toNumber(),
        actual: splitsTotal.toNumber(),
        diff: difference.toNumber(),
        tolerance: dynamicTolerance,
      });
    }
  });

  // 5. Validate no negative amounts in person items
  people.forEach((person) => {
    if (person.totalBeforeTax < 0) {
      errors.push({
        type: AmountValidationError.NEGATIVE_AMOUNT,
        message: `Person "${person.name}" has negative total before tax`,
        expected: 0,
        actual: person.totalBeforeTax,
      });
    }

    if (person.tax < 0) {
      errors.push({
        type: AmountValidationError.NEGATIVE_AMOUNT,
        message: `Person "${person.name}" has negative tax`,
        expected: 0,
        actual: person.tax,
      });
    }

    if (person.tip < 0) {
      errors.push({
        type: AmountValidationError.NEGATIVE_AMOUNT,
        message: `Person "${person.name}" has negative tip`,
        expected: 0,
        actual: person.tip,
      });
    }

    if (person.finalTotal < 0) {
      errors.push({
        type: AmountValidationError.NEGATIVE_AMOUNT,
        message: `Person "${person.name}" has negative final total`,
        expected: 0,
        actual: person.finalTotal,
      });
    }

    person.items.forEach((item) => {
      if (item.amount < 0) {
        errors.push({
          type: AmountValidationError.NEGATIVE_AMOUNT,
          message: `Person "${person.name}" has negative amount for item "${item.itemName}"`,
          itemId: String(item.itemId),
          itemName: item.itemName,
          expected: 0,
          actual: item.amount,
        });
      }
    });
  });

  const currency = normalizeCurrencyCode(receipt.currency);
  return {
    isValid: errors.length === 0,
    errors: errors.map((error) => ({ ...error, currency })),
  };
}

export function normalizeCurrencyCode(code: string): string {
  return code.trim().toUpperCase();
}

/**
 * Session currency is the first receipt's currency, normalized to a trimmed
 * uppercase ISO code. It remains the session pin for display and confirmation
 * messaging; accepted overrides are grouped separately in
 * calculateSessionPersonTotalsByCurrency.
 */
export function sessionCurrency(receipts: StoredReceipt[]): string | undefined {
  const currency = receipts[0]?.receipt.currency;
  if (currency === undefined || currency.trim() === "") {
    return undefined;
  }
  return normalizeCurrencyCode(currency);
}

/** Distinct session currencies in first-seen order. */
export function sessionCurrencies(receipts: StoredReceipt[]): string[] {
  const seen = new Set<string>();
  const codes: string[] = [];
  for (const stored of receipts) {
    const code = normalizeCurrencyCode(stored.receipt.currency);
    if (code === "" || seen.has(code)) continue;
    seen.add(code);
    codes.push(code);
  }
  return codes;
}

/**
 * Currency used for grouping, share scoping, and error tagging. Blank codes
 * fold into the first real session currency so they stay with that group.
 */
export function effectiveReceiptCurrency(
  receipt: Pick<Receipt, "currency">,
  receipts: StoredReceipt[]
): string {
  const code = normalizeCurrencyCode(receipt.currency);
  if (code !== "") return code;
  return sessionCurrencies(receipts)[0] ?? "";
}

/** Receipts whose currency matches `currency` (trimmed, case-insensitive). */
export function receiptsInCurrency(
  receipts: StoredReceipt[],
  currency: string
): StoredReceipt[] {
  const normalized = normalizeCurrencyCode(currency);
  return receipts.filter(
    (stored) => effectiveReceiptCurrency(stored.receipt, receipts) === normalized
  );
}

/**
 * Aggregates per-receipt person totals across a session.
 * Always delegates tax/tip math to calculatePersonTotals.
 *
 * Amounts in different currencies are never added together: when the receipts
 * mix currencies, everyone comes back with no items and zero totals. Use
 * calculateSessionPersonTotalsByCurrency for real amounts in that case.
 */
export function calculateSessionPersonTotals(
  receipts: StoredReceipt[],
  people: Person[],
  assignedItems: Map<string, ItemAssignments>
): Person[] {
  const totals = people.map((person) => ({
    ...person,
    items: [] as PersonItem[],
    totalBeforeTax: new Decimal(0),
    tax: new Decimal(0),
    tip: new Decimal(0),
    fees: new Decimal(0),
    finalTotal: new Decimal(0),
  }));

  const indexById = new Map(people.map((person, index) => [person.id, index]));

  const summable = sessionCurrencies(receipts).length > 1 ? [] : receipts;

  for (const stored of summable) {
    const inner = assignedItems.get(stored.id) ?? new Map();
    const perReceipt = calculatePersonTotals(
      stored.receipt,
      people,
      inner,
      stored.id
    );

    for (const person of perReceipt) {
      const index = indexById.get(person.id);
      if (index === undefined) continue;
      totals[index].items = totals[index].items.concat(person.items);
      totals[index].totalBeforeTax = totals[index].totalBeforeTax.add(person.totalBeforeTax);
      totals[index].tax = totals[index].tax.add(person.tax);
      totals[index].tip = totals[index].tip.add(person.tip);
      totals[index].fees = totals[index].fees.add(person.fees ?? 0);
      totals[index].finalTotal = totals[index].finalTotal.add(person.finalTotal);
    }
  }

  return totals.map((person) => ({
    ...person,
    totalBeforeTax: person.totalBeforeTax.toNumber(),
    tax: person.tax.toNumber(),
    tip: person.tip.toNumber(),
    fees: person.fees.toNumber(),
    finalTotal: person.finalTotal.toNumber(),
  }));
}

export interface SessionCurrencyTotals {
  currency: string;
  people: Person[];
}

/**
 * Aggregates session totals independently for each currency. Currency groups
 * preserve first-seen order and never combine amounts across exchange rates.
 */
export function calculateSessionPersonTotalsByCurrency(
  receipts: StoredReceipt[],
  people: Person[],
  assignedItems: Map<string, ItemAssignments>
): SessionCurrencyTotals[] {
  const receiptGroups = new Map<string, StoredReceipt[]>();

  for (const stored of receipts) {
    const currency = effectiveReceiptCurrency(stored.receipt, receipts);
    const group = receiptGroups.get(currency) ?? [];
    group.push(stored);
    receiptGroups.set(currency, group);
  }

  const groups = [...receiptGroups.entries()].map(([currency, groupedReceipts]) => ({
    currency,
    people: calculateSessionPersonTotals(groupedReceipts, people, assignedItems),
  }));

  // Single-currency sessions keep $0 rows so Venmo sharing still requires
  // every participant to have a positive total. Mixed sessions only list
  // people who actually have items in that currency.
  if (groups.length <= 1) {
    return groups;
  }

  return groups.map((group) => ({
    ...group,
    people: group.people.filter((person) => person.items.length > 0),
  }));
}

/**
 * Per-receipt person totals for the Results breakdown.
 * Always delegates tax/tip math to calculatePersonTotals.
 */
export function calculatePerReceiptPersonTotals(
  receipts: StoredReceipt[],
  people: Person[],
  assignedItems: Map<string, ItemAssignments>
): { stored: StoredReceipt; people: Person[] }[] {
  return receipts.map((stored) => ({
    stored,
    people: calculatePersonTotals(
      stored.receipt,
      people,
      assignedItems.get(stored.id) ?? new Map(),
      stored.id
    ),
  }));
}

/**
 * Share-URL note for a session. Truncated to MAX_NOTE_LENGTH when needed.
 */
export function sessionShareNote(receipts: StoredReceipt[]): string {
  if (receipts.length === 0) {
    return "Receipt Split";
  }
  if (receipts.length === 1) {
    return receipts[0].receipt.restaurant || "Receipt Split";
  }

  const joined = receipts
    .map((stored) => stored.receipt.restaurant || "Untitled")
    .join(", ");

  if (joined.length <= VALIDATION_LIMITS.MAX_NOTE_LENGTH) {
    return joined;
  }

  const ellipsis = "...";
  return `${joined.slice(0, VALIDATION_LIMITS.MAX_NOTE_LENGTH - ellipsis.length)}${ellipsis}`;
}

/**
 * Share-URL date for a session. Omitted when receipts disagree on date.
 */
export function sessionShareDate(receipts: StoredReceipt[]): string | null {
  if (receipts.length === 0) {
    return null;
  }

  const firstDate = receipts[0].receipt.date;
  const allSame = receipts.every((stored) => stored.receipt.date === firstDate);
  return allSame ? firstDate : null;
}

/**
 * True when every receipt in the session is fully assigned.
 * Empty sessions are not fully assigned.
 */
export function validateSessionAssignments(
  receipts: StoredReceipt[],
  assignedItems: Map<string, ItemAssignments>
): boolean {
  if (receipts.length === 0) return false;
  return receipts.every((stored) =>
    validateItemAssignments(
      stored.receipt,
      assignedItems.get(stored.id) ?? new Map()
    )
  );
}

export function getSessionUnassigned(
  receipts: StoredReceipt[],
  assignedItems: Map<string, ItemAssignments>
): { receiptId: string; itemIndex: number }[] {
  const unassigned: { receiptId: string; itemIndex: number }[] = [];

  for (const stored of receipts) {
    const inner = assignedItems.get(stored.id) ?? new Map();
    for (const itemIndex of getUnassignedItems(stored.receipt, inner)) {
      unassigned.push({ receiptId: stored.id, itemIndex });
    }
  }

  return unassigned;
}

/**
 * Runs per-receipt invariant checks and concatenates errors.
 * An empty session is valid.
 */
export function validateSessionInvariants(
  receipts: StoredReceipt[],
  assignedItems: Map<string, ItemAssignments>,
  people: Person[]
): ReceiptValidationResult {
  if (receipts.length === 0) {
    return { isValid: true, errors: [] };
  }

  const errors: ReceiptValidationError[] = [];
  for (const stored of receipts) {
    const inner = assignedItems.get(stored.id) ?? new Map();
    const receiptPeople = calculatePersonTotals(
      stored.receipt,
      people,
      inner,
      stored.id
    );
    const result = validateReceiptInvariants(stored.receipt, inner, receiptPeople);
    const currency = effectiveReceiptCurrency(stored.receipt, receipts);
    errors.push(
      ...result.errors.map((error) => ({
        ...error,
        currency,
      }))
    );
  }

  return {
    isValid: errors.length === 0,
    errors,
  };
}