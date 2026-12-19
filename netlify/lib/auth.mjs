import { timingSafeEqual } from 'node:crypto';

/** Every request must carry the passcode set in the APP_PASSCODE environment variable. */
export function authorized(req) {
  const expected = process.env.APP_PASSCODE || '';
  if (!expected) return false; // refuse everything until a passcode is configured
  const given = req.headers.get('x-passcode') || '';
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}

export function error(message, status = 400) {
  return json({ error: message }, status);
}
