const jwt = require('jsonwebtoken');

const cookieName = 'queueless_session';
const sessionSeconds = 60 * 60;
const algorithm = 'HS256';

function cookieOptions(config) {
  return {
    httpOnly: true, secure: config.NODE_ENV === 'production', sameSite: 'lax',
    path: '/api/v1',
  };
}

function issueSession(res, userId, config) {
  const token = jwt.sign({}, Buffer.from(config.JWT_SECRET, 'hex'), {
    algorithm, subject: userId, expiresIn: sessionSeconds,
  });
  res.cookie(cookieName, token, { ...cookieOptions(config), maxAge: sessionSeconds * 1000 });
}

function clearSession(res, config) {
  res.clearCookie(cookieName, cookieOptions(config));
}

function sessionClaims(cookies, config) {
  const token = cookies[cookieName];
  if (typeof token !== 'string' || !token) return null;

  const key = Buffer.from(config.JWT_SECRET, 'hex');
  try {
    const claims = jwt.verify(token, key, { algorithms: [algorithm], maxAge: sessionSeconds });
    // verify checks expiry when present. Require it and a valid MongoDB user ID.
    if (!Number.isSafeInteger(claims.exp) || !Number.isSafeInteger(claims.iat)
      || claims.iat > Math.floor(Date.now() / 1000)
      || typeof claims.sub !== 'string' || !/^[a-f0-9]{24}$/i.test(claims.sub)) return null;
    return claims;
  } catch (error) {
    if (error instanceof jwt.JsonWebTokenError) return null;
    throw error;
  }
}

function sessionUserId(cookies, config) {
  return sessionClaims(cookies, config)?.sub ?? null;
}

module.exports = { cookieName, sessionSeconds, issueSession, clearSession, sessionClaims, sessionUserId };
