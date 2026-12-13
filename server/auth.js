import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
export const digest=value=>createHash('sha256').update(value).digest('hex');
export function tokenMatches(input, secret) {
  if(typeof input!=='string' || !secret || secret.length<32 || input.length>512) return false;
  return timingSafeEqual(Buffer.from(digest(input),'hex'),Buffer.from(digest(secret),'hex'));
}
export function newSession() {return randomBytes(32).toString('hex');}
export function cookie(req) {return (req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith('review_session='))?.slice('review_session='.length) || '';}
export function sameOrigin(req, origin) {return typeof req.headers.origin==='string' && req.headers.origin===origin;}
