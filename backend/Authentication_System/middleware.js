const jwt = require('jsonwebtoken');

exports.requireAuth = (req, res, next) => {
  const [scheme, token] = (req.headers.authorization || '').split(' ');
  if (scheme !== 'Bearer' || !token) return res.status(401).json({ error: 'Please log in' });
  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
    req.userId = payload.sub;
    req.accountRole = ['BUSINESS', 'CUSTOMER'].includes(payload.account_role) ? payload.account_role : 'BUSINESS';
    next();
  } catch {
    res.status(401).json({ error: 'Session expired, please log in again' });
  }
};
