// Pure helpers for divergence drag-and-drop ordering, live numbering, and quick 1..0 shortcut slot mapping.

export const QUICK_SHORTCUT_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];

/**
 * Moves an item inside an array from `fromIndex` to `toIndex`, returning a new array.
 */
export function moveArrayItem(list, fromIndex, toIndex) {
  if (!Array.isArray(list)) return [];
  const len = list.length;
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= len ||
    toIndex >= len ||
    fromIndex === toIndex
  ) {
    return [...list];
  }
  const copy = [...list];
  const [moved] = copy.splice(fromIndex, 1);
  copy.splice(toIndex, 0, moved);
  return copy;
}

/**
 * Extracts distinct non-empty category names in order of first appearance.
 */
export function extractOrderedCategories(items, onlyIncluded = false) {
  if (!Array.isArray(items)) return [];
  const seen = new Set();
  const result = [];
  for (const item of items) {
    if (!item) continue;
    if (onlyIncluded && item.include === false) continue;
    const cat = String(item.category ?? '').trim();
    if (!cat || seen.has(cat)) continue;
    seen.add(cat);
    result.push(cat);
  }
  return result;
}

/**
 * Reorders `items` so categories appear in the order given by `orderedCategories`.
 * Items with empty or unlisted categories remain at the end in their relative order.
 */
export function reorderItemsByCategoryOrder(items, orderedCategories) {
  if (!Array.isArray(items)) return [];
  const order = Array.isArray(orderedCategories) ? orderedCategories.map((c) => String(c).trim()).filter(Boolean) : [];
  const buckets = new Map(order.map((cat) => [cat, []]));
  const tail = [];

  for (const item of items) {
    const cat = String(item?.category ?? '').trim();
    if (buckets.has(cat)) {
      buckets.get(cat).push(item);
    } else {
      tail.push(item);
    }
  }

  const out = [];
  for (const cat of order) {
    out.push(...buckets.get(cat));
  }
  out.push(...tail);
  return out;
}

/**
 * Moves category at `fromCategoryIndex` to `toCategoryIndex` and reorders all items accordingly.
 */
export function moveCategoryInItems(items, fromCategoryIndex, toCategoryIndex, onlyIncluded = false) {
  const categories = extractOrderedCategories(items, onlyIncluded);
  const nextCategories = moveArrayItem(categories, fromCategoryIndex, toCategoryIndex);
  return reorderItemsByCategoryOrder(items, nextCategories);
}

/**
 * Computes live 1-based category & sub-item numbering (`1.1`, `1.2`, `2.1`, ...) for draft rows.
 */
export function computeDraftNumbering(items) {
  if (!Array.isArray(items)) return [];
  const catNumbers = new Map();
  const catCounts = new Map();
  let nextCatNum = 1;

  return items.map((item) => {
    const included = item?.include !== false;
    const cat = String(item?.category ?? '').trim();
    if (!included || !cat) {
      return { categoryNumber: 0, itemNumber: 0, code: '—' };
    }
    if (!catNumbers.has(cat)) {
      catNumbers.set(cat, nextCatNum++);
      catCounts.set(cat, 0);
    }
    const categoryNumber = catNumbers.get(cat);
    const itemNumber = catCounts.get(cat) + 1;
    catCounts.set(cat, itemNumber);
    return {
      categoryNumber,
      itemNumber,
      code: `${categoryNumber}.${itemNumber}`
    };
  });
}

/**
 * Reads current bindings for a project and returns a 10-slot map `{ '1': catName, ..., '0': catName }`.
 * When `bindingsForCity` has no explicit entry for a category, falls back to default index 0..9.
 */
export function buildQuickSlotsFromBindings(categories, bindingsForCity = {}, prefix = 'Control+Shift') {
  const slots = Object.fromEntries(QUICK_SHORTCUT_KEYS.map((k) => [k, '']));
  if (!Array.isArray(categories)) return slots;

  const hasExplicit = bindingsForCity && typeof bindingsForCity === 'object';

  categories.forEach((cat, index) => {
    const key = `category:${cat}`;
    const explicit = hasExplicit && Object.prototype.hasOwnProperty.call(bindingsForCity, key)
      ? bindingsForCity[key]
      : undefined;
    const effective =
      explicit !== undefined
        ? explicit
        : index >= 0 && index < 10
          ? `${prefix}+${(index + 1) % 10}`
          : '';
    if (!effective) return;
    const match = /^(?:Control\+Shift|Alt\+Shift)\+([0-9])$/.exec(String(effective).trim());
    if (match) {
      const digit = match[1];
      if (!slots[digit]) {
        slots[digit] = cat;
      }
    }
  });

  return slots;
}

/**
 * Assigns `categoryName` (or `''` to clear) to `slotKey` (`'1'..'9' | '0'`),
 * automatically removing `categoryName` from any other slot to avoid duplicates.
 */
export function assignQuickSlot(slots, slotKey, categoryName) {
  const next = { ...slots };
  const cleanCat = String(categoryName ?? '').trim();
  if (cleanCat) {
    for (const key of QUICK_SHORTCUT_KEYS) {
      if (next[key] === cleanCat) next[key] = '';
    }
  }
  if (QUICK_SHORTCUT_KEYS.includes(String(slotKey))) {
    next[String(slotKey)] = cleanCat;
  }
  return next;
}

/**
 * Converts a 10-slot quick map into explicit `bindingsForCity` entries for ALL `categories`.
 * Any category not assigned to a quick slot gets `''` (unless it had a custom non-digit shortcut
 * and `preserveCustomNonDigit` is true), ensuring unassigned categories remain visible without
 * getting auto-assigned fallback digit shortcuts.
 */
export function applyQuickSlotsToBindings(
  categories,
  slots,
  prefix = 'Control+Shift',
  existingBindings = {},
  preserveCustomNonDigit = false
) {
  const assignedByCategory = new Map();
  for (const digit of QUICK_SHORTCUT_KEYS) {
    const cat = String(slots?.[digit] ?? '').trim();
    if (cat && !assignedByCategory.has(cat)) {
      assignedByCategory.set(cat, `${prefix}+${digit}`);
    }
  }

  const nextBindings = {};
  for (const rawCat of categories || []) {
    const cat = String(rawCat ?? '').trim();
    if (!cat) continue;
    const bindingKey = `category:${cat}`;
    if (assignedByCategory.has(cat)) {
      nextBindings[bindingKey] = assignedByCategory.get(cat);
      continue;
    }
    if (preserveCustomNonDigit && existingBindings && typeof existingBindings[bindingKey] === 'string') {
      const prev = existingBindings[bindingKey].trim();
      const isQuickDigit = /^(?:Control\+Shift|Alt\+Shift)\+[0-9]$/.test(prev);
      if (prev && !isQuickDigit) {
        nextBindings[bindingKey] = prev;
        continue;
      }
    }
    nextBindings[bindingKey] = '';
  }

  return nextBindings;
}
