// Unit Test Suite for Policy Engine, Regex Normalizer, and Voice Formatter
import {
  normalizeOrderId,
  getOrderDetails,
  cancelOrder,
  getAllOrders,
  resetOrderDatabase
} from '../lib/orderDatabase.ts';
import { normalizeTextForVoice } from '../lib/voiceNormalizer.ts';

console.log('🧪 RUNNING DETERMINISTIC POLICY ENGINE & VOICE NORMALIZER TESTS...\n');

let passedTests = 0;
let totalTests = 0;

function assert(condition, message) {
  totalTests++;
  if (condition) {
    console.log(`  ✅ PASS: ${message}`);
    passedTests++;
  } else {
    console.error(`  ❌ FAIL: ${message}`);
    process.exitCode = 1;
  }
}

// 1. REGEX NORMALIZER TESTS
console.log('🔍 Group 1: Order ID Regex Normalizer');
assert(normalizeOrderId('ORD-101') === 'ORD-101', 'Direct canonical ORD-101');
assert(normalizeOrderId('ord 101') === 'ORD-101', 'Lowercase with space "ord 101"');
assert(normalizeOrderId('order 102') === 'ORD-102', 'Spoken phrase "order 102"');
assert(normalizeOrderId('ORD one zero three') === 'ORD-103', 'Spoken numbers "ORD one zero three"');
assert(normalizeOrderId('can you check 101 please') === 'ORD-101', 'Embedded digits "can you check 101 please"');
assert(normalizeOrderId('o r d 101') === 'ORD-101', 'Letter-spaced "o r d 101"');
assert(normalizeOrderId('invalid-string') === null, 'Gibberish returns null');

assert(normalizeOrderId('order one hundred and three') === 'ORD-103', 'Recognize hundreds in order numbers');
assert(normalizeOrderId('order one oh two') === 'ORD-102', 'Recognize oh as a spoken zero');
assert(normalizeOrderId('order 103 102') === null, 'Never merge distinct order IDs');
assert(normalizeOrderId('499 rupees') === null, 'Prices are not order IDs');
assert(normalizeTextForVoice('Order ORD-101') === 'Order O-R-D 101', 'Avoid speaking order twice');

// 2. ORDER LOOKUP TESTS
console.log('\n📦 Group 2: Order Lookup & Policy Detection');
resetOrderDatabase();

const ord101 = getOrderDetails('ORD-101');
assert(ord101.found === true, 'ORD-101 is found');
assert(ord101.status === 'Out for Delivery', 'ORD-101 status is Out for Delivery');
assert(ord101.carrier === 'BlueDart', 'ORD-101 carrier is BlueDart');
assert(ord101.canCancel === false, 'ORD-101 cannot be cancelled');

const ord102 = getOrderDetails('ORD-102');
assert(ord102.found === true, 'ORD-102 is found');
assert(ord102.status === 'Delivered', 'ORD-102 is Delivered');
assert(ord102.daysSinceDelivery === 14, 'ORD-102 delivered 14 days ago');
assert(ord102.canReturn === false, 'ORD-102 return is blocked by 7-day rule');

const ord103 = getOrderDetails('ORD-103');
assert(ord103.found === true, 'ORD-103 is found');
assert(ord103.status === 'Processing', 'ORD-103 is Processing');
assert(ord103.canCancel === true, 'ORD-103 is eligible for cancellation');

const ord999 = getOrderDetails('ORD-999');
assert(ord999.found === false, 'ORD-999 gracefully reported as not found');

// 3. CANCELLATION STATE MUTATION TESTS
console.log('\n🛡️ Group 3: Cancellation State Machine & Policy Enforcement');
// Attempt cancelling ORD-101 (Out for delivery) -> must reject
const cancel101 = cancelOrder('ORD-101');
assert(cancel101.success === false, 'ORD-101 cancellation is rejected');
assert(cancel101.error === 'POLICY_VIOLATION_CANNOT_CANCEL_DISPATCHED', 'Correct error code for dispatched cancellation');

// Attempt cancelling ORD-102 (Delivered) -> must reject
const cancel102 = cancelOrder('ORD-102');
assert(cancel102.success === false, 'ORD-102 cancellation is rejected');

// Attempt cancelling ORD-103 (Processing) -> must succeed and mutate status
const cancel103 = cancelOrder('ORD-103');
assert(cancel103.success === true, 'ORD-103 cancellation succeeds');
assert(cancel103.status === 'Cancelled', 'ORD-103 status changed to Cancelled');

// Verify DB updated
const ord103After = getOrderDetails('ORD-103');
assert(ord103After.status === 'Cancelled', 'In-memory DB reflects Cancelled status for ORD-103');
assert(ord103After.canCancel === false, 'Cancelled order cannot be cancelled again');

// 4. VOICE NORMALIZER TESTS
console.log('\n🎙️ Group 4: Voice Text Normalizer');
const rawText = "Your order **ORD-101** of *Vitamin C Serum* is out for delivery! The total was ₹699. Please pay via COD or UPI. Details:\n- Carrier: BlueDart";
const voiceText = normalizeTextForVoice(rawText);
assert(!voiceText.includes('*'), 'Markdown asterisks removed');
assert(!voiceText.includes('₹'), 'Currency glyph removed');
assert(voiceText.includes('699 Rupees'), 'Currency converted to "699 Rupees"');
assert(voiceText.includes('Order O-R-D 101'), 'ORD-101 converted to "Order O-R-D 101"');
assert(voiceText.includes('Cash on Delivery'), 'COD expanded to Cash on Delivery');
assert(voiceText.includes('U-P-I'), 'UPI expanded to U-P-I');

// Regression test for word boundary bug
const listText = "I can only help with Aura Skincare products, orders, returns or policies.";
const normList = normalizeTextForVoice(listText);
assert(!normList.includes('orde,'), 'Word "orders," preserved without corruption');
assert(normList.includes('orders,'), 'Word "orders," correctly present');

// 5. CUSTOMER NAME LOOKUP TESTS
console.log('\n👤 Group 5: Customer Name Lookup');
import { findOrdersByCustomerName } from '../lib/orderDatabase.ts';
const priyaOrders = findOrdersByCustomerName('Priya Sharma');
assert(priyaOrders.length === 3, 'All demo orders belong to Priya Sharma');
assert(findOrdersByCustomerName('Priya').length === 3, 'First name lookup includes all orders');
assert(getOrderDetails('Priya Sharma').error === 'MULTIPLE_ORDERS', 'A name alone never picks the first order');
assert(getOrderDetails('Priya ORD-999').found === false, 'An unknown ID stays unknown even with a matching name');

import { selectFallbackVoice, isPlaybackEcho, PlaybackHistory } from '../lib/callAudio.ts';
const unknown = { name: 'Default English', lang: 'en-IN' };
const male = { name: 'Microsoft Ravi Natural', lang: 'en-IN' };
const zira = { name: 'Microsoft Zira Desktop', lang: 'en-US' };
const neerja = { name: 'Microsoft Neerja Online (Natural)', lang: 'en-IN' };
assert(!selectFallbackVoice([unknown, male]), 'No fallback to a male or unspecified voice');
assert(selectFallbackVoice([male, zira]) === zira, 'Select a known female fallback');
assert(selectFallbackVoice([zira, neerja]) === neerja, 'Prefer Neerja when available');
assert(isPlaybackEcho('calling Aura', 'Thank you for calling Aura.'), 'Filter partial playback echo');
assert(!isPlaybackEcho('Wait', 'Please wait'), 'Allow direct interruptions');

const playback = new PlaybackHistory();
playback.start('Namaste Priya! I am Aria from Aura Skincare. Which order or product can I help you with?');
assert(!playback.callerText("I'm Arya from our skin care", true), 'Ignore misheard greeting audio');
assert(!playback.callerText('which order of product can I help you', false), 'Ignore imperfect interim echo');
assert(playback.callerText('can I help you with wait track my order', true) === 'wait track my order', 'Keep a caller interruption mixed with echo');
assert(playback.callerText("can I help you with don't cancel my order", true) === "don't cancel my order", 'Preserve negative instructions');
playback.end();
playback.start('Order O-R-D 101 for Vitamin C Serum 30ml is out for delivery.');
assert(!playback.callerText('I am Aria from Aura Skincare', true), 'Ignore the previous reply arriving late');
assert(!playback.callerText('order one zero one for vitamin c serum thirty milliliters', true), 'Ignore spoken order and unit variants');
assert(playback.callerText('order 102', true) === 'order 102', 'Allow a different order number');
assert(playback.callerText('cancel order 101', true) === 'cancel order 101', 'Allow a new request about the same order');

// 6. BOTANICAL PRODUCT & INGREDIENT CATALOG TESTS
console.log('\n🌿 Group 6: Product & Ingredient Knowledge Base');
import { AURA_PRODUCT_CATALOG } from '../lib/brandKnowledge.ts';
assert(AURA_PRODUCT_CATALOG.length === 6, 'Product catalog contains exactly 6 botanical products');
const vitC = AURA_PRODUCT_CATALOG.find(p => p.id === 'prod-vit-c');
assert(vitC && vitC.ingredients.includes('15% Ethyl Ascorbic Acid'), 'Vitamin C Serum contains 15% Ethyl Ascorbic Acid');
assert(vitC.usageTip.includes('sunscreen'), 'Vitamin C usage recommends sunscreen');

const kumkumadi = AURA_PRODUCT_CATALOG.find(p => p.id === 'prod-kumkumadi');
assert(kumkumadi && kumkumadi.ingredients.includes('Kashmiri Saffron'), 'Kumkumadi Oil contains Kashmiri Saffron');

// 7. CUSTOMER ACCOUNT & GREETINGS
console.log('\n🎙️ Group 7: Customer Account & Personalized Greetings');
import { getCustomerPersonalizedGreeting, SEED_CUSTOMERS } from '../lib/customerAccounts.ts';
import { loginCustomer } from '../lib/customerAccounts.ts';
assert(loginCustomer('9820144321')?.id === 'cust-101', 'Login accepts the displayed local phone format');
assert(loginCustomer('91') === null, 'A country code cannot sign in as a guest');
import { computeTelemetryKPIs } from '../lib/telemetryStore.ts';
const measured = computeTelemetryKPIs([{
  transcript: [{ replyLatencyMs: 150 }, { replyLatencyMs: 250 }, {}],
  summary: { resolution_status: 'UNRESOLVED' },
  durationSeconds: 0
}]);
assert(measured.avgLatencyMs === 200 && measured.avgDuration === '0s', 'Use measured turns and preserve zero duration');
assert(computeTelemetryKPIs([]).avgLatencyMs === null, 'Do not invent latency before playback');

const priyaGreeting = getCustomerPersonalizedGreeting(SEED_CUSTOMERS[0]);
assert(priyaGreeting.includes('Namaste Priya'), 'Greeting addresses Priya by first name');
assert(SEED_CUSTOMERS[0].orderIds.join() === priyaOrders.map(order => order.orderId).join(), 'Demo profile links every order');
assert(SEED_CUSTOMERS.filter(account => account.id !== 'guest').length === 1, 'Exactly one demo customer');
assert(!priyaGreeting.includes('out for delivery'), 'Greeting does not assume a particular order');

const guestGreeting = getCustomerPersonalizedGreeting(SEED_CUSTOMERS.find(account => account.id === 'guest'));
assert(guestGreeting.includes('I am Aria from Aura Skincare'), 'Guest greeting provides friendly brand welcome');

console.log(`\n🎉 SUMMARY: ${passedTests}/${totalTests} TESTS PASSED\n`);

