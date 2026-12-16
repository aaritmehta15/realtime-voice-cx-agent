import { NextRequest, NextResponse } from 'next/server';
import { StructuredCallSummary, CallTranscriptTurn } from '@/lib/types';
import { normalizeOrderId } from '@/lib/orderDatabase';

function validSummary(value: StructuredCallSummary | null): value is StructuredCallSummary {
  return !!value && typeof value.call_summary === 'string' && !!value.call_summary.trim() &&
    (value.order_id === null || typeof value.order_id === 'string') &&
    ['ORDER_TRACKING', 'CANCELLATION', 'RETURN_REFUND', 'POLICY_INQUIRY', 'OUT_OF_SCOPE', 'GENERAL_QUERY'].includes(value.customer_intent) &&
    ['RESOLVED', 'DENIED_POLICY_LIMITATION', 'INFO_PROVIDED', 'ESCALATED', 'UNRESOLVED'].includes(value.resolution_status) &&
    (value.policy_compliance_notes == null || typeof value.policy_compliance_notes === 'string');
}

function summarizeTurns(turns: CallTranscriptTurn[]): StructuredCallSummary {
  const requests = turns.filter(turn => turn.speaker === 'customer');
  const customerText = requests.map(turn => turn.text.toLowerCase()).join(' ');
  const last = turns.at(-1)!;
  const reply = turns.findLast(turn => turn.speaker === 'aria' && turn.toolCalls?.length);
  const tool = reply?.toolCalls?.at(-1);
  const result = tool?.result;
  const orderId = normalizeOrderId(result?.orderId ?? tool?.params?.order_id ?? requests.at(-1)?.text);
  const action = tool?.params?.action;

  let intent: StructuredCallSummary['customer_intent'] = 'GENERAL_QUERY';
  if (tool?.toolName === 'cancel_order' || action === 'cancel') intent = 'CANCELLATION';
  else if (action === 'return' || action === 'check for damage') intent = 'RETURN_REFUND';
  else if (action === 'track') intent = 'ORDER_TRACKING';
  else if (/\bcancel/.test(customerText)) intent = 'CANCELLATION';
  else if (/\b(return|refund|damage)/.test(customerText)) intent = 'RETURN_REFUND';
  else if (/\b(flight|goa|weather|hotel|movie|cricket)\b/.test(customerText)) intent = 'OUT_OF_SCOPE';
  else if (/\b(shipping|cod|cash on delivery|delivery charges)\b/.test(customerText)) intent = 'POLICY_INQUIRY';
  else if (orderId || /\b(track|where is|my orders?|status)\b/.test(customerText)) intent = 'ORDER_TRACKING';

  let status: StructuredCallSummary['resolution_status'] = 'INFO_PROVIDED';
  let description = last.text;
  if (last.speaker === 'customer' || last.failed || /^Which order should I/i.test(last.text)) {
    status = 'UNRESOLVED';
    description = 'The call ended before the last request could be resolved.';
  } else if (result?.found === false || result?.error === 'ORDER_NOT_FOUND') {
    status = 'UNRESOLVED';
    description = 'The requested order could not be identified.';
  } else if (tool?.toolName === 'cancel_order') {
    status = result?.success ? 'RESOLVED' : 'DENIED_POLICY_LIMITATION';
    description = result?.success ? `The customer cancelled ${orderId} before dispatch.` : reply!.text;
  } else if (intent === 'ORDER_TRACKING') {
    status = 'RESOLVED';
    if (result?.status) description = `The customer checked ${orderId}. Its status was ${result.status}.`;
  } else if (intent === 'RETURN_REFUND' && reply) {
    description = reply.text;
    if (result?.status !== 'Delivered' || (action === 'check for damage' ? result?.daysSinceDelivery > 2 : !result?.canReturn) ||
        /ineligible/i.test(reply.text)) status = 'DENIED_POLICY_LIMITATION';
  } else if (reply) {
    description = reply.text;
  }
  return { customer_intent: intent, resolution_status: status, order_id: orderId, call_summary: description };
}

export async function POST(req: NextRequest) {
  try {
    const { transcript, durationSeconds } = await req.json().catch(() => null) ?? {};

    if (!transcript || !Array.isArray(transcript) || transcript.length === 0) {
      return NextResponse.json({
        success: false,
        error: 'EMPTY_TRANSCRIPT',
        message: 'Transcript is required to generate a call summary.'
      }, { status: 400 });
    }

    if (transcript.some(turn => !turn || !['aria', 'customer'].includes(turn.speaker) ||
        typeof turn.text !== 'string' || !turn.text.trim() ||
        (turn.toolCalls !== undefined && !Array.isArray(turn.toolCalls)))) {
      return NextResponse.json({ success: false, error: 'INVALID_TRANSCRIPT' }, { status: 400 });
    }

    const groqKey = process.env.GROQ_API_KEY;
    const geminiKey = process.env.GEMINI_API_KEY;
    const openaiKey = process.env.OPENAI_API_KEY;

    let summary = summarizeTurns(transcript);
    const hasOrderResult = transcript.some(turn => turn.toolCalls?.length);

    // Build plain text dialog
    const conversationText = transcript
      .map((t: CallTranscriptTurn) => `${t.speaker.toUpperCase()}: ${t.text}`)
      .join('\n');

    if (!hasOrderResult && summary.resolution_status !== 'UNRESOLVED' && (groqKey || geminiKey || openaiKey)) {
      try {
        let baseURL = 'https://api.openai.com/v1';
        let apiKey = openaiKey || '';
        let model = 'gpt-4o-mini';

        if (groqKey) {
          baseURL = 'https://api.groq.com/openai/v1';
          apiKey = groqKey;
          model = 'openai/gpt-oss-120b';
        } else if (geminiKey) {
          baseURL = 'https://generativelanguage.googleapis.com/v1beta/openai';
          apiKey = geminiKey;
          model = 'gemini-2.5-flash';
        }

        const prompt = `Analyze this customer support call transcript for Aura Skincare and return a valid JSON object matching this schema:
{
  "customer_intent": "ORDER_TRACKING" | "CANCELLATION" | "RETURN_REFUND" | "POLICY_INQUIRY" | "OUT_OF_SCOPE" | "GENERAL_QUERY",
  "order_id": string or null (e.g. "ORD-101"),
  "resolution_status": "RESOLVED" | "DENIED_POLICY_LIMITATION" | "INFO_PROVIDED" | "ESCALATED" | "UNRESOLVED",
  "call_summary": "Concise 1-2 sentence executive summary of the conversation and outcome.",
  "customer_sentiment": "SATISFIED" | "NEUTRAL" | "FRUSTRATED",
  "policy_compliance_notes": "Brief note on brand policy adherence during the call."
}

Use the order the caller selected. Ignore order numbers mentioned only as options. Use null for an overview of multiple orders.

TRANSCRIPT:
${conversationText}

Respond ONLY with valid JSON. No markdown backticks or commentary.`;

        const res = await fetch(`${baseURL}/chat/completions`, {
          method: 'POST',
          signal: AbortSignal.any([req.signal, AbortSignal.timeout(4500)]),
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${apiKey}`
          },
          body: JSON.stringify({
            model,
            messages: [{ role: 'user', content: prompt }],
            temperature: 0.1
          })
        });

        if (res.ok) {
          const data = await res.json();
          const content = data.choices?.[0]?.message?.content || '{}';
          const cleaned = content.replace(/^```json\s*/, '').replace(/```\s*$/, '').trim();
          const candidate = JSON.parse(cleaned);
          if (validSummary(candidate) && candidate.customer_intent !== 'CANCELLATION') summary = candidate;
        }
      } catch (err) {
        console.warn('Cloud LLM summary generation failed, using heuristic engine:', err);
      }
    }

    summary.timestamp = new Date().toISOString();
    summary.duration_seconds = Number.isFinite(durationSeconds) && durationSeconds >= 0 ? Math.round(durationSeconds) : 0;

    return NextResponse.json({
      success: true,
      summary
    });
  } catch (error: any) {
    console.error('Summary API error:', error);
    return NextResponse.json(
      { success: false, error: 'SERVER_ERROR', message: error?.message || 'Failed to generate summary' },
      { status: 500 }
    );
  }
}
