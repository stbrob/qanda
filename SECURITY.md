# Security

## Reporting a problem

Please report it privately with **Report a vulnerability** on this repository's Security tab, not in a public issue. This is a volunteer project, so there is no promised
response time.

## What to expect

This software was written with an AI model, Claude. It has automated tests for access rules, input checks and data handling. **It has not been audited by an independent
security professional.** Decide for yourself, or with your IT team, whether that suits your use. It is meant for quick questions in talks and classes, not for
exams, votes that matter, or health and other sensitive information.

## If you run a server

- Treat creator keys like passwords. Give each presenter their own, so one can be removed.
- Set `TRUSTED_PROXIES` correctly. See [configuration](docs/configuration.md#visitors-addresses).
- Keep the app's port private, and let only your proxy reach it.
- Update the server, Docker and this project regularly.
- Anyone with access to the server can read the session files.
