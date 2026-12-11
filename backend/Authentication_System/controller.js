const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../../Database/db');

// Compared against when the email is unknown, so response time does not reveal it
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 12);

const session = ({ id, name, email }) => ({
  user: { id, name, email },
  token: jwt.sign({ sub: id }, process.env.JWT_SECRET, {
    algorithm: 'HS256',
    expiresIn: process.env.JWT_EXPIRES_IN || '2h',
  }),
});

exports.signup = async (req, res) => {
  const { name, email, password } = req.data;
  const hash = await bcrypt.hash(password, 12);
  try {
    const { rows } = await db.query(
      'INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3) RETURNING id, name, email',
      [name, email, hash]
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
  const { rows } = await db.query('SELECT id, name, email FROM users WHERE id = $1', [req.userId]);
  if (!rows[0]) return res.status(401).json({ error: 'Account not found' });
  res.json({ user: rows[0] });
};
