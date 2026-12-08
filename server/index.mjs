import 'dotenv/config'
import crypto from 'node:crypto'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import https from 'node:https'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'
import express from 'express'
import helmet from 'helmet'
import rateLimit from 'express-rate-limit'
import nodemailer from 'nodemailer'
import multer from 'multer'
import sharp from 'sharp'
import yazl from 'yazl'
import Database from 'better-sqlite3'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const storageRoot = path.resolve(process.env.STORAGE_PATH || path.join(root, 'data', 'storage'))
const tempRoot = path.join(storageRoot, '.tmp')
const defaultWatermarkPath = path.join(root, 'public', 'parivaar-watermark.png')
const dbPath = path.resolve(process.env.DATABASE_PATH || path.join(root, 'data', 'parivaar.sqlite'))
const usersPath = path.resolve(process.env.USERS_FILE || path.join(root, 'data', 'users.json'))
const port = Number(process.env.PORT || 3001)
const listenHost = process.env.LISTEN_HOST || '127.0.0.1'
const tlsCertPath = process.env.TLS_CERT_PATH
const tlsKeyPath = process.env.TLS_KEY_PATH
const tlsPort = Number(process.env.TLS_PORT || 3443)
const tlsListenHost = process.env.TLS_LISTEN_HOST || '127.0.0.1'
const tlsEnabled = Boolean(tlsCertPath || tlsKeyPath || process.env.TLS_PORT || process.env.TLS_LISTEN_HOST)
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be an integer between 1 and 65535.')
if (tlsEnabled && (!tlsCertPath || !tlsKeyPath)) throw new Error('TLS_CERT_PATH and TLS_KEY_PATH must both be set when TLS is enabled.')
if (tlsEnabled && (!Number.isInteger(tlsPort) || tlsPort < 1 || tlsPort > 65535)) throw new Error('TLS_PORT must be an integer between 1 and 65535.')
const supportedFormats = new Set(['jpeg', 'png', 'webp'])
const allowedFormats = new Set((process.env.ALLOWED_IMAGE_FORMATS || 'jpeg,png,webp').split(',').map((format) => format.trim().toLowerCase()).filter(Boolean))
if (!allowedFormats.size || [...allowedFormats].some((format) => !supportedFormats.has(format))) {
  throw new Error('ALLOWED_IMAGE_FORMATS may contain only jpeg, png, and webp.')
}
const sessionTtlMs = 12 * 60 * 60 * 1000
const adminCookie = 'pc_admin'
const dummyUserSalt = crypto.randomBytes(16).toString('hex')
const dummyUserHash = crypto.scryptSync(crypto.randomBytes(32).toString('hex'), dummyUserSalt, 64).toString('hex')
const adminUsername = (process.env.ADMIN_USERNAME || '').trim()
const adminPassword = process.env.ADMIN_PASSWORD || ''

function createUserRecord(username, password) {
  const salt = crypto.randomBytes(16).toString('hex')
  return { username, salt, passwordHash: crypto.scryptSync(password, salt, 64).toString('hex') }
}

async function initializeUsersFile() {
  try {
    await fsp.access(usersPath)
    return
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  if (!adminUsername || !adminPassword) return
  if (adminUsername.length > 64) throw new Error('ADMIN_USERNAME must not exceed 64 characters.')
  if (adminPassword.length < 5) throw new Error('ADMIN_PASSWORD must be at least 5 characters.')
  await fsp.mkdir(path.dirname(usersPath), { recursive: true })
  const initialUsers = `${JSON.stringify({ users: [createUserRecord(adminUsername, adminPassword)] }, null, 2)}\n`
  try {
    await fsp.writeFile(usersPath, initialUsers, { encoding: 'utf8', flag: 'wx', mode: 0o600 })
    console.log(`Created the studio users file at ${usersPath}`)
  } catch (error) {
    if (error.code !== 'EEXIST') throw error
  }
}

async function readUsersFile() {
  const content = await fsp.readFile(usersPath, 'utf8')
  const parsed = JSON.parse(content)
  if (!parsed || !Array.isArray(parsed.users)) throw new Error('The users file must contain a users array.')
  const usernames = new Set()
  for (const user of parsed.users) {
    if (
      !user ||
      typeof user.username !== 'string' ||
      !user.username.trim() ||
      user.username !== user.username.trim() ||
      user.username.length > 64 ||
      Object.keys(user).length !== 3 ||
      typeof user.salt !== 'string' ||
      !/^[a-f0-9]{32}$/i.test(user.salt) ||
      typeof user.passwordHash !== 'string' ||
      !/^[a-f0-9]{128}$/i.test(user.passwordHash) ||
      usernames.has(user.username.toLowerCase())
    ) {
      throw new Error('The users file contains an invalid or duplicate user record.')
    }
    usernames.add(user.username.toLowerCase())
  }
  return parsed.users
}
const publicDemoPhotos = [
  'https://images.unsplash.com/photo-1519741497674-611481863552?auto=format&fit=crop&w=1400&q=85',
  'https://images.unsplash.com/photo-1511285560929-80b456fea0bc?auto=format&fit=crop&w=1400&q=85',
  'https://images.unsplash.com/photo-1537633552985-df8429e8048b?auto=format&fit=crop&w=1400&q=85',
  'https://images.unsplash.com/photo-1519225421980-715cb0215aed?auto=format&fit=crop&w=1400&q=85',
  'https://images.unsplash.com/photo-1511895426328-dc8714191300?auto=format&fit=crop&w=1400&q=85',
  'https://images.unsplash.com/photo-1523438885200-e635ba2c371e?auto=format&fit=crop&w=1400&q=85',
  'https://images.unsplash.com/photo-1464366400600-7168b8af9bc3?auto=format&fit=crop&w=1400&q=85',
  'https://images.unsplash.com/photo-1532712938310-34cb3982ef74?auto=format&fit=crop&w=1400&q=85',
]

await fsp.mkdir(tempRoot, { recursive: true })
await fsp.mkdir(path.dirname(dbPath), { recursive: true })
await initializeUsersFile()
const db = new Database(dbPath)
db.pragma('journal_mode = WAL')
db.pragma('foreign_keys = ON')
db.exec(`
  CREATE TABLE IF NOT EXISTS galleries (
    id TEXT PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    client_name TEXT,
    description TEXT,
    event_date TEXT,
    status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','archived')),
    visibility TEXT NOT NULL DEFAULT 'private' CHECK(visibility IN ('private','public')),
    cover_photo_id TEXT,
    cover_url TEXT,
    access_code_salt TEXT,
    access_code_hash TEXT,
    downloads_enabled INTEGER NOT NULL DEFAULT 1,
    expires_at TEXT,
    watermark_text TEXT NOT NULL DEFAULT 'Parivaar Photography',
    watermark_position TEXT NOT NULL DEFAULT 'bottom-left',
    watermark_opacity REAL NOT NULL DEFAULT 0.32,
    watermark_size TEXT NOT NULL DEFAULT 'medium',
    watermark_logo_path TEXT,
    watermark_revision INTEGER NOT NULL DEFAULT 11,
    is_demo INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS photos (
    id TEXT PRIMARY KEY,
    gallery_id TEXT NOT NULL REFERENCES galleries(id) ON DELETE CASCADE,
    original_path TEXT NOT NULL,
    preview_path TEXT NOT NULL,
    original_name TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    width INTEGER NOT NULL,
    height INTEGER NOT NULL,
    size_bytes INTEGER NOT NULL,
    position INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    kind TEXT NOT NULL CHECK(kind IN ('admin','gallery')),
    username TEXT,
    gallery_id TEXT REFERENCES galleries(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    action TEXT NOT NULL,
    gallery_id TEXT,
    ip_address TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS photos_gallery_order ON photos(gallery_id, position);
  CREATE INDEX IF NOT EXISTS sessions_expiration ON sessions(expires_at);
`)
const galleryColumns = new Set(db.prepare('PRAGMA table_info(galleries)').all().map((column) => column.name))
if (!galleryColumns.has('watermark_size')) db.exec("ALTER TABLE galleries ADD COLUMN watermark_size TEXT NOT NULL DEFAULT 'medium'")
if (!galleryColumns.has('visibility')) db.exec("ALTER TABLE galleries ADD COLUMN visibility TEXT NOT NULL DEFAULT 'private'")
if (!galleryColumns.has('watermark_logo_path')) db.exec('ALTER TABLE galleries ADD COLUMN watermark_logo_path TEXT')
if (!galleryColumns.has('watermark_revision')) {
  db.exec('ALTER TABLE galleries ADD COLUMN watermark_revision INTEGER NOT NULL DEFAULT 0')
  db.exec('UPDATE galleries SET watermark_revision = 0')
}

const demoExists = db.prepare('SELECT id FROM galleries WHERE slug = ?').get('summer-in-the-hills')
if (!demoExists) {
  const now = new Date().toISOString()
  db.prepare(`INSERT INTO galleries
    (id,slug,title,client_name,description,event_date,status,cover_url,downloads_enabled,watermark_text,is_demo,created_at,updated_at)
    VALUES (@id,@slug,@title,@client_name,@description,@event_date,@status,@cover_url,0,@watermark_text,1,@now,@now)`).run({
    id: crypto.randomUUID(),
    slug: 'summer-in-the-hills',
    title: 'A summer in the hills',
    client_name: 'Maya & Arjun',
    description: 'The little moments that become everything.',
    event_date: '2026-06-20',
    status: 'published',
    cover_url: publicDemoPhotos[0],
    watermark_text: 'Parivaar Photography',
    now,
  })
}
function safeEqualString(value, expected) {
  const provided = Buffer.from(value)
  const actual = Buffer.from(expected)
  return provided.length === actual.length && crypto.timingSafeEqual(provided, actual)
}

const app = express()
app.disable('x-powered-by')
app.set('trust proxy', Number(process.env.TRUST_PROXY || 1))
app.use(helmet({
  contentSecurityPolicy: process.env.NODE_ENV === 'production' ? {
    directives: {
      defaultSrc: ["'self'"],
      imgSrc: ["'self'", 'data:', 'https://images.unsplash.com'],
      styleSrc: ["'self'", "'unsafe-inline'"],
      scriptSrc: ["'self'"],
      fontSrc: ["'self'", 'data:'],
      connectSrc: ["'self'"],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"],
      upgradeInsecureRequests: [],
    },
  } : false,
  crossOriginEmbedderPolicy: false,
}))
const contactAllowedOrigins = new Set(
  (process.env.CONTACT_ALLOWED_ORIGINS || 'https://ctrlcreate94-ship-it.github.io,https://www.parivaar.co.za,http://localhost:5173')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
)
app.use('/api/contact', (req, res, next) => {
  const origin = req.get('Origin')
  if (origin && !contactAllowedOrigins.has(origin)) return res.status(403).json({ error: 'This website is not allowed to send enquiries.' })
  if (origin) {
    res.set('Access-Control-Allow-Origin', origin)
    res.set('Vary', 'Origin')
    res.set('Access-Control-Allow-Methods', 'POST, OPTIONS')
    res.set('Access-Control-Allow-Headers', 'Content-Type, X-Requested-With')
  }
  if (req.method === 'OPTIONS') return origin && contactAllowedOrigins.has(origin) ? res.sendStatus(204) : res.sendStatus(403)
  next()
})
app.use(express.json({ limit: '1mb' }))

const writeRequestGuard = (req, res, next) => {
  if (req.get('X-Requested-With') !== 'parivaarcloud') {
    return res.status(403).json({ error: 'Request could not be verified.' })
  }
  next()
}

function cookieValue(req, name) {
  const entry = (req.headers.cookie || '').split(';').map((part) => part.trim()).find((part) => part.startsWith(`${name}=`))
  return entry ? decodeURIComponent(entry.slice(name.length + 1)) : ''
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex')
}

function getSession(req, cookieName) {
  const token = cookieValue(req, cookieName)
  if (!token || token.length > 200) return null
  const session = db.prepare('SELECT * FROM sessions WHERE token_hash = ? AND expires_at > ?').get(hashToken(token), Date.now())
  return session || null
}

function requireAdmin(req, res, next) {
  const session = getSession(req, adminCookie)
  if (!session || session.kind !== 'admin') return res.status(401).json({ error: 'Please sign in to your studio.' })
  req.admin = session
  next()
}

function galleryCookie(slug) {
  return `pc_share_${slug}`
}

function hasGalleryAccess(req, gallery) {
  const session = getSession(req, galleryCookie(gallery.slug))
  return Boolean(session && session.kind === 'gallery' && session.gallery_id === gallery.id)
}

function galleryAccess(req, res, next) {
  const gallery = db.prepare('SELECT * FROM galleries WHERE id = ?').get(req.params.id)
  if (!gallery) return res.status(404).json({ error: 'Gallery not found.' })
  req.gallery = gallery
  next()
}

function publicGallery(req, res, next) {
  const gallery = db.prepare('SELECT * FROM galleries WHERE slug = ?').get(req.params.slug)
  const adminSession = req.query.preview === '1' && getSession(req, adminCookie)
  const adminPreview = Boolean(adminSession?.kind === 'admin')
  if (!gallery || (gallery.status !== 'published' && !adminPreview)) return res.status(404).json({ error: 'This gallery is not available.' })
  if (!adminPreview && gallery.expires_at && new Date(`${gallery.expires_at.slice(0, 10)}T23:59:59Z`).getTime() < Date.now()) {
    return res.status(410).json({ error: 'This gallery has expired and is no longer available.' })
  }
  req.gallery = gallery
  req.adminPreview = adminPreview
  next()
}

function audit(action, galleryId, req) {
  db.prepare('INSERT INTO audit_log(action,gallery_id,ip_address,created_at) VALUES(?,?,?,?)')
    .run(action, galleryId || null, req.ip || null, new Date().toISOString())
}

function scryptCode(code, salt) {
  return crypto.scryptSync(code, salt, 64).toString('hex')
}

function safeEqualHex(value, expected) {
  const a = Buffer.from(value, 'hex')
  const b = Buffer.from(expected, 'hex')
  return a.length === b.length && crypto.timingSafeEqual(a, b)
}

function cookieOptions(maxAge, pathname = '/') {
  return {
    httpOnly: true,
    secure: process.env.COOKIE_SECURE === 'true' || (process.env.COOKIE_SECURE !== 'false' && process.env.NODE_ENV === 'production'),
    sameSite: 'lax',
    path: pathname,
    maxAge,
  }
}

function galleryRow(row) {
  const photoCount = db.prepare('SELECT COUNT(*) AS count FROM photos WHERE gallery_id = ?').get(row.id).count
  const cover = row.cover_photo_id && db.prepare('SELECT id FROM photos WHERE id = ? AND gallery_id = ?').get(row.cover_photo_id, row.id)
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    client_name: row.client_name,
    description: row.description,
    event_date: row.event_date,
    status: row.status,
    visibility: row.visibility || 'private',
    photo_count: row.is_demo ? publicDemoPhotos.length : photoCount,
    cover_url: cover ? `/api/galleries/${row.id}/photos/${cover.id}/preview?v=${encodeURIComponent(row.updated_at)}` : row.cover_url,
    cover_photo_id: row.cover_photo_id,
    access_code_enabled: Boolean(row.access_code_hash),
    downloads_enabled: Boolean(row.downloads_enabled),
    expires_at: row.expires_at,
    watermark_text: row.watermark_text,
    watermark_position: row.watermark_position,
    watermark_opacity: row.watermark_opacity,
    watermark_size: row.watermark_size,
    watermark_logo_enabled: Boolean(row.watermark_logo_path),
    created_at: row.created_at,
    updated_at: row.updated_at,
    is_demo: Boolean(row.is_demo),
  }
}

function adminGallery(row) {
  const base = galleryRow(row)
  const photos = db.prepare('SELECT id,original_name,mime_type,width,height,created_at FROM photos WHERE gallery_id = ? ORDER BY position,id').all(row.id)
  return {
    ...base,
    photos: photos.map((photo) => ({
      ...photo,
      preview_url: `/api/galleries/${row.id}/photos/${photo.id}/preview?v=${encodeURIComponent(row.updated_at)}`,
    })),
  }
}

function safeFilename(filename) {
  const safe = path.basename(filename).replace(/[^\p{L}\p{N}._ -]/gu, '_').slice(0, 160) || 'photo'
  return safe === '.' || safe === '..' ? 'photo' : safe
}

function resolveStoragePath(relativePath) {
  const resolved = path.resolve(storageRoot, relativePath)
  const relative = path.relative(storageRoot, resolved)
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) throw new Error('Invalid storage path.')
  return resolved
}

async function createPreview(originalPath, previewPath, gallery, width, height) {
  const metadata = await sharp(originalPath).rotate().metadata()
  const { data: resized, info } = await sharp(originalPath).rotate()
    .resize({ width: 2048, height: 2048, fit: 'inside', withoutEnlargement: true })
    .toBuffer({ resolveWithObject: true })
  const logoPath = gallery.watermark_logo_path
    ? resolveStoragePath(gallery.watermark_logo_path)
    : defaultWatermarkPath
  const logoWidth = Math.max(48, Math.round(info.width * (gallery.watermark_size === 'small' ? .14 : gallery.watermark_size === 'large' ? .30 : .22)))
  const logoRaw = await sharp(logoPath).resize({ width: logoWidth, withoutEnlargement: true }).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const opacity = Math.max(.1, Math.min(.8, gallery.watermark_opacity))
  for (let offset = 3; offset < logoRaw.data.length; offset += logoRaw.info.channels) {
    logoRaw.data[offset] = Math.round(logoRaw.data[offset] * opacity)
  }
  const logo = await sharp(logoRaw.data, { raw: logoRaw.info }).png().toBuffer()
  const logoInfo = logoRaw.info
  const margin = Math.max(12, Math.round(Math.min(info.width, info.height) * .035))
  const overlay = {
    input: logo,
    left: margin,
    top: info.height - logoInfo.height - margin,
  }
  await sharp(resized).composite([overlay]).webp({ quality: 84 }).toFile(previewPath)
  return { width: metadata.width || width, height: metadata.height || height }
}

async function applyWatermarkRevision() {
  const galleries = db.prepare('SELECT * FROM galleries WHERE watermark_revision < 11').all()
  if (galleries.length) console.info(`Refreshing watermark previews in the background for ${galleries.length} galleries.`)
  for (const gallery of galleries) {
    if (!gallery.is_demo) {
      const photos = db.prepare('SELECT id,original_path,preview_path,width,height,mime_type FROM photos WHERE gallery_id = ?').all(gallery.id)
      const updatedGallery = { ...gallery, watermark_position: 'bottom-left' }
      for (const photo of photos) {
        if (photo.mime_type === 'video/mp4') continue
        const originalPath = resolveStoragePath(photo.original_path)
        try {
          await fsp.access(originalPath, fs.constants.R_OK)
        } catch (error) {
          if (error.code !== 'ENOENT') throw error
          console.error(`Watermark migration skipped photo ${photo.id} in gallery ${gallery.id}: original file is missing.`)
          continue
        }
        await createPreview(originalPath, resolveStoragePath(photo.preview_path), updatedGallery, photo.width, photo.height)
      }
    }
    db.prepare('UPDATE galleries SET watermark_position = ?, watermark_revision = 11, updated_at = ? WHERE id = ?')
      .run('bottom-left', new Date().toISOString(), gallery.id)
  }
  if (galleries.length) console.info('Watermark preview refresh completed.')
}

await fsp.access(defaultWatermarkPath)
applyWatermarkRevision().catch((error) => {
  console.error('Watermark preview refresh failed:', error)
})

const authLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many sign-in attempts. Please wait a little before trying again.' },
})
const codeLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many code attempts. Please wait a little before trying again.' },
})
const contactLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many enquiries. Please wait a little before trying again.' },
})

app.get('/api/health', (_req, res) => res.json({ status: 'ok' }))

function getContactMailer() {
  const host = process.env.SMTP_HOST?.trim()
  const user = process.env.SMTP_USER?.trim()
  const pass = process.env.SMTP_PASSWORD
  const port = Number(process.env.SMTP_PORT || 587)
  if (!host || !user || !pass || !Number.isInteger(port) || port < 1 || port > 65535) return null

  const secure = process.env.SMTP_SECURE === undefined
    ? port === 465
    : process.env.SMTP_SECURE.trim().toLowerCase() === 'true'

  return nodemailer.createTransport({
    host,
    port,
    secure,
    requireTLS: !secure,
    auth: { user, pass },
  })
}

app.post('/api/contact', writeRequestGuard, contactLimit, async (req, res) => {
  const transporter = getContactMailer()
  if (!transporter) {
    return res.status(503).json({ error: 'The enquiry email service is not configured.' })
  }

  const { name, email, phone, needs, message, company } = req.body || {}
  if (company) return res.json({ success: true })

  const cleanName = typeof name === 'string' ? name.trim() : ''
  const cleanEmail = typeof email === 'string' ? email.trim() : ''
  const cleanPhone = typeof phone === 'string' ? phone.trim() : ''
  const cleanNeeds = typeof needs === 'string' ? needs.trim() : ''
  const cleanMessage = typeof message === 'string' ? message.trim() : ''
  const validNeeds = new Set(['Event photography', 'Event videography', 'Photography and videography', 'Prints', 'Catering', 'The Dharma Diary', 'Something else — please ask'])
  if (!cleanName || cleanName.length > 120 || /[\r\n]/.test(cleanName)
    || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || cleanEmail.length > 254
    || cleanPhone.length > 80 || !validNeeds.has(cleanNeeds)
    || !cleanMessage || cleanMessage.length > 5000) {
    return res.status(400).json({ error: 'Please check the enquiry fields and try again.' })
  }

  try {
    const isDharmaDiary = cleanNeeds === 'The Dharma Diary'
    await transporter.sendMail({
      from: process.env.SMTP_FROM_EMAIL?.trim() || 'Parivaar Photography <photography@parivaar.co.za>',
      to: isDharmaDiary
        ? (process.env.DIARY_TO_EMAIL?.trim() || 'prints@parivaar.co.za')
        : (process.env.SMTP_TO_EMAIL?.trim() || 'photography@parivaar.co.za'),
      replyTo: cleanEmail,
      subject: `${isDharmaDiary ? 'Dharma Diary request' : 'Photography enquiry'} from ${cleanName}`,
      text: [
        `Name: ${cleanName}`,
        `Email: ${cleanEmail}`,
        `Phone: ${cleanPhone || 'Not provided'}`,
        `Photography needs: ${cleanNeeds}`,
        '',
        'Message:',
        cleanMessage,
      ].join('\n'),
    })
    return res.json({ success: true })
  } catch (error) {
    console.error('SMTP contact request failed:', error)
    return res.status(502).json({ error: 'The email service is temporarily unavailable. Please try again or email us directly.' })
  }
})

app.get('/api/auth/me', requireAdmin, (req, res) => res.json({ username: req.admin.username }))

app.get('/api/storage', requireAdmin, async (_req, res, next) => {
  try {
    const stats = await fsp.statfs(storageRoot)
    const blockSize = Number(stats.bsize)
    const totalBytes = Number(stats.blocks) * blockSize
    const availableBytes = Number(stats.bavail) * blockSize
    const usedBytes = Math.max(0, totalBytes - availableBytes)
    res.json({ totalBytes, usedBytes, availableBytes })
  } catch (error) {
    next(error)
  }
})
app.post('/api/auth/login', writeRequestGuard, authLimit, async (req, res) => {
  let users
  try {
    users = await readUsersFile()
  } catch (error) {
    console.error('Unable to read the studio users file:', error.message)
    return res.status(503).json({ error: 'Studio sign-in is unavailable. Check the configured users JSON file.' })
  }
  if (!users.length) return res.status(503).json({ error: 'Studio sign-in is not configured. Add a user to the configured users JSON file.' })
  const providedUsername = typeof req.body?.username === 'string' && req.body.username.length <= 64 ? req.body.username : ''
  const providedPassword = typeof req.body?.password === 'string' && req.body.password.length <= 1000 ? req.body.password : ''
  const user = users.find((candidate) => safeEqualString(providedUsername, candidate.username))
  const computedHash = crypto.scryptSync(providedPassword, user?.salt || dummyUserSalt, 64).toString('hex')
  const passwordMatch = safeEqualHex(computedHash, user?.passwordHash || dummyUserHash)
  if (!user || !passwordMatch) return res.status(401).json({ error: 'That username and password combination did not match.' })
  const token = crypto.randomBytes(32).toString('base64url')
  db.prepare('INSERT INTO sessions(token_hash,kind,username,expires_at) VALUES(?,?,?,?)')
    .run(hashToken(token), 'admin', user.username, Date.now() + sessionTtlMs)
  res.cookie(adminCookie, token, cookieOptions(sessionTtlMs))
  res.json({ username: user.username })
})
app.post('/api/auth/logout', writeRequestGuard, (req, res) => {
  const session = getSession(req, adminCookie)
  if (session) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(session.token_hash)
  res.clearCookie(adminCookie, cookieOptions(0))
  res.json({ ok: true })
})

app.get('/api/galleries', requireAdmin, (_req, res) => {
  const rows = db.prepare("SELECT * FROM galleries WHERE is_demo = 0 ORDER BY CASE status WHEN 'published' THEN 0 WHEN 'draft' THEN 1 ELSE 2 END, updated_at DESC").all()
  res.json(rows.map(galleryRow))
})

app.get('/api/public/galleries', (_req, res) => {
  const rows = db.prepare("SELECT * FROM galleries WHERE is_demo = 0 AND status = 'published' AND visibility = 'public' AND (expires_at IS NULL OR expires_at >= date('now')) ORDER BY event_date DESC, updated_at DESC").all()
  res.json(rows.map((row) => ({
    slug: row.slug,
    title: row.title,
    description: row.description,
    event_date: row.event_date,
    cover_url: (() => {
      const coverId = row.cover_photo_id || db.prepare("SELECT id FROM photos WHERE gallery_id = ? AND mime_type != 'video/mp4' ORDER BY position,id LIMIT 1").get(row.id)?.id
      return coverId ? `/api/share/${row.slug}/photos/${coverId}/preview?v=${encodeURIComponent(row.updated_at)}` : null
    })(),
  })))
})

app.post('/api/galleries', requireAdmin, writeRequestGuard, (req, res) => {
  const title = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 120) : ''
  if (!title) return res.status(400).json({ error: 'A gallery title is required.' })
  if (!validDate(req.body.event_date)) return res.status(400).json({ error: 'Event date must use YYYY-MM-DD format.' })
  const id = crypto.randomUUID()
  const baseSlug = title.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 42) || 'gallery'
  const slug = `${baseSlug}-${crypto.randomBytes(3).toString('hex')}`
  const now = new Date().toISOString()
  db.prepare(`INSERT INTO galleries(id,slug,title,client_name,event_date,status,watermark_position,watermark_revision,created_at,updated_at)
    VALUES(?,?,?,?,?,'draft','bottom-left',11,?,?)`).run(
    id, slug, title,
    typeof req.body.client_name === 'string' ? req.body.client_name.trim().slice(0, 120) || null : null,
    validDate(req.body.event_date) ? req.body.event_date : null,
    now, now,
  )
  audit('gallery.created', id, req)
  res.status(201).json(adminGallery(db.prepare('SELECT * FROM galleries WHERE id = ?').get(id)))
})

function validDate(value) {
  if (value == null || value === '') return true
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) &&
    new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value
}

app.get('/api/galleries/:id', requireAdmin, galleryAccess, (req, res) => {
  res.json(adminGallery(req.gallery))
})

app.get('/api/galleries/:id/size', requireAdmin, galleryAccess, async (req, res, next) => {
  try {
    const photos = db.prepare('SELECT original_path,preview_path,mime_type,size_bytes FROM photos WHERE gallery_id = ?').all(req.gallery.id)
    const originalBytes = photos.reduce((total, photo) => total + Number(photo.size_bytes || 0), 0)
    const previewSizes = await Promise.all(photos.map(async (photo) => {
      if (photo.mime_type === 'video/mp4') return 0
      try {
        const stat = await fsp.stat(resolveStoragePath(photo.preview_path))
        return stat.isFile() ? stat.size : 0
      } catch (error) {
        if (error.code === 'ENOENT') return 0
        throw error
      }
    }))
    const previewBytes = previewSizes.reduce((total, bytes) => total + bytes, 0)
    res.json({ originalBytes, previewBytes, totalBytes: originalBytes + previewBytes })
  } catch (error) {
    next(error)
  }
})

app.patch('/api/galleries/:id', requireAdmin, writeRequestGuard, galleryAccess, async (req, res, next) => {
  const gallery = req.gallery
  const body = req.body || {}
  const allowedStatus = ['draft', 'published', 'archived']
  const changes = {}
  if (body.title !== undefined) {
    if (typeof body.title !== 'string' || !body.title.trim() || body.title.length > 120) return res.status(400).json({ error: 'Gallery title must be between 1 and 120 characters.' })
    changes.title = body.title.trim()
  }
  if (body.client_name !== undefined) changes.client_name = typeof body.client_name === 'string' ? body.client_name.trim().slice(0, 120) || null : null
  if (body.description !== undefined) changes.description = typeof body.description === 'string' ? body.description.trim().slice(0, 2000) || null : null
  if (body.event_date !== undefined) {
    if (!validDate(body.event_date)) return res.status(400).json({ error: 'Event date must use YYYY-MM-DD format.' })
    changes.event_date = body.event_date || null
  }
  if (body.status !== undefined) {
    if (!allowedStatus.includes(body.status)) return res.status(400).json({ error: 'Invalid gallery status.' })
    changes.status = body.status
  }
  if (body.visibility !== undefined) {
    if (!['private', 'public'].includes(body.visibility)) return res.status(400).json({ error: 'Visibility must be private or public.' })
    changes.visibility = body.visibility
    if (body.visibility === 'public') changes.downloads_enabled = 0
  }
  if (body.downloads_enabled !== undefined) changes.downloads_enabled = body.downloads_enabled ? 1 : 0
  if (body.expires_at !== undefined) {
    if (!validDate(body.expires_at)) return res.status(400).json({ error: 'Expiration must use YYYY-MM-DD format.' })
    changes.expires_at = body.expires_at || null
  }
  if (body.watermark_text !== undefined) changes.watermark_text = typeof body.watermark_text === 'string' ? body.watermark_text.trim().slice(0, 100) || 'Parivaar Photography' : gallery.watermark_text
  if (body.watermark_position !== undefined) {
    if (body.watermark_position !== 'bottom-left') return res.status(400).json({ error: 'Watermarks must be positioned at the bottom left.' })
    changes.watermark_position = 'bottom-left'
  }
  if (body.watermark_opacity !== undefined) {
    const opacity = Number(body.watermark_opacity)
    if (!Number.isFinite(opacity) || opacity < 0.1 || opacity > 0.8) return res.status(400).json({ error: 'Watermark opacity must be between 0.1 and 0.8.' })
    changes.watermark_opacity = opacity
  }
  if (body.watermark_size !== undefined) {
    if (!['small', 'medium', 'large'].includes(body.watermark_size)) return res.status(400).json({ error: 'Invalid watermark size.' })
    changes.watermark_size = body.watermark_size
  }
  if (body.cover_photo_id !== undefined) {
    if (body.cover_photo_id !== null) {
      const coverPhoto = db.prepare('SELECT id,mime_type FROM photos WHERE id = ? AND gallery_id = ?').get(body.cover_photo_id, gallery.id)
      if (!coverPhoto || coverPhoto.mime_type === 'video/mp4') return res.status(400).json({ error: 'Choose an image from this gallery as its cover.' })
    }
    changes.cover_photo_id = body.cover_photo_id
  }
  if (body.access_code !== undefined) {
    if (body.access_code === null || body.access_code === '') {
      changes.access_code_salt = null
      changes.access_code_hash = null
      db.prepare('DELETE FROM sessions WHERE kind = ? AND gallery_id = ?').run('gallery', gallery.id)
    } else {
      if (typeof body.access_code !== 'string' || body.access_code.length < 4 || body.access_code.length > 100) return res.status(400).json({ error: 'Access codes must be 4–100 characters.' })
      const salt = crypto.randomBytes(16).toString('hex')
      changes.access_code_salt = salt
      changes.access_code_hash = scryptCode(body.access_code, salt)
      db.prepare('DELETE FROM sessions WHERE kind = ? AND gallery_id = ?').run('gallery', gallery.id)
    }
  }
  if ((changes.visibility ?? gallery.visibility) === 'public') changes.downloads_enabled = 0
  const keys = Object.keys(changes)
  try {
    if (keys.length) {
      const fields = keys.map((key) => `${key} = @${key}`).join(', ')
      db.prepare(`UPDATE galleries SET ${fields}, updated_at = @updated_at WHERE id = @id`)
        .run({ ...changes, updated_at: new Date().toISOString(), id: gallery.id })
    }
    if (keys.some((key) => ['watermark_text', 'watermark_position', 'watermark_opacity', 'watermark_size'].includes(key))) {
      const updatedGallery = db.prepare('SELECT * FROM galleries WHERE id = ?').get(gallery.id)
      const photos = db.prepare('SELECT original_path,preview_path,width,height,mime_type FROM photos WHERE gallery_id = ?').all(gallery.id)
      for (const photo of photos) {
        if (photo.mime_type === 'video/mp4') continue
        await createPreview(resolveStoragePath(photo.original_path), resolveStoragePath(photo.preview_path), updatedGallery, photo.width, photo.height)
      }
    }
    audit('gallery.updated', gallery.id, req)
    res.json(adminGallery(db.prepare('SELECT * FROM galleries WHERE id = ?').get(gallery.id)))
  } catch (error) { next(error) }
})

app.delete('/api/galleries/:id', requireAdmin, writeRequestGuard, galleryAccess, async (req, res, next) => {
  const photos = db.prepare('SELECT original_path,preview_path FROM photos WHERE gallery_id = ?').all(req.gallery.id)
  const logo = req.gallery.watermark_logo_path
  try {
    for (const photo of photos) {
      await Promise.all([
        fsp.rm(resolveStoragePath(photo.original_path), { force: true }),
        fsp.rm(resolveStoragePath(photo.preview_path), { force: true }),
      ])
    }
    if (logo) await fsp.rm(resolveStoragePath(logo), { force: true })
    db.prepare('DELETE FROM galleries WHERE id = ?').run(req.gallery.id)
    audit('gallery.deleted', req.gallery.id, req)
    res.json({ ok: true })
  } catch (error) { next(error) }
})

const upload = multer({
  dest: tempRoot,
  limits: { files: 100 },
  fileFilter: (_req, file, callback) => {
    const format = { 'image/jpeg': 'jpeg', 'image/png': 'png', 'image/webp': 'webp' }[file.mimetype]
    const isMp4 = file.mimetype === 'video/mp4' && path.extname(file.originalname).toLowerCase() === '.mp4'
    if (!isMp4 && (!format || !allowedFormats.has(format))) callback(httpError(400, `Upload JPEG, PNG, WebP images or MP4 videos.`))
    else callback(null, true)
  },
})

function httpError(status, message) {
  const error = new Error(message)
  error.status = status
  return error
}

function isImageDecodeError(error) {
  return /libpng|libjpeg|corrupt|unsupported image|premature end|not a known file format|input buffer/i.test(error?.message || '')
}

async function streamGalleryPreview(req, res, next, photo) {
  try {
    const filePath = resolveStoragePath(photo.preview_path)
    const stat = await fsp.stat(filePath)
    res.type(photo.mime_type === 'video/mp4' ? 'video/mp4' : 'image/webp')
    res.setHeader('Cache-Control', 'private, max-age=3600')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    if (photo.mime_type !== 'video/mp4') return fs.createReadStream(filePath).on('error', next).pipe(res)
    res.setHeader('Accept-Ranges', 'bytes')
    const range = req.headers.range
    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range)
      if (!match) { res.setHeader('Content-Range', `bytes */${stat.size}`); return res.status(416).end() }
      const start = match[1] ? Number(match[1]) : Math.max(0, stat.size - Number(match[2]))
      const end = match[1] ? Math.min(Number(match[2] || stat.size - 1), stat.size - 1) : stat.size - 1
      if (start >= stat.size || end < start) { res.setHeader('Content-Range', `bytes */${stat.size}`); return res.status(416).end() }
      res.status(206)
      res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`)
      res.setHeader('Content-Length', end - start + 1)
      return fs.createReadStream(filePath, { start, end }).on('error', next).pipe(res)
    }
    res.setHeader('Content-Length', stat.size)
    fs.createReadStream(filePath).on('error', next).pipe(res)
  } catch (error) { next(error) }
}

app.get('/api/galleries/:id/photos/:photoId/preview', requireAdmin, galleryAccess, async (req, res, next) => {
  const photo = db.prepare('SELECT preview_path,mime_type FROM photos WHERE id = ? AND gallery_id = ?').get(req.params.photoId, req.gallery.id)
  if (!photo) return res.status(404).json({ error: 'Photo not found.' })
  await streamGalleryPreview(req, res, next, photo)
})

app.post('/api/galleries/:id/photos', requireAdmin, writeRequestGuard, galleryAccess, upload.array('photos', 100), async (req, res, next) => {
  const files = req.files || []
  if (!files.length) return res.status(400).json({ error: 'Choose at least one photo or video to upload.' })
  const created = []
  const createdFiles = []
  const previousCover = req.gallery.cover_photo_id || null
  try {
    for (const file of files) {
      const isMp4 = file.mimetype === 'video/mp4' && path.extname(file.originalname).toLowerCase() === '.mp4'
      let metadata = null
      if (isMp4) {
        const header = Buffer.alloc(12)
        const handle = await fsp.open(file.path, 'r')
        try { await handle.read(header, 0, header.length, 0) } finally { await handle.close() }
        if (header.toString('ascii', 4, 8) !== 'ftyp') throw httpError(400, `${safeFilename(file.originalname)} is not a valid MP4 video.`)
      } else {
        try { metadata = await sharp(file.path, { limitInputPixels: 100_000_000 }).metadata() }
        catch { throw httpError(400, `${safeFilename(file.originalname)} is not a readable image.`) }
        if (!metadata.width || !metadata.height || metadata.width < 1 || metadata.height < 1) throw httpError(400, `${safeFilename(file.originalname)} has invalid image dimensions.`)
        if (!allowedFormats.has(metadata.format)) throw httpError(400, `${safeFilename(file.originalname)} is not an allowed image format.`)
        if (metadata.pages && metadata.pages > 1) throw httpError(400, `${safeFilename(file.originalname)} is animated; upload a still image.`)
      }
      const id = crypto.randomUUID()
      const extension = isMp4 ? '.mp4' : metadata.format === 'jpeg' ? '.jpg' : `.${metadata.format}`
      const folder = path.join('galleries', req.gallery.id)
      await fsp.mkdir(resolveStoragePath(folder), { recursive: true })
      const originalRelative = path.join(folder, `${id}${extension}`)
      const previewRelative = isMp4 ? originalRelative : path.join(folder, `${id}.webp`)
      const originalPath = resolveStoragePath(originalRelative)
      const previewPath = resolveStoragePath(previewRelative)
      if (isMp4) {
        await fsp.rename(file.path, originalPath)
        createdFiles.push(originalPath)
      } else {
        await fsp.copyFile(file.path, originalPath)
        createdFiles.push(originalPath, previewPath)
      }
      let actual = { width: 0, height: 0 }
      if (!isMp4) {
        try { actual = await createPreview(originalPath, previewPath, req.gallery, metadata.width, metadata.height) }
        catch (error) {
          if (isImageDecodeError(error)) throw httpError(400, `${safeFilename(file.originalname)} could not be decoded as a supported photo.`)
          throw error
        }
      }
      const position = db.prepare('SELECT COALESCE(MAX(position),-1)+1 AS next FROM photos WHERE gallery_id = ?').get(req.gallery.id).next
      db.prepare(`INSERT INTO photos(id,gallery_id,original_path,preview_path,original_name,mime_type,width,height,size_bytes,position,created_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?)`).run(
        id, req.gallery.id, originalRelative, previewRelative, safeFilename(file.originalname),
        isMp4 ? 'video/mp4' : `image/${metadata.format}`, actual.width, actual.height, file.size, position, new Date().toISOString(),
      )
      created.push(id)
      if (!isMp4 && !req.gallery.cover_photo_id) {
        db.prepare('UPDATE galleries SET cover_photo_id = ?, updated_at = ? WHERE id = ?')
          .run(id, new Date().toISOString(), req.gallery.id)
        req.gallery.cover_photo_id = id
      }
    }
    db.prepare('UPDATE galleries SET updated_at = ? WHERE id = ?').run(new Date().toISOString(), req.gallery.id)
    audit('photos.uploaded', req.gallery.id, req)
    res.status(201).json(adminGallery(db.prepare('SELECT * FROM galleries WHERE id = ?').get(req.gallery.id)))
  } catch (error) {
    for (const id of created) {
      const row = db.prepare('SELECT original_path,preview_path FROM photos WHERE id = ?').get(id)
      if (row) {
        await Promise.all([
          fsp.rm(resolveStoragePath(row.original_path), { force: true }),
          fsp.rm(resolveStoragePath(row.preview_path), { force: true }),
        ])
        db.prepare('DELETE FROM photos WHERE id = ?').run(id)
      }
    }
    await Promise.all(createdFiles.map((filePath) => fsp.rm(filePath, { force: true })))
    db.prepare('UPDATE galleries SET cover_photo_id = ? WHERE id = ?').run(previousCover, req.gallery.id)
    next(error)
  } finally {
    await Promise.all(files.map((file) => fsp.rm(file.path, { force: true })))
  }
})

app.post('/api/galleries/:id/watermark-logo', requireAdmin, writeRequestGuard, galleryAccess, upload.single('logo'), async (req, res, next) => {
  const file = req.file
  if (!file) return res.status(400).json({ error: 'Choose a PNG, JPEG, or WebP logo.' })
  let newPath
  const oldPath = req.gallery.watermark_logo_path
  try {
    let metadata
    try { metadata = await sharp(file.path, { limitInputPixels: 25_000_000 }).metadata() }
    catch { throw httpError(400, 'The logo is not a readable image.') }
    if (!metadata.width || !metadata.height || !['jpeg', 'png', 'webp'].includes(metadata.format)) {
      return res.status(400).json({ error: 'The logo must be a valid PNG, JPEG, or WebP image.' })
    }
    const folder = path.join('galleries', req.gallery.id)
    await fsp.mkdir(resolveStoragePath(folder), { recursive: true })
    const extension = metadata.format === 'jpeg' ? '.jpg' : `.${metadata.format}`
    newPath = path.join(folder, `watermark-${crypto.randomUUID()}${extension}`)
    await fsp.copyFile(file.path, resolveStoragePath(newPath))
    db.prepare('UPDATE galleries SET watermark_logo_path = ?, updated_at = ? WHERE id = ?')
      .run(newPath, new Date().toISOString(), req.gallery.id)
    const updatedGallery = db.prepare('SELECT * FROM galleries WHERE id = ?').get(req.gallery.id)
      const photos = db.prepare('SELECT original_path,preview_path,width,height,mime_type FROM photos WHERE gallery_id = ?').all(req.gallery.id)
    for (const photo of photos) {
        if (photo.mime_type === 'video/mp4') continue
      await createPreview(resolveStoragePath(photo.original_path), resolveStoragePath(photo.preview_path), updatedGallery, photo.width, photo.height)
    }
    if (oldPath) await fsp.rm(resolveStoragePath(oldPath), { force: true })
    audit('watermark.logo_updated', req.gallery.id, req)
    res.json(adminGallery(updatedGallery))
  } catch (error) {
    if (newPath) {
      db.prepare('UPDATE galleries SET watermark_logo_path = ? WHERE id = ?').run(oldPath || null, req.gallery.id)
      await fsp.rm(resolveStoragePath(newPath), { force: true })
    }
    next(error)
  } finally { await fsp.rm(file.path, { force: true }) }
})

app.delete('/api/galleries/:id/watermark-logo', requireAdmin, writeRequestGuard, galleryAccess, async (req, res, next) => {
  const logoPath = req.gallery.watermark_logo_path
  try {
    db.prepare('UPDATE galleries SET watermark_logo_path = NULL, updated_at = ? WHERE id = ?')
      .run(new Date().toISOString(), req.gallery.id)
    const updatedGallery = db.prepare('SELECT * FROM galleries WHERE id = ?').get(req.gallery.id)
    const photos = db.prepare('SELECT original_path,preview_path,width,height,mime_type FROM photos WHERE gallery_id = ?').all(req.gallery.id)
    for (const photo of photos) {
      if (photo.mime_type === 'video/mp4') continue
      await createPreview(resolveStoragePath(photo.original_path), resolveStoragePath(photo.preview_path), updatedGallery, photo.width, photo.height)
    }
    if (logoPath) await fsp.rm(resolveStoragePath(logoPath), { force: true })
    audit('watermark.logo_removed', req.gallery.id, req)
    res.json({ ok: true })
  } catch (error) { next(error) }
})

app.post('/api/galleries/:id/photos/reorder', requireAdmin, writeRequestGuard, galleryAccess, (req, res) => {
  const ids = req.body?.ids
  if (!Array.isArray(ids) || ids.length > 1000 || ids.some((id) => typeof id !== 'string')) return res.status(400).json({ error: 'Invalid photo order.' })
  const existing = db.prepare('SELECT id FROM photos WHERE gallery_id = ?').all(req.gallery.id).map((photo) => photo.id)
  if (ids.length !== existing.length || new Set(ids).size !== ids.length || ids.some((id) => !existing.includes(id))) return res.status(400).json({ error: 'Photo order does not match this gallery.' })
  const updatePosition = db.prepare('UPDATE photos SET position = ? WHERE id = ? AND gallery_id = ?')
  const reorderTransaction = db.transaction((photoIds) => photoIds.forEach((id, index) => updatePosition.run(index, id, req.gallery.id)))
  reorderTransaction(ids)
  db.prepare('UPDATE galleries SET updated_at = ? WHERE id = ?').run(new Date().toISOString(), req.gallery.id)
  audit('photos.reordered', req.gallery.id, req)
  res.json({ ok: true })
})

app.delete('/api/galleries/:id/photos/:photoId', requireAdmin, writeRequestGuard, galleryAccess, async (req, res, next) => {
  const photo = db.prepare('SELECT * FROM photos WHERE id = ? AND gallery_id = ?').get(req.params.photoId, req.gallery.id)
  if (!photo) return res.status(404).json({ error: 'Photo not found.' })
  try {
    await Promise.all([
      fsp.rm(resolveStoragePath(photo.original_path), { force: true }),
      fsp.rm(resolveStoragePath(photo.preview_path), { force: true }),
    ])
    db.prepare('DELETE FROM photos WHERE id = ?').run(photo.id)
    if (req.gallery.cover_photo_id === photo.id) {
      const next = db.prepare("SELECT id FROM photos WHERE gallery_id = ? AND mime_type != 'video/mp4' ORDER BY position LIMIT 1").get(req.gallery.id)
      db.prepare('UPDATE galleries SET cover_photo_id = ?, updated_at = ? WHERE id = ?').run(next?.id || null, new Date().toISOString(), req.gallery.id)
    }
    db.prepare('UPDATE galleries SET updated_at = ? WHERE id = ?').run(new Date().toISOString(), req.gallery.id)
    audit('photo.deleted', req.gallery.id, req)
    res.json({ ok: true })
  } catch (error) { next(error) }
})

app.get('/api/share/:slug', publicGallery, (req, res) => {
  const gallery = req.gallery
  const authorized = req.adminPreview || hasGalleryAccess(req, gallery)
  const photos = gallery.is_demo
    ? publicDemoPhotos.map((src, index) => ({ id: `demo-${index}`, src, width: 1400, height: index % 3 === 0 ? 1000 : 1600, demo: true }))
    : db.prepare(`SELECT id,width,height,mime_type FROM photos WHERE gallery_id = ? ${gallery.visibility === 'public' ? "AND mime_type != 'video/mp4'" : ''} ORDER BY position,id`).all(gallery.id)
      .map((photo) => ({
        ...photo,
        preview_url: req.adminPreview
          ? `/api/galleries/${gallery.id}/photos/${photo.id}/preview?v=${encodeURIComponent(gallery.updated_at)}`
          : `/api/share/${gallery.slug}/photos/${photo.id}/preview?v=${encodeURIComponent(gallery.updated_at)}`,
        full_url: req.adminPreview ? `/api/galleries/${gallery.id}/photos/${photo.id}/original` : undefined,
      }))
  res.json({
    slug: gallery.slug,
    title: gallery.title,
    client_name: gallery.client_name,
    description: gallery.description,
    event_date: gallery.event_date,
    cover_url: gallery.cover_photo_id
      ? req.adminPreview
        ? `/api/galleries/${gallery.id}/photos/${gallery.cover_photo_id}/preview?v=${encodeURIComponent(gallery.updated_at)}`
        : `/api/share/${gallery.slug}/photos/${gallery.cover_photo_id}/preview?v=${encodeURIComponent(gallery.updated_at)}`
      : gallery.visibility === 'public'
        ? (() => {
          const firstImage = db.prepare("SELECT id FROM photos WHERE gallery_id = ? AND mime_type != 'video/mp4' ORDER BY position,id LIMIT 1").get(gallery.id)
          return firstImage ? `/api/share/${gallery.slug}/photos/${firstImage.id}/preview?v=${encodeURIComponent(gallery.updated_at)}` : null
        })()
        : gallery.cover_url,
    watermark_text: gallery.watermark_text,
    visibility: gallery.visibility || 'private',
    downloads_enabled: !req.adminPreview && gallery.visibility !== 'public' && Boolean(gallery.downloads_enabled),
    access_code_enabled: Boolean(gallery.access_code_hash),
    downloads_locked: !req.adminPreview && Boolean(gallery.downloads_enabled) && (!gallery.access_code_hash || !authorized),
    preview_mode: req.adminPreview,
    photos,
  })
})

app.post('/api/share/:slug/access', writeRequestGuard, codeLimit, (req, _res, next) => {
  req.gallery = db.prepare('SELECT * FROM galleries WHERE slug = ? AND status = ?').get(req.params.slug, 'published') || null
  next()
}, (req, res) => {
  const gallery = req.gallery
  const code = typeof req.body?.code === 'string' ? req.body.code : ''
  const isExpired = gallery?.expires_at && new Date(`${gallery.expires_at.slice(0, 10)}T23:59:59Z`).getTime() < Date.now()
  if (!gallery || isExpired || !gallery.access_code_hash || code.length > 100 || !safeEqualHex(scryptCode(code, gallery.access_code_salt), gallery.access_code_hash)) {
    if (gallery) audit('gallery.access_denied', gallery.id, req)
    return res.status(401).json({ error: 'That code didn’t work. Please try again.' })
  }
  const token = crypto.randomBytes(32).toString('base64url')
  db.prepare('INSERT INTO sessions(token_hash,kind,gallery_id,expires_at) VALUES(?,?,?,?)')
    .run(hashToken(token), 'gallery', gallery.id, Date.now() + sessionTtlMs)
  res.cookie(galleryCookie(gallery.slug), token, cookieOptions(sessionTtlMs, `/api/share/${gallery.slug}`))
  audit('gallery.access_granted', gallery.id, req)
  res.json({ ok: true })
})

app.get('/api/share/:slug/photos/:photoId/preview', publicGallery, async (req, res, next) => {
  const gallery = req.gallery
  if (gallery.visibility === 'public') {
    const requested = db.prepare('SELECT mime_type FROM photos WHERE id = ? AND gallery_id = ?').get(req.params.photoId, gallery.id)
    if (requested?.mime_type === 'video/mp4') return res.status(403).json({ error: 'Video previews are unavailable in public galleries.' })
  }
  if (gallery.is_demo && req.params.photoId.startsWith('demo-')) {
    const index = Number(req.params.photoId.slice(5))
    if (Number.isInteger(index) && publicDemoPhotos[index]) return res.redirect(302, publicDemoPhotos[index])
  }
  const photo = db.prepare('SELECT preview_path,mime_type FROM photos WHERE id = ? AND gallery_id = ?').get(req.params.photoId, gallery.id)
  if (!photo) return res.status(404).json({ error: 'Photo not found.' })
  await streamGalleryPreview(req, res, next, photo)
})

app.get('/api/galleries/:id/photos/:photoId/original', requireAdmin, galleryAccess, (req, res, next) => {
  const photo = db.prepare('SELECT original_path,mime_type FROM photos WHERE id = ? AND gallery_id = ?').get(req.params.photoId, req.gallery.id)
  if (!photo) return res.status(404).json({ error: 'Photo not found.' })
  try {
    res.type(photo.mime_type)
    res.setHeader('Content-Disposition', 'inline')
    res.setHeader('Cache-Control', 'private, no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    fs.createReadStream(resolveStoragePath(photo.original_path)).on('error', next).pipe(res)
  } catch (error) { next(error) }
})

function authorizeDownload(req, res, next) {
  const gallery = req.gallery
  if (req.adminPreview) return res.status(403).json({ error: 'Downloads are unavailable in photographer preview mode.' })
  if (gallery.visibility === 'public') return res.status(403).json({ error: 'Downloads are disabled for public galleries.' })
  if (!gallery.downloads_enabled) return res.status(403).json({ error: 'Downloads have been turned off for this gallery.' })
  if (!gallery.access_code_hash) return res.status(403).json({ error: 'The photographer has not set an access code for secure downloads yet.' })
  if (!hasGalleryAccess(req, gallery)) return res.status(401).json({ error: 'Enter the gallery access code before downloading originals.' })
  next()
}

app.get('/api/share/:slug/download/:photoId', publicGallery, authorizeDownload, async (req, res, next) => {
  const photo = db.prepare('SELECT original_path,original_name,mime_type FROM photos WHERE id = ? AND gallery_id = ?').get(req.params.photoId, req.gallery.id)
  if (!photo) return res.status(404).json({ error: 'Photo not found.' })
  try {
    const file = resolveStoragePath(photo.original_path)
    await fsp.access(file, fs.constants.R_OK)
    const stats = await fsp.stat(file)
    audit('photo.downloaded', req.gallery.id, req)
    res.type(photo.mime_type)
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(photo.original_name)}`)
    res.setHeader('Cache-Control', 'private, no-store')
    res.setHeader('Content-Length', stats.size)
    fs.createReadStream(file).on('error', next).pipe(res)
  } catch (error) { next(error) }
})

app.get('/api/share/:slug/download.zip', publicGallery, authorizeDownload, async (req, res, next) => {
  const photos = db.prepare('SELECT original_path,original_name FROM photos WHERE gallery_id = ? ORDER BY position,id').all(req.gallery.id)
  if (!photos.length) return res.status(404).json({ error: 'There are no original photos to download.' })
  let archive
  let archivePath
  try {
    archive = new yazl.ZipFile()
    archivePath = path.join(tempRoot, `download-${crypto.randomUUID()}.zip`)
    const files = photos.map((photo) => ({
      source: resolveStoragePath(photo.original_path),
      name: safeFilename(photo.original_name),
    }))
    await Promise.all(files.map((file) => fsp.access(file.source, fs.constants.R_OK)))
    const writing = pipeline(archive.outputStream, fs.createWriteStream(archivePath, { flags: 'wx' }))
    for (const file of files) archive.addFile(file.source, file.name, { compress: false })
    archive.end()
    await writing
    const stats = await fsp.stat(archivePath)
    audit('gallery.downloaded', req.gallery.id, req)
    res.setHeader('Content-Type', 'application/zip')
    res.setHeader('Content-Disposition', `attachment; filename="${req.gallery.slug}-photos.zip"`)
    res.setHeader('Cache-Control', 'private, no-store')
    res.setHeader('Content-Length', stats.size)
    const transfer = fs.createReadStream(archivePath)
    let cleaned = false
    const cleanup = () => {
      if (cleaned) return
      cleaned = true
      void fsp.rm(archivePath, { force: true }).catch((error) => console.error('Could not remove temporary gallery archive:', error.message))
    }
    transfer.on('close', cleanup)
    res.on('close', () => { if (!res.writableEnded) transfer.destroy() })
    transfer.on('error', (error) => { if (res.headersSent) res.destroy(error); else next(error) })
    transfer.pipe(res)
  } catch (error) {
    if (archive) archive.outputStream.destroy()
    if (archivePath) await fsp.rm(archivePath, { force: true }).catch(() => {})
    if (res.headersSent) res.destroy(error)
    else next(error)
  }
})

const staticRoot = path.join(root, 'dist')
if (process.env.NODE_ENV === 'production' && fs.existsSync(staticRoot)) {
  app.use(express.static(staticRoot, { index: false, maxAge: '1d', immutable: false }))
  app.get('/{*path}', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next()
    res.sendFile(path.join(staticRoot, 'index.html'))
  })
}

app.use((error, _req, res, _next) => {
  console.error('Request error:', error)
  if (res.headersSent) return
  if (error instanceof multer.MulterError) {
    const message = error.code === 'LIMIT_FILE_COUNT' ? 'You can upload at most 100 items at a time.' : 'The upload could not be processed.'
    return res.status(413).json({ error: message })
  }
  if (Number.isInteger(error.status) && error.status >= 400 && error.status < 500) {
    return res.status(error.status).json({ error: error.message })
  }
  if (error.code === 'ENOSPC') return res.status(507).json({ error: 'Photo storage is full. Check the mounted volume and available space.' })
  if (['EACCES', 'EPERM', 'ENOENT', 'EROFS'].includes(error.code)) {
    return res.status(503).json({ error: 'Photo storage is unavailable. Check the mount and service-account permissions.' })
  }
  res.status(500).json({ error: 'Something went wrong while processing this request. Please try again.' })
})

setInterval(() => {
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(Date.now())
}, 60 * 60 * 1000).unref()

app.listen(port, listenHost, () => {
  console.log(`ParivaarCloud listening on ${listenHost}:${port}`)
  if (tlsEnabled) {
    https.createServer({
      key: fs.readFileSync(path.resolve(tlsKeyPath)),
      cert: fs.readFileSync(path.resolve(tlsCertPath)),
    }, app).listen(tlsPort, tlsListenHost, () => {
      console.log(`ParivaarCloud HTTPS listening on ${tlsListenHost}:${tlsPort}`)
    })
  }
  console.log(`Photo storage: ${storageRoot}`)
  if (!fs.existsSync(usersPath)) {
    console.warn(`Studio sign-in is not configured. Set ADMIN_USERNAME and ADMIN_PASSWORD to create ${usersPath}, or create the users file manually.`)
  }
})
