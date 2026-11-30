// Reset Password API Route
// POST - Issue a random one-time temporary password (Admin only)
// ผู้ใช้ต้องตั้งรหัสผ่านใหม่เองตอน login ครั้งถัดไป (MustChangePassword)

import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import prisma from '@/lib/prisma';
import { generateTempPassword, hashPassword } from '@/lib/temp-password';

interface RouteParams {
    params: Promise<{ id: string }>;
}

// POST /api/users/[id]/reset-password - Issue temporary password
export async function POST(request: NextRequest, { params }: RouteParams) {
    try {
        const session = await getServerSession(authOptions);
        const { id } = await params;

        if (!session?.user) {
            return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
        }

        // Admin only
        if (session.user.role !== 'ADMIN') {
            return NextResponse.json({ success: false, error: 'Access denied' }, { status: 403 });
        }

        const userId = parseInt(id);
        if (!Number.isInteger(userId)) {
            return NextResponse.json({ success: false, error: 'Invalid user id' }, { status: 400 });
        }

        // Get user
        const user = await prisma.cM_User.findUnique({
            where: { UserID: userId },
        });

        if (!user) {
            return NextResponse.json({ success: false, error: 'User not found' }, { status: 404 });
        }

        // รหัสชั่วคราวแบบสุ่ม (CSPRNG) ไม่อิงอีเมล — ใช้ได้ครั้งเดียว เพราะบังคับเปลี่ยนตอน login
        const temporaryPassword = generateTempPassword();
        const hashedPassword = await hashPassword(temporaryPassword);

        await prisma.cM_User.update({
            where: { UserID: userId },
            data: {
                PasswordHash: hashedPassword,
                MustChangePassword: true,
                PasswordChangeRequiredAt: new Date(),
                // ตัด session เดิมของผู้ใช้นี้ทุกอัน (token ที่ออกก่อนเวลานี้ใช้ไม่ได้อีก)
                PasswordChangedAt: new Date(),
                FailedLoginCount: 0,
                LockedUntil: null,
            },
        });

        // รหัสชั่วคราวแสดงให้แอดมินเห็นครั้งเดียว ไม่เก็บ plaintext ที่ไหน
        return NextResponse.json({
            success: true,
            message: `ออกรหัสผ่านชั่วคราวสำเร็จ: ${temporaryPassword}\n\nแจ้งผู้ใช้ผ่านช่องทางที่ปลอดภัย ผู้ใช้จะถูกบังคับตั้งรหัสผ่านใหม่เมื่อเข้าสู่ระบบ`,
            temporaryPassword,
        });
    } catch (error) {
        console.error('Error resetting password:', error);
        return NextResponse.json(
            { success: false, error: 'Failed to reset password' },
            { status: 500 }
        );
    }
}
