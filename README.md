# ParivaarCloud

A self-hosted photography-gallery app for Parivaar Photography. It combines a responsive React/TypeScript studio with a Node API, SQLite metadata, and photo files stored on a local disk or mounted volume. Photo binaries are never stored in SQLite.

## What works

- Photographer sign-in from a local JSON user file with scrypt-hashed passwords and server-side, expiring session cookies.
- Create, edit, publish, archive, and delete galleries; organize by client and event date.
- Multi-photo upload with progress, image-content validation, original-file storage, automatic watermarked WebP previews, cover selection, photo reordering, and deletion.
- The Parivaar logo is the default watermark, placed at the bottom-left with a transparent background. Galleries can use a custom PNG/JPEG/WebP logo and configure its position, size, and opacity; watermark changes regenerate previews without modifying originals.
- Published gallery links show watermarked previews without a code; per-gallery access codes protect original downloads. Galleries can also have expiration dates and download controls.
- An administrator-only preview for drafts and private galleries that does not publish or weaken their access settings.
- Responsive client collection and keyboard lightbox navigation, with individual original downloads and ZIP downloads.
- Server-side checks on preview and original-file requests. Watermarked previews are shown to visitors with the published gallery link. Original downloads require the gallery access code and a short-lived, gallery-scoped session; originals have no public/static URL.
- SQLite audit records for gallery changes, access attempts, and downloads. Secrets and access codes are not logged.
- A ready-to-view sample collection at `/share/summer-in-the-hills`. Its sample photographs load from Unsplash and are not private uploads; downloads are disabled.

The sample gallery uses remote demo images so it is populated immediately. Actual client photographs are uploaded to your configured server volume. The first version does not connect to Nextcloud's API; point `STORAGE_PATH` at a mounted Nextcloud-managed directory if filesystem permissions and backup ownership are coordinated.

## Local development

Requirements: Node.js 22.18+ and npm. Native packages (`better-sqlite3` and `sharp`) need a prebuilt binary for your platform or a working compiler toolchain.

```sh
npm install
cp .env.example .env
```

Set a unique `ADMIN_USERNAME` and a long `ADMIN_PASSWORD` in `.env`, then start the app:

```sh
npm run dev
```

On the first start, ParivaarCloud creates `data/users.json` with that account. The file contains salted password hashes, never plaintext passwords. Sign-in reads the JSON file for each login. Add more photographer accounts from an interactive terminal with:

```sh
npm run user:add
```

The command prompts for a username and password without displaying the password. Keep `data/users.json` private and backed up; do not commit it. The original `ADMIN_USERNAME` and `ADMIN_PASSWORD` values are only used to bootstrap the file when it does not already exist.

To change an existing user's password, run:

```sh
npm run user:password
```

Enter the username and new password when prompted. Passwords are never written in plaintext to the JSON file.

Open the Vite URL shown in the terminal (`http://localhost:5174` for the UAT app). The Vite server proxies `/api` requests to the local API on port 3101. The dashboard starts empty; the sample client gallery is available at `http://localhost:5174/share/summer-in-the-hills`.

To share the development site through the configured Dev Tunnel, grant the other person access in VS Code's **Ports** view (or set the tunnel's visibility to your organization). The tunnel link is not made available to other users just because they are on the same network. The current tunnel hostname is allowlisted in `vite.config.ts`; update that entry if the tunnel hostname changes. Avoid public visibility for this app.

To make the laptop's Vite development server send API requests to the Ubuntu server instead of the laptop API, create `.env.development.local` in the project root:

```dotenv
PARIVAAR_API_PROXY_TARGET=https://192.168.68.106:3443
PARIVAAR_API_PROXY_CA=C:/path/to/ParivaarCloud-LAN-CA.crt
```

Set `PARIVAAR_API_PROXY_CA` to the LAN CA certificate copied from Ubuntu. Vite validates the Ubuntu server certificate using this file; do not disable certificate verification. Restart Vite after changing the file. The HTTPS Dev Tunnel can then proxy API requests to Ubuntu. Keep the tunnel access restricted. The plain HTTP LAN Vite URL is not suitable for authenticated studio use when the server sets secure cookies; use the HTTPS tunnel or Ubuntu's HTTPS URL instead. To restore local API requests, remove these two settings.

For a production build:

```sh
npm run build
NODE_ENV=production npm start
```

The API serves the built `dist` directory when `NODE_ENV=production`. Keep `.env`, SQLite database files, and photo storage outside public web roots.

## Configuration

Copy `.env.example` to `.env`. Paths may be absolute or relative to the project directory.

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3001` | API/listener port. Put the app behind your HTTPS reverse proxy. |
| `ADMIN_USERNAME` | unset | Initial studio username used only to create the first users-file account. |
| `ADMIN_PASSWORD` | unset | Initial studio password used only to create the first users-file account; minimum 5 characters (intended for testing only). |
| `USERS_FILE` | `./data/users.json` | Private JSON file containing studio usernames and salted scrypt password hashes. |
| `DATABASE_PATH` | `./data/parivaar.sqlite` | SQLite metadata, sessions, and audit log. |
| `STORAGE_PATH` | `./data/storage` | Original photos, separate previews, temporary uploads, and watermark logos. |
| `ALLOWED_IMAGE_FORMATS` | `jpeg,png,webp` | Comma-separated allowed original formats; supported values are `jpeg`, `png`, and `webp`. |
| `COOKIE_SECURE` | production only | Set `true` when using HTTPS; set `false` only for local HTTP development. |
| `TRUST_PROXY` | `1` | Number of trusted reverse-proxy hops, used for client IP/rate limits. Set it to `0` when clients connect directly to the app. |
| `LISTEN_HOST` | `127.0.0.1` | API bind address. Keep the production API on loopback behind the reverse proxy. |
| `SMTP_HOST` | unset | Mail provider's SMTP server name for website enquiries. |
| `SMTP_PORT` | `587` | SMTP submission port; commonly `587` with STARTTLS or `465` with implicit TLS. |
| `SMTP_SECURE` | port-dependent | Set `true` for implicit TLS (normally port 465); leave `false` for STARTTLS (normally port 587). |
| `SMTP_USER` | unset | SMTP login username. |
| `SMTP_PASSWORD` | unset | SMTP mailbox or application password. Store only in the protected Ubuntu environment file. |
| `SMTP_FROM_EMAIL` | `Parivaar Photography <photography@parivaar.co.za>` | Sender identity accepted by the mail server. |
| `SMTP_TO_EMAIL` | `photography@parivaar.co.za` | Inbox that receives website enquiries. |
| `CONTACT_ALLOWED_ORIGINS` | website and localhost origins | Comma-separated browser origins allowed to submit enquiries. |
| `TLS_CERT_PATH` | unset | Optional PEM certificate path; enables the app's separate HTTPS listener when used with `TLS_KEY_PATH`. |
| `TLS_KEY_PATH` | unset | Optional PEM private-key path for the HTTPS listener. |
| `TLS_LISTEN_HOST` | `127.0.0.1` | HTTPS bind address. Use the server's LAN address to expose HTTPS on the LAN. |
| `TLS_PORT` | `3443` | HTTPS listener port; independent of the existing loopback HTTP listener. |

Supported gallery uploads are JPEG, PNG, WebP, and MP4. Images and videos have no app-level per-file size cap; the available capacity of the configured storage volume is the practical limit. The server accepts up to 100 files in a request, uploaded in batches of 10 by the studio. Images are limited to 100 megapixels and decoded by Sharp; MP4 uploads are checked for an MP4 container signature. Watermark logos remain limited to PNG, JPEG, and WebP.

## Ubuntu deployment

Install Node.js 22.18 or newer, create a dedicated unprivileged service account, and place the app in a directory such as `/opt/parivaar-cloud`. Install dependencies and build as that account:

```sh
cd /opt/parivaar-cloud
npm ci
npm run build
```

Create a data directory and grant the app account exclusive write access. For example, with a dedicated mounted photo disk at `/srv/parivaar-photos`:

```sh
sudo mkdir -p /srv/parivaar-photos /var/lib/parivaar-cloud
sudo chown parivaar:parivaar /srv/parivaar-photos /var/lib/parivaar-cloud
sudo chmod 750 /srv/parivaar-photos /var/lib/parivaar-cloud
```

Find the disk UUID using `lsblk -f`, create a mount point, and add an entry to `/etc/fstab` (replace the UUID and filesystem type with the values for your disk):

```fstab
UUID=<your-disk-uuid> /srv/parivaar-photos ext4 defaults,nofail 0 2
```

Mount and verify the volume before starting the app:

```sh
sudo mount -a
findmnt /srv/parivaar-photos
sudo -u parivaar test -w /srv/parivaar-photos
```

Store secrets in a root-readable environment file, for example `/etc/parivaar-cloud.env`, and set:

```dotenv
NODE_ENV=production
PORT=3001
ADMIN_USERNAME=your-private-username
ADMIN_PASSWORD=replace-with-a-long-unique-password
USERS_FILE=/var/lib/parivaar-cloud/users.json
DATABASE_PATH=/var/lib/parivaar-cloud/parivaar.sqlite
STORAGE_PATH=/srv/parivaar-photos
ALLOWED_IMAGE_FORMATS=jpeg,png,webp
COOKIE_SECURE=true
TRUST_PROXY=1
SMTP_HOST=your-mail-server-hostname
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=photography@parivaar.co.za
SMTP_PASSWORD=enter-this-on-the-server-only
SMTP_FROM_EMAIL=Parivaar Photography <photography@parivaar.co.za>
SMTP_TO_EMAIL=photography@parivaar.co.za
DIARY_TO_EMAIL=prints@parivaar.co.za
CONTACT_ALLOWED_ORIGINS=https://ctrlcreate94-ship-it.github.io,https://www.parivaar.co.za
```

Protect that file (`sudo chown root:parivaar /etc/parivaar-cloud.env && sudo chmod 640 /etc/parivaar-cloud.env`). Create the first `users.json` by starting the service once with the bootstrap credentials, then add additional accounts from an interactive terminal as the service account, using `USERS_FILE=/var/lib/parivaar-cloud/users.json npm run user:add`. Keep the file readable and writable only by the app account. Run `npm start` under a systemd service account with that environment file. Configure systemd to start after the storage mount (for example `RequiresMountsFor=/srv/parivaar-photos`) and restart on failure. Do not expose port 3001 directly to the Internet.

### Direct HTTPS access on a LAN

For a small private network, the app can serve HTTPS directly on a second listener while retaining its loopback HTTP listener for local development or an SSH tunnel. Set `TLS_CERT_PATH`, `TLS_KEY_PATH`, `TLS_LISTEN_HOST`, and `TLS_PORT` in the protected environment file. Bind `TLS_LISTEN_HOST` to the server's private LAN address, set `COOKIE_SECURE=true` and `TRUST_PROXY=0`, and restrict the HTTPS port with the host firewall to the trusted LAN subnet. Keep studio uploads behind the photographer login; do not enable anonymous uploads.

Use a certificate whose Subject Alternative Name includes the server's LAN IP (or a LAN DNS name). Clients must trust the certificate issuer before entering passwords or gallery codes; do not bypass browser certificate warnings. A private LAN CA certificate must be installed as trusted on each client device by its owner/administrator. Use a dedicated TLS private key for this app and keep it readable only by the service account. This approach is for a trusted LAN; remote client delivery needs a client-reachable hostname and a publicly trusted HTTPS certificate.

An example systemd unit (adjust the install path and account to match your host):

```ini
[Unit]
Description=ParivaarCloud photography galleries
After=network.target
RequiresMountsFor=/srv/parivaar-photos

[Service]
Type=simple
User=parivaar
Group=parivaar
WorkingDirectory=/opt/parivaar-cloud
EnvironmentFile=/etc/parivaar-cloud.env
ExecStart=/usr/bin/node /opt/parivaar-cloud/server/index.mjs
Restart=on-failure
RestartSec=5
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ReadWritePaths=/var/lib/parivaar-cloud /srv/parivaar-photos

[Install]
WantedBy=multi-user.target
```

### Reverse proxy and HTTPS

Terminate TLS at Nginx, Caddy, or your existing reverse proxy and proxy the application to `127.0.0.1:3001`. A minimal Nginx location inside the HTTPS virtual host:

```nginx
location / {
    proxy_pass http://127.0.0.1:3001;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto https;
    client_max_body_size 0;
    proxy_request_buffering off;
    proxy_read_timeout 300s;
}
```

Use your real host name and TLS certificate in the proxy configuration. `client_max_body_size 0` removes Nginx's request-size cap; ensure your chosen proxy and server volume can handle the uploads. `TRUST_PROXY` must reflect the actual number of trusted proxy hops, and the proxy must overwrite/append forwarded headers correctly. HTTPS is required in production so secure session cookies are sent.

### Optional Nextcloud storage

The app does not use a cloud-storage provider and has no hard Nextcloud dependency. To store photos on the same host as Nextcloud, mount the disk normally and point `STORAGE_PATH` at a dedicated app-owned directory on that volume. You can also use a Nextcloud-managed folder only if the ParivaarCloud service account has the required filesystem permissions and Nextcloud's file ownership/indexing behavior is understood. Avoid writing directly into another user's managed files directory without coordinating permissions and Nextcloud's file scanner. Keep the gallery database and the files it references backed up together.

## Security and operations notes

- Studio accounts live in `USERS_FILE`. Passwords are individually salted and scrypt-hashed; sign-in checks the JSON file each time. Restrict its permissions and back it up with the database.
- Access codes are salted scrypt hashes. A successful code entry creates a gallery-specific, HttpOnly cookie and a server-side session that expires after 12 hours. Admin and client gallery sessions use separate cookies.
- Code and login attempts are rate-limited per client IP. The first version uses an in-process limiter; if you run multiple API instances, use a shared rate-limit store before scaling out.
- All originals and derivatives are outside the static web root. The API resolves stored paths under `STORAGE_PATH`, uses generated file names, and checks gallery/session authorization before returning files.
- The app enforces its configured quota based on uploaded original bytes. Monitor the mounted filesystem too; leave space for previews, temporary uploads, and ZIP processing.
- The access-code feature gates the gallery previews as well as downloads when a code is configured. Downloads remain unavailable until the photographer has set a code and enabled downloads.
- Only administrators can change gallery settings or upload/delete files. Do not grant the service account broader filesystem access than required.
- Demo sample photos are fetched from Unsplash; replace or remove the sample before using the installation as a private/offline-only service.

## Backup and restore

Back up the SQLite database, `USERS_FILE`, and the entire `STORAGE_PATH`; they are a matched set. The database contains paths, metadata, access-code hashes, sessions, and audit events, the user file contains salted password hashes, and the image binaries live only on the storage volume. Use a filesystem/database-aware backup (for example, SQLite's `.backup` command or `VACUUM INTO` for a consistent database snapshot) and a snapshot or `rsync` copy of the photo tree. Keep backups off the same physical disk and test restores periodically.

To restore, stop the app, restore the database, user file, and photo tree to their configured paths with the correct ownership and permissions, then restart and verify the health endpoint, studio sign-in, and a gallery. Do not restore only one part of this set.

## Current limits

- Photographer accounts can be added from the command line; in-app account management and self-service password changes are not included yet.
- The first release creates raster watermark logos as derivatives; watermark text/logo can be configured, but a client-facing favorites workflow and logo SVG uploads are not included.
- ZIP files are generated on demand and streamed; very large collections can consume CPU and should be tested against the available server resources.
- Nextcloud is supported as a mounted filesystem path, not through its API or OAuth.
