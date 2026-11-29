// ดึง IP ของผู้ล็อกอินจาก headers ที่ NextAuth ส่งให้ authorize() (เป็น object ธรรมดา ไม่ใช่ Request)
// ใช้ตรรกะเดียวกับ getClientIp ใน rate-limit.ts: เชื่อ X-Real-IP (nginx ตั้งเอง) ก่อน แล้วค่อยใช้สมาชิกสุดท้ายของ X-Forwarded-For

type HeaderBag = Record<string, string | string[] | undefined> | undefined;

function first(v: string | string[] | undefined): string | undefined {
    return Array.isArray(v) ? v[0] : v;
}

export function getClientIpFromHeaders(headers: HeaderBag): string {
    const real = first(headers?.['x-real-ip'])?.trim();
    if (real) return real;
    const last = first(headers?.['x-forwarded-for'])
        ?.split(',')
        .map((p) => p.trim())
        .filter(Boolean)
        .pop();
    return last || 'unknown';
}
