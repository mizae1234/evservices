// Middleware for route protection
// Handles role-based access control

import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { getToken } from 'next-auth/jwt';

import { isCSRole } from '@/lib/permissions';

export async function middleware(request: NextRequest) {
    const token = await getToken({
        req: request,
        secret: process.env.NEXTAUTH_SECRET,
    });

    const { pathname } = request.nextUrl;

    // Public routes that don't require authentication
    // '/api/line' + '/line/link' เป็น public เพราะ LINE webhook และหน้าผูกบัญชี (เปิดจาก in-app browser) ยังไม่มี session
    const publicRoutes = ['/auth/login', '/api/auth', '/api/mileages', '/api/car-models', '/api/branches', '/api/line/webhook', '/api/line/link', '/line/link', '/checkin', '/monitor', '/api/public/queue'];
    // หน้า/API จองเองของลูกค้า: ตรงชื่อหรือเป็น sub-path เท่านั้น (ไม่ใช้ prefix ล้วน กัน /bookingXXX ในอนาคตหลุดเป็น public)
    const exactPublicRoutes = ['/booking', '/api/public/booking'];
    const isPublicRoute = publicRoutes.some((route) => pathname.startsWith(route))
        || exactPublicRoutes.some((route) => pathname === route || pathname.startsWith(`${route}/`));

    // Allow public routes
    if (isPublicRoute) {
        // Redirect to dashboard/bookings if already logged in
        if (token && pathname === '/auth/login') {
            if (token.mustChangePassword) {
                return NextResponse.redirect(new URL('/auth/change-password', request.url));
            }
            const redirectUrl = token.role === 'ADMIN' 
                ? '/admin/overview' 
                : (isCSRole(token.role as string) ? '/service-center/bookings' : '/service-center/dashboard');
            return NextResponse.redirect(new URL(redirectUrl, request.url));
        }
        return NextResponse.next();
    }

    // Check if user is authenticated
    if (!token) {
        const loginUrl = new URL('/auth/login', request.url);
        // ต้องพา query string ไปด้วย ไม่งั้น deep link (เช่น ?bookingId= จากแจ้งเตือน LINE)
        // จะหายหลังผู้ใช้ login เสร็จ
        loginUrl.searchParams.set('callbackUrl', pathname + request.nextUrl.search);
        return NextResponse.redirect(loginUrl);
    }

    // บังคับเปลี่ยนรหัสผ่าน: ผู้ใช้ที่ยังมี flag ต้องไปหน้าเปลี่ยนรหัสก่อน ใช้ส่วนอื่นของระบบไม่ได้
    // (ฝั่ง API ก็บล็อกด้วย กันเรียก API ตรง ๆ ข้ามหน้า UI)
    if (token.mustChangePassword) {
        const allowedPage = pathname === '/auth/change-password';
        const allowedApi = pathname === '/api/users/change-password';
        if (pathname.startsWith('/api/')) {
            if (!allowedApi) {
                return NextResponse.json(
                    { success: false, error: 'กรุณาเปลี่ยนรหัสผ่านก่อนใช้งานระบบ', code: 'PASSWORD_CHANGE_REQUIRED' },
                    { status: 403 }
                );
            }
        } else if (!allowedPage) {
            return NextResponse.redirect(new URL('/auth/change-password', request.url));
        }
        return NextResponse.next();
    }

    // เปลี่ยนรหัสเสร็จแล้ว (หรือไม่จำเป็น) ไม่ควรเข้าหน้าบังคับเปลี่ยนซ้ำ
    if (pathname === '/auth/change-password') {
        return NextResponse.redirect(new URL('/', request.url));
    }

    const isUserCS = isCSRole(token.role as string);

    // Role-based route protection
    if (pathname.startsWith('/admin')) {
        // Admin routes require ADMIN role
        if (token.role !== 'ADMIN') {
            return NextResponse.redirect(new URL('/service-center/dashboard', request.url));
        }
    }

    if (pathname.startsWith('/service-center')) {
        // Service center routes allow SERVICE_CENTER, ADMIN, and all CS roles
        if (token.role !== 'SERVICE_CENTER' && token.role !== 'ADMIN' && !isUserCS) {
            return NextResponse.redirect(new URL('/auth/login', request.url));
        }
        // Redirect CS away from the general service dashboard or claims to bookings
        if (isUserCS && (pathname === '/service-center/dashboard' || pathname === '/service-center' || pathname.startsWith('/service-center/claims'))) {
            return NextResponse.redirect(new URL('/service-center/bookings', request.url));
        }
    }

    // Redirect root to appropriate dashboard
    if (pathname === '/') {
        const redirectUrl = token.role === 'ADMIN' 
            ? '/admin/overview' 
            : (isUserCS ? '/service-center/bookings' : '/service-center/dashboard');
        return NextResponse.redirect(new URL(redirectUrl, request.url));
    }

    return NextResponse.next();
}

export const config = {
    matcher: [
        /*
         * Match all request paths except for:
         * - _next/static (static files)
         * - _next/image (image optimization files)
         * - favicon.ico (favicon file)
         * - public folder
         */
        '/((?!_next/static|_next/image|favicon.ico|uploads).*)',
    ],
};
