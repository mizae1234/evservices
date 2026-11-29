'use client';

import { SessionProvider } from 'next-auth/react';
import { SessionGuard } from '@/components/auth/SessionGuard';

export default function ChangePasswordLayout({ children }: { children: React.ReactNode }) {
    return <SessionProvider>
            <SessionGuard />{children}</SessionProvider>;
}
