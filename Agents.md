# Project handoff

## Built so far
- Landing page with an interactive track preview (sample data only, no real feature behind it)
- Signup, login, JWT session, welcome dashboard
- `backend/Authentication_System/`: routes, controller, validators, middleware
- `Database/`: pool with IAM auth, migration runner, numbered `.sql` files
- `frontend/`: React 19, Vite, Tailwind 4, hash routing; `/api` is proxied to port 5000

## Not built
- The actual business features (Orders, Customers, Growth, People tracks)
- Integration tests, deployment, password reset
- Not yet verified against the live RDS database

## Rules
- New schema changes go in a new numbered, re-runnable `.sql` file
- Parameterised SQL only; validate input on the server
- Never commit `.env` or AWS keys
- Hackathon: a person approves risky actions; use made-up, labelled data

Setup and commands are in README.md.
