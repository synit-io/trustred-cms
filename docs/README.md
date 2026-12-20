# TrustRed CMS Documentation

**[First website? Start with the guided installation](QUICKSTART.md)** for
hosting choices, server setup and your first sign-in. Existing Docker operators
can use the [deployment guide](DEPLOYMENT.md).

TrustRed CMS is maintained by [synit.io](https://www.synit.io/products/trustred).
It is self-hostable and free for uses permitted by the
[PolyForm Noncommercial License 1.0.0](../LICENSE). Managed operation and
commercial licensing are available from synit.io.

## Operator guides

- [Daily course administration and participant support](COURSES.md)
- [Content editing, media and recovery](EDITORIAL.md)
- [Worker, mail and readiness monitoring](OPERATIONS.md)
- [Incident troubleshooting](TROUBLESHOOTING.md)
- [Offline Courses migration and installation acceptance](COURSES_MIGRATION.md)
- [Operator acceptance checklist for each self-hosted site](OPERATOR_ACCEPTANCE.md)

## Developer guides

- [Edit and preview the project website](DEVELOPMENT.md#project-website)

- [Architecture](ARCHITECTURE.md)
- [Development](DEVELOPMENT.md)
- [HTTP API](API.md)
- [Contribution guide](../CONTRIBUTING.md)
- [Changelog](../CHANGELOG.md)
- [Self-hosting and Docker deployment](DEPLOYMENT.md)
- [Frontend design specification](DESIGN_GUIDE.md)

## Distribution

Follow the [candidate and production procedure](DEPLOYMENT.md#courses-release-verification)
to match the import format, CMS commit and promoted digest. Production registration
currently supports free courses. Live PayPal orders and captures are blocked.

The official container image is available as
[`synitio/trustred-cms`](https://hub.docker.com/r/synitio/trustred-cms) on Docker
Hub.
