// Fake keys are assembled at runtime so this file never contains a
// real-looking secret (which would trip GitHub push protection).
export const FAKE = {
  aws: 'AKIA' + 'Q3HW7NB2R7KZ2WPX',
  github: 'ghp' + '_' + 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8',
  openai: 'sk-' + 'proj-' + 'Zx8Kq2Lm9Np4Rt6Vw1Yb3Cd5Fg7Hj0',
  anthropic: 'sk-' + 'ant-' + 'api03-Qw7Er9Ty2Ui4Op6As8Df1Gh3Jk5',
  stripe: 'sk' + '_live_' + '51HcR3xKq9Lm2Np4Rt6Vw8Yb',
  google: 'AIza' + 'SyD8kq2Lm9Np4Rt6Vw1Yb3Cd5Fg7Hj0Kl2M',
  npm: 'npm' + '_' + 'Qw7Er9Ty2Ui4Op6As8Df1Gh3Jk5Lz0Xc2Vb4',
};

// Deterministic pseudo-random strings for building fake keys of any shape.
let seed = 0x2545f491;
const ALPHA = {
  alnum: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789',
  hex: '0123456789abcdef',
  upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789',
  lower: 'abcdefghijklmnopqrstuvwxyz0123456789',
  b64url: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_',
  b64: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/',
  letters: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz',
};
export function gen(len, alphabet = 'alnum') {
  const chars = ALPHA[alphabet] ?? alphabet;
  let s = '';
  for (let i = 0; i < len; i++) {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    s += chars[(seed >>> 0) % chars.length];
  }
  return s;
}
