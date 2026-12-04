// Public: เปิดหน้าจองจากปุ่มใน LINE OA (ev7notify) — ตรวจลิงก์ลงลายเซ็น แล้วคืนสาขา/ข้อมูลลูกค้า/รถ ให้ข้ามขั้นค้นหา

import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getClientIp, rateLimit } from '@/lib/rate-limit';
import { signBookingKey, verifyLineHandoff } from '@/lib/queue-token';
import { maskName, maskPhoneKeepPrefix } from '@/lib/mask';
import { SelfBookingError, findActiveBooking, resolveVehicle, toBookingView } from '@/lib/self-booking';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
    if (!rateLimit(`pbook-handoff:${getClientIp(request)}`, 30, 60_000)) {
        return NextResponse.json({ success: false, error: 'คำขอมากเกินไป กรุณาลองใหม่ภายหลัง' }, { status: 429 });
    }
    try {
        const body = await request.json().catch(() => null);
        const h = verifyLineHandoff({ b: body?.b, d: body?.d, e: body?.e, s: body?.s });
        if (!h) return NextResponse.json({ success: false, error: 'ลิงก์หมดอายุหรือไม่ถูกต้อง กรุณากดจองจาก LINE อีกครั้ง', code: 'HANDOFF_INVALID' }, { status: 400 });

        const branch = await prisma.cM_MsServiceBranch.findFirst({
            where: { BranchCode: h.branchCode, IsActive: true, AllowOnlineBooking: true },
            select: { BranchID: true, BranchName: true },
        });
        if (!branch) return NextResponse.json({ success: false, error: 'สาขานี้ยังไม่เปิดให้จองออนไลน์', code: 'BRANCH_CLOSED' }, { status: 400 });

        // รุ่นรถไม่มีใน LINE: ใช้ทะเบียนค้น EV7 เหมือนหน้าค้นหา (ไม่พบ/ล่ม → ลูกค้ากรอกรุ่นเอง)
        const { plate, vehicle } = await resolveVehicle(h.plate);
        const base = {
            branchId: branch.BranchID,
            branchName: branch.BranchName,
            carRegister: plate,
            // ไม่ส่งชื่อ/เบอร์จริงกลับไปหน้าเว็บ (ใช้ปกปิดเหมือนหน้าค้นหา) — ตอนยืนยันจอง server ใช้ค่าจริงจากลิงก์เอง
            customerNameMasked: maskName(vehicle?.customerName?.trim() || h.name),
            hasName: !!(vehicle?.customerName?.trim() || h.name),
            phoneMasked: maskPhoneKeepPrefix(h.phone),
            carModel: vehicle?.carModel ?? '',
            vehicleFound: !!vehicle,
        };

        const active = await findActiveBooking(plate);
        if (!active) return NextResponse.json({ success: true, data: { ...base, hasActiveBooking: false } });
        // ลิงก์ลงลายเซ็นยืนยันเบอร์แล้ว: เห็นรายละเอียดได้ถ้าเบอร์ตรงกับที่จองไว้
        const verified = (active.CustomerPhone ?? '').replace(/\D/g, '') === h.phone;
        return NextResponse.json({
            success: true,
            data: { ...base, hasActiveBooking: true, verified, ...(verified ? { bookingKey: signBookingKey(active.BookingID), booking: toBookingView(active) } : {}) },
        });
    } catch (error) {
        if (error instanceof SelfBookingError) return NextResponse.json({ success: false, error: error.message, code: error.code }, { status: error.status });
        console.error('Public booking handoff error:', error);
        return NextResponse.json({ success: false, error: 'ไม่สามารถตรวจสอบข้อมูลได้' }, { status: 500 });
    }
}
