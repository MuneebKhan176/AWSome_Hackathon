const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../../Database/db');

// Compared against when the email is unknown, so response time does not reveal it
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 12);

const session = ({ id, name, email, account_role = 'BUSINESS' }) => ({
  user: { id, name, email, account_role },
  token: jwt.sign({ sub: id, account_role }, process.env.JWT_SECRET, {
    algorithm: 'HS256',
    expiresIn: process.env.JWT_EXPIRES_IN || '2h',
  }),
});

exports.signup = async (req, res) => {
  const { name, email, password, account_role } = req.data;
  const hash = await bcrypt.hash(password, 12);
  try {
    const { rows } = await db.query(
      'INSERT INTO users (name, email, password_hash, account_role) VALUES ($1, $2, $3, $4) RETURNING id, name, email, account_role',
      [name, email, hash, account_role]
    );
    res.status(201).json(session(rows[0]));
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'That email is already registered' });
    throw err;
  }
};

exports.login = async (req, res) => {
  const { email, password } = req.data;
  const { rows } = await db.query('SELECT * FROM users WHERE lower(email) = $1', [email]);
  const match = await bcrypt.compare(password, rows[0]?.password_hash || DUMMY_HASH);
  if (!rows[0] || !match) return res.status(401).json({ error: 'Wrong email or password' });
  res.json(session(rows[0]));
};

exports.me = async (req, res) => {
  const { rows } = await db.query('SELECT id, name, email, account_role FROM users WHERE id = $1', [req.userId]);
  if (!rows[0]) return res.status(401).json({ error: 'Account not found' });
  res.json({ user: rows[0] });
};
