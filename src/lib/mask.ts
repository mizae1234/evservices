// ปกปิดข้อมูลส่วนบุคคลก่อนแสดงบนหน้าจอลูกค้า (ใช้ได้ทั้งฝั่ง server และ client)

/** แสดงชื่อจริงเต็ม ส่วนนามสกุลแทนด้วย *** (เช่น "วิภา รักษ์โลก" -> "วิภา ***") */
export function maskName(name: string | null | undefined): string {
    const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return '';
    return parts.length === 1 ? parts[0] : `${parts[0]} ***`;
}

/** แสดงเฉพาะ 4 ตัวท้าย (เช่น 0812345678 -> •••-•••-5678) */
export function maskPhone(phone: string | null | undefined): string {
    const p = (phone ?? '').replace(/\D/g, '');
    return p.length >= 4 ? `•••-•••-${p.slice(-4)}` : '';
}

/** หน้าจองคิว: แสดง 6 ตัวหน้า ปิด 4 ตัวท้ายด้วย * (เช่น 0632154699 -> 063215****) */
export function maskPhoneKeepPrefix(phone: string | null | undefined): string {
    const p = (phone ?? '').replace(/\D/g, '');
    return p.length >= 7 ? `${p.slice(0, p.length - 4)}${'*'.repeat(4)}` : '';
}
