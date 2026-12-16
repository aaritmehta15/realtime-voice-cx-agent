import { CustomerProfile, OrderStatus, Order } from './types';
import { AURA_PRODUCT_CATALOG, DEMO_CUSTOMER } from './brandKnowledge';

export interface ExtendedCustomerAccount extends CustomerProfile {
  phone: string;
  orderProduct?: string;
  orderStatus?: OrderStatus;
  orderNotes?: string;
  isCustom?: boolean;
}

const guest: ExtendedCustomerAccount = {
  id: 'guest',
  name: 'Guest Caller',
  email: 'guest@auraskin.com',
  phone: '+91 (Unverified)',
  orderIds: []
};

export const SEED_CUSTOMERS: ExtendedCustomerAccount[] = [DEMO_CUSTOMER, guest];

const LOCAL_STORAGE_KEY = '__AURA_CUSTOMER_ACCOUNTS__';
const ACTIVE_CUSTOMER_KEY = '__AURA_ACTIVE_CUSTOMER_ID__';

/**
 * Gets all available customer accounts (Seed + Custom from LocalStorage)
 */
export function getAvailableCustomers(): ExtendedCustomerAccount[] {
  if (typeof window === 'undefined') {
    return SEED_CUSTOMERS;
  }

  try {
    const stored = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!stored) {
      return SEED_CUSTOMERS;
    }
    // Older custom accounts stored a single order and a membership label.
    type StoredAccount = ExtendedCustomerAccount & { activeOrderId?: string; tier?: string };
    const parsed: StoredAccount[] = JSON.parse(stored);
    const customOnly = parsed.filter(c => c.isCustom).map(({ activeOrderId, tier, ...account }) => ({
      ...account,
      orderIds: account.orderIds ?? (activeOrderId ? [activeOrderId] : [])
    }));
    return [...SEED_CUSTOMERS, ...customOnly];
  } catch (err) {
    console.warn('Failed to read customer accounts from localStorage:', err);
    return SEED_CUSTOMERS;
  }
}

/**
 * Gets the current active customer from LocalStorage (defaults to Priya Sharma)
 */
export function getActiveCustomer(): ExtendedCustomerAccount {
  if (typeof window === 'undefined') {
    return SEED_CUSTOMERS[0];
  }

  try {
    const activeId = localStorage.getItem(ACTIVE_CUSTOMER_KEY);
    const list = getAvailableCustomers();
    const found = list.find(c => c.id === activeId);
    return found || SEED_CUSTOMERS[0];
  } catch (err) {
    return SEED_CUSTOMERS[0];
  }
}

/**
 * Sets the active customer ID in LocalStorage and dispatches an event
 */
export function setActiveCustomer(customer: ExtendedCustomerAccount): void {
  if (typeof window === 'undefined') return;

  try {
    localStorage.setItem(ACTIVE_CUSTOMER_KEY, customer.id);
    window.dispatchEvent(new CustomEvent('aura:customer-changed', { detail: customer }));
  } catch (err) {
    console.error('Failed to set active customer:', err);
  }
}

/**
 * Logs in a customer by Email, Phone, or ID
 */
function mobileNumber(value: string) {
  if (!/^[+\d\s()-]+$/.test(value)) return '';
  const digits = value.replace(/\D/g, '');
  if (/^91\d{10}$/.test(digits)) return digits.slice(2);
  return digits.length === 10 ? digits : '';
}

export function loginCustomer(identifier: string): ExtendedCustomerAccount | null {
  const query = identifier.trim().toLowerCase();
  if (!query) return null;
  const mobile = mobileNumber(query);
  const match = getAvailableCustomers().find(c => c.id !== 'guest' && (
    c.id.toLowerCase() === query ||
    c.email.toLowerCase() === query ||
    (mobile && mobileNumber(c.phone) === mobile) ||
    c.name.toLowerCase() === query
  ));

  if (match) {
    setActiveCustomer(match);
    return match;
  }
  return null;
}

/**
 * Logs out the active customer and sets status to Guest
 */
export function logoutCustomer(): ExtendedCustomerAccount {
  setActiveCustomer(guest);
  return guest;
}

/**
 * Returns true if customer is authenticated (not guest)
 */
export function isCustomerAuthenticated(customer?: ExtendedCustomerAccount | null): boolean {
  if (!customer) return false;
  return customer.id !== 'guest' && customer.name !== 'Guest Caller';
}

/**
 * Creates a new custom dummy account and syncs it with the live OMS
 */
export async function createCustomerAccount(params: {
  name: string;
  email: string;
  phone?: string;
  createOrder?: boolean;
  product?: string;
  orderStatus?: OrderStatus;
  daysSinceDelivery?: number;
}): Promise<ExtendedCustomerAccount> {
  const id = 'cust-' + crypto.randomUUID();
  const name = params.name.trim();
  const email = params.email.trim().toLowerCase();
  const phone = params.phone?.trim() || '';
  const mobile = mobileNumber(phone);
  if (phone && phone !== '+91' && !mobile) throw new Error('Enter a 10-digit mobile number or leave it blank.');
  const accounts = getAvailableCustomers();
  if (accounts.some(c => c.email.toLowerCase() === email || (mobile && mobileNumber(c.phone) === mobile))) {
    throw new Error('A demo profile already uses this email or mobile number.');
  }

  let order: Order | undefined;
  if (params.createOrder) {
    const product = AURA_PRODUCT_CATALOG.find(item => item.name === (params.product || 'Ceramide Barrier Cream'));
    if (!product) throw new Error('Choose a product from the catalog.');
    const response = await fetch('/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'create',
        orderData: {
          customerName: name,
          product: product.name,
          value: product.price,
          status: params.orderStatus || 'Processing',
          daysSinceDelivery: params.daysSinceDelivery
        }
      })
    });
    const result = await response.json();
    if (!response.ok || !result.result?.order) throw new Error(result.message || 'Order creation failed.');
    order = result.result.order;
  }

  const newAccount: ExtendedCustomerAccount = {
    id,
    name,
    email,
    phone: mobile ? '+91 ' + mobile : '',
    orderIds: order ? [order.orderId] : [],
    orderProduct: order?.product,
    orderStatus: order?.status,
    orderNotes: order?.notes,
    isCustom: true
  };

  const custom = getAvailableCustomers().filter(account => account.isCustom);
  localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify([...custom, newAccount]));
  setActiveCustomer(newAccount);
  return newAccount;
}

/**
 * Generates personalized voice greeting for the active customer
 */
export function getCustomerPersonalizedGreeting(customer?: ExtendedCustomerAccount | CustomerProfile | null): string {
  if (!customer || customer.id === 'guest' || !customer.name || customer.name === 'Guest Caller') {
    return 'Namaste! I am Aria from Aura Skincare. How can I help you with your orders, products, or brand policies today?';
  }

  const firstName = customer.name.split(' ')[0];

  if (customer.orderIds?.length) {
    return `Namaste ${firstName}! I am Aria from Aura Skincare. Which order or product can I help you with?`;
  }

  return `Namaste ${firstName}! Thank you for calling Aura Skincare. How may I assist you with your skincare routine or orders today?`;
}
