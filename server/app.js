import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import express from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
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
  db,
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
  if (gatewayHash) app.set('trust proxy', 1);
  else if (process.env.TRUST_PROXY) app.set('trust proxy', process.env.TRUST_PROXY);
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

  const addBooking = db.prepare(`
    INSERT INTO bookings (id, name, email, dive_date, group_size, experience, dive_type, notes, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING
  `);
  const list = db.prepare(`
    SELECT id, name, email, dive_date AS date, group_size AS groupSize,
           experience, dive_type AS diveType, notes, created_at AS createdAt
    FROM bookings ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?
  `);
  const getAdmin = db.prepare('SELECT username, password_hash FROM admin WHERE id = 1');
  const getSession = db.prepare('SELECT token_hash FROM sessions WHERE token_hash = ? AND expires_at > ?');
  const addSession = db.prepare('INSERT INTO sessions (token_hash, expires_at) VALUES (?, ?)');
  const deleteSession = db.prepare('DELETE FROM sessions WHERE token_hash = ?');
  const purge = db.prepare('DELETE FROM sessions WHERE expires_at <= ?');
  const cookieOptions = { httpOnly: true, sameSite: 'strict', secure: secureCookies, path: '/api/admin' };

  function requireAdmin(req, res, next) {
    const token = req.cookies[sessionCookie];
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) {
      return res.status(401).json({ error: 'Sign in to view booking requests.' });
    }
    req.sessionHash = digest(token);
    if (!getSession.get(req.sessionHash, Date.now())) {
      return res.status(401).json({ error: 'Sign in to view booking requests.' });
    }
    next();
  }

  api.post('/bookings', rateLimit({ windowMs: 15 * 60_000, limit: 20, standardHeaders: 'draft-8', legacyHeaders: false, message: rateError }), (req, res) => {
    const { value, errors } = bookingFields(req.body);
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value.id)) {
      return res.status(400).json({ error: 'The request could not be identified. Refresh and try again.' });
    }
    if (Object.keys(errors).length) return res.status(422).json({ error: 'Check the highlighted fields.', fields: errors });
    addBooking.run(value.id, value.name, value.email, value.date, value.groupSize, value.experience, value.diveType, value.notes, new Date().toISOString());
    res.status(201).json({ id: value.id });
  });

  api.post('/admin/login', rateLimit({ windowMs: 15 * 60_000, limit: 8, standardHeaders: 'draft-8', legacyHeaders: false, skipSuccessfulRequests: true, message: rateError }), async (req, res) => {
    const username = clean(req.body?.username);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!username || username.length > 64 || !password || password.length > 128) {
      return res.status(401).json({ error: 'Username or password is incorrect.' });
    }
    const admin = getAdmin.get();
    const valid = await checkPassword(password, admin?.password_hash || dummyPasswordHash);
    const currentAdmin = getAdmin.get();
    if (!valid || admin?.username !== username || admin?.password_hash !== currentAdmin?.password_hash) {
      return res.status(401).json({ error: 'Username or password is incorrect.' });
    }
    const oldToken = req.cookies[sessionCookie];
    if (typeof oldToken === 'string') deleteSession.run(digest(oldToken));
    const token = randomBytes(32).toString('hex');
    purge.run(Date.now());
    addSession.run(digest(token), Date.now() + maxSessionAge);
    res.cookie(sessionCookie, token, { ...cookieOptions, maxAge: maxSessionAge }).json({ authenticated: true });
  });

  api.post('/admin/logout', (req, res) => {
    const token = req.cookies[sessionCookie];
    if (typeof token === 'string') deleteSession.run(digest(token));
    res.clearCookie(sessionCookie, cookieOptions).status(204).end();
  });

  api.get('/admin/bookings', requireAdmin, (req, res) => {
    const page = Number(req.query.page ?? 1);
    if (!Number.isSafeInteger(page) || page < 1 || page > 100_000) {
      return res.status(400).json({ error: 'Invalid page number.' });
    }
    const rows = list.all(pageSize + 1, (page - 1) * pageSize);
    res.json({ bookings: rows.slice(0, pageSize), hasNext: rows.length > pageSize });
  });

  api.use((req, res) => res.status(404).json({ error: 'This endpoint does not exist.' }));
  api.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error.type === 'entity.too.large') return res.status(413).json({ error: 'This request is too large.' });
    if (error.type === 'entity.parse.failed') return res.status(400).json({ error: 'This request could not be read.' });
    console.error(error.message);
    res.status(500).json({ error: 'Something went wrong. Try again in a moment.' });
  });
  return app;
}
