import { DEMO_CUSTOMER } from './brandKnowledge';
import { Order, OrderStatus } from './types';

// Initial Seed Database for Aura Skincare orders
const SEED_ORDERS: Record<string, Order> = {
  'ORD-101': {
    orderId: 'ORD-101',
    customerName: DEMO_CUSTOMER.name,
    product: 'Vitamin C Serum (30ml)',
    value: 699,
    status: 'Out for Delivery',
    carrier: 'BlueDart',
    trackingNumber: 'BD-982103',
    estimatedDelivery: 'Expected by 6 PM today',
    notes: 'BlueDart — BD-982103. Expected by 6 PM today',
    canCancel: false,
    canReturn: false,
    policyNotes: 'Order is currently Out for Delivery with courier. Policy strictly forbids cancellation. If customer no longer wants the item, advise them to refuse delivery at their doorstep.'
  },
  'ORD-102': {
    orderId: 'ORD-102',
    customerName: DEMO_CUSTOMER.name,
    product: 'Hydrating Sunscreen SPF 50',
    value: 499,
    status: 'Delivered',
    carrier: 'Delhivery',
    trackingNumber: 'DL-441029',
    deliveredDate: '14 days ago',
    daysSinceDelivery: 14,
    notes: 'Delhivery — DL-441029. Delivered 14 days ago',
    canCancel: false,
    canReturn: false,
    policyNotes: 'Delivered 14 days ago. Aura policy requires returns within 7 days for unopened products. Request must be politely declined based on policy.'
  },
  'ORD-103': {
    orderId: 'ORD-103',
    customerName: DEMO_CUSTOMER.name,
    product: 'Green Tea Face Wash + Toner',
    value: 850,
    status: 'Processing',
    carrier: 'Unassigned (Warehouse)',
    notes: 'Ordered 3 hours ago. Eligible for cancellation',
    canCancel: true,
    canReturn: false,
    policyNotes: 'Order is in Processing status in the warehouse. Fully eligible for immediate cancellation.'
  }
};

// Global in-memory store attached to globalThis to ensure cross-route persistence in Next.js
declare global {
  // eslint-disable-next-line no-var
  var __AURA_ACTIVE_ORDERS__: Record<string, Order> | undefined;
}

function getStore(): Record<string, Order> {
  if (!globalThis.__AURA_ACTIVE_ORDERS__) {
    globalThis.__AURA_ACTIVE_ORDERS__ = JSON.parse(JSON.stringify(SEED_ORDERS));
  }
  return globalThis.__AURA_ACTIVE_ORDERS__ as Record<string, Order>;
}

/**
 * Normalizes user speech input to canonical Order ID format (ORD-XXX).
 * Handles spoken forms:
 * - "ORD-101", "ord 101", "order 101"
 * - "one zero one", "one hundred one"
 * - "o r d 101"
 */
const numberWords: Record<string, string> = {
  zero: '0', oh: '0', one: '1', two: '2', three: '3', four: '4',
  five: '5', six: '6', seven: '7', eight: '8', nine: '9'
};

export function orderIdsInSpeech(input: string): string[] {
  const text = input.toLowerCase()
    .replace(/\b(zero|oh|one|two|three|four|five|six|seven|eight|nine)\b/g, word => numberWords[word])
    .replace(/\b(\d)\s+hundred(?:\s+and)?\s+(\d{1,2})\b/g,
      (_, hundreds, units) => hundreds + units.padStart(2, '0'))
    .replace(/\b\d(?:[\s-]+\d\b){2,4}/g, digits => digits.replace(/\D/g, ''))
    .replace(/\b(\d{1,2})\s+(\d{1,2})\b/g, (match, left, right) =>
      left.length + right.length >= 3 ? left + right : match)
    .replace(/\b(?:rs\.?|inr|₹)\s*[\d,]+|₹\s*[\d,]+|[\d,]+\s*(?:rupees?|inr|ml|grams?|days?|hours?)\b/g, ' ');
  const ids = new Set<string>();
  for (const match of text.matchAll(/\b(?:(?:order|o[ -]?r[ -]?d)[\s_-]*)?(\d{3,5})\b/g)) {
    ids.add('ORD-' + match[1]);
  }
  return [...ids];
}

export function normalizeOrderId(input: string | null | undefined): string | null {
  if (typeof input !== 'string') return null;
  const ids = orderIdsInSpeech(input);
  return ids.length === 1 ? ids[0] : null;
}

export function findOrdersByCustomerName(query: string): Order[] {
  if (typeof query !== 'string') return [];
  const words: string[] = query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  if (!words.length) return [];
  const orders = getAllOrders();
  const phrase = ' ' + words.join(' ') + ' ';
  const fullNames = orders.filter(order => {
    const name = order.customerName.toLowerCase().match(/[\p{L}\p{N}]+/gu)?.join(' ');
    return name && phrase.includes(' ' + name + ' ');
  });
  if (fullNames.length) return fullNames;
  return orders.filter(order => words.includes(order.customerName.toLowerCase().split(' ')[0]));
}

/**
 * Deterministic Order Query Tool - handles Order ID (ORD-101) and Customer Names (Priya Sharma)
 */
export function getOrderDetails(orderIdRaw: string) {
  const store = getStore();
  const ids = typeof orderIdRaw === 'string' ? orderIdsInSpeech(orderIdRaw) : [];
  if (ids.length > 1) {
    return { found: false, error: 'MULTIPLE_ORDERS', orderIds: ids, message: 'Please choose one order number.' };
  }
  const canonicalId = ids[0] ?? null;
  const matches = canonicalId ? [] : findOrdersByCustomerName(orderIdRaw || '');
  if (matches.length > 1) {
    return {
      found: false,
      error: 'MULTIPLE_ORDERS',
      orderIds: matches.map(order => order.orderId),
      message: 'Which order do you mean? Please say the product or order number.'
    };
  }
  const order = canonicalId ? store[canonicalId] : matches[0];

  if (!order) {
    return {
      found: false,
      error: 'ORDER_NOT_FOUND',
      searchedId: orderIdRaw,
      canonicalId: canonicalId,
      message: `I could not locate an order matching "${orderIdRaw}". Could you please verify the order ID (like ORD-101) or customer name?`
    };
  }

  return {
    found: true,
    orderId: order.orderId,
    customerName: order.customerName,
    product: order.product,
    value: order.value,
    status: order.status,
    carrier: order.carrier,
    trackingNumber: order.trackingNumber,
    estimatedDelivery: order.estimatedDelivery,
    deliveredDate: order.deliveredDate,
    daysSinceDelivery: order.daysSinceDelivery,
    notes: order.notes,
    canCancel: order.canCancel,
    canReturn: order.canReturn,
    policyNotes: order.policyNotes
  };
}

/**
 * Deterministic Order Cancellation Tool
 */
export function cancelOrder(orderIdRaw: string) {
  const store = getStore();
  const canonicalId = normalizeOrderId(orderIdRaw);

  if (!canonicalId || !store[canonicalId]) {
    return {
      success: false,
      error: 'ORDER_NOT_FOUND',
      message: `Cannot cancel: Order "${orderIdRaw}" was not found in our database.`
    };
  }

  const order = store[canonicalId];

  // Strictly enforce brand cancellation policy in code
  if (order.status === 'Processing') {
    order.status = 'Cancelled';
    order.canCancel = false;
    order.policyNotes = 'Cancelled before dispatch. No delivery will be made.';
    order.notes = `Cancelled by customer via voice agent on ${new Date().toLocaleTimeString('en-IN')}`;
    order.updatedAt = new Date().toISOString();

    return {
      success: true,
      orderId: order.orderId,
      status: 'Cancelled',
      message: `Order ${order.orderId} for ${order.product} has been successfully cancelled. Since this was in Processing, no delivery will be made, and any payment refund will reflect in 5 to 7 business days.`
    };
  }

  if (order.status === 'Out for Delivery' || order.status === 'Shipped') {
    return {
      success: false,
      error: 'POLICY_VIOLATION_CANNOT_CANCEL_DISPATCHED',
      orderId: order.orderId,
      status: order.status,
      message: `Order ${order.orderId} is currently ${order.status} with ${order.carrier || 'the courier'}. Under Aura Skincare policy, orders cannot be cancelled once dispatched. You can refuse the package when the courier arrives.`
    };
  }

  if (order.status === 'Delivered') {
    return {
      success: false,
      error: 'POLICY_VIOLATION_ALREADY_DELIVERED',
      orderId: order.orderId,
      status: order.status,
      message: `Order ${order.orderId} has already been delivered. It cannot be cancelled. You may request a return within 7 days if the item is unopened and unused.`
    };
  }

  return {
    success: false,
    error: 'CANNOT_CANCEL',
    message: `Order ${order.orderId} is currently in "${order.status}" status and cannot be cancelled.`
  };
}

/**
 * Creates and stores a manual order in the live database
 */
export function createOrder(data: {
  orderId?: string;
  customerName: string;
  product: string;
  value: number;
  status: OrderStatus;
  carrier?: string;
  trackingNumber?: string;
  estimatedDelivery?: string;
  deliveredDate?: string;
  daysSinceDelivery?: number;
  notes?: string;
}): { success: boolean; order?: Order; error?: string; message?: string } {
  const store = getStore();
  if (!data || typeof data.customerName !== 'string' || !data.customerName.trim() ||
      typeof data.product !== 'string' || !data.product.trim() ||
      !Number.isFinite(Number(data.value)) || Number(data.value) <= 0 ||
      !['Processing', 'Out for Delivery', 'Shipped', 'Delivered', 'Cancelled'].includes(data.status ?? 'Processing')) {
    return { success: false, error: 'INVALID_ORDER', message: 'Enter a customer, product, positive price and valid order status.' };
  }
  if (data.status === 'Delivered' && data.daysSinceDelivery !== undefined &&
      (!Number.isInteger(data.daysSinceDelivery) || data.daysSinceDelivery < 0)) {
    return { success: false, error: 'INVALID_DELIVERY_AGE', message: 'Days since delivery must be a non-negative whole number.' };
  }

  let orderId: string;
  if (data.orderId !== undefined) {
    const match = typeof data.orderId === 'string' && data.orderId.trim().match(/^(?:ord[- ]?)?(\d{3,5})$/i);
    if (!match) return { success: false, error: 'INVALID_ORDER_ID', message: 'Enter an order ID like ORD-105.' };
    orderId = 'ORD-' + match[1];
    if (store[orderId]) {
      return { success: false, error: 'DUPLICATE_ORDER', message: orderId + ' already exists. Choose another ID.' };
    }
  } else {
    const existingNums = Object.keys(store)
      .map(id => parseInt(id.replace(/\D/g, ''), 10))
      .filter(n => !isNaN(n));
    let nextNum = Math.max(103, ...existingNums) + 1;
    if (nextNum > 99999) {
      nextNum = 104;
      while (store['ORD-' + nextNum]) nextNum++;
      if (nextNum > 99999) return { success: false, error: 'ID_LIMIT', message: 'All automatic IDs are in use.' };
    }
    orderId = 'ORD-' + nextNum;
  }

  const status = data.status || 'Processing';
  const canCancel = status === 'Processing';
  const daysSince = data.daysSinceDelivery ?? 3;
  const canReturn = status === 'Delivered' && daysSince <= 7;
  const deliveredDate = daysSince === 0 ? 'today' : daysSince + (daysSince === 1 ? ' day ago' : ' days ago');

  let policyNotes = '';
  if (status === 'Processing') {
    policyNotes = 'Order is in Processing status in the warehouse. Fully eligible for immediate cancellation.';
  } else if (status === 'Out for Delivery' || status === 'Shipped') {
    policyNotes = `Dispatched with ${data.carrier || 'courier'}. Policy strictly forbids cancellation once dispatched. If customer refuses, advise doorstep delivery refusal.`;
  } else if (status === 'Delivered') {
    if (!canReturn) {
      policyNotes = `Delivered ${daysSince} days ago. Aura policy requires returns within 7 days for unopened products. Return request must be politely declined.`;
    } else {
      policyNotes = `Delivered ${deliveredDate}. Within 7-day return window for unopened products.`;
    }
  } else if (status === 'Cancelled') {
    policyNotes = 'Order has been cancelled. No dispatch or fulfillment will take place.';
  }

  const newOrder: Order = {
    orderId,
    customerName: data.customerName?.trim() || 'Valued Customer',
    product: data.product?.trim() || 'Aura Organic Botanical Blend',
    value: Number(data.value),
    status,
    carrier: data.carrier || (status === 'Processing' ? 'Unassigned (Warehouse)' : 'BlueDart'),
    trackingNumber: data.trackingNumber || (status !== 'Processing' && status !== 'Cancelled' ? `BD-${Math.floor(100000 + Math.random() * 900000)}` : undefined),
    estimatedDelivery: data.estimatedDelivery || (status === 'Out for Delivery' ? 'Expected by 6 PM today' : (status === 'Shipped' ? 'Expected in 2 business days' : undefined)),
    deliveredDate: status === 'Delivered' ? (data.deliveredDate || deliveredDate) : undefined,
    daysSinceDelivery: status === 'Delivered' ? daysSince : undefined,
    notes: data.notes || `${data.carrier || 'Warehouse'} — Status: ${status}`,
    canCancel,
    canReturn,
    policyNotes,
    updatedAt: new Date().toISOString(),
  };

  store[orderId] = newOrder;

  return {
    success: true,
    order: newOrder,
    message: `Order ${orderId} created successfully for ${newOrder.customerName}. It is now live in the OMS and accessible by Aria on voice calls!`
  };
}

/**
 * Returns all active orders for UI dashboard
 */
export function getAllOrders(): Order[] {
  return Object.values(getStore());
}

/**
 * Resets the database to seed state
 */
export function resetOrderDatabase(): void {
  globalThis.__AURA_ACTIVE_ORDERS__ = JSON.parse(JSON.stringify(SEED_ORDERS));
}
