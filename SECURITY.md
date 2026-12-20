# Security policy

If you find a security problem in iConnecto, please do not open a public issue.
Report it privately through the repository's **Security → Report a vulnerability** page,
or email the maintainer (Anisur Rahman) through the contact details on his GitHub profile.

Notes for contributors:
- Never commit keys, passwords, keystores or `.env` files. Only the public Supabase *publishable* key may appear in the app.
- The Supabase service-role / secret key must never be used in the frontend.
- Release signing keys live only in GitHub Actions secrets.
