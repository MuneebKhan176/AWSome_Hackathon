const router = require('express').Router();
const rateLimit = require('express-rate-limit');
const auth = require('./controller');
const validate = require('./validators');
const { requireAuth } = require('./middleware');

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  message: { error: 'Too many failed attempts. Try again in 15 minutes' },
});

router.post('/signup', limiter, validate.signup, auth.signup);
router.post('/login', limiter, validate.login, auth.login);
router.get('/me', requireAuth, auth.me);

module.exports = router;
