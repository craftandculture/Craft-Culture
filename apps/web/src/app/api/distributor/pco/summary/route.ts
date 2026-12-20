import { eq, inArray } from 'drizzle-orm';
import { NextRequest, NextResponse } from 'next/server';

import getCurrentUser from '@/app/_auth/data/getCurrentUser';
import distributorItemView from '@/app/_privateClientOrders/utils/distributorItemView';
import loadOrderPCOVariables from '@/app/_privateClientOrders/utils/loadOrderPCOVariables';
import renderOrderSummaryPDF from '@/app/_privateClientOrders/utils/renderOrderSummaryPDF';
import isTeamMember from '@/app/_teamTasks/utils/isTeamMember';
import db from '@/database/client';
import { partners, privateClientOrderItems, privateClientOrders } from '@/database/schema';
import logger from '@/utils/logger';

/**
 * Download a summary PDF for multiple distributor orders
 *
 * GET /api/distributor/pco/summary?orderIds=uuid1,uuid2,...
 *
 * Distributors can only access PDFs for orders assigned to them.
 */
export async function GET(request: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const orderIdsParam = searchParams.get('orderIds');

    if (!orderIdsParam) {
      return NextResponse.json({ error: 'orderIds is required' }, { status: 400 });
    }

    const orderIds = orderIdsParam.split(',').filter(Boolean);
    if (orderIds.length === 0) {
      return NextResponse.json({ error: 'At least one order ID is required' }, { status: 400 });
    }

    // Fetch all orders
    const ordersResult = await db
      .select()
      .from(privateClientOrders)
      .where(inArray(privateClientOrders.id, orderIds));

    if (ordersResult.length === 0) {
      return NextResponse.json({ error: 'No orders found' }, { status: 404 });
    }

    const distributorIds = new Set(ordersResult.map((o) => o.distributorId).filter(Boolean));
    if (distributorIds.size === 0) {
      return NextResponse.json({ error: 'Orders have no distributor assigned' }, { status: 400 });
    }

    // Scope the orders to only those the caller is entitled to. A distributor
    // member sees ONLY orders assigned to a distributor they belong to — never
    // orders they merely bundled into the request. (Admins see all requested.)
    let orders = ordersResult;
    if (!isTeamMember(user)) {
      const memberships = await db.query.partnerMembers.findMany({
        where: {
          userId: user.id,
          partnerId: { in: [...distributorIds].filter((id): id is string => !!id) },
        },
      });
      const allowedDistributorIds = new Set(memberships.map((m) => m.partnerId));
      orders = ordersResult.filter(
        (o) => o.distributorId && allowedDistributorIds.has(o.distributorId),
      );

      if (orders.length === 0) {
        return NextResponse.json({ error: 'You do not have access to these orders' }, { status: 403 });
      }
    }

    // From here on, only the caller-owned `orders` (and their ids) are used.
    const scopedOrderIds = orders.map((o) => o.id);

    // Get the distributor name from the first (owned) order's distributor
    const firstDistributorId = orders[0]?.distributorId;
    let distributorName = 'Distributor';
    if (firstDistributorId) {
      const [distributorResult] = await db
        .select({ businessName: partners.businessName })
        .from(partners)
        .where(eq(partners.id, firstDistributorId));
      if (distributorResult?.businessName) {
        distributorName = distributorResult.businessName;
      }
    }

    // Fetch line items for all orders in one query
    const allLineItems = await db
      .select()
      .from(privateClientOrderItems)
      .where(inArray(privateClientOrderItems.orderId, scopedOrderIds));

    // Group line items by order
    const lineItemsByOrder = new Map<string, typeof allLineItems>();
    for (const item of allLineItems) {
      const existing = lineItemsByOrder.get(item.orderId) ?? [];
      existing.push(item);
      lineItemsByOrder.set(item.orderId, existing);
    }

    // Build orders data for the PDF template
    const variablesByOrder = new Map(
      await Promise.all(
        orders.map(
          async (order) =>
            [order.id, await loadOrderPCOVariables(order.id, order.partnerId)] as const,
        ),
      ),
    );

    const ordersData = orders.map((order) => {
      const items = lineItemsByOrder.get(order.id) ?? [];
      const usdToAedRate = order.usdToAedRate ?? 3.6725;
      const orderTotal = order.totalUsd ?? 0;
      // Each line's share of the distributor cost and client price, never the partner's price
      const visibleItems = distributorItemView(items, order, variablesByOrder.get(order.id));

      return {
        orderNumber: order.orderNumber ?? order.id,
        clientName: order.clientName ?? 'Client',
        clientPhone: order.clientPhone,
        createdAt: order.createdAt,
        totalUsd: orderTotal,
        usdToAedRate,
        lineItems: visibleItems.map((item) => ({
          productName: item.productName ?? 'Unknown Product',
          producer: item.producer,
          vintage: item.vintage,
          region: item.region,
          bottleSize: item.bottleSize,
          quantity: item.quantity ?? 0,
          distributorCostPerCaseUsd: item.distributorCostPerCaseUsd,
          pricePerCaseUsd: item.clientPricePerCaseUsd,
          totalUsd: item.clientTotalUsd,
        inBox: item.inBox,
        })),
      };
    });

    // Sort by order number
    ordersData.sort((a, b) => a.orderNumber.localeCompare(b.orderNumber));

    const pdfBuffer = await renderOrderSummaryPDF({
      distributorName,
      orders: ordersData,
    });

    return new NextResponse(pdfBuffer, {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="Order-Summary-${new Date().toISOString().slice(0, 10)}.pdf"`,
        'Content-Length': pdfBuffer.length.toString(),
      },
    });
  } catch (error) {
    logger.error('Summary PDF generation error:', { error: error instanceof Error ? error.message : String(error) });
    return NextResponse.json(
      { error: 'Failed to generate PDF' },
      { status: 500 },
    );
  }
}
