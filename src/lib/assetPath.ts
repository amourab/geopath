export const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH || '';
export const IS_STATIC_EXPORT = process.env.NEXT_PUBLIC_STATIC_EXPORT === 'true';

export function assetPath(p: string): string {
  if (!p) return p;
  if (/^https?:\/\//.test(p)) return p;
  const clean = p.startsWith('/') ? p : `/${p}`;
  if (BASE_PATH && clean.startsWith(`${BASE_PATH}/`)) return clean;
  return `${BASE_PATH}${clean}`;
}
