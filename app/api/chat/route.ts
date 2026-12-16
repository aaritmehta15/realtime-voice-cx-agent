import { NextRequest, NextResponse } from 'next/server';
import { getOrderDetails, cancelOrder, getAllOrders, normalizeOrderId, orderIdsInSpeech, findOrdersByCustomerName } from '@/lib/orderDatabase';
import { normalizeTextForVoice } from '@/lib/voiceNormalizer';
import { CustomerProfile } from '@/lib/types';

const SYSTEM_PROMPT = `You are Aria, an intelligent, empathetic, and professional Indian customer support specialist for Aura Skincare—a premium Indian organic botanical skincare brand.

AURA SKINCARE BRAND & POLICY RULES (STRICT):
1. SHIPPING:
   - Free delivery on orders of ₹499 or more.
   - Orders below ₹499 have a flat ₹50 shipping fee.
   - Standard delivery takes 3 to 5 business days via BlueDart and Delhivery.
2. RETURN & REFUND POLICY:
   - Returns are accepted strictly within 7 days of delivery.
   - Products MUST be unopened, unused, with safety seal intact in original packaging.
   - Opened or used products CANNOT be returned for hygiene reasons.
   - Direct product exchanges are NOT supported. Customers must return the unopened product within 7 days and place a new order on the website.
3. DAMAGED / DEFECTIVE PRODUCTS POLICY:
   - Damaged, defective, broken, or leaking items upon delivery MUST be reported within 48 hours of delivery with photographic proof.
   - When verified within 48 hours, Aura issues an immediate free replacement dispatch (or refund) without requiring the broken item to be shipped back.
   - Damage reports past 48 hours of delivery are strictly declined under transit policy.
4. CANCELLATION POLICY:
   - Orders can be cancelled ONLY while their status is "Processing".
   - Once an order is "Shipped" or "Out for Delivery", it CANNOT be cancelled in the system. The customer MUST politely refuse delivery when the courier arrives at the doorstep.
5. CASH ON DELIVERY (COD):
   - Available for orders up to ₹2,500.
   - Customers can pay via Cash or UPI QR scan at the doorstep.
6. OUT OF SCOPE:
   - Only assist with Aura Skincare products, policies, and orders. Politely decline out-of-scope requests (e.g., flight booking, weather, outside products).

AURA PRODUCT & INGREDIENT CATALOG:
1. Vitamin C Glow Serum (30ml, ₹699):
   - Active Ingredients: 15% Ethyl Ascorbic Acid, 0.5% Ferulic Acid, 1% Hyaluronic Acid, Orange Peel Extract.
   - Benefits: Fades dark spots and hyperpigmentation, stimulates collagen, provides environmental antioxidant defense.
   - How to use: Apply 3 to 4 drops every morning on clean skin before applying sunscreen.
2. Hydrating Sunscreen SPF 50 (50g, ₹499):
   - Active Ingredients: Broad Spectrum PA++++ UV filters, Ceramide NP, Centella Asiatica (Cica), 2% Niacinamide.
   - Benefits: Zero white cast, non-greasy dewy finish, strengthens skin moisture barrier.
   - How to use: Apply two finger lengths 15 minutes before sun exposure. Reapply every 2 to 3 hours.
3. Green Tea Face Wash + Toner (150ml, ₹850):
   - Active Ingredients: Organic Darjeeling Green Tea, 1% Salicylic Acid (BHA), Tea Tree Leaf Oil, Niacinamide.
   - Benefits: Deep pore purification, controls excess oil, balances skin pH, prevents acne breakouts.
   - How to use: Massage one pump onto damp face morning and night, then rinse with lukewarm water.
4. Kumkumadi Night Oil (15ml, ₹1299):
   - Active Ingredients: Kashmiri Saffron (Kumkuma), 24k Gold Bhasma, Sandalwood (Chandan), Lotus Stamen, Sesame Oil.
   - Benefits: Traditional Ayurvedic overnight nourishment, boosts elasticity, restores a luminous golden glow.
   - How to use: Warm 2 to 3 drops in clean palms and gently press into face and neck before bedtime.
5. Ceramide Barrier Cream (50g, ₹749):
   - Active Ingredients: 5 Essential Ceramides (EOP, NS, NP, AS, AP), Colloidal Oat Extract, Plant-derived Squalane.
   - Benefits: Repairs damaged skin barrier, soothes redness and irritation, locks in 72-hour deep moisture.
   - How to use: Smooth over face and neck as the final moisturizer step in morning and evening routines.
6. Rosewater Balancing Mist (100ml, ₹399):
   - Active Ingredients: 100% Pure Steam-Distilled Kannauj Rose Petal Hydrosol, Aloe Barbadensis Leaf Juice.
   - Benefits: Instant mid-day hydration, calms irritation, primes skin for serums and moisturizers.
   - How to use: Mist generously over face anytime skin feels tight or dry.

VOICE-FIRST COMMUNICATION RULES:
- Keep answers concise and natural for spoken audio (maximum 2 to 3 sentences).
- Do NOT use markdown symbols, bullet points, headers, or asterisks.
- Pronounce currency as "Rupees" (never write ₹).
- Pronounce Order IDs clearly (e.g., "Order O-R-D 101").
- If the customer asks about an order without an ID, ask which product or order number they mean when multiple orders match. Never guess an order or claim a cancellation without a successful result.
- Never promise anything outside the stated brand policies.

TOOLS AVAILABLE:
- get_order_details(order_id: string): Look up real-time status and policy info for an order by Order ID (ORD-101) or customer name (e.g. "Priya Sharma").
`;

const TOOL_DEFINITIONS = [
  {
    type: 'function',
    function: {
      name: 'get_order_details',
      description: 'Retrieve real-time order information and policy eligibility from Aura Skincare database using Order ID (ORD-101) or customer name (Priya Sharma).',
      parameters: {
        type: 'object',
        properties: {
          order_id: {
            type: 'string',
            description: 'The order identifier (e.g. ORD-101, ORD-102, ORD-103) or customer name (e.g. Priya Sharma).'
          }
        },
        required: ['order_id']
      }
    }
  }
];

type Message = { role: string; content: string };

function shippingAnswer(text: string) {
  if (!/\b(shipping|delivery|deliver)\b/.test(text) ||
      !/\b(free|cost|charge|charges|fees?|price|how much|timelines?)\b/.test(text)) return null;
  const amount = text.match(/(?:₹|rs\.?|inr|for|worth|of)\s*([\d,]+)|([\d,]+)\s*rupees?/);
  const value = Number((amount?.[1] || amount?.[2])?.replaceAll(',', ''));
  let price = 'Shipping is free for orders of 499 Rupees or more and costs 50 Rupees below that.';
  if (value > 0) price = value >= 499 ? 'Your order qualifies for free shipping.' : 'Shipping costs 50 Rupees for that amount.';
  return { message: price + ' Delivery takes 3 to 5 business days.', toolCalls: [] };
}

function resolveOrderRequest(text: string, messages: Message[], profile?: CustomerProfile) {
  const lower = text.toLowerCase();
  if (/\b(flight|cricket|goa|weather|hotel|movie|exchange|ingredients|cash on delivery|cod)\b/.test(lower)) return null;
  const shipping = shippingAnswer(lower);
  if (shipping) return shipping;
  const ids = orderIdsInSpeech(text);
  const id = ids.length === 1 ? ids[0] : null;
  const named = findOrdersByCustomerName(text);
  const orders = named.length ? named : getAllOrders().filter(order =>
    profile && profile.id !== 'guest' && order.customerName.toLowerCase() === profile.name.toLowerCase()
  );
  const previous = messages.filter(message => message.role === 'assistant').at(-1)?.content ?? '';
  const pending = previous.match(/^Which order should I (track|cancel|return|check for damage)\?/i)?.[1];
  const damage = /\b(broken|damaged|leaking|leak|shattered|spilled|defective|cracked)\b/.test(lower);
  const cancellation = /\bcancel\b/.test(lower);
  const returns = /\b(return|refund)\b/.test(lower);
  const tracking = /\b(track|tracking|status|where is|where's|when will|my orders?|my package|my shipment|list orders|show orders)\b/.test(lower);
  const words = lower.split(/\W+/);
  const products = orders.filter(order => {
    const keywords: string[] = order.product.toLowerCase().match(/[a-z]{4,}/g) ?? [];
    return keywords.some(word => !['face', 'green', 'hydrating', 'glow'].includes(word) && words.includes(word)) ||
      (keywords.includes('green') && /\bgreen tea\b|\bfacewash\b/.test(lower));
  });
  const productId = products.length === 1 ? products[0].orderId : null;
  const referringBack = /\b(it|that one|that order|this order)\b/.test(lower);
  const priorId = referringBack && !pending ? normalizeOrderId(previous) : null;
  const selection = id || productId || (orders.some(order => order.orderId === priorId) ? priorId : null);
  const selectionOnly = pending && selection && words.every(word =>
    !word || /^(the|my|its|it|is|please|number|order|ord|o|r|d|one|two|three|four|five|six|seven|eight|nine|zero|oh|hundred|and|\d+)$/.test(word) ||
    products.some(order => order.product.toLowerCase().split(/\W+/).includes(word))
  );
  if (!ids.length && !damage && !cancellation && !returns && !tracking && !selectionOnly) return null;
  if (/\b(policy|policies)\b/.test(lower)) return null;

  let action = 'track';
  if (damage) action = 'check for damage';
  else if (returns) action = 'return';
  else if (cancellation) action = 'cancel';
  else if (selectionOnly) action = pending;

  if (ids.length > 1 || (id && products.length && !products.some(order => order.orderId === id))) {
    if (pending && !cancellation && !returns && !damage && !tracking) action = pending;
    return { message: `Which order should I ${action}? Please give one order number.`, toolCalls: [] };
  }
  if (/\brefund\b/.test(lower) && /\b(status|pending|where|when|received|credited)\b/.test(lower)) {
    return { message: 'Refunds usually take 5 to 7 business days after approval. I cannot see individual payment updates. Please contact support@auraskin.com with your order number.', toolCalls: [] };
  }
  if (action === 'cancel' && /\b(don['’]?t|do not|never|can['’]?t|cannot|not|stop|no longer|avoid|unless|except|keep|forget|change my mind)\b/.test(lower)) {
    return { message: 'I have left your orders as they are.', toolCalls: [] };
  }

  // Questions, reported speech and conditional requests must never execute a cancellation.
  const request = lower
    .replace(/^(?:(?:hey|hi|aria|okay|ok|yes|please|kindly|now)[,\s]+)+/, '')
    .replace(/^(?:(?:can|could|would|will) you|i (?:want|need|would like)(?: you)? to|i['’]d like to)\s+/, '');
  const directRequest = /^(?:please |kindly )?cancel\b/.test(request);
  const conditional = /\b(if|whether|unless|before|after|until|fee|cost|charges?|possible|allowed|instead|or|both|all|maybe|later|why|how|what|when|did|eligible|tomorrow|subscription|membership|appointment|ticket)\b/.test(lower);
  const askingEligibility = action === 'cancel' && (conditional || (!directRequest && !selectionOnly));
  if (action === 'cancel' && /\b(fee|cost|charges?)\b/.test(lower)) {
    return { message: 'The cancellation policy does not specify a fee. Please contact support@auraskin.com to confirm the cost.', toolCalls: [] };
  }
  if (askingEligibility && !selection) {
    return { message: 'Only processing orders can be cancelled. To cancel one, say cancel followed by its order number.', toolCalls: [] };
  }

  const target = lower.replace(/hundred and /g, 'hundred ').replace(/face wash and toner/g, 'face wash');
  if (action === 'cancel' && (!selection || /\b(and|also)\b/.test(target))) {
    return { message: 'Which order should I cancel? Please say the product or order number.', toolCalls: [] };
  }
  if (orders.length > 1 && !selection) {
    if (action === 'track' && /\b(orders|all|list)\b/.test(lower)) {
      const statuses = orders.map(order => `${order.orderId}, ${order.product}, ${order.status.toLowerCase()}`);
      return { message: statuses.join('. ') + '.', toolCalls: [] };
    }
    return { message: `Which order should I ${action}? Please say the product or order number.`, toolCalls: [] };
  }
  const orderId = selection || orders[0]?.orderId;
  if (!orderId) return { message: `Which order should I ${action}? Please say your order number.`, toolCalls: [] };

  const details = getOrderDetails(orderId);
  const toolCalls = [{ toolName: 'get_order_details', params: { order_id: orderId, action }, result: details }];
  if (!details.found) return { message: details.message, toolCalls };
  if (askingEligibility) {
    const message = details.canCancel
      ? `${orderId} is processing and can be cancelled. Say cancel followed by the order number to proceed.`
      : `${orderId} is ${details.status?.toLowerCase()}. Only processing orders can be cancelled.`;
    return { message, toolCalls };
  }
  if (action === 'cancel') {
    const result = cancelOrder(orderId);
    return {
      message: result.message,
      toolCalls: [{ toolName: 'cancel_order', params: { order_id: orderId }, result }]
    };
  }
  if ((action === 'check for damage' || action === 'return') && details.status !== 'Delivered') {
    return {
      message: `${orderId} is marked ${details.status?.toLowerCase()}. Returns and damage claims require a delivered order. If you already received it, please contact support@auraskin.com.`,
      toolCalls
    };
  }
  if (action === 'check for damage') {
    const message = (details.daysSinceDelivery ?? 0) > 2
      ? `Your ${details.product} was delivered ${details.daysSinceDelivery} days ago. We need a photo within 48 hours of delivery, so this order is outside the replacement window.`
      : `I am sorry your ${details.product} arrived damaged. Please email a photo and ${orderId} to support@auraskin.com within 48 hours of delivery for a free replacement.`;
    return { message, toolCalls };
  }
  if (action === 'return') {
    if (/\b(opened|used|broken seal)\b/.test(lower) && !/\b(not|never|haven['’]?t) (?:been )?(opened|used)\b/.test(lower)) {
      return { message: 'Opened or used items are ineligible for a return, even within 7 days.', toolCalls };
    }
    const message = !details.canReturn
      ? `Your ${details.product} was delivered ${details.daysSinceDelivery} days ago, outside our return window of 7 days.`
      : `For ${orderId}, we accept returns within 7 days of delivery for unopened, unused items with the original seals intact.`;
    return { message, toolCalls };
  }

  let message = `${orderId} for ${details.product} is ${details.status?.toLowerCase()}.`;
  if (details.status === 'Out for Delivery' || details.status === 'Shipped') {
    message += ` ${details.carrier || 'Your courier'}. ${details.estimatedDelivery || ''}`;
  } else if (details.status === 'Delivered') {
    message = `${orderId} for ${details.product} was delivered ${details.deliveredDate || 'recently'} via ${details.carrier || 'your courier'}.`;
  }
  return { message, toolCalls };
}

function handleDeterministicFallback(userMessage: string, customerProfile?: CustomerProfile | null) {
  const lower = userMessage.toLowerCase();

  // Out of scope check
  if (lower.includes('flight') || lower.includes('goa') || lower.includes('weather') || lower.includes('cricket') || lower.includes('hotel') || lower.includes('movie')) {
    return {
      message: "I can only assist with Aura Skincare orders, organic products, and brand policies. Is there anything regarding your skincare order I can help you with today?",
      toolCalls: []
    };
  }

  // Product Exchange Policy Check (Direct exchanges not supported)
  if (lower.includes('exchange')) {
    return {
      message: "Under Aura Skincare policy, direct product exchanges are not supported. If your item is unopened, you can return it within 7 days of delivery for a refund and place a new order on our website.",
      toolCalls: []
    };
  }

  if (/\bcancell?ation\b|\bcancel\b/.test(lower)) {
    return { message: 'Only orders that are still processing can be cancelled. You can refuse delivery for a dispatched order.', toolCalls: [] };
  }
  if (/\b(returns?|refunds?)\b/.test(lower)) {
    return { message: 'We accept returns within 7 days of delivery for unopened, unused products in their original packaging.', toolCalls: [] };
  }

  // Product & Ingredient Consultations
  // Vitamin C Glow Serum
  if (lower.includes('vitamin c') || (lower.includes('serum') && !lower.includes('sunscreen') && !lower.includes('oil'))) {
    return {
      message: "Our Vitamin C Glow Serum contains 15% Ethyl Ascorbic Acid, 0.5% Ferulic Acid, and 1% Hyaluronic Acid with Orange Peel Extract. It brightens skin, fades dark spots, and protects against environmental damage. Apply 3 to 4 drops every morning on clean skin before applying sunscreen.",
      toolCalls: []
    };
  }

  // Sunscreen SPF 50
  if (lower.includes('sunscreen') || lower.includes('spf') || lower.includes('sun protection')) {
    return {
      message: "Our Hydrating Sunscreen SPF 50 provides Broad Spectrum PA++++ UV protection enriched with Ceramide NP, Centella Asiatica, and 2% Niacinamide. It leaves zero white cast and delivers a dewy, non-greasy finish. Apply two finger lengths 15 minutes before sun exposure.",
      toolCalls: []
    };
  }

  // Green Tea Face Wash / Cleanser / Acne
  if (lower.includes('face wash') || lower.includes('cleanser') || lower.includes('green tea') || lower.includes('acne') || lower.includes('oily skin')) {
    return {
      message: "Our Green Tea Face Wash + Toner contains Organic Darjeeling Green Tea, 1% Salicylic Acid BHA, and Tea Tree Leaf Oil. It purifies pores deeply, balances excess sebum, and prevents breakouts without drying the skin. Gently massage one pump onto wet skin morning and evening.",
      toolCalls: []
    };
  }

  // Kumkumadi Night Oil / Saffron / Face Oil / Elasticity
  if (lower.includes('kumkumadi') || lower.includes('night oil') || lower.includes('saffron') || lower.includes('anti-aging') || lower.includes('wrinkles')) {
    return {
      message: "Our Kumkumadi Night Oil is formulated with authentic Kashmiri Saffron, 24-karat Gold Bhasma, Sandalwood, and Lotus Stamen in Pure Sesame Oil. It delivers intensive Ayurvedic overnight radiance, firms skin elasticity, and restores a natural golden glow. Warm 2 to 3 drops in palms and press into skin before bedtime.",
      toolCalls: []
    };
  }

  // Ceramide Barrier Cream / Moisturizer / Dry skin / Redness
  if (lower.includes('ceramide') || lower.includes('barrier') || lower.includes('moisturizer') || lower.includes('dry skin') || lower.includes('peeling')) {
    return {
      message: "Our Ceramide Barrier Cream features 5 essential ceramides, Colloidal Oat Extract, and plant-derived Squalane. It deeply repairs compromised skin barriers, calms irritation, and locks in 72-hour moisture. Smooth over face and neck morning and night.",
      toolCalls: []
    };
  }

  // Rosewater Mist
  if (lower.includes('rose') || lower.includes('rosewater') || lower.includes('mist')) {
    return {
      message: "Our Rosewater Balancing Mist is made from 100% pure steam-distilled Kannauj rose petal hydrosol and Aloe Vera. It provides an instant soothing hydration boost and balances skin pH throughout the day.",
      toolCalls: []
    };
  }

  // General skincare catalog / routine inquiry
  if (lower.includes('products') || lower.includes('catalog') || lower.includes('routine') || lower.includes('ingredients')) {
    return {
      message: "Aura Skincare offers 6 organic botanical formulas: Vitamin C Glow Serum, Hydrating Sunscreen SPF 50, Green Tea Face Wash, Kumkumadi Night Oil, Ceramide Barrier Cream, and Rosewater Balancing Mist. Which product can I tell you more about?",
      toolCalls: []
    };
  }

  // Policy inquiries (shipping, COD)
  if (lower.includes('shipping') || lower.includes('charge') || lower.includes('fee')) {
    return {
      message: "We offer free delivery across India on orders of 499 Rupees or more. For orders below that, there is a flat 50 Rupees shipping fee, and delivery takes 3 to 5 business days.",
      toolCalls: []
    };
  }

  if (lower.includes('cod') || lower.includes('cash on delivery') || lower.includes('upi') || lower.includes('payment')) {
    return {
      message: "Cash on delivery is available for orders up to 2,500 Rupees. You can pay by cash or scan a UPI QR code directly at your doorstep when the courier arrives.",
      toolCalls: []
    };
  }

  if (/^(?:thanks|thank you|that's all|bye|goodbye)\b/.test(lower)) {
    return { message: 'You are welcome! Have a lovely day.', toolCalls: [] };
  }

  // Greeting personalized or default
  if (customerProfile && customerProfile.name && customerProfile.id !== 'guest') {
    const firstName = customerProfile.name.split(' ')[0];
    return {
      message: `Namaste ${firstName}! I am Aria from Aura Skincare. How can I assist you with your orders or skincare questions today?`,
      toolCalls: []
    };
  }

  return {
    message: "Namaste! I am Aria from Aura Skincare. How can I assist you with your orders or brand questions today?",
    toolCalls: []
  };
}

export async function POST(req: NextRequest) {
  const startTime = Date.now();

  try {
    const body = await req.json().catch(() => null);
    const messages: Message[] = Array.isArray(body?.messages) ? body.messages : [];
    const latestUserMessage = body?.userMessage ?? messages.at(-1)?.content;
    if (typeof latestUserMessage !== 'string' || !latestUserMessage.trim() ||
        messages.some(message => !message || !['user', 'assistant'].includes(message.role) || typeof message.content !== 'string') ||
        (body?.customerProfile && typeof body.customerProfile.name !== 'string')) {
      return NextResponse.json({ success: false, message: 'Please provide a valid customer message.' }, { status: 400 });
    }
    const customerProfile: CustomerProfile | undefined = body.customerProfile;
    if (customerProfile && !Array.isArray(customerProfile.orderIds ?? [])) {
      return NextResponse.json({ success: false, message: 'Expected a list of order IDs.' }, { status: 400 });
    }
    const conversation = [...messages];
    if (conversation.at(-1)?.role !== 'user' || conversation.at(-1)?.content !== latestUserMessage) {
      conversation.push({ role: 'user', content: latestUserMessage });
    }

    // Check environment for LLM keys
    const groqKey = process.env.GROQ_API_KEY;
    const geminiKey = process.env.GEMINI_API_KEY;
    const openaiKey = process.env.OPENAI_API_KEY;

    // Handle clear order requests once, before any remote inference.
    const orderReply = resolveOrderRequest(latestUserMessage.trim(), conversation, customerProfile);
    let responseMessage = orderReply?.message ?? '';
    let toolCallsExecuted: any[] = orderReply?.toolCalls ?? [];
    let llmProvider = 'deterministic-engine';

    if (!orderReply && (groqKey || geminiKey || openaiKey)) {
      const signal = AbortSignal.any([req.signal, AbortSignal.timeout(4500)]);
      try {
        let baseURL = 'https://api.openai.com/v1';
        let apiKey = openaiKey || '';
        let model = 'gpt-4o-mini';
        llmProvider = model;

        if (groqKey) {
          baseURL = 'https://api.groq.com/openai/v1';
          apiKey = groqKey;
          model = 'openai/gpt-oss-120b';
          llmProvider = 'groq-gpt-oss-120b';
        } else if (geminiKey) {
          baseURL = 'https://generativelanguage.googleapis.com/v1beta/openai';
          apiKey = geminiKey;
          model = 'gemini-2.5-flash';
          llmProvider = 'gemini-2.5-flash';
        }

        let dynamicSystemPrompt = SYSTEM_PROMPT;
        if (customerProfile && customerProfile.id !== 'guest') {
          dynamicSystemPrompt += '\nCaller: ' + customerProfile.name + '\nOrders: ' + (customerProfile.orderIds || []).join(', ');
        }

        const formattedMessages = [
          { role: 'system', content: dynamicSystemPrompt },
          ...conversation
        ];

        // Call LLM with tool definitions
        const initialRes = await fetch(`${baseURL}/chat/completions`, {
          signal,
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${apiKey}`
          },
          body: JSON.stringify({
            model,
            messages: formattedMessages,
            tools: TOOL_DEFINITIONS,
            tool_choice: 'auto',
            temperature: 0.3
          })
        });

        if (initialRes.ok) {
          const completionData = await initialRes.json();
          const choice = completionData.choices?.[0];
          const choiceMessage = choice?.message;

          // Check for Tool Calls
          if (choiceMessage?.tool_calls && choiceMessage.tool_calls.length > 0) {
            const toolCall = choiceMessage.tool_calls[0];
            const functionName = toolCall.function.name;
            const args = JSON.parse(toolCall.function.arguments || '{}');

            let toolResult: any = {};
            if (functionName === 'get_order_details') {
              toolResult = getOrderDetails(args.order_id);
            }

            toolCallsExecuted.push({
              toolName: functionName,
              params: args,
              result: toolResult
            });

            // Follow-up completion passing tool result
            const followUpMessages = [
              ...formattedMessages,
              choiceMessage,
              {
                role: 'tool',
                tool_call_id: toolCall.id,
                content: JSON.stringify(toolResult)
              }
            ];

            const secondRes = await fetch(`${baseURL}/chat/completions`, {
              signal,
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${apiKey}`
              },
              body: JSON.stringify({
                model,
                messages: followUpMessages,
                temperature: 0.3
              })
            });

            if (secondRes.ok) {
              const secondData = await secondRes.json();
              responseMessage = secondData.choices?.[0]?.message?.content || '';
            }
          } else {
            responseMessage = choiceMessage?.content || '';
          }
        }
      } catch (err) {
        console.warn('Cloud LLM call encountered an issue, falling back to deterministic engine:', err);
      }
    }

    // Fallback if cloud LLM wasn't called or produced empty response
    if (typeof responseMessage !== 'string' || !responseMessage.trim()) {
      llmProvider = 'deterministic-engine';
      const fallback = handleDeterministicFallback(latestUserMessage, customerProfile);
      responseMessage = fallback.message;
      toolCallsExecuted = fallback.toolCalls;
    }

    // Normalize text for voice synthesis
    const voiceMessage = normalizeTextForVoice(responseMessage);
    const durationMs = Date.now() - startTime;

    return NextResponse.json({
      success: true,
      message: voiceMessage,
      rawMessage: responseMessage,
      toolCalls: toolCallsExecuted,
      provider: llmProvider,
      durationMs,
      orders: getAllOrders()
    });
  } catch (error: any) {
    console.error('Chat API error:', error);
    return NextResponse.json(
      {
        success: false,
        message: "I am having a brief connection delay. How else may I assist you with your Aura Skincare order?",
        error: error?.message
      },
      { status: 500 }
    );
  }
}
