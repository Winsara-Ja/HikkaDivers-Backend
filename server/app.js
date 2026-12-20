import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import express from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { checkPassword } from './passwords.js';
import { experiences, diveTypes, todayInHikkaduwa } from './booking-options.js';

const maxSessionAge = 8 * 60 * 60 * 1000;
const pageSize = 20;
const sessionCookie = 'hikka_admin';
const dummyPasswordHash = `${'0'.repeat(32)}:${'0'.repeat(128)}`;
const digest = (value) => createHash('sha256').update(value).digest('hex');
const clean = (value) => typeof value === 'string' ? value.trim() : '';
const choice = (options, value) => options.some(([option]) => option === value);
const rateError = { error: 'Too many requests. Wait a few minutes and try again.' };

function bookingFields(body) {
  const value = {
    id: clean(body?.id), name: clean(body?.name), email: clean(body?.email),
    date: clean(body?.date), groupSize: body?.groupSize, experience: body?.experience,
    diveType: body?.diveType, notes: clean(body?.notes),
  };
  const isoDate = /^\d{4}-\d{2}-\d{2}$/.test(value.date) ? new Date(`${value.date}T00:00:00Z`) : null;
  const errors = {};
  if (value.name.length < 2 || value.name.length > 100) errors.name = 'Enter a name between 2 and 100 characters.';
  if (value.email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.email)) errors.email = 'Enter a valid email address.';
  if (!isoDate || Number.isNaN(isoDate.valueOf()) || isoDate.toISOString().slice(0, 10) !== value.date || value.date < todayInHikkaduwa()) {
    errors.date = 'Choose today or a future date.';
  }
  if (!Number.isInteger(value.groupSize) || value.groupSize < 1 || value.groupSize > 30) errors.groupSize = 'Enter a group size from 1 to 30.';
  if (!choice(experiences, value.experience)) errors.experience = 'Choose an experience level.';
  if (!choice(diveTypes, value.diveType)) errors.diveType = 'Choose an activity.';
  if (value.notes.length > 1500) errors.notes = 'Keep the note under 1,500 characters.';
  return { value, errors };
}

export function createApp({
  store,
  origin = process.env.APP_ORIGIN,
  gatewayToken = process.env.GATEWAY_TOKEN,
  secureCookies = process.env.NODE_ENV === 'production',
}) {
  const appOrigin = origin ? new URL(origin).origin : null;
  if (gatewayToken && (gatewayToken.length < 32 || gatewayToken.length > 256)) {
    throw new Error('GATEWAY_TOKEN must contain 32–256 characters.');
  }
  if (secureCookies && !gatewayToken && !appOrigin?.startsWith('https://')) {
    throw new Error('Set APP_ORIGIN to the public HTTPS origin or configure the authenticated gateway.');
  }
  const gatewayHash = gatewayToken ? Buffer.from(digest(gatewayToken), 'hex') : null;
  const app = express();
  app.disable('x-powered-by');
  if (!gatewayHash && process.env.TRUST_PROXY) app.set('trust proxy', process.env.TRUST_PROXY);
  app.use(helmet({ contentSecurityPolicy: {
    directives: { upgradeInsecureRequests: secureCookies ? [] : null },
  }, strictTransportSecurity: secureCookies ? undefined : false }));

  const api = express.Router();
  app.use('/api', api);
  api.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    let publicOrigin;
    if (gatewayHash) {
      const token = clean(req.get('x-hikka-gateway-token'));
      if (token.length > 256 || !timingSafeEqual(Buffer.from(digest(token), 'hex'), gatewayHash)) {
        return res.status(403).json({ error: 'Request origin is not allowed.' });
      }
      try {
        const url = new URL(req.get('x-hikka-public-origin'));
        if (url.protocol === 'https:' || (!secureCookies && url.protocol === 'http:')) publicOrigin = url.origin;
      } catch {
        // The gateway supplies a parsed public origin.
      }
      if (!publicOrigin) return res.status(403).json({ error: 'Request origin is not allowed.' });
      const clientIp = req.get('x-hikka-client-ip') || '';
      if (isIP(clientIp)) req.gatewayClientIp = clientIp;
    }
    const requestOrigin = req.get('origin');
    const allowed = appOrigin || publicOrigin || `${req.protocol}://${req.get('host')}`;
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) &&
        (req.get('sec-fetch-site') === 'cross-site' || (requestOrigin && requestOrigin !== allowed))) {
      return res.status(403).json({ error: 'Request origin is not allowed.' });
    }
    next();
  });
  api.use(express.json({ limit: '12kb' }), cookieParser());

  const cookieOptions = { httpOnly: true, sameSite: 'strict', secure: secureCookies, path: '/api/admin' };

  async function requireAdmin(req, res, next) {
    const token = req.cookies[sessionCookie];
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) {
      return res.status(401).json({ error: 'Sign in to view booking requests.' });
    }
    req.sessionHash = digest(token);
    if (!(await store.hasSession(req.sessionHash, new Date()))) {
      return res.status(401).json({ error: 'Sign in to view booking requests.' });
    }
    next();
  }

  const gatewayRateKey = gatewayHash ? { keyGenerator: (req) => ipKeyGenerator(req.gatewayClientIp || req.ip) } : {};

  api.post('/bookings', rateLimit({ ...gatewayRateKey, windowMs: 15 * 60_000, limit: 20, standardHeaders: 'draft-8', legacyHeaders: false, message: rateError }), async (req, res) => {
    const { value, errors } = bookingFields(req.body);
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value.id)) {
      return res.status(400).json({ error: 'The request could not be identified. Refresh and try again.' });
    }
    if (Object.keys(errors).length) return res.status(422).json({ error: 'Check the highlighted fields.', fields: errors });
    await store.addBooking({ ...value, createdAt: new Date() });
    res.status(201).json({ id: value.id });
  });

  api.post('/admin/login', rateLimit({ ...gatewayRateKey, windowMs: 15 * 60_000, limit: 8, standardHeaders: 'draft-8', legacyHeaders: false, skipSuccessfulRequests: true, message: rateError }), async (req, res) => {
    const username = clean(req.body?.username);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!username || username.length > 64 || !password || password.length > 128) {
      return res.status(401).json({ error: 'Username or password is incorrect.' });
    }
    const admin = await store.getAdmin();
    const valid = await checkPassword(password, admin?.passwordHash || dummyPasswordHash);
    const currentAdmin = await store.getAdmin();
    if (!valid || admin?.username !== username || admin?.revision !== currentAdmin?.revision) {
      return res.status(401).json({ error: 'Username or password is incorrect.' });
    }
    const oldToken = req.cookies[sessionCookie];
    if (typeof oldToken === 'string') await store.deleteSession(digest(oldToken));
    const token = randomBytes(32).toString('hex');
    await store.addSession(digest(token), new Date(Date.now() + maxSessionAge), admin.revision);
    res.cookie(sessionCookie, token, { ...cookieOptions, maxAge: maxSessionAge }).json({ authenticated: true });
  });

  api.post('/admin/logout', async (req, res) => {
    const token = req.cookies[sessionCookie];
    if (typeof token === 'string') await store.deleteSession(digest(token));
    res.clearCookie(sessionCookie, cookieOptions).status(204).end();
  });

  api.get('/admin/bookings', requireAdmin, async (req, res) => {
    const page = Number(req.query.page ?? 1);
    if (!Number.isSafeInteger(page) || page < 1 || page > 100_000) {
      return res.status(400).json({ error: 'Invalid page number.' });
    }
    const rows = await store.listBookings((page - 1) * pageSize, pageSize + 1);
    res.json({ bookings: rows.slice(0, pageSize), hasNext: rows.length > pageSize });
  });

  api.use((req, res) => res.status(404).json({ error: 'This endpoint does not exist.' }));
  api.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error.type === 'entity.too.large') return res.status(413).json({ error: 'This request is too large.' });
    if (error.type === 'entity.parse.failed') return res.status(400).json({ error: 'This request could not be read.' });
    console.error('Booking API error:', error.name);
    res.status(500).json({ error: 'Something went wrong. Try again in a moment.' });
  });
  return app;
}
