// NextAuth.js Configuration
// Handles authentication with Credentials provider

import { NextAuthOptions } from 'next-auth';
import CredentialsProvider from 'next-auth/providers/credentials';
import bcrypt from 'bcryptjs';
import prisma from './prisma';
import { rateLimit } from './rate-limit';
import { getClientIpFromHeaders } from './login-rate-limit';
import { BCRYPT_COST } from './temp-password';
import { isLocked, registerFailedAttempt } from './login-lockout';
import { isPasswordChangeOverdue, suspendUser } from './password-expiry';
import { SessionUser, UserRole } from '@/types';

// ข้อความเดียวสำหรับทุกกรณีที่ login ไม่ผ่าน (ไม่มีบัญชี/รหัสผิด/ถูกระงับ/ถูกล็อก/ลองถี่เกิน)
// เพื่อไม่ให้ผู้โจมตีรู้ว่าอีเมลไหนมีอยู่หรือบัญชีอยู่สถานะใด
const LOGIN_FAILED_MESSAGE = 'อีเมลหรือรหัสผ่านไม่ถูกต้อง หากลองผิดหลายครั้ง กรุณารอ 15 นาทีหรือติดต่อผู้ดูแลระบบ';

// hash หลอกไว้เทียบเวลาเมื่อไม่พบอีเมล ให้เวลาตอบใกล้เคียงกับกรณีมีบัญชี (กัน timing enumeration)
// สร้างจริงด้วย cost เดียวกับรหัสผู้ใช้ (ไม่ hard-code เพราะ bcrypt จะคืนค่าทันทีถ้า hash ผิดรูปแบบ ทำให้เวลาต่างกัน)
let dummyHashPromise: Promise<string> | null = null;
function getDummyHash(): Promise<string> {
    dummyHashPromise ??= bcrypt.hash('dummy-password-for-timing', BCRYPT_COST);
    return dummyHashPromise;
}

const IP_MAX_ATTEMPTS = 30;
const IP_WINDOW_MS = 15 * 60 * 1000;

async function authorizeCredentials(
    credentials: Record<'email' | 'password', string> | undefined,
    req: { headers?: unknown }
) {
    if (!credentials?.email || !credentials?.password) {
        throw new Error(LOGIN_FAILED_MESSAGE);
    }

    // จำกัดจำนวนครั้งต่อ IP (ชั้นเสริม ครอบคลุมอีเมลที่ไม่มีในระบบด้วย)
    const ip = getClientIpFromHeaders(req?.headers as Record<string, string | string[] | undefined> | undefined);
    // หา IP ไม่ได้ ('unknown') = ไม่ได้อยู่หลัง proxy ที่ตั้ง X-Real-IP (เช่นตอน dev) → ข้ามขั้นนี้
    // ไม่งั้นทุกคนจะใช้โควตาถังเดียวกันและล็อกกันเอง; การล็อกต่อบัญชียังทำงานตามปกติ
    if (ip !== 'unknown' && !rateLimit(`login:${ip}`, IP_MAX_ATTEMPTS, IP_WINDOW_MS)) {
        throw new Error(LOGIN_FAILED_MESSAGE);
    }

    const user = await prisma.cM_User.findUnique({
        where: { Email: credentials.email },
        include: {
            Role: true,
            Branch: true,
        },
    });

    // เทียบรหัสทุกครั้ง (แม้ไม่พบบัญชีหรือถูกล็อก) เพื่อให้เวลาตอบสม่ำเสมอ
    const isPasswordValid = await bcrypt.compare(
        credentials.password,
        user?.PasswordHash ?? (await getDummyHash())
    );

    if (!user) {
        throw new Error(LOGIN_FAILED_MESSAGE);
    }

    // บัญชีถูกล็อกอยู่: ไม่นับครั้งผิดเพิ่ม และต่อให้รหัสถูกก็ไม่ให้เข้า
    if (isLocked(user)) {
        throw new Error(LOGIN_FAILED_MESSAGE);
    }

    if (!isPasswordValid) {
        await registerFailedAttempt(user.UserID);
        throw new Error(LOGIN_FAILED_MESSAGE);
    }

    // บัญชีถูกระงับ: ตอบเหมือนรหัสผิด ไม่เปิดเผยสถานะบัญชี
    if (!user.IsActive) {
        throw new Error(LOGIN_FAILED_MESSAGE);
    }

    // ยังไม่เปลี่ยนรหัสผ่านเกินกำหนด → ระงับบัญชี (ADMIN ยกเว้น) ตอบเหมือนรหัสผิด
    if (user.Role.RoleCode !== 'ADMIN') {
        if (isPasswordChangeOverdue(user)) {
            await suspendUser(user.UserID);
            throw new Error(LOGIN_FAILED_MESSAGE);
        }
    }

    // บันทึกการ login ล่าสุด พร้อมล้างตัวนับรหัสผิด/การล็อก
    await prisma.cM_User.update({
        where: { UserID: user.UserID },
        data: {
            FailedLoginCount: 0,
            LockedUntil: null,
            LastLoginAt: new Date(),
            // บัญชีเก่าที่ยังไม่มีเวลาเริ่มนับ ให้เริ่มนับจากการ login ครั้งนี้
            ...(user.MustChangePassword && !user.PasswordChangeRequiredAt
                ? { PasswordChangeRequiredAt: new Date() }
                : {}),
        },
    });

    return {
        id: user.UserID.toString(),
        email: user.Email,
        name: user.FullName,
        role: user.Role.RoleCode as UserRole,
        roleName: user.Role.RoleName,
        allowedBookingType: user.Role.AllowedBookingType || undefined,
        branchId: user.BranchID || undefined,
        branchName: user.Branch?.BranchName || undefined,
        mustChangePassword: user.MustChangePassword,
        pwdAt: user.PasswordChangedAt?.getTime() ?? 0,
    };
}

export const authOptions: NextAuthOptions = {
    providers: [
        CredentialsProvider({
            name: 'Credentials',
            credentials: {
                email: { label: 'Email', type: 'email' },
                password: { label: 'Password', type: 'password' },
            },
            async authorize(credentials, req) {
                try {
                    return await authorizeCredentials(credentials, req);
                } catch (error) {
                    // error ที่เราตั้งใจโยน (LOGIN_FAILED_MESSAGE) ส่งต่อได้ ส่วนที่ไม่คาดคิด (เช่น DB ล่ม)
                    // ห้ามให้ข้อความภายในหลุดไปหน้า login: log ฝั่งเซิร์ฟเวอร์ แล้วตอบข้อความทั่วไป
                    if (error instanceof Error && error.message === LOGIN_FAILED_MESSAGE) throw error;
                    console.error('Login error:', error);
                    throw new Error(LOGIN_FAILED_MESSAGE);
                }
            },
        }),
    ],
    callbacks: {
        async jwt({ token, user, trigger }) {
            // หลังเปลี่ยนรหัสผ่าน client เรียก session.update() → อ่านสถานะจาก DB เอง (ไม่เชื่อค่าจาก client)
            if (trigger === 'update' && token.id) {
                const fresh = await prisma.cM_User.findUnique({
                    where: { UserID: parseInt(token.id) },
                    select: { MustChangePassword: true, PasswordChangedAt: true },
                });
                if (fresh) {
                    token.mustChangePassword = fresh.MustChangePassword;
                    // รับรู้การเปลี่ยนรหัสของ session นี้เอง (session อื่นยังใช้ค่าเดิมจึงถูกตัดออก)
                    token.pwdAt = fresh.PasswordChangedAt?.getTime() ?? 0;
                }
            }
            if (user) {
                token.mustChangePassword = (user as SessionUser).mustChangePassword;
                token.pwdAt = (user as SessionUser).pwdAt;
                token.id = user.id;
                token.role = (user as SessionUser).role;
                token.roleName = (user as SessionUser).roleName;
                token.allowedBookingType = (user as SessionUser).allowedBookingType;
                token.branchId = (user as SessionUser).branchId;
                token.branchName = (user as SessionUser).branchName;
            }
            return token;
        },
        async session({ session, token }) {
            if (session.user) {
                (session.user as SessionUser).id = token.id as string;
                (session.user as SessionUser).role = token.role as UserRole;
                (session.user as SessionUser).roleName = token.roleName as string | undefined;
                (session.user as SessionUser).allowedBookingType = token.allowedBookingType as string | undefined;
                (session.user as SessionUser).branchId = token.branchId as number | undefined;
                (session.user as SessionUser).mustChangePassword = token.mustChangePassword as boolean | undefined;

                // ดึงข้อมูลล่าสุดจาก DB ทุกครั้ง
                if (session.user.email) {
                    const freshUser = await prisma.cM_User.findUnique({
                        where: { Email: session.user.email },
                        include: { Branch: true, Role: true },
                    });
                    // ตัด session เมื่อ: บัญชีถูกระงับ, ไม่มีผู้ใช้แล้ว, หรือรหัสผ่านถูกเปลี่ยน/รีเซ็ตหลังออก token นี้
                    if (!freshUser || !freshUser.IsActive || (token.pwdAt ?? 0) !== (freshUser.PasswordChangedAt?.getTime() ?? 0)) {
                        return {} as typeof session;
                    }
                    {
                        session.user.name = freshUser.FullName;
                        (session.user as SessionUser).mustChangePassword = freshUser.MustChangePassword;
                        (session.user as SessionUser).role = freshUser.Role.RoleCode as UserRole;
                        (session.user as SessionUser).roleName = freshUser.Role.RoleName;
                        (session.user as SessionUser).allowedBookingType = freshUser.Role.AllowedBookingType || undefined;
                        (session.user as SessionUser).branchId = freshUser.BranchID || undefined;
                        (session.user as SessionUser).branchName = freshUser.Branch?.BranchName || undefined;
                    }
                }
            }
            return session;
        },
    },
    pages: {
        signIn: '/auth/login',
        error: '/auth/login',
    },
    session: {
        strategy: 'jwt',
        maxAge: 24 * 60 * 60, // 24 hours
    },
    secret: process.env.NEXTAUTH_SECRET,
};
