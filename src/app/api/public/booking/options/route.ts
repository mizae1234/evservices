// Public: ข้อมูลตัวเลือกสำหรับหน้าจองคิวของลูกค้า (เฉพาะสาขาที่เปิดให้จองออนไลน์)

import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getClientIp, rateLimit } from '@/lib/rate-limit';
import { allowedServiceCodes, buildMileageOptions, listCarModelLabels } from '@/lib/self-booking';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
    if (!rateLimit(`pbook-options:${getClientIp(request)}`, 60, 60_000)) {
        return NextResponse.json({ success: false, error: 'คำขอมากเกินไป กรุณาลองใหม่ภายหลัง' }, { status: 429 });
    }
    try {
        const [branches, serviceTypes, carModels] = await Promise.all([
            prisma.cM_MsServiceBranch.findMany({
                where: { IsActive: true, AllowOnlineBooking: true },
                orderBy: { BranchName: 'asc' },
                select: { BranchID: true, BranchCode: true, BranchName: true, Address: true, Phone: true, OpenTime: true, CloseTime: true },
            }),
            prisma.cM_ServiceType.findMany({
                where: { IsActive: true },
                orderBy: { SortOrder: 'asc' },
                select: { ServiceTypeID: true, Code: true, Name: true, RequiresMileage: true },
            }),
            listCarModelLabels(),
        ]);

        const mileageOptions = await buildMileageOptions(request.nextUrl.searchParams.get('carModel'));

        return NextResponse.json({ success: true, data: { branches: branches.map((b) => ({ ...b, allowedServiceCodes: allowedServiceCodes(b.BranchCode) })), serviceTypes, mileageOptions, carModels } });
    } catch (error) {
        console.error('Public booking options error:', error);
        return NextResponse.json({ success: false, error: 'ไม่สามารถโหลดข้อมูลได้' }, { status: 500 });
    }
}
