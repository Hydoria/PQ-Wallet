// 审计 M-1：新密码强度规则。只约束新设的密码，核对已有密码不走这里。
import { expect, it } from 'vitest';
import { newPasswordProblem, passwordScore } from '@/lib/password';

it('少于 12 个字符（按字符计，不按字节）为太短', () => {
  expect(newPasswordProblem('abcd-1234-x')).toBe('PASSWORD_TOO_SHORT');
  expect(newPasswordProblem('密码密码密码密码')).toBe('PASSWORD_TOO_SHORT'); // 24 字节，但只有 8 个字符
  expect(newPasswordProblem(undefined)).toBe('PASSWORD_TOO_SHORT');
});
it('重复、连续、常见密码为太弱', () => {
  expect(newPasswordProblem('aaaaaaaaaaaa')).toBe('PASSWORD_TOO_WEAK');
  expect(newPasswordProblem('121212121212')).toBe('PASSWORD_TOO_WEAK');
  expect(newPasswordProblem('123456789012')).toBe('PASSWORD_TOO_WEAK');
  expect(newPasswordProblem('abcdefghijkl')).toBe('PASSWORD_TOO_WEAK');
  expect(newPasswordProblem('Password1234!')).toBe('PASSWORD_TOO_WEAK');
  expect(newPasswordProblem('qwertyuiop12')).toBe('PASSWORD_TOO_WEAK');
});
it('足够长且不易猜的密码可以使用', () => {
  for (const pw of ['e2e-password-123', 'correct horse 1', 'test-password', 'river-lamp-93-orbit', '紫色的山和三只猫在屋顶跳舞'])
    expect(newPasswordProblem(pw), pw).toBeNull();
  expect(passwordScore('river-lamp-93-orbit')).toBeGreaterThan(passwordScore('test-password'));
  expect(passwordScore('aaaaaaaaaaaa')).toBe(0);
});

it('新密码上限按 Unicode 码点计算', () => {
  const pw = '😀🎨🎸🎮🚲🌊🍇🍋'.repeat(32);
  expect(newPasswordProblem(pw)).toBeNull();
  expect(newPasswordProblem(pw + 'x')).toBe('PASSWORD_TOO_WEAK');
});
