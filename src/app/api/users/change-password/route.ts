// Change Password API Route
// POST - User changes their own password

import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import prisma from '@/lib/prisma';
import bcrypt from 'bcryptjs';
import { validatePasswordStrength } from '@/lib/password-policy';
import { hashPassword } from '@/lib/temp-password';
import { isLocked, registerFailedAttempt } from '@/lib/login-lockout';

// POST /api/users/change-password - Change own password
export async function POST(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions);

        if (!session?.user) {
            return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
        }

        const body = await request.json();
        const { currentPassword, newPassword, confirmPassword } = body;

        // Validation
        if (!newPassword || !confirmPassword) {
            return NextResponse.json(
                { success: false, error: 'กรุณากรอกข้อมูลให้ครบ' },
                { status: 400 }
            );
        }

        if (newPassword !== confirmPassword) {
            return NextResponse.json(
                { success: false, error: 'รหัสผ่านใหม่ไม่ตรงกัน' },
                { status: 400 }
            );
        }

        if (typeof newPassword !== 'string' || (currentPassword != null && typeof currentPassword !== 'string')) {
            return NextResponse.json({ success: false, error: 'ข้อมูลไม่ถูกต้อง' }, { status: 400 });
        }

        // Get current user
        const user = await prisma.cM_User.findUnique({
            where: { Email: session.user.email! },
        });

        if (!user) {
            return NextResponse.json({ success: false, error: 'User not found' }, { status: 404 });
        }

        // เปลี่ยนรหัสโดยสมัครใจ (หน้า Profile) ต้องยืนยันรหัสเดิม
        // ส่วนกรณีถูกบังคับเปลี่ยน (MustChangePassword จาก DB เท่านั้น ไม่เชื่อ client) ผู้ใช้เพิ่ง
        // login ด้วยรหัสชั่วคราวมาแล้ว จึงไม่ต้องกรอกซ้ำ
        if (!user.MustChangePassword) {
            // ใส่รหัสเดิมผิดซ้ำ ๆ ใช้ตัวนับ/ล็อกเดียวกับหน้า login (กันคนที่ยึด session มาเดารหัสเดิม)
            if (isLocked(user)) {
                return NextResponse.json(
                    { success: false, error: 'ลองหลายครั้งเกินไป กรุณาลองใหม่ภายหลัง' },
                    { status: 429 }
                );
            }
            if (!currentPassword) {
                return NextResponse.json(
                    { success: false, error: 'กรุณากรอกรหัสผ่านปัจจุบัน' },
                    { status: 400 }
                );
            }
            const isPasswordValid = await bcrypt.compare(currentPassword, user.PasswordHash);
            if (!isPasswordValid) {
                await registerFailedAttempt(user.UserID);
                return NextResponse.json(
                    { success: false, error: 'รหัสผ่านปัจจุบันไม่ถูกต้อง' },
                    { status: 400 }
                );
            }
        }

        // นโยบายรหัสผ่าน (ตรวจหลังยืนยันรหัสเดิม กันคนอื่นใช้ endpoint นี้ลองเดาเกณฑ์)
        const policyError = validatePasswordStrength(newPassword, {
            email: user.Email,
            fullName: user.FullName,
        });
        if (policyError) {
            return NextResponse.json({ success: false, error: policyError }, { status: 400 });
        }

        // ห้ามใช้รหัสเดิม (รวมถึงรหัสชั่วคราวที่แอดมินให้มา)
        if (await bcrypt.compare(newPassword, user.PasswordHash)) {
            return NextResponse.json(
                { success: false, error: 'รหัสผ่านใหม่ต้องไม่ซ้ำกับรหัสผ่านปัจจุบัน' },
                { status: 400 }
            );
        }

        const hashedPassword = await hashPassword(newPassword);

        // Update password + ปลด flag บังคับเปลี่ยน
        await prisma.cM_User.update({
            where: { UserID: user.UserID },
            data: {
                PasswordHash: hashedPassword,
                MustChangePassword: false,
                PasswordChangeRequiredAt: null,
                // เวลานี้ใช้ตัด session อื่นทั้งหมดของบัญชีนี้ (session ปัจจุบันรับค่าใหม่ผ่าน session.update())
                PasswordChangedAt: new Date(),
                FailedLoginCount: 0,
                LockedUntil: null,
            },
        });

        return NextResponse.json({
            success: true,
            message: 'เปลี่ยนรหัสผ่านสำเร็จ',
        });
    } catch (error) {
        console.error('Error changing password:', error);
        return NextResponse.json(
            { success: false, error: 'Failed to change password' },
            { status: 500 }
        );
    }
}
