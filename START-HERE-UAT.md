# Parivaar Cloud — local QA/UAT

This is an isolated development copy for making and checking changes before release. It uses its own local database and photo folder. It does not use the production database, production photos, production credentials, or the live API.

## Start the local UAT app

Requirements: Node.js 22.18+ and npm.

1. In the VS Code terminal, run `npm ci` once.
2. Run `npm run dev`.
3. Open `http://localhost:5174`.
4. Set a password of your choice from the VS Code terminal with `npm run user:password`. Enter `parivaar` for the username, then enter and confirm your chosen password. Password input is hidden.
5. Sign in with username `parivaar` and the password you just set.

The local API runs at `127.0.0.1:3101`; Vite runs at `127.0.0.1:5174`. The Parivaar Photography Website UAT uses ports `5173` (Vite) and `3001` (API), so both UAT apps can run at the same time. Test uploads and database changes stay in this folder's `data` directory. Use test photographs here.

You can also start the app in VS Code with **Terminal → Run Task → Run Parivaar Cloud UAT**.

## Make a release after QA

Make and verify code changes in this UAT folder. When ready, run this from the VS Code PowerShell terminal:

```powershell
.\scripts\package-production.ps1
```

It runs the production build and creates a ZIP under `release`. The ZIP contains only the built `dist`, `server/index.mjs`, `public`, `package.json`, and `package-lock.json`. It does not contain `.env`, local `data`, or test photos.

Upload the resulting ZIP from PowerShell, replacing `<zip-name>` with its filename:

```powershell
scp ".\release\<zip-name>" parivaar@192.168.68.106:/tmp/<zip-name>
```

Then install that release on the Ubuntu server using the same backup and extraction process as before:

```bash
set -e
cd /opt/parivaar-cloud
sudo tar -czf "/root/parivaar-cloud-backup-$(date -u +%Y%m%dT%H%M%SZ).tar.gz" dist server/index.mjs public package.json package-lock.json
sudo systemctl stop parivaar-cloud.service
sudo python3 -m zipfile -e /tmp/<zip-name> /opt/parivaar-cloud
sudo chown -R parivaarcloud:parivaarcloud dist server public
sudo systemctl start parivaar-cloud.service
sleep 2
sudo systemctl is-active parivaar-cloud.service
curl -fsS http://127.0.0.1:3001/api/health
```

Keep this UAT folder separate from the original project. Never copy its `.env` or `data` folder to production.
