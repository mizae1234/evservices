// แจ้งเตือนคนขับผ่าน LINE OA ของระบบ ev7notify เมื่อลูกค้าจองเองผ่านหน้า /booking
//   RECEIVED    : ได้รับข้อมูลการจองแล้ว (รอสาขาอนุมัติ)
//   APPROVED    : อนุมัติการจองแล้ว (สาขากดอนุมัติ หรืออนุมัติอัตโนมัติของเช็คระยะ)
//   CANCELLED   : ยกเลิกการจอง (ลูกค้ายกเลิกเอง สาขายกเลิก หรือสาขาปฏิเสธ — ส่งเป็นเหตุการณ์เดียวกัน)
//   RESCHEDULED : สาขาเลื่อนวัน/เวลานัด (ส่งนัดเดิมไปด้วย)
// (ไม่แจ้งคนขับ: เปลี่ยนช่องซ่อม, เสร็จสิ้น/ปิดงาน, เลยเวลานัด)
// LINE userId ของคนขับอยู่ที่ ev7notify (คนละ OA/provider กับของพนักงานที่นี่) จึงส่งทะเบียน+เบอร์ไปให้ ev7notify หาคนขับและส่งเอง
// ไม่ throw และไม่รอผล — การแจ้งเตือนล้มเหลวต้องไม่ทำให้การจองพัง
//
// env: EV7NOTIFY_BOOKING_NOTIFY_URL (เช่น https://ev7notify.example.com/api/notify/booking) + LINE_HANDOFF_SECRET (ใช้เซ็นคำขอ)
//      ขาดตัวใดตัวหนึ่ง = ไม่ส่ง

import { createHmac } from 'crypto';
import prisma from '@/lib/prisma';

export type DriverBookingEvent = 'RECEIVED' | 'APPROVED' | 'CANCELLED' | 'RESCHEDULED';

/** ชื่อผู้กระทำใน CM_BookingLog ของการจองที่ลูกค้าจองเอง (ใช้แยกจากคิวที่พนักงานสร้าง) */
export const SELF_BOOKING_ACTOR = 'ลูกค้าจองเอง';

const EVENT_BY_BOOKING_EVENT: Record<string, DriverBookingEvent> = {
    CREATED: 'RECEIVED',
    AUTO_APPROVED: 'APPROVED', // จองแล้วอนุมัติทันที ส่งข้อความเดียว
    APPROVED: 'APPROVED',
    REJECTED: 'CANCELLED', // สาขาปฏิเสธ แสดงกับคนขับเป็น "ยกเลิกการจอง" (เหตุผลที่สาขากรอกส่งไปใน reason)
    CANCELLED: 'CANCELLED',
    RESCHEDULED: 'RESCHEDULED',
};

interface BookingForDriver {
    BookingID: number;
    BookingNo: string;
    BookingDate: Date | string;
    StartTime: string;
    EndTime: string;
    CustomerName: string;
    CustomerPhone?: string | null;
    CarRegister: string;
    ClaimDetail?: string | null;
}

export function signDriverNotify(timestamp: string, body: string): string {
    const secret = process.env.LINE_HANDOFF_SECRET;
    if (!secret) throw new Error('LINE_HANDOFF_SECRET is required');
    return createHmac('sha256', secret).update(`booking-notify:${timestamp}.${body}`).digest('base64url');
}

/** คืน true เมื่อ ev7notify รับคำขอแล้ว */
export async function notifyDriverBookingEvent(params: {
    bookingEvent: string;
    booking: BookingForDriver;
    branchName: string | null;
    serviceName: string | null;
    reason?: string | null;
    /** นัดเดิม (เฉพาะ RESCHEDULED) */
    previous?: { date: string; startTime: string; endTime: string } | null;
}): Promise<boolean> {
    try {
        const event = EVENT_BY_BOOKING_EVENT[params.bookingEvent];
        const url = process.env.EV7NOTIFY_BOOKING_NOTIFY_URL?.trim();
        if (!event || !url || !process.env.LINE_HANDOFF_SECRET) return false;
        // body มีชื่อ/เบอร์/ทะเบียน → production ต้องส่งผ่าน HTTPS เท่านั้น (http อนุญาตเฉพาะ localhost ตอนพัฒนา)
        if (!url.startsWith('https://') && !(process.env.NODE_ENV !== 'production' && /^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(url))) {
            console.error('[driver-notify] EV7NOTIFY_BOOKING_NOTIFY_URL must be https:// in production — skipped');
            return false;
        }

        const { booking } = params;
        if (!booking.CustomerPhone) return false;
        // เฉพาะการจองที่ลูกค้าจองเองผ่านหน้าเว็บ
        const selfBooked = await prisma.cM_BookingLog.findFirst({
            where: { BookingID: booking.BookingID, CreateBy: SELF_BOOKING_ACTOR },
            select: { LogID: true },
        });
        if (!selfBooked) return false;

        const body = JSON.stringify({
            event,
            bookingNo: booking.BookingNo,
            carRegister: booking.CarRegister,
            phone: booking.CustomerPhone.replace(/\D/g, ''),
            customerName: booking.CustomerName,
            branchName: params.branchName,
            serviceName: params.serviceName,
            date: new Date(booking.BookingDate).toISOString().slice(0, 10),
            startTime: booking.StartTime,
            endTime: booking.EndTime,
            note: booking.ClaimDetail?.trim() || null,
            reason: params.reason?.trim() || null,
            previous: event === 'RESCHEDULED' ? params.previous ?? null : null,
        });
        const timestamp = String(Math.floor(Date.now() / 1000));
        const res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Timestamp': timestamp, 'X-Signature': signDriverNotify(timestamp, body) },
            body,
            signal: AbortSignal.timeout(5000),
        });
        if (!res.ok) console.error('[driver-notify] ev7notify responded', res.status);
        return res.ok;
    } catch (error) {
        console.error('[driver-notify] failed:', error instanceof Error ? error.message : error);
        return false;
    }
}
