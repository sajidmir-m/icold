import jwt from 'jsonwebtoken';

const SECRET = process.env.JWT_SECRET || 'dev-secret';

export const signUser = (u) =>
  jwt.sign({ id: u.id, role: u.role, name: u.name }, SECRET, { expiresIn: '12h' });

// Long-lived, document-scoped token used in email links
export const signDoc = (docId) => jwt.sign({ doc: docId }, SECRET, { expiresIn: '30d' });
export const verifyDoc = (t) => {
  try { return jwt.verify(t, SECRET).doc; } catch { return null; }
};

export function auth(req, res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : req.query.token;
  try {
    const p = jwt.verify(token, SECRET);
    if (!p.id) throw new Error('not a user token');
    req.user = p;
    next();
  } catch {
    res.status(401).json({ error: 'Not authenticated' });
  }
}

// admin is always allowed
export const allow = (...roles) => (req, res, next) =>
  req.user.role === 'admin' || roles.includes(req.user.role)
    ? next()
    : res.status(403).json({ error: 'You do not have permission to do this' });

export const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
