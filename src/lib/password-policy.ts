// Password policy (ใช้ได้ทั้ง client และ server — ห้าม import module ฝั่ง server ที่นี่)
// นโยบาย (ตามที่ธุรกิจกำหนด):
//  - ยาวอย่างน้อย 12 ตัวอักษร (แนะนำ 16)
//  - ต้องมีตัวพิมพ์ใหญ่ ตัวพิมพ์เล็ก ตัวเลข และสัญลักษณ์พิเศษ
//  - บล็อกรหัสที่เดาง่าย/พบบ่อย และรหัสที่อิงข้อมูลบัญชี (อีเมล ชื่อ)
//  - bcrypt ตัดที่ 72 bytes จึงจำกัดความยาวสูงสุดไม่ให้ผู้ใช้เข้าใจผิดว่าตัวท้ายมีผล

export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_BYTES = 72;

export const PASSWORD_RULES_TEXT = [
    `ความยาวอย่างน้อย ${PASSWORD_MIN_LENGTH}-16 ตัวอักษร`,
    'ผสมผสานตัวอักษรพิมพ์ใหญ่ (A-Z), ตัวอักษรพิมพ์เล็ก (a-z), ตัวเลข (0-9) และสัญลักษณ์พิเศษ เช่น !@#$%^&*',
    'ไม่มีส่วนของอีเมลหรือชื่อของคุณ',
    'ต้องไม่ซ้ำกับรหัสผ่านปัจจุบัน',
];

// รหัสที่พบบ่อยที่สุด (ย่อ) — เทียบแบบตัดช่องว่าง/ตัวพิมพ์เล็ก และตัดตัวเลขท้ายออกอีกรอบ
const COMMON_PASSWORDS = new Set([
    'password', 'password1', 'password12', 'password123', 'passw0rd', 'p@ssw0rd', 'p@ssword',
    'qwerty', 'qwertyuiop', 'qwerty123', 'qwertyuiop123', 'asdfghjkl', 'zxcvbnm', '1q2w3e4r5t',
    'letmein', 'welcome', 'welcome1', 'welcome123', 'admin', 'admin123', 'administrator',
    'iloveyou', 'monkey', 'dragon', 'football', 'baseball', 'abc123', 'abcdef', 'abcdefgh',
    'changeme', 'changeme123', 'default', 'secret', 'letmein123', 'test', 'test1234', 'testtest',
    'evservices', 'evservice', 'ev7taxi', 'icare', 'icare123', 'icareinsurance', 'insurance',
    'sawasdee', 'sawatdee', 'thailand', 'bangkok', 'bangkok123',
]);

function normalize(value: string): string {
    return value.toLowerCase().replace(/\s+/g, '');
}

function isSequentialOrRepeated(pw: string): boolean {
    // ตัวเดียวซ้ำทั้งสาย เช่น aaaaaaaaaa
    if (/^(.)\1+$/.test(pw)) return true;
    // รูปแบบสั้นซ้ำกัน เช่น abababababab, 123123123123
    if (/^(.{1,4})\1+$/.test(pw)) return true;
    // เรียงลำดับต่อเนื่องทั้งสาย เช่น 0123456789, abcdefghij
    // (ตัวเลขวนรอบได้ 9→0 เช่น 1234567890)
    const wrap = /^[0-9]+$/.test(pw) ? 10 : 0;
    const codes = [...pw].map((c) => c.charCodeAt(0));
    let asc = true;
    let desc = true;
    for (let i = 1; i < codes.length; i++) {
        const d = codes[i] - codes[i - 1];
        if (d !== 1 && !(wrap && d === 1 - wrap)) asc = false;
        if (d !== -1 && !(wrap && d === wrap - 1)) desc = false;
    }
    return asc || desc;
}

export interface PasswordContext {
    email?: string | null;
    fullName?: string | null;
}

/** คืนข้อความ error (ภาษาไทย) ถ้ารหัสไม่ผ่านเกณฑ์ หรือ null ถ้าผ่าน */
export function validatePasswordStrength(password: string, ctx: PasswordContext = {}): string | null {
    if (typeof password !== 'string') return 'รหัสผ่านไม่ถูกต้อง';

    if ([...password].length < PASSWORD_MIN_LENGTH) {
        return `รหัสผ่านต้องยาวอย่างน้อย ${PASSWORD_MIN_LENGTH} ตัวอักษร`;
    }
    if (new TextEncoder().encode(password).length > PASSWORD_MAX_BYTES) {
        return `รหัสผ่านยาวเกินไป (ไม่เกิน ${PASSWORD_MAX_BYTES} bytes)`;
    }
    if (password.trim().length === 0) {
        return 'รหัสผ่านต้องไม่ว่างเปล่า';
    }

    if (
        !/[A-Z]/.test(password) ||
        !/[a-z]/.test(password) ||
        !/[0-9]/.test(password) ||
        !/[!-\/:-@\[-`{-~]/.test(password)
    ) {
        return 'รหัสผ่านต้องมีตัวพิมพ์ใหญ่ ตัวพิมพ์เล็ก ตัวเลข และสัญลักษณ์พิเศษ (เช่น !@#$%^&*) อย่างละอย่างน้อย 1 ตัว';
    }

    const norm = normalize(password);
    const normNoDigits = norm.replace(/[0-9!@#$%^&*._-]+$/, '');

    if (COMMON_PASSWORDS.has(norm) || COMMON_PASSWORDS.has(normNoDigits)) {
        return 'รหัสผ่านนี้เดาง่ายเกินไป กรุณาตั้งรหัสอื่น';
    }
    if (isSequentialOrRepeated(norm)) {
        return 'รหัสผ่านซ้ำหรือเรียงลำดับเกินไป กรุณาตั้งรหัสอื่น';
    }

    // อิงข้อมูลบัญชี: ส่วนหน้า @ ของอีเมล, อีเมลเต็ม, ชื่อ-นามสกุลแต่ละคำ
    const personal: string[] = [];
    if (ctx.email) {
        const e = normalize(ctx.email);
        personal.push(e, e.split('@')[0]);
    }
    if (ctx.fullName) {
        personal.push(...ctx.fullName.toLowerCase().split(/\s+/).filter(Boolean));
    }
    for (const item of personal) {
        if (item.length >= 4 && norm.includes(item)) {
            return 'รหัสผ่านต้องไม่มีส่วนของอีเมลหรือชื่อของคุณ';
        }
    }

    return null;
}

const SUGGEST_ALPHABET =
    'ABCDEFGHJKLMNPQRSTUVWXYZ' + 'abcdefghijkmnpqrstuvwxyz' + '23456789' + '!@#$%^&*';
const SUGGEST_LENGTH = 16;

/** สุ่มรหัสแนะนำ 16 ตัวฝั่งเบราว์เซอร์ (Web Crypto) มีครบทั้ง 4 ประเภทตัวอักษร ≈ 100 bits */
export function generateSuggestedPassword(ctx: PasswordContext = {}): string {
    const n = SUGGEST_ALPHABET.length;
    const limit = 256 - (256 % n); // rejection sampling กัน modulo bias
    for (let attempt = 0; attempt < 50; attempt++) {
        let out = '';
        while (out.length < SUGGEST_LENGTH) {
            const buf = new Uint8Array(32);
            crypto.getRandomValues(buf);
            for (const b of buf) {
                if (b >= limit || out.length >= SUGGEST_LENGTH) continue;
                out += SUGGEST_ALPHABET[b % n];
            }
        }
        if (!validatePasswordStrength(out, ctx)) return out;
    }
    throw new Error('Unable to generate password');
}
