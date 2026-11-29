// สร้างรหัสผ่านชั่วคราวแบบสุ่ม (server only)
// ใช้ crypto.randomInt (CSPRNG) ไม่เกี่ยวกับอีเมลหรือข้อมูลใด ๆ ของผู้ใช้
// ตัดตัวที่อ่านสับสน (0/O, 1/l/I) เพื่อให้แอดมินแจ้งผู้ใช้ได้โดยไม่พิมพ์ผิด

import { randomInt } from 'crypto';
import bcrypt from 'bcryptjs';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
const TEMP_PASSWORD_LENGTH = 14; // ~80 bits entropy
export const BCRYPT_COST = 12;

export function generateTempPassword(): string {
    let out = '';
    for (let i = 0; i < TEMP_PASSWORD_LENGTH; i++) {
        out += ALPHABET[randomInt(ALPHABET.length)];
    }
    return out;
}

export async function hashPassword(password: string): Promise<string> {
    return bcrypt.hash(password, BCRYPT_COST);
}
