// ออกจากระบบอัตโนมัติเมื่อ session ถูกเพิกถอนฝั่งเซิร์ฟเวอร์
// (รหัสผ่านถูกเปลี่ยน/รีเซ็ต หรือบัญชีถูกระงับ → session callback คืน {} ซึ่ง NextAuth ฝั่ง client
// มองเป็น 'unauthenticated') ใช้เฉพาะใน layout ของพื้นที่ที่ต้อง login เท่านั้น — middleware
// ส่งคนไม่มี token ไป login อยู่แล้ว ดังนั้นถ้าเห็น unauthenticated ที่นี่ แปลว่า token ยังอยู่แต่ถูกเพิกถอน
// signOut จะล้าง cookie token เก่าทิ้งด้วย

'use client';

import { useEffect } from 'react';
import { signOut, useSession } from 'next-auth/react';

export function SessionGuard() {
    const { data, status } = useSession();

    useEffect(() => {
        if (status === 'unauthenticated' || (status === 'authenticated' && !data?.user?.id)) {
            signOut({ callbackUrl: '/auth/login' });
        }
    }, [status, data]);

    return null;
}
