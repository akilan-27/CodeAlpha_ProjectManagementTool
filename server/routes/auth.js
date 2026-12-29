import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import bcrypt from 'bcryptjs';
import { textField, requireValue } from '../middleware/errorHandler.js';

function credentials(body) {
  const email = textField(body.email, 'Email', 254).toLowerCase();
  requireValue(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), 'Enter a valid email address.');
  const { password } = body;
  requireValue(
    typeof password === 'string' && password.length >= 8 && Buffer.byteLength(password) <= 72,
    'Use at least 8 characters and at most 72 bytes for your password.',
  );
  return { email, password };
}
export function authRoutes(db, auth) {
  const router = Router();
  const throttle = rateLimit({
    windowMs: 60000,
    limit: 25,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Please wait a minute and retry.' },
  });
  const dummyHash = bcrypt.hashSync('unusable-account', 12);
  router.post('/register', throttle, async (req, res) => {
    const { email, password } = credentials(req.body);
    const name = textField(req.body.name, 'Name', 64, 2);
    const hash = await bcrypt.hash(password, 12);
    const user = db
      .prepare(
        `INSERT INTO users(name,email,password_hash) VALUES (?,?,?) ON CONFLICT(email) DO NOTHING RETURNING id,name,email,avatar_color AS avatarColor`,
      )
      .get(name, email, hash);
    requireValue(user, 'That email is already registered.', 409);
    auth.issue(res, user);
    res.status(201).json({ user });
  });
  router.post('/login', throttle, async (req, res) => {
    const { email, password } = credentials(req.body);
    const row = db
      .prepare(
        'SELECT id,email,name,avatar_color AS avatarColor,password_hash FROM users WHERE email=?',
      )
      .get(email);
    const matches = await bcrypt.compare(password, row?.password_hash || dummyHash);
    requireValue(row && matches, 'Incorrect email or password.', 401);
    const { password_hash, ...user } = row;
    auth.issue(res, user);
    res.json({ user });
  });
  router.get('/me', auth.required, (req, res) => res.json({ user: req.user }));
  router.post('/logout', auth.required, auth.logout);
  return router;
}
