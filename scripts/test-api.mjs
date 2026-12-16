// Integration Test for Serverless API Route Handlers
import { SEED_CUSTOMERS } from '../lib/customerAccounts.ts';
import { GET as getOrders, POST as postOrders } from '../app/api/orders/route.ts';
import { POST as postChat } from '../app/api/chat/route.ts';
import { POST as postSummary } from '../app/api/summary/route.ts';

console.log('🧪 RUNNING API ROUTE INTEGRATION TESTS...\n');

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

async function runTests() {
  // 1. Test GET /api/orders
  console.log('📦 Testing /api/orders:');
  async function orderRequest(body) {
    return postOrders(new Request('http://localhost:3000/api/orders', {
      method: 'POST', body: JSON.stringify(body)
    }));
  }
  await orderRequest({ action: 'reset' });
  const getReq = new Request('http://localhost:3000/api/orders');
  const getRes = await getOrders(getReq);
  const getData = await getRes.json();
  assert(getData.success === true, 'GET /api/orders returned success');
  assert(getData.orders.length === 3, 'GET /api/orders returned 3 seed orders');

  // 2. Test POST /api/chat - Greeting
  console.log('\n💬 Testing /api/chat conversational turns:');
  const chatGreetReq = new Request('http://localhost:3000/api/chat', {
    method: 'POST',
    body: JSON.stringify({ userMessage: 'Hello, who are you?' })
  });
  const chatGreetRes = await postChat(chatGreetReq);
  const chatGreetData = await chatGreetRes.json();
  assert(chatGreetData.success === true, 'Greeting query succeeded');
  assert(chatGreetData.message.includes('Aria') || chatGreetData.message.includes('Aura'), 'Aria persona in response');

  // 3. Test POST /api/chat - Order Tracking ORD-101
  const chat101Req = new Request('http://localhost:3000/api/chat', {
    method: 'POST',
    body: JSON.stringify({ userMessage: 'Where is my order ORD-101?' })
  });
  const chat101Res = await postChat(chat101Req);
  const chat101Data = await chat101Res.json();
  assert(chat101Data.success === true, 'ORD-101 tracking succeeded');
  assert(chat101Data.message.includes('BlueDart') || chat101Data.message.includes('delivery'), 'Carrier/delivery mentioned');
  assert(chat101Data.toolCalls.length > 0, 'Tool calling triggered for ORD-101');

  // 4. Test POST /api/chat - Cancel Attempt on ORD-101 (Dispatched)
  const chatCancel101Req = new Request('http://localhost:3000/api/chat', {
    method: 'POST',
    body: JSON.stringify({ userMessage: 'Please cancel my order ORD-101' })
  });
  const chatCancel101Res = await postChat(chatCancel101Req);
  const chatCancel101Data = await chatCancel101Res.json();
  assert(chatCancel101Data.success === true, 'Cancel attempt executed');
  assert(chatCancel101Data.message.toLowerCase().includes('refuse') || chatCancel101Data.message.toLowerCase().includes('cannot cancel'), 'Refusal advice or denial communicated');

  // 5. Test POST /api/chat - Return Attempt on ORD-102 (14 days ago)
  const chatReturn102Req = new Request('http://localhost:3000/api/chat', {
    method: 'POST',
    body: JSON.stringify({ userMessage: 'I want to return ORD-102' })
  });
  const chatReturn102Res = await postChat(chatReturn102Req);
  const chatReturn102Data = await chatReturn102Res.json();
  assert(chatReturn102Data.success === true, 'Return check executed');
  assert(chatReturn102Data.message.includes('14 days') || chatReturn102Data.message.includes('7 days'), 'Policy timeline enforced in voice response');

  async function ask(userMessage, previous) {
    const messages = previous ? [{ role: 'assistant', content: previous }] : [];
    messages.push({ role: 'user', content: userMessage });
    const response = await postChat(new Request('http://localhost:3000/api/chat', {
      method: 'POST',
      body: JSON.stringify({ userMessage, messages, customerProfile: SEED_CUSTOMERS[0] })
    }));
    return response.json();
  }

  const overview = await ask('List my orders');
  assert(['101', '102', '103'].every(id => overview.message.includes(id)), 'All three orders are listed together');
  const clarification = await ask('Please cancel my order');
  assert(clarification.message.includes('Which order') && !clarification.toolCalls.length, 'Ambiguous cancellation asks for an order');
  const denial = await ask('The serum', clarification.message);
  assert(denial.toolCalls[0]?.params.order_id === 'ORD-101' && denial.message.includes('refuse'), 'Product selection continues cancellation with the correct policy');
  const sunscreen = await ask('Can I return my sunscreen?');
  assert(sunscreen.message.includes('14 days'), 'Sunscreen maps to the delivered order');
  const faceWash = await ask('Track my face wash');
  assert(faceWash.message.includes('103') && faceWash.message.includes('processing'), 'Face wash maps to the processing order');
  const eligibility = await ask('Can I cancel order 103?');
  assert(eligibility.toolCalls[0]?.toolName === 'get_order_details', 'An eligibility question only checks the order');
  const conflict = await ask('Cancel my serum order 103');
  assert(!conflict.toolCalls.length, 'Conflicting order and product require clarification');
  const negative = await ask("Don't cancel order 103");
  assert(!negative.toolCalls.length, 'Negated request leaves the order alone');

  const fee = await ask('Is there a fee to cancel order 103?');
  assert(fee.message.includes('fee') && !fee.toolCalls.length, 'A question about cost cannot cancel an order');
  const reported = await ask('I was told to cancel order 103');
  assert(reported.toolCalls[0]?.result.status === 'Processing', 'Reported speech leaves the order processing');
  const multiple = await ask('one zero three or one zero two', clarification.message);
  assert(!multiple.toolCalls.length, 'Multiple spoken choices require clarification');
  const followUp = await ask('Can I cancel it?', faceWash.message);
  assert(followUp.toolCalls[0]?.result.orderId === 'ORD-103', 'A follow-up uses the single order being discussed');
  const premature = await ask('Can I return order 103?');
  assert(premature.message.includes('require a delivered order'), 'Processing orders cannot be returned');
  const shipping = await ask('How much is delivery for 499 rupees?');
  assert(shipping.message.includes('free shipping') && !shipping.toolCalls.length, 'Free delivery starts at 499');
  const stale = await ask('What is the status of my refund on order 102?');
  assert(stale.message.includes('payment updates'), 'Refund status is distinct from return eligibility');
  const missing = await ask('Track order 999');

  // 6. Test POST /api/chat - Successful Cancel on ORD-103 (Processing)
  const chatCancel103Req = new Request('http://localhost:3000/api/chat', {
    method: 'POST',
    body: JSON.stringify({ userMessage: 'Cancel order ORD-103 please' })
  });
  const chatCancel103Res = await postChat(chatCancel103Req);
  const chatCancel103Data = await chatCancel103Res.json();
  assert(chatCancel103Data.success === true, 'Cancel on ORD-103 executed');
  assert(chatCancel103Data.message.toLowerCase().includes('cancelled'), 'Cancellation confirmation in message');

  const duplicate = await orderRequest({ action: 'create', orderData: getData.orders[2] });
  assert(duplicate.status === 409, 'Duplicate IDs cannot overwrite a cancelled order');
  const after = await (await getOrders(new Request('http://localhost/api/orders?reset=true'))).json();
  assert(after.orders[2].status === 'Cancelled' && !after.orders[2].policyNotes.includes('eligible'), 'Reading orders cannot reset a cancellation');
  const delivery = { ...getData.orders[1], orderId: 'ORD-104', deliveredDate: undefined, daysSinceDelivery: 0 };
  const today = await (await orderRequest({ action: 'create', orderData: delivery })).json();
  assert(today.result.order.deliveredDate === 'today', 'Zero days since delivery means today');
  const opened = await ask('Can I return my opened order 104?');
  assert(opened.message.includes('ineligible'), 'Opened products are excluded within the return window');
  const malformed = await orderRequest({ action: 'create', orderData: { ...delivery, orderId: 'invalid' } });
  assert(malformed.status === 400, 'Malformed IDs cannot silently create a new order');

  // 7. Test POST /api/summary - Structured JSON Generation
  console.log('\n📊 Testing /api/summary:');
  const mockTranscript = [
    { id: '1', speaker: 'customer', text: 'Where is my order ORD-101?', timestamp: '10:00:00' },
    { id: '2', speaker: 'aria', text: 'Your order ORD-101 is out for delivery with BlueDart and expected by 6 PM today.', timestamp: '10:00:02' }
  ];
  const summaryReq = new Request('http://localhost:3000/api/summary', {
    method: 'POST',
    body: JSON.stringify({ transcript: mockTranscript, durationSeconds: 25 })
  });
  const summaryRes = await postSummary(summaryReq);
  const summaryData = await summaryRes.json();
  assert(summaryData.success === true, 'Summary endpoint succeeded');
  assert(summaryData.summary.customer_intent === 'ORDER_TRACKING', 'Intent classified as ORDER_TRACKING');
  assert(summaryData.summary.order_id === 'ORD-101', 'Order ID captured as ORD-101');
  assert(summaryData.summary.resolution_status === 'RESOLVED', 'Resolution status is RESOLVED');
  assert(typeof summaryData.summary.call_summary === 'string' && summaryData.summary.call_summary.length > 10, 'Executive summary generated');

  async function summarize(question, answer) {
    const response = await postSummary(new Request('http://localhost/api/summary', {
      method: 'POST',
      body: JSON.stringify({ transcript: [
        { speaker: 'customer', text: question },
        { speaker: 'aria', text: answer.message, toolCalls: answer.toolCalls },
        { speaker: 'customer', text: 'Thanks' },
        { speaker: 'aria', text: 'You are welcome.' }
      ], durationSeconds: 0 })
    }));
    return (await response.json()).summary;
  }
  const failedLookup = await summarize('Track order 999', missing);
  assert(failedLookup.resolution_status === 'UNRESOLVED', 'A failed lookup is not a resolved call');
  assert(failedLookup.duration_seconds === 0, 'Summary preserves zero seconds');
  const cancelled = await summarize('Cancel the face wash', chatCancel103Data);
  assert(cancelled.order_id === 'ORD-103' && cancelled.resolution_status === 'RESOLVED', 'Preserve confirmed cancellation after thanks');
  const rejected = await summarize('Return 104', opened);
  assert(rejected.resolution_status === 'DENIED_POLICY_LIMITATION', 'Summarize a denial for a newly created order');

  console.log(`\n🎉 SUMMARY: ${passedTests}/${totalTests} API TESTS PASSED\n`);
}

runTests().catch(err => {
  console.error('Fatal API test error:', err);
  process.exit(1);
});
