import { NextRequest, NextResponse } from 'next/server';
import { getAllOrders, getOrderDetails, cancelOrder, createOrder, resetOrderDatabase } from '@/lib/orderDatabase';

export async function GET() {
  return NextResponse.json({ success: true, orders: getAllOrders() });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ success: false, message: 'Expected a JSON order request.' }, { status: 400 });
    }
    const { action, orderId, orderData } = body;

    if (action === 'reset') {
      resetOrderDatabase();
      return NextResponse.json({ success: true, orders: getAllOrders() });
    }

    if (action === 'create') {
      if (!orderData) {
        return NextResponse.json(
          { success: false, error: 'MISSING_ORDER_DATA', message: 'Order data payload is required.' },
          { status: 400 }
        );
      }
      const result = createOrder(orderData);
      if (!result.success) {
        const status = result.error === 'DUPLICATE_ORDER' ? 409 : 400;
        return NextResponse.json({ success: false, result, message: result.message }, { status });
      }
      return NextResponse.json({
        success: result.success,
        result,
        orders: getAllOrders()
      });
    }

    if (typeof orderId !== 'string' || !orderId.trim()) {
      return NextResponse.json(
        { success: false, error: 'MISSING_ORDER_ID', message: 'Order ID is required.' },
        { status: 400 }
      );
    }

    if (action === 'cancel') {
      const result = cancelOrder(orderId);
      return NextResponse.json({
        success: result.success,
        result,
        orders: getAllOrders()
      });
    }

    if (action === 'lookup' || !action) {
      const result = getOrderDetails(orderId);
      return NextResponse.json({
        success: result.found,
        result,
        orders: getAllOrders()
      });
    }

    return NextResponse.json(
      { success: false, error: 'INVALID_ACTION', message: `Unknown action "${action}"` },
      { status: 400 }
    );
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: 'SERVER_ERROR', message: error?.message || 'Internal server error' },
      { status: 500 }
    );
  }
}
