// Stateless QR token ต่อสาขา: HMAC(BranchCode) ไม่ต้องเก็บใน DB
// ใช้ใน URL /checkin/[branchCode]?t=... และ /monitor/[branchCode]?t=...

import { createHmac, timingSafeEqual } from 'crypto';

function getSecret(): string {
    const secret = process.env.QUEUE_QR_SECRET || process.env.NEXTAUTH_SECRET;
    if (!secret) throw new Error('QUEUE_QR_SECRET or NEXTAUTH_SECRET is required');
    return secret;
}

export function signBranchToken(branchCode: string, purpose: 'checkin' | 'monitor'): string {
    return createHmac('sha256', getSecret()).update(`${purpose}:${branchCode}`).digest('base64url').slice(0, 22);
}

export function verifyBranchToken(branchCode: string, purpose: 'checkin' | 'monitor', token: string | null | undefined): boolean {
    if (!token) return false;
    const expected = Buffer.from(signBranchToken(branchCode, purpose));
    const actual = Buffer.from(token);
    return expected.length === actual.length && timingSafeEqual(expected, actual);
}

// Ticket key: ให้ลูกค้าเปิดดูสถานะคิวของตัวเองซ้ำได้ (QueueID + ลายเซ็น) โดยไม่ต้องล็อกอิน
export function signTicket(queueId: number): string {
    const sig = createHmac('sha256', getSecret()).update(`ticket:${queueId}`).digest('base64url').slice(0, 22);
    return `${queueId}.${sig}`;
}

export function parseTicket(key: string | null | undefined): number | null {
    if (!key) return null;
    const [idPart, sig] = key.split('.');
    const id = Number(idPart);
    if (!Number.isInteger(id) || id <= 0 || !sig) return null;
    const expected = Buffer.from(signTicket(id).split('.')[1]);
    const actual = Buffer.from(sig);
    return expected.length === actual.length && timingSafeEqual(expected, actual) ? id : null;
}

// Booking key: ลูกค้าจองคิวเอง ดู/ยกเลิกคิวของตัวเองโดยไม่ต้องล็อกอิน (BookingID + ลายเซ็น)
export function signBookingKey(bookingId: number): string {
    const sig = createHmac('sha256', getSecret()).update(`booking:${bookingId}`).digest('base64url').slice(0, 22);
    return `${bookingId}.${sig}`;
}

export function parseBookingKey(key: string | null | undefined): number | null {
    if (!key) return null;
    const [idPart, sig] = key.split('.');
    const id = Number(idPart);
    if (!Number.isInteger(id) || id <= 0 || !sig) return null;
    const expected = Buffer.from(signBookingKey(id).split('.')[1]);
    const actual = Buffer.from(sig);
    return expected.length === actual.length && timingSafeEqual(expected, actual) ? id : null;
}

// LINE OA (ev7notify) → /booking: ลิงก์ลงลายเซ็น พกข้อมูลลูกค้า (ชื่อ/ทะเบียน/เบอร์) + สาขา โดยลูกค้าไม่ต้องค้นหาเอง
// ใช้ secret แยก LINE_HANDOFF_SECRET (แชร์กับ ev7notify เท่านั้น)
// ลิงก์: /booking?b=<BranchCode>&d=<base64url(JSON {n,p,t})>&e=<unix วินาทีหมดอายุ>&s=<sig>
// sig = base64url(HMAC-SHA256(secret, `line:${b}:${d}:${e}`)).slice(0, 22)  (รูปแบบเดียวกับโทเค็นอื่นในไฟล์นี้)
export interface LineHandoff {
    branchCode: string;
    name: string;
    plate: string;
    phone: string;
}

export function signLineHandoff(b: string, d: string, e: string | number): string {
    const secret = process.env.LINE_HANDOFF_SECRET;
    if (!secret) throw new Error('LINE_HANDOFF_SECRET is required');
    return createHmac('sha256', secret).update(`line:${b}:${d}:${e}`).digest('base64url').slice(0, 22);
}

export function verifyLineHandoff(input: { b?: unknown; d?: unknown; e?: unknown; s?: unknown }): LineHandoff | null {
    // เหตุผลที่ไม่ผ่านบันทึกไว้ใน log ฝั่ง server เท่านั้น (ไม่ส่งให้ลูกค้า, ไม่บันทึกข้อมูลส่วนตัว)
    const fail = (reason: string) => { console.warn(`LINE handoff rejected: ${reason}`); return null; };
    const { b, d, e, s } = input;
    if (![b, d, e, s].every((v) => typeof v === 'string' && v.length > 0 && v.length < 2000)) return fail('missing or oversized params (b/d/e/s)');
    if (!process.env.LINE_HANDOFF_SECRET) return fail('LINE_HANDOFF_SECRET is not set on this server');
    const exp = Number(e);
    if (!Number.isInteger(exp)) return fail('e is not an integer (unix seconds expected)');
    if (exp * 1000 < Date.now()) return fail(`expired (e=${exp}, now=${Math.floor(Date.now() / 1000)}) — check e is in seconds, not milliseconds`);
    const expected = Buffer.from(signLineHandoff(b as string, d as string, e as string));
    const actual = Buffer.from(s as string);
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return fail('signature mismatch (secret differs, or b/d/e changed after signing)');
    try {
        const p = JSON.parse(Buffer.from(d as string, 'base64url').toString('utf8'));
        const name = String(p?.n ?? '').trim().slice(0, 100);
        const plate = String(p?.p ?? '').trim();
        const phone = String(p?.t ?? '').replace(/\D/g, '');
        if (!plate) return fail('payload has no plate (p)');
        if (phone.length !== 10) return fail(`payload phone (t) is not 10 digits (got ${phone.length})`);
        return { branchCode: b as string, name, plate, phone };
    } catch {
        return fail('payload d is not valid base64url JSON');
    }
}
