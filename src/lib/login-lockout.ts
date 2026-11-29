// ล็อกบัญชีชั่วคราวเมื่อใส่รหัสผิดติดกัน (เก็บใน DB ใช้ได้ทุก instance)

import prisma from './prisma';

export const MAX_FAILED_ATTEMPTS = 5;
export const LOCK_MINUTES = 15;

export function isLocked(user: { LockedUntil: Date | null }): boolean {
    return Boolean(user.LockedUntil && user.LockedUntil.getTime() > Date.now());
}

/** นับครั้งที่ผิด และล็อกเมื่อครบกำหนด (increment ใน DB เพื่อไม่ให้ request ขนานนับพลาด) */
export async function registerFailedAttempt(userId: number): Promise<void> {
    const updated = await prisma.cM_User.update({
        where: { UserID: userId },
        data: { FailedLoginCount: { increment: 1 } },
        select: { FailedLoginCount: true },
    });
    if (updated.FailedLoginCount >= MAX_FAILED_ATTEMPTS) {
        await prisma.cM_User.update({
            where: { UserID: userId },
            data: {
                FailedLoginCount: 0,
                LockedUntil: new Date(Date.now() + LOCK_MINUTES * 60 * 1000),
            },
        });
    }
}

export async function clearFailedAttempts(userId: number): Promise<void> {
    await prisma.cM_User.update({
        where: { UserID: userId },
        data: { FailedLoginCount: 0, LockedUntil: null },
    });
}
