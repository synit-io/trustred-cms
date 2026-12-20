# TrustRed CMS

**A self-hostable website and content management system for fire departments,
emergency-service organizations, municipalities, and nonprofits.**

TrustRed CMS helps organizations publish news, operations, events, vehicles, team
information, warnings, public information, and more without assembling and
maintaining a collection of unrelated CMS plugins.

It combines a public website, purpose-built editorial workspace, structured
content models, media management, forms, warning information, and Docker-based
deployment in one application.

**Free for noncommercial use. Source-available. Self-hostable.**

[Project site](https://synit-io.github.io/trustred-cms/) ·
[🌐 TrustRed by synit.io](https://www.synit.io/products/trustred) ·
[Live demo](https://demo-cms.trust-red.de/) ·
[🐳 Docker Hub](https://hub.docker.com/r/synitio/trustred-cms) ·
[Documentation](https://synit-io.github.io/trustred-cms/docs/) ·
[⚖️ License](LICENSE) ·
[👥 Discord Community](https://www.synit.io/discord)

---

## Launch your first website

**[Download the TrustRed installer](https://synit-io.github.io/trustred-cms/download/)** ·
[Direct ZIP download](https://synit-io.github.io/trustred-cms/Start-TrustRed.zip) ·
[Choose hosting and follow the setup guide](docs/QUICKSTART.md)

No GitHub account is required. Extract the ZIP if you chose it, then open
`Start-TrustRed.html` in your browser.

The offline assistant prepares a new server from your domain and time zone.
Paste the instructions when you create the server, connect your address and
finish setup in the browser. The guide also includes a short request you can
send to a hosting company.

## Why TrustRed?

Public communication matters for modern fire departments, rescue organizations,
civil-protection units, municipalities, and nonprofits. Their websites are often
maintained by volunteers or employees whose primary job is not CMS
administration.

TrustRed is developed and maintained by
[synit.io](https://www.synit.io/products/trustred) with direct experience from the
volunteer fire service. It focuses on information these organizations actually
manage:

- operations and incident reports
- vehicles and equipment
- exercises and public events
- news and announcements
- team and department information
- recruitment and membership information
- public warning information
- contact and participation forms
- safety and prevention information

Practical requirements, simple editorial workflows, maintainability, privacy,
and reliable operation are core design principles.

## Who is TrustRed for?

TrustRed CMS is primarily designed for:

- volunteer and professional fire departments
- rescue and first-aid organizations
- civil-protection and disaster-response organizations
- municipal departments and public-safety organizations
- charities and nonprofit organizations
- community organizations and associations

The underlying CMS can support other organizations, but public-safety and
nonprofit use cases remain the primary focus.

## What can you build?

### News and public information

Publish announcements, training reports, recruiting content, community
information, and other updates.

### Operation reports

Maintain a structured public archive with dates, operation numbers, categories,
alarm keywords, locations, public reports, and associated media. The public
presentation supports useful reporting without requiring personal or sensitive
operational details.

### Events and exercises

Publish exercises, public events, training dates, information evenings, open
houses, and community activities. Events support date ranges, upcoming and
archive views, and ICS calendar export.

### Vehicles and equipment

Create profiles with structured facts, highlights, photographs, and equipment
compartments without manually building every page.

### Team and organization

Present leadership, firefighters, youth departments, specialist groups,
trainers, and other organizational roles through structured profiles.

### Warning information

Integrate public DWD and NINA information through reusable built-in and custom
warning presets.

### Forms

Create reusable forms for contact, membership inquiries, recruiting, event
registration, requests, and feedback.

### Self-hosted Courses

Publish courses at `/kurse`, connect them to events and add selected courses to
pages. Staff use `/manage/courses` for approvals, waiting lists, reports and
payment review. Visitors register without a staff account. Free courses are
supported for production. PayPal checkout is limited to isolated sandbox
tests. Live orders and captures are blocked, including in the worker.

Courses starts disabled. Compose starts the shared worker by default for form mail and retries. Use the [deployment guide](docs/DEPLOYMENT.md#courses-worker)
to configure one worker, email delivery and the public origin. The standalone
service ends at cutover. Its logins, participant links and payment callbacks
expire. Follow the [offline transfer procedure](docs/DEPLOYMENT.md#offline-course-transfer)
before switching an existing installation. CMS operation requires no Deno runtime.

### Media library

Manage uploads, metadata, previews, filters, usage inspection, and protection
against accidentally deleting media still in use.

### Flexible page building

Compose pages with structured blocks for hero sections, rich content, media,
forms, warnings, equipment, operation lists, feeds, calls to action, and custom
HTML where needed.

## Designed for organizations, not only developers

Editors use the dedicated TrustRed workspace at `/manage`. It provides the areas
needed for normal website maintenance without exposing the full underlying CMS
administration.

Typical editorial areas include:

```text
/manage
/manage/content
/manage/forms
/manage/media
/manage/settings
/manage/warnings
```

Payload's `/admin` interface remains available for super administrators,
support, schema inspection, troubleshooting, and maintenance.

## Core features

- responsive public frontend with configurable navigation and branding
- structured pages, news, events, operations, teams, equipment, FAQs, and forms
- purpose-built `/manage` editorial workspace with role-based access
- visual page builder with reusable typed content blocks
- local media storage or S3-compatible object storage
- media previews, filtering, usage inspection, and protected deletion
- upcoming events, archive views, and ICS export
- operation archives with year and category filters
- privacy-conscious public operation details
- DWD and NINA integrations with built-in and custom presets
- reusable Payload Form Builder forms
- SMTP configuration through the editorial interface
- first-run setup wizard
- SQLite by default
- Docker self-hosting or managed operation

## At a glance

|                             |                                                                               |
| --------------------------- | ----------------------------------------------------------------------------- |
| **Primary purpose**         | Public website and content management                                         |
| **Target users**            | Fire departments, public-safety organizations, municipalities, and nonprofits |
| **Deployment**              | Docker self-hosting or managed service                                        |
| **License**                 | PolyForm Noncommercial 1.0.0                                                  |
| **Editorial UI**            | Custom `/manage` workspace                                                    |
| **Advanced administration** | Payload `/admin`                                                              |
| **Database**                | SQLite by default                                                             |
| **Media**                   | Local storage or S3-compatible object storage                                 |
| **Forms**                   | Payload Form Builder                                                          |
| **Warnings**                | DWD and NINA integrations                                                     |
| **Container image**         | `synitio/trustred-cms`                                                        |

## Self-hosted or managed

Use the [guided setup](docs/QUICKSTART.md) for a fresh VPS or ask a hosting
company to handle updates, backups and recovery. If your organization already
runs Docker, follow the [operator guide](docs/DEPLOYMENT.md) to use its existing
infrastructure.

## Live demo

A demonstration installation for the fictional **Freiwillige Feuerwehr
Musterstadt** is available at:

**[https://demo-cms.trust-red.de/](https://demo-cms.trust-red.de/)**

The demo includes homepage content, news, operations, events, vehicles, team
members, warnings, FAQs, contact information, and recruiting content. A matching
demo dataset is included with the project.

### Run your own practice site

From the repository folder on a computer with Docker, run:

```sh
docker compose -f deploy/demo.compose.yaml up -d --build --wait
```

Open [the practice site](http://localhost:3080/). Choose **Kurse ausprobieren**
for free registration, a simulated payment or the waiting list. Choose
**Demo-Zugang** to try editing pages and reviewing registrations.

**Use fictional data only.** Everyone shares the workspace. Each full hour
the demo briefly restarts, removes all edits and uploads and signs everyone
out. No real payments or emails are sent. Your regular site is separate.
[How to stop the demo or host it privately](docs/DEPLOYMENT.md#hourly-practice-site).

## First-run experience

A fresh installation provides an interactive `/setup` process. When no user
exists, `/manage/login` redirects there automatically.

The setup wizard creates the first `super-admin` and captures organization,
branding, contact, imprint, homepage, theme, and optional SMTP settings. These
settings remain editable through the normal editorial workspace.

## What TrustRed is not

TrustRed CMS is designed for public communication and content management. It does
not replace:

- emergency dispatch systems
- control-room software
- paging or alerting systems
- incident command software
- mission-critical operational communication

Warning integrations and operation information are intended for public website
and information use.

## Project website

[Explore the product](https://synit-io.github.io/trustred-cms/product/),
[read about the project](https://synit-io.github.io/trustred-cms/project/) or
[visit synit.io](https://www.synit.io/products/trustred). The German site builds from
[Markdown in this repository](website/). See the [build instructions](docs/DEVELOPMENT.md#project-website)
to preview changes locally.

## Technical documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Development](docs/DEVELOPMENT.md)
- [Self-hosting and deployment](docs/DEPLOYMENT.md)
- [Frontend design guide](docs/DESIGN_GUIDE.md)
- [Documentation index](docs/README.md)

## License

Copyright © 2026 [synit.io](https://www.synit.io).

TrustRed CMS is source-available under the
[PolyForm Noncommercial License 1.0.0](LICENSE). It permits noncommercial use,
including qualifying use by charitable, educational, public-research,
public-safety, public-health, environmental-protection, and government
organizations.

Commercial use requires a separate license from synit.io. If intended use is
unclear, contact [synit.io / TrustRed](https://www.synit.io/products/trustred).

## Maintainer and support

TrustRed CMS is developed and maintained by
[synit.io](https://www.synit.io/products/trustred), which provides development,
managed hosting, deployment assistance, upgrades, backups, support, and
commercial licensing.

## Built for the people behind the organization

Fire departments and nonprofits should be able to maintain a modern public
presence without turning website administration into another major technical
responsibility.

TrustRed aims to make publishing information about operations, people, equipment,
events, safety, and community work straightforward while allowing organizations
to retain control over their infrastructure and data.

## Rolling releases

TrustRed CMS uses rolling releases. A `sha-<commit>` tag identifies a
candidate. Only a separate production approval moves `latest` to the verified
digest without rebuilding. Use the promoted `release.json` record to match
the CMS commit, accepted snapshot format, schema and digest. Pin that digest for
both web and worker. Keep the previous digest with its database and media
backup for rollback.

## Courses release compatibility

Standalone Courses is archived. The CMS imports independently verified
format 1 snapshots. It does not read raw Deno KV or include an exporter.
If only the KV backup is available, preserve it and defer data transfer.
New installations and CMS upgrades without legacy data can proceed separately.

| Component | Candidate requirement |
| --- | --- |
| Transfer | Version 1 manifest, source ID, frozen or backup consistency and verified family checksums |
| CMS | Importer and verifier from the same CMS commit, with migration `20261219_160000_stabilization` applied |
| Deployment | Web and worker pinned to the same verified release image digest |

Retain the previous image digest, database and matching media backup as a
single restore point. Rehearse restoring them before importing any records.
See [release verification and rollback](docs/DEPLOYMENT.md#courses-release-verification)
and [operator procedures](docs/API.md#investigating-interrupted-paypal-checkout).
