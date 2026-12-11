const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const text = (v) => (typeof v === 'string' ? v : '');

function check(rules) {
  return (req, res, next) => {
    const body = req.body || {};
    const data = {
      name: text(body.name).trim(),
      email: text(body.email).trim().toLowerCase(),
      password: text(body.password),
      account_role: text(body.account_role || 'BUSINESS').trim().toUpperCase(),
    };
    for (const [ok, message] of rules(data)) {
      if (!ok) return res.status(400).json({ error: message });
    }
    req.data = data;
    next();
  };
}

const email = (d) => [d.email.length <= 254 && EMAIL.test(d.email), 'Enter a valid email address'];

exports.signup = check((d) => [
  [d.name.length >= 2 && d.name.length <= 60, 'Name must be 2 to 60 characters'],
  email(d),
  [d.password.length >= 8 && Buffer.byteLength(d.password) <= 72, 'Password must be 8 to 72 characters'],
  [['BUSINESS', 'CUSTOMER'].includes(d.account_role), 'Account role must be BUSINESS or CUSTOMER'],
  [/[A-Za-z]/.test(d.password) && /\d/.test(d.password), 'Password needs a letter and a number'],
]);

exports.login = check((d) => [
  email(d),
  [d.password && Buffer.byteLength(d.password) <= 72, 'Enter your password'],
]);
