// NextAuth Type Declarations

import { UserRole } from '@/types';
import 'next-auth';

declare module 'next-auth' {
    interface Session {
        user: {
            id: string;
            email: string;
            name: string;
            role: UserRole;
            roleName?: string;
            allowedBookingType?: string | null;
            branchId?: number;
            branchName?: string;
            mustChangePassword?: boolean;
        };
    }

    interface User {
        id: string;
        email: string;
        name: string;
        role: UserRole;
        roleName?: string;
        allowedBookingType?: string | null;
        branchId?: number;
        branchName?: string;
        mustChangePassword?: boolean;
        pwdAt?: number;
    }
}

declare module 'next-auth/jwt' {
    interface JWT {
        id: string;
        role: UserRole;
        roleName?: string;
        allowedBookingType?: string | null;
        branchId?: number;
        branchName?: string;
        mustChangePassword?: boolean;
        pwdAt?: number;
    }
}
