// ระงับบัญชีที่ไม่เปลี่ยนรหัสผ่าน (MustChangePassword) ภายในกำหนด
// เริ่มนับจาก PasswordChangeRequiredAt (ตอนสร้างผู้ใช้/รีเซ็ตรหัส/เปิดใช้งานบัญชีใหม่)
// ผู้ใช้ role ADMIN ไม่ถูกระงับอัตโนมัติ กันไม่ให้ไม่เหลือใครปลดล็อกระบบ

import prisma from './prisma';

const parsed = parseInt(process.env.PASSWORD_CHANGE_DEADLINE_DAYS ?? '', 10);
export const PASSWORD_CHANGE_DEADLINE_DAYS = Number.isFinite(parsed) && parsed > 0 ? parsed : 14;
const DAY_MS = 24 * 60 * 60 * 1000;

export function passwordChangeDeadline(requiredAt: Date): Date {
    return new Date(requiredAt.getTime() + PASSWORD_CHANGE_DEADLINE_DAYS * DAY_MS);
}

export function isPasswordChangeOverdue(user: {
    MustChangePassword: boolean;
    PasswordChangeRequiredAt: Date | null;
}): boolean {
    if (!user.MustChangePassword || !user.PasswordChangeRequiredAt) return false;
    return passwordChangeDeadline(user.PasswordChangeRequiredAt).getTime() < Date.now();
}

export async function suspendUser(userId: number): Promise<void> {
    await prisma.cM_User.update({ where: { UserID: userId }, data: { IsActive: false } });
}

/** ระงับทุกบัญชีที่เกินกำหนด; บัญชีเก่าที่ยังไม่มีเวลาเริ่มนับ จะเริ่มนับจากตอนนี้ */
export async function suspendOverdueUsers(): Promise<number> {
    await prisma.cM_User.updateMany({
        where: { MustChangePassword: true, IsActive: true, PasswordChangeRequiredAt: null },
        data: { PasswordChangeRequiredAt: new Date() },
    });
    const cutoff = new Date(Date.now() - PASSWORD_CHANGE_DEADLINE_DAYS * DAY_MS);
    const result = await prisma.cM_User.updateMany({
        where: {
            MustChangePassword: true,
            IsActive: true,
            PasswordChangeRequiredAt: { lt: cutoff },
            Role: { RoleCode: { not: 'ADMIN' } },
        },
        data: { IsActive: false },
    });
    return result.count;
}
