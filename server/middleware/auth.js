import jwt from 'jsonwebtoken';
import { randomUUID } from 'node:crypto';
import { requireValue } from './errorHandler.js';

export function authentication(db, secret, production) {
  const cookie = 'waypoint_session';
  const options = { httpOnly: true, secure: production, sameSite: 'lax', path: '/' };
  const issuer = 'waypoint',
    ttl = 7 * 24 * 3600;
  const now = () => Math.floor(Date.now() / 1000);
  const lookup =
    db.prepare(`SELECT u.id,u.name,u.email,u.avatar_color AS avatarColor FROM users u JOIN sessions s ON s.user_id=u.id
   WHERE s.jti=? AND s.user_id=? AND s.expires_at>?`);
  function issue(res, user) {
    const jti = randomUUID();
    const token = jwt.sign({ sub: String(user.id) }, secret, {
      issuer,
      jwtid: jti,
      expiresIn: ttl,
      algorithm: 'HS256',
    });
    db.prepare('DELETE FROM sessions WHERE expires_at<=?').run(now());
    db.prepare('INSERT INTO sessions(jti,user_id,expires_at) VALUES (?,?,?)').run(
      jti,
      user.id,
      now() + ttl,
    );
    res.cookie(cookie, token, { ...options, maxAge: ttl * 1000 });
  }
  function identify(req) {
    let claims;
    try {
      claims = jwt.verify(req.cookies[cookie], secret, { algorithms: ['HS256'], issuer });
    } catch {
      return null;
    }
    const user = lookup.get(claims.jti, claims.sub, now());
    return user ? { user, jti: claims.jti, expires: claims.exp } : null;
  }
  function required(req, res, next) {
    const session = identify(req);
    req.user = session?.user;
    requireValue(req.user, 'Please log in again.', 401);
    req.jti = session.jti;
    next();
  }
  function logout(req, res) {
    db.prepare('DELETE FROM sessions WHERE jti=?').run(req.jti);
    req.app.locals.io.in('session:' + req.jti).disconnectSockets(true);
    res.clearCookie(cookie, options).json({ ok: true });
  }
  return { identify, issue, required, logout };
}
