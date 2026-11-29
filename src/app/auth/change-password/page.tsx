// Forced Change Password Page
// ผู้ใช้ที่ MustChangePassword = true (บัญชีใหม่ / แอดมินออกรหัสชั่วคราวให้) ถูก middleware พามาที่นี่ก่อนใช้งานส่วนอื่น

'use client';

export const dynamic = 'force-dynamic';

import { useState } from 'react';
import { signOut, useSession } from 'next-auth/react';
import { Button, Input, Card, CardContent, LoadingPage } from '@/components/ui';
import { ShieldCheck, AlertCircle, Dices, Eye, EyeOff } from 'lucide-react';
import { PASSWORD_RULES_TEXT, validatePasswordStrength, generateSuggestedPassword } from '@/lib/password-policy';

export default function ForceChangePasswordPage() {
    const { data: session, status, update } = useSession();
    const [form, setForm] = useState({ newPassword: '', confirmPassword: '' });
    const [error, setError] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const [show, setShow] = useState({ new: false, confirm: false });

    if (status === 'loading') return <LoadingPage />;

    const handleSuggest = () => {
        const pw = generateSuggestedPassword({ email: session?.user?.email, fullName: session?.user?.name });
        setForm({ newPassword: pw, confirmPassword: pw });
        setShow({ new: true, confirm: true }); // แสดงให้เห็นเพื่อจดไว้ก่อนบันทึก
        setError('');
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setError('');

        if (form.newPassword !== form.confirmPassword) {
            setError('รหัสผ่านใหม่ไม่ตรงกัน');
            return;
        }
        const policyError = validatePasswordStrength(form.newPassword, {
            email: session?.user?.email,
            fullName: session?.user?.name,
        });
        if (policyError) {
            setError(policyError);
            return;
        }

        setIsLoading(true);
        try {
            const res = await fetch('/api/users/change-password', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(form),
            });
            const data = await res.json();
            if (!data.success) {
                setError(data.error || 'เกิดข้อผิดพลาด');
                return;
            }
            // ให้ JWT อ่านสถานะล่าสุดจาก DB (flag ถูกปลดแล้ว) แล้วเข้าระบบด้วยการโหลดหน้าใหม่ทั้งหมด
            await update();
            window.location.href = '/';
        } catch {
            setError('เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง');
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100 flex items-center justify-center p-4">
            <Card className="w-full max-w-md shadow-xl">
                <CardContent className="p-8">
                    <div className="text-center mb-6">
                        <div className="w-16 h-16 bg-amber-500 rounded-2xl flex items-center justify-center mx-auto mb-4 shadow-lg">
                            <ShieldCheck className="w-8 h-8 text-white" />
                        </div>
                        <h1 className="text-xl font-bold text-gray-900">ตั้งรหัสผ่านใหม่</h1>
                        <p className="text-gray-500 mt-1 text-sm">
                            เพื่อความปลอดภัย กรุณาตั้งรหัสผ่านของคุณเองก่อนเริ่มใช้งาน
                        </p>
                    </div>

                    {error && (
                        <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg flex items-center gap-2 text-red-700">
                            <AlertCircle className="w-5 h-5 flex-shrink-0" />
                            <p className="text-sm">{error}</p>
                        </div>
                    )}

                    <form onSubmit={handleSubmit} className="space-y-4">
                        <div>
                            <label className="block text-sm font-medium text-gray-700 mb-1">
                                รหัสผ่านใหม่ <span className="text-red-500">*</span>
                            </label>
                            <div className="relative">
                                <Input
                                    type={show.new ? 'text' : 'password'}
                                    value={form.newPassword}
                                    placeholder="กรอกรหัสผ่านใหม่ (อย่างน้อย 12 ตัวอักษร)"
                                    onChange={(e) => setForm({ ...form, newPassword: e.target.value })}
                                    required
                                    autoComplete="new-password"
                                    className="pr-10"
                                />
                                <button
                                    type="button"
                                    onClick={() => setShow({ ...show, new: !show.new })}
                                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                                    aria-label={show.new ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'}
                                >
                                    {show.new ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                </button>
                            </div>
                        </div>

                        <div>
                            <label className="block text-sm font-medium text-gray-700 mb-1">
                                ยืนยันรหัสผ่านใหม่ <span className="text-red-500">*</span>
                            </label>
                            <div className="relative">
                                <Input
                                    type={show.confirm ? 'text' : 'password'}
                                    value={form.confirmPassword}
                                    placeholder="กรอกรหัสผ่านใหม่อีกครั้ง"
                                    onChange={(e) => setForm({ ...form, confirmPassword: e.target.value })}
                                    required
                                    autoComplete="new-password"
                                    className="pr-10"
                                />
                                <button
                                    type="button"
                                    onClick={() => setShow({ ...show, confirm: !show.confirm })}
                                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                                    aria-label={show.confirm ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'}
                                >
                                    {show.confirm ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                </button>
                            </div>

                            <div className="mt-2 flex justify-end">
                                <button
                                    type="button"
                                    onClick={handleSuggest}
                                    className="inline-flex items-center gap-1.5 text-sm text-blue-600 hover:text-blue-800"
                                >
                                    <Dices className="w-4 h-4" />
                                    สุ่มรหัสผ่านให้
                                </button>
                            </div>
                        </div>

                        <ul className="text-xs text-gray-500 list-disc pl-5 space-y-0.5">
                            {PASSWORD_RULES_TEXT.map((r) => (
                                <li key={r}>{r}</li>
                            ))}
                        </ul>

                        <Button type="submit" className="w-full" size="lg" isLoading={isLoading}>
                            บันทึกรหัสผ่านใหม่
                        </Button>
                        <button
                            type="button"
                            onClick={() => signOut({ callbackUrl: '/auth/login' })}
                            className="w-full text-sm text-gray-500 hover:text-gray-700"
                        >
                            ออกจากระบบ
                        </button>
                    </form>
                </CardContent>
            </Card>
        </div>
    );
}
