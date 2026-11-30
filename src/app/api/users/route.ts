// Users API Route
// GET - List all users (Admin only)
// POST - Create new user (Admin only)

import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import prisma from '@/lib/prisma';
import { generateTempPassword, hashPassword } from '@/lib/temp-password';
import { passwordChangeDeadline, suspendOverdueUsers } from '@/lib/password-expiry';

// GET /api/users - Get all users
export async function GET(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions);

        if (!session?.user) {
            return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
        }

        // Admin only
        if (session.user.role !== 'ADMIN') {
            return NextResponse.json({ success: false, error: 'Access denied' }, { status: 403 });
        }

        const searchParams = request.nextUrl.searchParams;
        const search = searchParams.get('search') || '';
        const roleId = searchParams.get('roleId');
        const branchId = searchParams.get('branchId');
        const isActive = searchParams.get('isActive');
        const pageSizeParam = searchParams.get('pageSize') || '20';
        const isAll = pageSizeParam === 'all' || pageSizeParam === '0';
        const page = parseInt(searchParams.get('page') || '1');
        const pageSize = isAll ? 0 : parseInt(pageSizeParam);
        const skip = isAll ? undefined : (page - 1) * pageSize;
        const take = isAll ? undefined : pageSize;

        const where: Record<string, unknown> = {};
        if (search) {
            where.OR = [
                { Email: { contains: search } },
                { FullName: { contains: search } },
                { Phone: { contains: search } },
            ];
        }

        if (roleId && roleId !== 'all') {
            where.RoleID = parseInt(roleId);
        }

        if (branchId && branchId !== 'all') {
            where.BranchID = parseInt(branchId);
        }

        if (isActive && isActive !== 'all') {
            where.IsActive = isActive === 'true';
        }

        // ระงับบัญชีที่เกินกำหนดเปลี่ยนรหัสผ่านก่อนแสดงรายการ (ไม่มี cron จึงตรวจตอนแอดมินเปิดหน้านี้)
        await suspendOverdueUsers().catch((e) => console.error('suspendOverdueUsers failed:', e));

        const [users, total] = await Promise.all([
            prisma.cM_User.findMany({
                where,
                include: {
                    Role: true,
                    Branch: true,
                    LineLink: {
                        select: {
                            DisplayName: true,
                            PictureUrl: true,
                            IsActive: true,
                            NotifyEnabled: true,
                            LinkedDate: true,
                        },
                    },
                },
                orderBy: { CreateDate: 'desc' },
                skip,
                take,
            }),
            prisma.cM_User.count({ where }),
        ]);

        return NextResponse.json({
            success: true,
            data: users.map(u => ({
                UserID: u.UserID,
                Email: u.Email,
                FullName: u.FullName,
                Phone: u.Phone,
                RoleID: u.RoleID,
                BranchID: u.BranchID,
                IsActive: u.IsActive,
                CreateDate: u.CreateDate,
                LastLoginAt: u.LastLoginAt,
                MustChangePassword: u.MustChangePassword,
                PasswordChangeDeadline: u.MustChangePassword && u.PasswordChangeRequiredAt
                    ? passwordChangeDeadline(u.PasswordChangeRequiredAt)
                    : null,
                Role: {
                    RoleCode: u.Role.RoleCode,
                    RoleName: u.Role.RoleName,
                },
                Branch: u.Branch ? {
                    BranchID: u.Branch.BranchID,
                    BranchName: u.Branch.BranchName,
                } : null,
                // ไม่ส่ง LineUserID ออกไปฝั่ง client — หน้าเว็บไม่ได้ใช้ และเป็นตัวระบุตัวบุคคล
                LineLink: u.LineLink ? {
                    DisplayName: u.LineLink.DisplayName,
                    PictureUrl: u.LineLink.PictureUrl,
                    IsActive: u.LineLink.IsActive,
                    NotifyEnabled: u.LineLink.NotifyEnabled,
                    LinkedDate: u.LineLink.LinkedDate,
                } : null,
            })),
            total,
            page: isAll ? 1 : page,
            pageSize: isAll ? total : pageSize,
            totalPages: isAll ? 1 : Math.ceil(total / (pageSize || 1)),
        });
    } catch (error) {
        console.error('Error fetching users:', error);
        return NextResponse.json(
            { success: false, error: 'Failed to fetch users' },
            { status: 500 }
        );
    }
}

// POST /api/users - Create new user
export async function POST(request: NextRequest) {
    try {
        const session = await getServerSession(authOptions);

        if (!session?.user) {
            return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
        }

        // Admin only
        if (session.user.role !== 'ADMIN') {
            return NextResponse.json({ success: false, error: 'Access denied' }, { status: 403 });
        }

        const body = await request.json();
        const { Email, FullName, Phone, RoleID, BranchID } = body;

        // Validation
        if (!Email || !FullName || !RoleID) {
            return NextResponse.json(
                { success: false, error: 'Email, FullName, and RoleID are required' },
                { status: 400 }
            );
        }

        // Check if email already exists
        const existingUser = await prisma.cM_User.findUnique({
            where: { Email },
        });

        if (existingUser) {
            return NextResponse.json(
                { success: false, error: 'อีเมลนี้ถูกใช้งานแล้ว' },
                { status: 400 }
            );
        }

        // รหัสชั่วคราวแบบสุ่ม ไม่อิงอีเมล — ผู้ใช้ต้องตั้งรหัสใหม่เองตอน login ครั้งแรก
        const temporaryPassword = generateTempPassword();
        const hashedPassword = await hashPassword(temporaryPassword);

        const user = await prisma.cM_User.create({
            data: {
                Email,
                FullName,
                Phone: Phone || null,
                RoleID: parseInt(RoleID),
                BranchID: BranchID ? parseInt(BranchID) : null,
                PasswordHash: hashedPassword,
                MustChangePassword: true,
                PasswordChangeRequiredAt: new Date(),
                IsActive: true,
            },
            include: {
                Role: true,
                Branch: true,
            },
        });

        return NextResponse.json({
            success: true,
            data: {
                UserID: user.UserID,
                Email: user.Email,
                FullName: user.FullName,
                temporaryPassword, // แสดงให้แอดมินครั้งเดียวเพื่อแจ้งผู้ใช้
            },
            message: `สร้างผู้ใช้สำเร็จ รหัสผ่านชั่วคราว: ${temporaryPassword} (ผู้ใช้ต้องตั้งรหัสใหม่เมื่อเข้าสู่ระบบครั้งแรก)`,
        });
    } catch (error) {
        console.error('Error creating user:', error);
        return NextResponse.json(
            { success: false, error: 'Failed to create user' },
            { status: 500 }
        );
    }
}
