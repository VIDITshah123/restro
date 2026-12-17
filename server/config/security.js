const { OAuth2Client } = require('google-auth-library');
const crypto = require('crypto');

const isProduction = process.env.NODE_ENV === 'production';

// Resolve and enforce strong JWT_SECRET
const resolveJwtSecret = () => {
  const envSecret = (process.env.JWT_SECRET || '').trim();
  if (!envSecret || envSecret === 'supersecret' || envSecret.length < 16) {
    if (isProduction) {
      throw new Error(
        'FATAL SECURITY ERROR: JWT_SECRET must be set in .env with at least 16 characters (and cannot be "supersecret") in production.'
      );
    }
    console.warn('[SECURITY WARNING] JWT_SECRET missing or weak in .env; generating ephemeral dev secret for this session.');
    return crypto.randomBytes(32).toString('hex');
  }
  return envSecret;
};

const JWT_SECRET = resolveJwtSecret();

// Explicit CORS origin allowlist
const getAllowedOrigins = () => {
  const raw = (process.env.CORS_ORIGINS || '').trim();
  if (!raw) {
    if (isProduction) {
      throw new Error('FATAL SECURITY ERROR: CORS_ORIGINS allowlist must be explicitly configured in production.');
    }
    return ['http://localhost:5173', 'http://127.0.0.1:5173'];
  }
  const origins = raw.split(',').map(o => o.trim()).filter(Boolean);
  if (isProduction && origins.includes('*')) {
    throw new Error('FATAL SECURITY ERROR: Wildcard CORS origin "*" is forbidden in production.');
  }
  return origins;
};

const ALLOWED_ORIGINS = getAllowedOrigins();

const ALLOWED_NETLIFY_SUFFIXES = ALLOWED_ORIGINS
  .filter((o) => /^https:\/\/[a-z0-9-]+\.netlify\.app$/i.test(o))
  .map((o) => `--${o.replace(/^https:\/\//i, '').toLowerCase()}`);

const corsOriginValidator = (origin, callback) => {
  // Allow same-origin / server-to-server / curl without Origin in dev only
  if (!origin) {
    return callback(null, !isProduction);
  }
  if (ALLOWED_ORIGINS.includes(origin)) {
    return callback(null, true);
  }
  // Allow Netlify deploy permalinks / previews belonging to an explicitly allowlisted *.netlify.app site
  const lower = origin.toLowerCase();
  if (
    lower.startsWith('https://') &&
    ALLOWED_NETLIFY_SUFFIXES.some((suffix) => lower.endsWith(suffix) && /^https:\/\/[a-z0-9-]+--/.test(lower))
  ) {
    return callback(null, true);
  }
  return callback(new Error(`CORS blocked for origin: ${origin}`));
};

// HTTPS enforcement middleware (for production / behind reverse proxy)
const enforceHttpsMiddleware = (req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');

  const shouldEnforce = isProduction || process.env.FORCE_HTTPS === 'true';
  if (!shouldEnforce) return next();

  const forwardedProto = (req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const isHttps = req.secure || forwardedProto === 'https';

  if (!isHttps) {
    return res.status(403).json({
      success: false,
      message: 'HTTPS is required for all API requests.'
    });
  }

  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
};

// Server-side Google ID token verification using google-auth-library
const googleClientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
const oauthClient = googleClientId ? new OAuth2Client(googleClientId) : new OAuth2Client();

const verifyGoogleIdToken = async (credential) => {
  if (!credential || typeof credential !== 'string') {
    const err = new Error('Signed Google ID credential token is required.');
    err.statusCode = 400;
    throw err;
  }

  if (!googleClientId && isProduction) {
    const err = new Error('GOOGLE_CLIENT_ID is not configured on the server.');
    err.statusCode = 500;
    throw err;
  }

  try {
    const verifyOpts = { idToken: credential };
    if (googleClientId) {
      verifyOpts.audience = googleClientId;
    }
    const ticket = await oauthClient.verifyIdToken(verifyOpts);
    const payload = ticket.getPayload();
    if (!payload || !payload.email || payload.email_verified !== true) {
      const err = new Error('Google account email is missing or not verified.');
      err.statusCode = 401;
      throw err;
    }
    return {
      email: payload.email.trim().toLowerCase(),
      name: payload.name || '',
      sub: payload.sub
    };
  } catch (error) {
    if (error.statusCode) throw error;
    const err = new Error('Invalid or expired Google ID token.');
    err.statusCode = 401;
    throw err;
  }
};

module.exports = {
  JWT_SECRET,
  ALLOWED_ORIGINS,
  corsOriginValidator,
  enforceHttpsMiddleware,
  verifyGoogleIdToken,
  isProduction
};
