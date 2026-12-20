# Put your first TrustRed website online

**If nobody on your team maintains servers, ask a hosting company to run the site for you.**
Send them the [short request below](#what-to-send-a-hosting-company).
You can still create the first administrator yourself and manage the website in a browser.

If someone can take care of updates and backups, use the **guided setup**.
You fill in two fields, paste the result when ordering a new server and click **Create**.
The server installs Docker, the website, its background worker and automatic HTTPS.
You still control the purchase, connect your web address and create your account.

This is for a **new website**. For an existing installation, use the
[update guide](DEPLOYMENT.md#updates). Keep your existing website online by
starting with an unused address such as `new.example.org`.

## Choose where to host

| Your situation | Suggested choice |
| --- | --- |
| Nobody can maintain a server | A managed Docker host that agrees to the request below. Ask for a written price including support and restores. |
| You can maintain a small virtual server (VPS) | A new [Hetzner Cloud server](https://docs.hetzner.com/cloud/servers/getting-started/creating-a-server/) in [Germany or Finland](https://docs.hetzner.com/cloud/general/locations/). Its **Cloud config** field fits the steps below. |
| You prefer another EU location | Compare [Scaleway Instances](https://www.scaleway.com/en/docs/instances/how-to/use-cloud-init/), for example in [Paris or Warsaw](https://www.scaleway.com/en/docs/vpc/concepts/). Check that the selected server accepts a startup script before first boot. |
| Your IT team already runs Docker | Send them the [manual deployment guide](DEPLOYMENT.md). They can reuse your existing HTTPS service. |

These are examples, not sponsored recommendations. Other providers with the same
features work too. Compare the total cost of the server, public address, traffic,
backups and support. Check where the site, backups and email are processed and
who has access. An EU server location alone does not settle those questions.

### What to send a hosting company

> Please quote for running TrustRed CMS on one Linux x86-64 server in the EU.
> The website and its background worker run together with Docker Compose.
> They share a permanent local SQLite database. Uploads also need permanent storage.
> Please include HTTPS, security updates, monitoring, encrypted off-server backups
> and a tested restore. Who handles outages and CMS updates? Can we take our
> database, uploads and configuration with us when we leave?

A service that erases files on restart, sleeps when idle or runs several copies
of the website with separate disks will not work for this setup.

## 1. Prepare the installation

Have your domain account, a password manager and your hosting account ready.
Use a computer so you can keep the setup assistant open in another tab.

1. Get **Start-TrustRed.html** from your organization's approved TrustRed release.
   If downloading it yourself, sign in to GitHub, open the latest successful
   [production promotion](https://github.com/synit-io/trustred-cms/actions/workflows/promote.yml)
   and download the **release-…** ZIP under **Artifacts**. Extract it and keep
   `release.json` with your records. If the file is missing or expired, ask the
   release maintainer for the approved package. The source template is a preview.
2. Open **Start-TrustRed.html** in a current browser. It works offline.
   Enter your unused website address without `https://` and choose your local
   time zone. For Germany choose **Europe/Berlin**.
3. Click **Installation vorbereiten**. Save the private **Setup-Token** in your
   password manager **before** copying the server instructions. Keep this tab open.
   Each new preparation makes a different code. Only the matching pair works.

## 2. Create the server

On a new VPS, choose the following settings. A VPS is a rented computer that
stays online even when you turn off your own computer.

- **Location** — choose the EU location you agreed on.
- **Operating system** — Ubuntu 24.04 LTS, x86-64 (also called AMD64). Skip Arm.
- **Size** — start with 2 virtual CPUs, 4 GB of memory and 40 GB of SSD storage
  for a small site. Allow more space for photos and videos. This is a starting
  estimate. Ask your operator to check usage after launch.
- **Network** — include a public IPv4 address. Allow incoming web traffic on
  TCP ports 80 and 443. Keep server administration (SSH) limited to your
  operator's address. Ask them to set up secure access before ordering.
- **Backups** — turn them on. Agree on a separate off-server backup too.

In the assistant click **Serveranweisungen kopieren**. At Hetzner, paste the entire
text starting with `#!/bin/bash` into **Cloud config**. At another provider use
the equivalent **cloud-init user data** field for a shell script. Leave the private
setup code out of that field. If the field is missing, ask your operator for help
before ordering.

Review the recurring cost and click **Create** once. Installation starts on
[first boot](https://docs.cloud-init.io/en/latest/explanation/format/user-data-script.html).
You can connect your address while the server gets ready.

**Already have an empty VPS?** Your operator can use **.sh herunterladen** and the
[existing server instructions](DEPLOYMENT.md#guided-installation-for-operators)
instead. Use only one installation method.

## 3. Connect your website address

Copy the server's **public IPv4** from the hosting dashboard. Sign in where
you manage your domain and open **DNS records**. DNS tells browsers where to
find your site. For `new.example.org` in the domain `example.org`, add one record.

| Type | Name | Value | TTL |
| --- | --- | --- | --- |
| A | `new` | Paste the server's public IPv4 | Default |

Some panels ask for the full name `new.example.org`. Use your own address.
Leave mail records and your current website alone. If that name already has
an A, AAAA or CNAME record, ask your operator to check it before changing anything.
Use a direct DNS record without another proxy for this setup.

## 4. Create your account

Click **Einrichtung öffnen** in the assistant. The address should look like
`https://new.example.org/setup`. DNS updates and the first
[HTTPS certificate](https://caddyserver.com/docs/automatic-https) can take time.
If the browser displays a security warning, **stop**. Never enter your code there.

1. Enter your **Name**, **E-Mail**, a new **Passwort** (at least 12 characters)
   and the saved **Setup-Token**. Use a different password from the code.
2. Follow the prompts for your organization, contact details, homepage and design.
   Ask your email provider for outgoing mail settings (SMTP). Send a test and
   check that it arrives before relying on password resets or form notifications.
3. Bookmark `/manage` on your own site. Sign out and sign back in there.
   Open the public address in a private browser window and check a page and an image.

Before announcing the site, have your operator confirm the worker is healthy,
restore a backup on a separate test server and agree who will apply updates.
Course registration starts disabled. [Configure it separately](DEPLOYMENT.md#courses-worker)
if your organization offers courses.

## If you get stuck

- **The address fails or shows the old site.** Check the spelling and IPv4.
  Ask your operator to check for conflicting DNS records and open ports 80 and 443.
  Avoid ordering another server while you wait.
- **The code fails or is lost.** Use the code saved with these exact instructions.
  After the first account exists, use `/manage/login`. Otherwise ask your
  operator to [replace the verifier](DEPLOYMENT.md#guided-installation-for-operators).
- **Setup still fails.** Share the domain, time and visible error with your
  operator. Keep passwords, setup codes, configuration files and backups private.
