import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Archive,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileImage,
  Filter,
  FolderHeart,
  Globe2,
  HardDrive,
  Grid2X2,
  ImagePlus,
  KeyRound,
  LayoutDashboard,
  LockKeyhole,
  LogOut,
  MoreHorizontal,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Upload,
  Users,
  ZoomIn,
  ZoomOut,
  X,
} from 'lucide-react'
import type { Gallery, GalleryPhoto, GallerySizeStats, PublicGallery, PublicGalleryCard, StorageStats } from './types'
import { api, uploadPhotos } from './api'
import './App.css'

const demoPhotos = [
  'https://images.unsplash.com/photo-1519741497674-611481863552?auto=format&fit=crop&w=1400&q=85',
  'https://images.unsplash.com/photo-1511285560929-80b456fea0bc?auto=format&fit=crop&w=1400&q=85',
  'https://images.unsplash.com/photo-1537633552985-df8429e8048b?auto=format&fit=crop&w=1400&q=85',
  'https://images.unsplash.com/photo-1519225421980-715cb0215aed?auto=format&fit=crop&w=1400&q=85',
  'https://images.unsplash.com/photo-1511895426328-dc8714191300?auto=format&fit=crop&w=1400&q=85',
  'https://images.unsplash.com/photo-1523438885200-e635ba2c371e?auto=format&fit=crop&w=1400&q=85',
  'https://images.unsplash.com/photo-1464366400600-7168b8af9bc3?auto=format&fit=crop&w=1400&q=85',
  'https://images.unsplash.com/photo-1532712938310-34cb3982ef74?auto=format&fit=crop&w=1400&q=85',
]

function storagePercent(storage: StorageStats) {
  return storage.totalBytes > 0 ? Math.max(0, Math.min(100, storage.usedBytes / storage.totalBytes * 100)) : 0
}

function formatDriveSpace(bytes: number) {
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB']
  let value = Math.max(0, bytes)
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  return `${value.toFixed(value < 10 && unit > 0 ? 1 : 0)} ${units[unit]}`
}

type View = 'Galleries' | 'Uploads' | 'Clients' | 'Settings'
type Dialog = 'create' | 'upload' | null

function getShareSlug() {
  const match = window.location.pathname.match(/^\/share\/([^/]+)/)
  return match?.[1] ?? null
}

function App() {
  const [shareSlug, setShareSlug] = useState(getShareSlug)
  const [publicDirectory, setPublicDirectory] = useState(() => window.location.pathname === '/galleries')
  const [admin, setAdmin] = useState<string | null>(null)
  const [galleries, setGalleries] = useState<Gallery[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [activeView, setActiveView] = useState<View>('Galleries')
  const [dialog, setDialog] = useState<Dialog>(null)
  const [loading, setLoading] = useState(() => !getShareSlug() && window.location.pathname !== '/galleries')
  const [error, setError] = useState('')
  const [storageStats, setStorageStats] = useState<StorageStats | null>(null)
  const [storageLoading, setStorageLoading] = useState(true)
  const [splashComplete, setSplashComplete] = useState(false)

  useEffect(() => {
    const timer = window.setTimeout(() => setSplashComplete(true), 3000)
    return () => window.clearTimeout(timer)
  }, [])

  const refreshStorage = useCallback(async () => {
    setStorageLoading(true)
    try {
      setStorageStats(await api<StorageStats>('/api/storage'))
    } catch {
      setStorageStats(null)
    } finally {
      setStorageLoading(false)
    }
  }, [])

  useEffect(() => {
    const handlePopState = () => {
      setShareSlug(getShareSlug())
      setPublicDirectory(window.location.pathname === '/galleries')
    }
    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [])

  const refresh = useCallback(async () => {
    setError('')
    let result = await api<Gallery[]>('/api/galleries')
    if (selected) {
      try {
        const detail = await api<Gallery>(`/api/galleries/${selected}`)
        result = result.map((gallery) => gallery.id === selected ? detail : gallery)
      } catch {
        setSelected(null)
      }
    }
    setGalleries(result)
    await refreshStorage()
  }, [selected, refreshStorage])

  const openGallery = async (id: string) => {
    try {
      const detail = await api<Gallery>(`/api/galleries/${id}`)
      setGalleries((rows) => rows.map((row) => row.id === id ? detail : row))
      setSelected(id)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not open this gallery.')
    }
  }

  useEffect(() => {
    if (shareSlug || publicDirectory) return
    let active = true
    api<{ username: string }>('/api/auth/me')
      .then(async (result) => {
        if (!active) return
        setAdmin(result.username)
        const rows = await api<Gallery[]>('/api/galleries')
        if (active) setGalleries(rows)
        if (active) await refreshStorage()
      })
      .catch(() => {
        if (active) setAdmin(null)
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [shareSlug, publicDirectory, refreshStorage])

  useEffect(() => {
    if (!admin || shareSlug || publicDirectory) return
    const interval = window.setInterval(() => { void refreshStorage() }, 60_000)
    return () => window.clearInterval(interval)
  }, [admin, shareSlug, publicDirectory, refreshStorage])

  const openShare = (slug: string) => {
    window.history.pushState({}, '', `/share/${slug}`)
    setShareSlug(slug)
  }
  const openPreview = (slug: string) => {
    window.history.pushState({}, '', `/share/${slug}?preview=1`)
    setShareSlug(slug)
  }

  if (shareSlug) return <ClientGallery key={`${shareSlug}:${window.location.search}`} slug={shareSlug} preview={window.location.search.includes('preview=1')} />
  if (publicDirectory) return <PublicGalleryDirectory />
  if (loading || !splashComplete) return <div className="boot-screen" role="status" aria-live="polite"><div className="boot-screen__brand"><Brand /></div><span>Preparing your studio…</span><div className="boot-screen__track" aria-hidden="true"><span /></div></div>
  if (!admin) {
    return (
      <Login
        onLogin={(username) => {
          setAdmin(username)
          refresh().catch((cause: Error) => setError(cause.message))
        }}
        error={error}
      />
    )
  }

  const currentGallery = galleries.find((gallery) => gallery.id === selected) ?? null
  const signOut = async () => {
    await api('/api/auth/logout', { method: 'POST' })
    setAdmin(null)
    setSelected(null)
  }

  const createGallery = async (input: Record<string, unknown>) => {
    const gallery = await api<Gallery>('/api/galleries', { method: 'POST', body: JSON.stringify(input) })
    setGalleries((rows) => [gallery, ...rows])
    setSelected(gallery.id)
    setDialog(null)
  }

  const updateGallery = async (id: string, patch: Record<string, unknown>) => {
    const gallery = await api<Gallery>(`/api/galleries/${id}`, { method: 'PATCH', body: JSON.stringify(patch) })
    setGalleries((rows) => rows.map((row) => row.id === id ? gallery : row))
  }

  const deleteGallery = async (gallery: Gallery) => {
    if (!window.confirm(`Permanently delete “${gallery.title}” and its stored photos?`)) return
    try {
      await api(`/api/galleries/${gallery.id}`, { method: 'DELETE' })
      setGalleries((rows) => rows.filter((row) => row.id !== gallery.id))
      setSelected(null)
      await refreshStorage()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not delete this gallery.')
    }
  }

  const doUpload = async (id: string, files: File[], progress: (value: number) => void) => {
    const updated = await uploadPhotos(id, files, progress)
    setGalleries((rows) => rows.map((row) => row.id === id ? updated : row))
    await refreshStorage()
  }

  return (
    <div className="studio">
      <aside className="sidebar">
        <Brand onClick={() => { setActiveView('Galleries'); setSelected(null) }} />
        <div className="workspace-label">YOUR STUDIO</div>
        <nav className="side-nav" aria-label="Main navigation">
          <NavItem icon={<LayoutDashboard size={18} />} label="Galleries" active={activeView === 'Galleries'} onClick={() => { setActiveView('Galleries'); setSelected(null) }} count={galleries.length} />
          <NavItem icon={<Upload size={18} />} label="Uploads" active={activeView === 'Uploads'} onClick={() => { setActiveView('Uploads'); setSelected(null) }} />
          <NavItem icon={<Users size={18} />} label="Clients" active={activeView === 'Clients'} onClick={() => { setActiveView('Clients'); setSelected(null) }} />
        </nav>
        <div className="sidebar-bottom">
          <button className={`side-link ${activeView === 'Settings' ? 'active' : ''}`} onClick={() => { setActiveView('Settings'); setSelected(null) }}><Settings size={18} /> Settings</button>
          <div className="profile-card">
            <details className="profile-menu"><summary className="avatar" aria-label="Open admin menu" title="Admin options">P</summary><div className="profile-menu-panel"><button type="button" onClick={signOut}><LogOut size={16} /> Log out</button></div></details>
            <div className="profile-copy"><strong>Parivaar Studio</strong><span>{admin}</span></div>
          </div>
        </div>
      </aside>

      <main className="main-panel">
        <header className="topbar">
          <div className="breadcrumbs"><span>Studio</span><ChevronRight size={14} /><strong>{selected ? currentGallery?.title : activeView}</strong></div>
          <div className="topbar-actions"><span className="secure-label"><ShieldCheck size={15} /> Private studio</span><button className="help-button" title="Help"><CircleHelp size={18} /></button></div>
        </header>
        {error && <div className="toast-error" role="alert">{error}<button onClick={() => setError('')} aria-label="Dismiss"><X size={15} /></button></div>}
        {selected && currentGallery ? (
          <GalleryEditor
            gallery={currentGallery}
            onBack={() => setSelected(null)}
            onUpdate={(patch) => updateGallery(currentGallery.id, patch)}
            onUpload={() => setDialog('upload')}
            onShare={() => openPreview(currentGallery.slug)}
            onDelete={() => deleteGallery(currentGallery)}
            onRefresh={refresh}
          />
        ) : activeView === 'Galleries' ? (
          <GalleryList galleries={galleries} storageStats={storageStats} storageLoading={storageLoading} onSelect={openGallery} onCreate={() => setDialog('create')} onDelete={deleteGallery} onUpload={() => {
          if (galleries.length) { openGallery(galleries[0].id).then(() => setDialog('upload')) }
            else setDialog('create')
          }} onOpenShare={openShare} onPreview={openPreview} />
        ) : activeView === 'Uploads' ? (
          <UploadsView galleries={galleries} onUpload={(id) => { openGallery(id).then(() => setDialog('upload')) }} />
        ) : activeView === 'Clients' ? <ClientsView galleries={galleries} onOpen={openGallery} /> : <SettingsView username={admin} />
        }
      </main>
      {dialog === 'create' && <CreateGalleryModal onClose={() => setDialog(null)} onCreate={createGallery} />}
      {dialog === 'upload' && currentGallery && <UploadModal gallery={currentGallery} onClose={() => setDialog(null)} onUpload={doUpload} />}
    </div>
  )
}

function PublicGalleryDirectory() {
  const [galleries, setGalleries] = useState<PublicGalleryCard[]>([])
  const [error, setError] = useState('')
  useEffect(() => {
    api<PublicGalleryCard[]>('/api/public/galleries')
      .then(setGalleries)
      .catch((cause: Error) => setError(cause.message || 'Could not load public galleries.'))
  }, [])
  return <main className="public-directory">
    <header className="public-directory-header"><Brand onClick={() => window.location.assign('/')} /><a href="/galleries"><Globe2 size={15} /> Public galleries</a></header>
    <section className="public-directory-content"><div className="eyebrow">PARIVAAR PHOTOGRAPHY</div><h1>Stories to share</h1><p>Browse the galleries made public by our photographers. Every photo preview carries its watermark.</p>
      {error && <div className="client-error"><p>{error}</p></div>}
      {!error && galleries.length === 0 && <p className="public-directory-empty">No public galleries are available right now.</p>}
      <div className="public-directory-grid">{galleries.map((gallery) => <a className="public-gallery-card" href={`/share/${encodeURIComponent(gallery.slug)}`} key={gallery.slug}>
        <div className="public-gallery-cover">{gallery.cover_url ? <img src={gallery.cover_url} alt="" /> : <div className="public-gallery-cover-empty"><FileImage size={28} /></div>}<span><Globe2 size={13} /> PUBLIC</span></div>
        <h2>{gallery.title}</h2><p>{gallery.event_date ? new Date(`${gallery.event_date}T00:00:00`).toLocaleDateString('en', { month: 'long', day: 'numeric', year: 'numeric' }) : gallery.description || 'View this photo story'}</p>
      </a>)}</div>
      <p className="public-directory-note">Previews are watermarked. Downloads are disabled for public galleries.</p>
    </section>
  </main>
}

function Brand({ onClick }: { onClick?: () => void } = {}) {
  const content = <><div className="brand-mark"><span /><span /><span /></div><div className="brand-type"><span className="brand-parivaar">Parivaar</span><span className="brand-photography">Photography</span></div></>
  return onClick
    ? <button type="button" className="brand-lockup brand-button" onClick={onClick} aria-label="Return to the main gallery page">{content}</button>
    : <div className="brand-lockup">{content}</div>
}

function NavItem({ icon, label, active, onClick, count }: { icon: React.ReactNode; label: string; active: boolean; onClick: () => void; count?: number }) {
  return <button className={`side-link ${active ? 'active' : ''}`} onClick={onClick}>{icon}<span>{label}</span>{count !== undefined && <span className="nav-count">{count}</span>}</button>
}

function GalleryList({ galleries, storageStats, storageLoading, onSelect, onCreate, onUpload, onOpenShare, onPreview, onDelete }: {
  galleries: Gallery[]; storageStats: StorageStats | null; storageLoading: boolean; onSelect: (id: string) => void; onCreate: () => void; onUpload: () => void; onOpenShare: (slug: string) => void; onPreview: (slug: string) => void; onDelete: (gallery: Gallery) => void
}) {
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('All galleries')
  const [sizeGallery, setSizeGallery] = useState<Gallery | null>(null)
  const [today] = useState(() => new Intl.DateTimeFormat('en', { weekday: 'long', month: 'long', day: 'numeric' }).format(new Date()).toUpperCase())
  const visible = useMemo(() => galleries.filter((gallery) => {
    const matchesText = `${gallery.title} ${gallery.client_name ?? ''} ${gallery.event_date ?? ''}`.toLowerCase().includes(search.toLowerCase())
    return matchesText && (filter === 'All galleries' || gallery.status === filter.toLowerCase())
  }), [galleries, search, filter])
  const totalPhotos = galleries.reduce((total, gallery) => total + gallery.photo_count, 0)

  return <section className="page-content">
    <div className="welcome-strip"><div><div className="eyebrow">{today}</div><h1>Your stories, beautifully kept.</h1><p>A quiet place for the moments that matter.</p></div><div className="welcome-stats"><div className="welcome-stat"><span>IN YOUR COLLECTION</span><strong>{galleries.length.toString().padStart(2, '0')} <small>galleries</small></strong><div>{totalPhotos} photographs delivered</div></div><div className={`welcome-storage${storageStats && storageStats.availableBytes <= 20 * 1024 ** 3 ? ' low-space' : ''}`}><div className="welcome-storage-heading"><span>PHOTO DRIVE</span><HardDrive size={14} aria-hidden="true" /></div>{storageStats ? <><div className="welcome-storage-value"><strong>{formatDriveSpace(storageStats.usedBytes)}</strong><span>used</span></div><div className="welcome-storage-track" role="progressbar" aria-label="Photo drive space used" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(storagePercent(storageStats))}><span style={{ width: `${storagePercent(storageStats)}%` }} /></div><div className="welcome-storage-detail">{formatDriveSpace(storageStats.availableBytes)} available of {formatDriveSpace(storageStats.totalBytes)}</div></> : <div className="welcome-storage-unavailable">{storageLoading ? 'Checking drive space…' : 'Drive space unavailable'}</div>}</div></div></div>
    <div className="section-heading"><div><div className="eyebrow">THE COLLECTION</div><h2>Your galleries</h2></div><div className="heading-actions"><button className="button button-outline" onClick={() => onOpenShare('summer-in-the-hills')}><Eye size={16} /> View sample</button><button className="button button-outline" onClick={onUpload}><Upload size={16} /> Upload photos</button><button className="button button-dark" onClick={onCreate}><Plus size={17} /> Create gallery</button></div></div>
    <div className="gallery-toolbar"><label className="search-field"><Search size={16} /><input placeholder="Search galleries or clients" value={search} onChange={(event) => setSearch(event.target.value)} /></label><div className="filter-wrap"><Filter size={15} /><select aria-label="Filter galleries" value={filter} onChange={(event) => setFilter(event.target.value)}><option>All galleries</option><option value="published">Published</option><option value="draft">Draft</option><option value="archived">Archived</option></select><ChevronDown size={14} /></div><button className="view-toggle" aria-label="Grid view"><Grid2X2 size={17} /></button></div>
    {visible.length === 0 ? <div className="empty-state"><div className="empty-icon"><FolderHeart size={25} /></div><h3>{galleries.length ? 'No galleries match your search' : 'Your first story starts here'}</h3><p>{galleries.length ? 'Try another name or filter.' : 'Create a private gallery and make a little room for magic.'}</p>{!galleries.length && <button className="button button-dark" onClick={onCreate}><Plus size={16} /> Create your first gallery</button>}</div> :
      <div className="gallery-grid">{visible.map((gallery, index) => <GalleryCard key={gallery.id} gallery={gallery} index={index} onClick={() => onSelect(gallery.id)} onPreview={() => onPreview(gallery.slug)} onDelete={() => onDelete(gallery)} onShowSize={() => setSizeGallery(gallery)} />)}</div>}
    <div className="list-footnote"><span>Showing {visible.length} of {galleries.length} galleries</span><span>Made for memories <span className="footnote-heart">♥</span></span></div>
    {sizeGallery && <GallerySizeModal gallery={sizeGallery} onClose={() => setSizeGallery(null)} />}
  </section>
}

function GalleryCard({ gallery, index, onClick, onPreview, onDelete, onShowSize }: { gallery: Gallery; index: number; onClick: () => void; onPreview: () => void; onDelete: () => void; onShowSize: () => void }) {
  const cover = gallery.cover_url ?? demoPhotos[index % demoPhotos.length]
  const [menuOpen, setMenuOpen] = useState(false)
  return <article className="gallery-card">
    <button className="gallery-card-image" onClick={onClick} aria-label={`Edit ${gallery.title}`}><img src={cover} alt="" /><span className={`status-pill ${gallery.status}`}>{gallery.status === 'published' ? <><span className="status-dot" /> Live</> : gallery.status}</span><span className="photo-count"><FileImage size={13} /> {gallery.photo_count}</span></button>
    <div className="gallery-card-info">
      <button className="gallery-title" onClick={onClick}>{gallery.title}</button>
      <div className="card-menu-wrap">
        <button className="card-menu" onClick={() => setMenuOpen((open) => !open)} aria-label={`Actions for ${gallery.title}`} aria-expanded={menuOpen}><MoreHorizontal size={19} /></button>
        {menuOpen && <div className="card-menu-popover"><button type="button" onClick={() => { setMenuOpen(false); onClick() }}>Edit gallery</button><button type="button" onClick={() => { setMenuOpen(false); onPreview() }}>Preview gallery</button><button type="button" onClick={() => { setMenuOpen(false); onShowSize() }}>Total size</button><button type="button" className="danger" onClick={() => { setMenuOpen(false); onDelete() }}>Delete gallery</button></div>}
      </div>
      <div className="gallery-meta"><span>{gallery.client_name || 'No client assigned'}</span><i />{gallery.event_date ? new Date(`${gallery.event_date}T00:00:00`).toLocaleDateString('en', { month: 'short', day: 'numeric', year: 'numeric' }) : 'No date set'}</div>
    </div>
  </article>
}

function GalleryEditor({ gallery, onBack, onUpdate, onUpload, onShare, onDelete, onRefresh }: {
  gallery: Gallery; onBack: () => void; onUpdate: (patch: Record<string, unknown>) => Promise<void>; onUpload: () => void; onShare: () => void; onDelete: () => void; onRefresh: () => Promise<void>
}) {
  const [tab, setTab] = useState<'Photos' | 'Settings'>('Photos')
  const [viewingPhoto, setViewingPhoto] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [codeVisible, setCodeVisible] = useState(false)
  const [copied, setCopied] = useState(false)
  const [code, setCode] = useState('')
  const [photoError, setPhotoError] = useState('')
  const photos = gallery.photos ?? []
  const activePhoto = viewingPhoto === null ? null : photos[viewingPhoto]

  useEffect(() => {
    if (viewingPhoto === null) return
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setViewingPhoto(null)
      if (event.key === 'ArrowRight') setViewingPhoto((current) => current === null ? 0 : (current + 1) % photos.length)
      if (event.key === 'ArrowLeft') setViewingPhoto((current) => current === null ? 0 : (current - 1 + photos.length) % photos.length)
    }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [viewingPhoto, photos.length])

  const save = async (patch: Record<string, unknown>, message = 'Changes saved'): Promise<boolean> => {
    setBusy(true)
    setNotice('')
    setPhotoError('')
    try {
      await onUpdate(patch)
      setNotice(message)
      window.setTimeout(() => setNotice(''), 2600)
      return true
    } catch (cause) {
      setPhotoError(cause instanceof Error ? cause.message : 'Could not save gallery settings.')
      return false
    } finally { setBusy(false) }
  }

  const reorder = async (index: number, direction: -1 | 1) => {
    const next = [...photos]
    const target = index + direction
    if (target < 0 || target >= next.length) return
    ;[next[index], next[target]] = [next[target], next[index]]
    try {
      await api(`/api/galleries/${gallery.id}/photos/reorder`, { method: 'POST', body: JSON.stringify({ ids: next.map((photo) => photo.id) }) })
      await onRefresh()
    } catch (cause) { setPhotoError(cause instanceof Error ? cause.message : 'Could not reorder photos.') }
  }

  const removePhoto = async (photo: GalleryPhoto) => {
    if (!window.confirm('Delete this original and its preview? This cannot be undone.')) return
    try {
      await api(`/api/galleries/${gallery.id}/photos/${photo.id}`, { method: 'DELETE' })
      await onRefresh()
    } catch (cause) { setPhotoError(cause instanceof Error ? cause.message : 'Could not delete photo') }
  }

  const setCover = async (photo: GalleryPhoto) => {
    await save({ cover_photo_id: photo.id }, 'Cover photo updated')
    await onRefresh()
  }

  const copyShareLink = async () => {
    const url = `${window.location.origin}/share/${gallery.slug}`
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2500)
    } catch {
      window.prompt('Copy this private gallery link', url)
    }
  }

  return <section className="page-content editor-page">
    <button className="back-link" onClick={onBack}><ArrowLeft size={16} /> All galleries</button>
    <div className="editor-top"><div><div className="eyebrow">GALLERY WORKSPACE</div><h1>{gallery.title}</h1><div className="editor-byline">{gallery.client_name || 'Add a client'}<i />{gallery.photo_count} items<i /><span className={`status-text ${gallery.status}`}>{gallery.status}</span></div></div><div className="heading-actions"><button className="button button-outline" onClick={() => void save({ status: gallery.status === 'archived' ? 'draft' : 'archived' }, gallery.status === 'archived' ? 'Gallery restored' : 'Gallery archived')}><Archive size={15} /> {gallery.status === 'archived' ? 'Restore' : 'Archive'}</button><button className="button button-outline" onClick={onShare}><Eye size={16} /> Preview</button><button className="button button-dark" onClick={copyShareLink}><Copy size={15} /> {copied ? 'Link copied' : 'Copy link'}</button></div></div>
    <div className="editor-tabs"><button className={tab === 'Photos' ? 'selected' : ''} onClick={() => setTab('Photos')}>Media <span>{gallery.photo_count}</span></button><button className={tab === 'Settings' ? 'selected' : ''} onClick={() => setTab('Settings')}>Gallery settings</button><span className="editor-save">{busy ? 'Saving…' : notice || 'All changes saved'}</span></div>
    {tab === 'Photos' ? <>
      <div className="photo-toolbar"><div><h2>Your gallery media</h2><p>Photo previews are watermarked. Originals remain untouched.</p></div><button className="button button-dark" onClick={onUpload}><ImagePlus size={16} /> Add media</button></div>
      {photoError && <p className="inline-error" role="alert">{photoError}</p>}
      {photos.length ? <div className="editor-photo-grid">{photos.map((photo, index) => <div className="editor-photo" key={photo.id}><button type="button" className="editor-photo-open" onClick={() => setViewingPhoto(index)} aria-label={`View ${photo.original_name}`}>{photo.mime_type === 'video/mp4' ? <video src={photo.preview_url} preload="metadata" muted /> : <FadeImage src={photo.preview_url} alt={photo.original_name} />}<span className="media-kind">{photo.mime_type === 'video/mp4' ? 'VIDEO' : 'PREVIEW'}</span></button><div className="photo-actions"><button title="Move earlier" disabled={index === 0} onClick={() => reorder(index, -1)}><ArrowUp size={14} /></button><button title="Move later" disabled={index === photos.length - 1} onClick={() => reorder(index, 1)}><ArrowDown size={14} /></button>{photo.mime_type !== 'video/mp4' && <button title="Use as cover" onClick={() => setCover(photo)}><Check size={14} /></button>}<button title="Delete item" onClick={() => removePhoto(photo)}><X size={14} /></button></div><div className="editor-photo-name">{photo.original_name}</div></div>)}</div> :
        <div className="upload-empty"><div className="empty-icon"><ImagePlus size={25} /></div><h3>Make this gallery yours</h3><p>Drop in your edited photographs. We'll keep the originals safe and create watermarked previews for you.</p><button className="button button-dark" onClick={onUpload}><Upload size={16} /> Choose photos</button></div>}
    </> : <div className="settings-layout">
      <div className="settings-main">
        <section className="settings-card"><div className="settings-card-head"><div className="settings-icon"><FileImage size={17} /></div><div><h3>Gallery details</h3><p>The story behind this collection.</p></div></div>
          <label className="form-field">Gallery title<input key={`${gallery.id}-title`} defaultValue={gallery.title} onBlur={(event) => event.target.value !== gallery.title && save({ title: event.target.value })} /></label>
          <label className="form-field">Client name<input key={`${gallery.id}-client`} defaultValue={gallery.client_name ?? ''} placeholder="e.g. Maya & Arjun" onBlur={(event) => event.target.value !== (gallery.client_name ?? '') && save({ client_name: event.target.value })} /></label>
          <label className="form-field">Description<textarea key={`${gallery.id}-description`} defaultValue={gallery.description ?? ''} placeholder="A few words about this collection" rows={3} onBlur={(event) => event.target.value !== (gallery.description ?? '') && save({ description: event.target.value })} /></label>
          <label className="form-field">Event date<input type="date" key={`${gallery.id}-date`} defaultValue={gallery.event_date ?? ''} onBlur={(event) => event.target.value !== (gallery.event_date ?? '') && save({ event_date: event.target.value || null })} /></label>
        </section>
        <section className="settings-card"><div className="settings-card-head"><div className="settings-icon"><LockKeyhole size={17} /></div><div><h3>Privacy & access</h3><p>Keep this story just between you and your client.</p></div></div>
          <Toggle label="Publish gallery" detail="Published galleries can be viewed with the gallery link." checked={gallery.status === 'published'} onChange={(checked) => save({ status: checked ? 'published' : 'draft' })} />
          <Toggle label="Public gallery" detail={gallery.visibility === 'public' ? 'Anyone can find and view this published gallery at /galleries.' : 'Private galleries stay off the public gallery page.'} checked={gallery.visibility === 'public'} onChange={(checked) => save({ visibility: checked ? 'public' : 'private' })} />
          <label className="form-field">Client access code <span className="field-note">Required to unlock unwatermarked downloads</span><div className="password-field"><input type={codeVisible ? 'text' : 'password'} value={code} onChange={(event) => setCode(event.target.value)} placeholder={gallery.access_code_enabled ? '•••••••• (code is set)' : 'Set a private access code'} /><button type="button" className="icon-button" onClick={() => setCodeVisible(!codeVisible)} aria-label={codeVisible ? 'Hide access code' : 'Show access code'}>{codeVisible ? <EyeOff size={16} /> : <Eye size={16} />}</button></div></label>
          <div className="access-code-actions"><button className="text-button" disabled={!code} onClick={async () => { if (await save({ access_code: code }, 'Access code updated')) setCode('') }}>Save access code</button>{gallery.access_code_enabled && <button className="text-button remove-code" onClick={() => window.confirm('Remove this gallery access code? Original downloads will remain unavailable until a code is set.') && void save({ access_code: null }, 'Access code removed')}>Remove access code</button>}</div>
          <label className="form-field">Gallery expires on <span className="field-note">Leave empty for no expiration</span><input type="date" key={`${gallery.id}-expires`} defaultValue={gallery.expires_at?.slice(0, 10) ?? ''} onBlur={(event) => event.target.value !== (gallery.expires_at?.slice(0, 10) ?? '') && save({ expires_at: event.target.value || null })} /></label>
          <Toggle label="Allow downloads" detail={gallery.visibility === 'public' ? 'Public galleries are view only. Watermarked previews stay on.' : 'Originals are available after the client enters their access code.'} checked={gallery.visibility === 'public' ? false : gallery.downloads_enabled} disabled={gallery.visibility === 'public'} onChange={(checked) => save({ downloads_enabled: checked })} />
        </section>
        <section className="settings-card"><div className="settings-card-head"><div className="settings-icon"><Eye size={17} /></div><div><h3>Preview watermark</h3><p>Your originals are never altered.</p></div></div>
          <div className="watermark-logo-row"><div><strong>Studio logo</strong><span>{gallery.watermark_logo_enabled ? 'A custom logo is applied to previews.' : 'The Parivaar logo is applied by default.'}</span></div><label className="button button-outline logo-upload">{gallery.watermark_logo_enabled ? 'Replace logo' : 'Upload custom logo'}<input type="file" accept="image/png,image/jpeg,image/webp" onChange={async (event) => { const file = event.target.files?.[0]; if (!file) return; const form = new FormData(); form.append('logo', file); try { await api(`/api/galleries/${gallery.id}/watermark-logo`, { method: 'POST', body: form }); await onRefresh() } catch (cause) { setPhotoError(cause instanceof Error ? cause.message : 'Could not upload watermark logo') } event.target.value = '' }} /></label>{gallery.watermark_logo_enabled && <button className="text-button remove-logo" onClick={async () => { try { await api(`/api/galleries/${gallery.id}/watermark-logo`, { method: 'DELETE' }); await onRefresh() } catch (cause) { setPhotoError(cause instanceof Error ? cause.message : 'Could not restore default watermark') } }}>Use default</button>}</div>
          <div className="form-row"><div className="form-field">Position<span className="field-note">Bottom left on every preview</span></div><label className="form-field">Size<select key={`${gallery.id}-size`} defaultValue={gallery.watermark_size ?? 'medium'} onChange={(event) => save({ watermark_size: event.target.value })}><option value="small">Small</option><option value="medium">Medium</option><option value="large">Large</option></select></label></div>
          <label className="form-field">Opacity<select key={`${gallery.id}-opacity`} defaultValue={String(gallery.watermark_opacity ?? 0.32)} onChange={(event) => save({ watermark_opacity: Number(event.target.value) })}><option value="0.18">Subtle</option><option value="0.32">Balanced</option><option value="0.5">Visible</option></select></label>
        </section>
        <section className="settings-card danger-zone"><div><h3>Delete gallery</h3><p>This also permanently removes the original files.</p></div><button className="button button-danger" onClick={onDelete}>Delete gallery</button></section>
      </div>
      <aside className="settings-aside"><div className="share-card"><div className="eyebrow">CLIENT EXPERIENCE</div><div className="share-cover"><img src={gallery.cover_url ?? demoPhotos[0]} alt="" /><span className="cover-caption">{gallery.title}</span></div><p>{gallery.visibility === 'public' ? 'This gallery is listed for anyone to find and view.' : 'Share the private link to let your client view this gallery.'}</p><button className="button button-dark button-full" onClick={copyShareLink}><Copy size={15} /> {copied ? 'Link copied' : gallery.visibility === 'public' ? 'Copy gallery link' : 'Copy private link'}</button>{gallery.visibility === 'public' && <a className="preview-link" href="/galleries"><Globe2 size={14} /> View public gallery page</a>}<button className="preview-link" onClick={onShare}><Eye size={14} /> Preview client gallery</button><div className="share-url">{window.location.origin}/share/{gallery.slug}</div></div><div className="security-note"><ShieldCheck size={17} /><span><strong>{gallery.visibility === 'public' ? 'Watermarked previews' : 'Private by design'}</strong><br />Original files are never exposed by public URLs.</span></div></aside>
    </div>}
    {activePhoto && viewingPhoto !== null && <div className="lightbox editor-photo-lightbox" role="dialog" aria-modal="true" aria-label={`Media preview: ${activePhoto.original_name}`} onClick={(event) => event.target === event.currentTarget && setViewingPhoto(null)}><button className="lightbox-close" onClick={() => setViewingPhoto(null)} aria-label="Close preview"><X size={22} /></button>{photos.length > 1 && <><button className="lightbox-arrow previous" onClick={() => setViewingPhoto((viewingPhoto - 1 + photos.length) % photos.length)} aria-label="Previous item"><ChevronLeft size={25} /></button><button className="lightbox-arrow next" onClick={() => setViewingPhoto((viewingPhoto + 1) % photos.length)} aria-label="Next item"><ChevronRight size={25} /></button></>}<div className="lightbox-image-wrap">{activePhoto.mime_type === 'video/mp4' ? <video key={activePhoto.id} className="media-viewer-video" src={activePhoto.preview_url} controls playsInline /> : <FadeImage key={activePhoto.id} className="editor-viewer-image" src={activePhoto.preview_url} alt={activePhoto.original_name} />}</div><div className="lightbox-caption"><span>{String(viewingPhoto + 1).padStart(2, '0')} / {String(photos.length).padStart(2, '0')}</span><span>{activePhoto.original_name}</span></div></div>}
  </section>
}

function FadeImage({ src, alt, className = '', loading }: { src: string; alt: string; className?: string; loading?: 'eager' | 'lazy' }) {
  const [loaded, setLoaded] = useState(false)
  return <img className={`photo-fade-image${loaded ? ' is-loaded' : ''}${className ? ` ${className}` : ''}`} src={src} alt={alt} loading={loading} onLoad={() => setLoaded(true)} onError={() => setLoaded(true)} />
}

function Toggle({ label, detail, checked, onChange, disabled = false }: { label: string; detail: string; checked: boolean; onChange: (value: boolean) => void; disabled?: boolean }) {
  return <div className={`toggle-row${disabled ? ' is-disabled' : ''}`}><div><strong>{label}</strong><p>{detail}</p></div><button type="button" role="switch" aria-checked={checked} aria-disabled={disabled} disabled={disabled} className={`switch ${checked ? 'on' : ''}`} onClick={() => onChange(!checked)}><span /></button></div>
}

function CreateGalleryModal({ onClose, onCreate }: { onClose: () => void; onCreate: (input: Record<string, unknown>) => Promise<void> }) {
  const [title, setTitle] = useState('')
  const [client, setClient] = useState('')
  const [date, setDate] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!title.trim()) { setError('Give this gallery a title to continue.'); return }
    setBusy(true)
    try { await onCreate({ title: title.trim(), client_name: client.trim() || null, event_date: date || null }) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not create gallery'); setBusy(false) }
  }
  return <Modal onClose={onClose}><form onSubmit={submit} className="modal-body"><div className="modal-kicker"><FolderHeart size={16} /> NEW STORY</div><h2>Create a gallery</h2><p>Set the scene now. You can add photos and share it whenever it's ready.</p><label className="form-field">Gallery title<input autoFocus value={title} onChange={(event) => setTitle(event.target.value)} placeholder="e.g. Maya & Arjun — The Wedding" /></label><label className="form-field">Client name <span className="field-note">Optional</span><input value={client} onChange={(event) => setClient(event.target.value)} placeholder="Who is this collection for?" /></label><label className="form-field">Event date <span className="field-note">Optional</span><input type="date" value={date} onChange={(event) => setDate(event.target.value)} /></label>{error && <div className="inline-error" role="alert">{error}</div>}<div className="modal-actions"><button type="button" className="button button-outline" onClick={onClose}>Cancel</button><button className="button button-dark" disabled={busy}>{busy ? 'Creating…' : 'Create gallery'} <ArrowRight size={15} /></button></div></form></Modal>
}

function UploadModal({ gallery, onClose, onUpload }: { gallery: Gallery; onClose: () => void; onUpload: (id: string, files: File[], progress: (value: number) => void) => Promise<void> }) {
  const [files, setFiles] = useState<File[]>([])
  const [isDragging, setIsDragging] = useState(false)
  const [progress, setProgress] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [successCount, setSuccessCount] = useState<number | null>(null)
  const addFiles = (selection: FileList | null) => {
    if (!selection?.length) return
    setFiles((current) => [...current, ...Array.from(selection)])
    setError('')
  }
  const submit = async () => {
    if (!files.length) { setError('Choose at least one JPEG, PNG, WebP, or MP4 file.'); return }
    setBusy(true)
    setError('')
    try {
      await onUpload(gallery.id, files, setProgress)
      setSuccessCount(files.length)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Upload failed')
      setBusy(false)
    }
  }
  if (successCount !== null) return <Modal onClose={onClose}><div className="modal-body upload-success-state"><div className="upload-success-mark"><Check size={25} /></div><div className="modal-kicker">UPLOAD COMPLETE</div><h2>{successCount} {successCount === 1 ? 'item' : 'items'} uploaded</h2><p>Successfully added to {gallery.title}.</p><div className="modal-actions"><button className="button button-dark" onClick={onClose}>Done <ArrowRight size={15} /></button></div></div></Modal>
  return <Modal onClose={onClose}><div className="modal-body"><div className="modal-kicker"><ImagePlus size={16} /> ADD TO GALLERY</div><h2>Bring your media in</h2><p>{gallery.title} · Originals stay on your own server.</p><label className={`drop-zone${isDragging ? ' is-dragging' : ''}`} onDragEnter={(event) => { event.preventDefault(); if (!busy) setIsDragging(true) }} onDragOver={(event) => { event.preventDefault(); if (!busy) event.dataTransfer.dropEffect = 'copy' }} onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setIsDragging(false) }} onDrop={(event) => { event.preventDefault(); setIsDragging(false); if (!busy) addFiles(event.dataTransfer.files) }}><input type="file" accept="image/jpeg,image/png,image/webp,video/mp4,.mp4" multiple disabled={busy} onChange={(event) => { addFiles(event.currentTarget.files); event.currentTarget.value = '' }} /><div className="drop-icon"><Upload size={22} /></div><strong aria-live="polite">{files.length ? `${files.length} file${files.length === 1 ? '' : 's'} selected` : 'Choose photos or videos'}</strong><span>{files.length ? 'Choose more files to add to this selection.' : 'JPEG, PNG, WebP or MP4 · size limited by available server storage'}</span><span className="drop-choose">{files.length ? 'Browse more files' : 'Browse files'}</span></label>{files.length > 0 && <ul className="upload-file-list" aria-label="Selected media">{files.map((file, index) => <li key={`${file.name}-${file.size}-${file.lastModified}-${index}`}><span title={file.name}>{file.name}</span><button type="button" onClick={() => setFiles((current) => current.filter((_, itemIndex) => itemIndex !== index))} disabled={busy}>Remove</button></li>)}</ul>}{busy && <div className="progress-wrap"><div className="progress-label"><span>Uploading media and making previews</span><strong>{progress}%</strong></div><div className="progress-track"><span style={{ width: `${progress}%` }} /></div></div>}{error && <div className="inline-error" role="alert">{error}</div>}<div className="upload-privacy"><ShieldCheck size={15} /> Photo previews are watermarked; video originals remain untouched.</div><div className="modal-actions"><button type="button" className="button button-outline" onClick={onClose} disabled={busy}>Cancel</button><button className="button button-dark" onClick={submit} disabled={busy}>{busy ? 'Uploading…' : 'Upload media'} <ArrowUp size={15} /></button></div></div></Modal>
}

function GallerySizeModal({ gallery, onClose }: { gallery: Gallery; onClose: () => void }) {
  const [stats, setStats] = useState<GallerySizeStats | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    api<GallerySizeStats>(`/api/galleries/${encodeURIComponent(gallery.id)}/size`)
      .then((result) => { if (active) setStats(result) })
      .catch((cause: Error) => { if (active) setError(cause.message || 'Could not calculate this gallery size.') })
    return () => { active = false }
  }, [gallery.id])

  return <Modal onClose={onClose}><div className="modal-body"><div className="modal-kicker"><HardDrive size={15} /> GALLERY STORAGE</div><h2>Total size</h2><p>{gallery.title}</p>{error ? <div className="inline-error" role="alert">{error}</div> : stats ? <div className="gallery-size-list"><div className="gallery-size-row"><span>Original media</span><strong>{formatDriveSpace(stats.originalBytes)}</strong></div><div className="gallery-size-row"><span>Watermarked previews</span><strong>{formatDriveSpace(stats.previewBytes)}</strong></div><div className="gallery-size-row gallery-size-total"><span>Combined total</span><strong>{formatDriveSpace(stats.totalBytes)}</strong></div></div> : <p className="gallery-size-loading">Calculating file sizes…</p>}</div></Modal>
}

function Modal({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose()
    document.addEventListener('keydown', handleKey)
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', handleKey); document.body.style.overflow = '' }
  }, [onClose])
  return <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}><div className="modal" role="dialog" aria-modal="true">{children}<button className="modal-close" onClick={onClose} aria-label="Close dialog"><X size={18} /></button></div></div>
}

function Login({ onLogin, error: appError }: { onLogin: (username: string) => void; error: string }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    setBusy(true); setError('')
    try {
      const request = api<{ username: string }>('/api/auth/login', { method: 'POST', body: JSON.stringify({ username, password }) })
        .then((result) => ({ result }), (cause: unknown) => ({ cause }))
      const [outcome] = await Promise.all([request, new Promise<void>((resolve) => window.setTimeout(resolve, 2000))])
      if ('cause' in outcome) throw outcome.cause
      onLogin(outcome.result.username)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Sign in failed') }
    finally { setBusy(false) }
  }
  return <div className="login-screen"><div className="login-visual"><img className="login-background-image" src="/parivaar-login-background-v2.jpg" alt="" /><h2 className="login-studio-title"><span>Parivaar</span><span>Studio</span></h2><div className="login-visual-shade" /><Brand /><div className="login-quote"><span>FOR THE DAYS YOU'LL</span><h2>Remember<br />for a lifetime.</h2><p>Every story deserves a beautiful place to live.</p></div><div className="login-visual-credit">AN INDEPENDENT PHOTOGRAPHY STUDIO</div></div><div className="login-form-side"><div className="login-form-wrap"><Brand /><div className="eyebrow">WELCOME BACK</div><h1>Your studio,<br />just as you left it.</h1><p className="login-intro">Sign in to curate, share, and deliver your client galleries.</p>{busy && <div className="login-progress" role="status" aria-live="polite"><span className="login-progress-ring" aria-hidden="true" /><span><strong>Signing you in</strong><small>Preparing your studio…</small></span></div>}<form onSubmit={submit}><label className="form-field">Studio username<input autoComplete="username" value={username} onChange={(event) => setUsername(event.target.value)} required /></label><label className="form-field">Password<input type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required /></label>{(error || appError) && <div className="inline-error" role="alert">{error || appError}</div>}<button className="button button-dark button-full" disabled={busy}>{busy ? 'Signing in…' : 'Sign in to your studio'} {!busy && <ArrowRight size={16} />}</button></form><div className="login-foot"><ShieldCheck size={15} /> Your photographs stay on your server.</div></div><div className="login-copyright">© 2026 PARIVAAR PHOTOGRAPHY · MADE WITH CARE</div></div></div>
}

function ClientGallery({ slug, preview }: { slug: string; preview: boolean }) {
  const [data, setData] = useState<PublicGallery | null>(null)
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [lightbox, setLightbox] = useState<number | null>(null)
  const [zoomed, setZoomed] = useState(false)
  const [requireDownloadCode, setRequireDownloadCode] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [downloadState, setDownloadState] = useState<{ phase: 'starting' | 'preparing' | 'downloading' | 'success'; loaded: number; total: number | null } | null>(null)
  const downloadHideTimer = useRef<number | null>(null)
  const downloadStartTimer = useRef<number | null>(null)
  const pendingDownloadPhotoId = useRef<string | null>(null)
  const apiUrl = `/api/share/${encodeURIComponent(slug)}${preview ? '?preview=1' : ''}`

  useEffect(() => () => {
    if (downloadHideTimer.current !== null) window.clearTimeout(downloadHideTimer.current)
    if (downloadStartTimer.current !== null) window.clearTimeout(downloadStartTimer.current)
  }, [])

  const [welcomeComplete, setWelcomeComplete] = useState(false)

  useEffect(() => {
    const timer = window.setTimeout(() => setWelcomeComplete(true), 5000)
    return () => window.clearTimeout(timer)
  }, [])

  useEffect(() => {
    let active = true
    api<PublicGallery>(apiUrl)
      .then((gallery) => { if (active) setData(gallery) })
      .catch((cause: Error) => { if (active) setError(cause.message || 'This gallery is unavailable.') })
    return () => { active = false }
  }, [apiUrl])

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (lightbox === null || !data) return
      if (event.key === 'Escape') setLightbox(null)
      if (event.key.toLowerCase() === 'z') setZoomed((current) => !current)
      if (event.key === 'ArrowRight') { setZoomed(false); setLightbox((current) => current === null ? 0 : (current + 1) % data.photos.length) }
      if (event.key === 'ArrowLeft') { setZoomed(false); setLightbox((current) => current === null ? 0 : (current - 1 + data.photos.length) % data.photos.length) }
    }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [lightbox, data])

  const unlock = async (event: React.FormEvent) => {
    event.preventDefault(); setSubmitting(true); setError('')
    try {
      await api(`/api/share/${encodeURIComponent(slug)}/access`, { method: 'POST', body: JSON.stringify({ code }) })
      setCode('')
      const unlockedGallery = await api<PublicGallery>(apiUrl)
      setRequireDownloadCode(false)
      setData(unlockedGallery)
      const photoId = pendingDownloadPhotoId.current
      pendingDownloadPhotoId.current = null
      if (downloadHideTimer.current !== null) window.clearTimeout(downloadHideTimer.current)
      if (downloadStartTimer.current !== null) window.clearTimeout(downloadStartTimer.current)
      setDownloadState({ phase: 'starting', loaded: 0, total: null })
      downloadStartTimer.current = window.setTimeout(() => {
        setDownloadState(null)
        void download(photoId ?? undefined, unlockedGallery)
      }, 2000)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'That code didn’t work. Please try again.') }
    finally { setSubmitting(false) }
  }

  const download = async (photoId?: string, galleryOverride?: PublicGallery) => {
    const gallery = galleryOverride ?? data
    if (!gallery) return
    if (!gallery.downloads_enabled) { setError('Downloads have been turned off for this gallery.'); return }
    if (gallery.downloads_locked) {
      pendingDownloadPhotoId.current = photoId ?? null
      setRequireDownloadCode(true)
      return
    }
    const url = photoId ? `/api/share/${slug}/download/${photoId}` : `/api/share/${slug}/download.zip`
    if (downloadHideTimer.current !== null) window.clearTimeout(downloadHideTimer.current)
    setDownloadState({ phase: 'preparing', loaded: 0, total: null })
    try {
      const response = await fetch(url)
      if (response.status === 401) { setDownloadState(null); setRequireDownloadCode(true); return }
      if (!response.ok) {
        const payload = await response.json().catch(() => ({})) as { error?: string }
        throw new Error(payload.error || 'The download could not be prepared. Please try again.')
      }
      const contentLength = Number(response.headers.get('content-length'))
      const total = Number.isFinite(contentLength) && contentLength > 0 ? contentLength : null
      const chunks: Uint8Array[] = []
      let loaded = 0
      setDownloadState({ phase: 'downloading', loaded: 0, total })
      if (response.body) {
        const reader = response.body.getReader()
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          if (!value) continue
          chunks.push(value)
          loaded += value.byteLength
          setDownloadState({ phase: 'downloading', loaded, total })
        }
      } else {
        const fallback = await response.blob()
        chunks.push(new Uint8Array(await fallback.arrayBuffer()))
        loaded = fallback.size
        setDownloadState({ phase: 'downloading', loaded, total: total ?? loaded })
      }
      const blob = new Blob(chunks as BlobPart[], { type: response.headers.get('content-type') || 'application/octet-stream' })
      const link = document.createElement('a')
      const objectUrl = URL.createObjectURL(blob)
      link.href = objectUrl
      const disposition = response.headers.get('content-disposition') || ''
      const encodedName = disposition.match(/filename\*=UTF-8''([^;]+)/i)?.[1]
      link.download = encodedName ? decodeURIComponent(encodedName) : photoId ? `parivaar-photo-${photoId}` : `${gallery.title.replace(/[^\w-]+/g, '-')}.zip`
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000)
      setDownloadState({ phase: 'success', loaded, total: total ?? loaded })
      downloadHideTimer.current = window.setTimeout(() => setDownloadState(null), 8000)
    } catch (cause) { setDownloadState(null); setError(cause instanceof Error ? cause.message : 'Download failed.') }
  }

  if (!data && error) return <div className="client-error"><Brand /><h1>This gallery isn't available</h1><p>{error || 'The link may have expired or may no longer be active.'}</p></div>
  if (!data || !welcomeComplete) return <main className="client-welcome" role="status" aria-live="polite"><div className="client-welcome-content"><Brand /><span className="client-welcome-eyebrow">A PRIVATE COLLECTION, PREPARED FOR YOU</span><h1>Welcome to <em>Parivaar</em></h1><p className="client-welcome-thanks">Thank you for letting us be part of your special day. We hope these photographs bring every beautiful moment back to life.</p><div className="client-welcome-loader" aria-label="Preparing your gallery"><span /></div><span className="client-welcome-caption">Preparing your photographs</span></div></main>
  if (!data) return <div className="client-error"><Brand /><h1>This gallery isn't available</h1><p>{error || 'The link may have expired or may no longer be active.'}</p></div>

  const photos = data.photos.map((photo, index) => {
    const previewSrc = photo.src || photo.preview_url || demoPhotos[index % demoPhotos.length]
    return {
      ...photo,
      src: previewSrc,
      full_src: data.preview_mode ? photo.preview_url || previewSrc : photo.full_url || previewSrc,
    }
  })
  const activePhoto = lightbox === null ? null : photos[lightbox]
  return <div className="client-page">
    {data.preview_mode && <div className="client-preview-banner"><Eye size={14} /> Photographer preview <span>Only you can see this unpublished client view.</span></div>}
    <header className="client-header">{data.visibility === 'public' ? <Brand /> : <Brand onClick={() => window.location.assign('/')} />}<div className="client-header-center"><span>A PHOTO STORY FOR</span><strong>{data.client_name || 'You'}</strong></div><div className="client-header-right">{data.visibility === 'public' && <span className="client-secure"><ShieldCheck size={15} /> Public collection</span>}{data.visibility !== 'public' && <span className="client-secure"><ShieldCheck size={15} /> Private collection</span>}{data.downloads_enabled && <button className="client-download" onClick={() => download()}><Download size={15} /> Download all</button>}</div></header>
    {downloadState && <div className={`client-download-status client-download-status--${downloadState.phase}`} role="status" aria-live="polite">
      <div className="client-download-status__icon">{downloadState.phase === 'success' ? <Check size={18} /> : <Download size={17} />}</div>
      <div className="client-download-status__content">
        <strong>{downloadState.phase === 'starting' ? 'Starting download…' : downloadState.phase === 'preparing' ? 'Preparing your download…' : downloadState.phase === 'success' ? 'Your photos are downloaded' : 'Downloading your photos'}</strong>
        <span>{downloadState.phase === 'starting' ? 'Your download will begin in a moment.' : downloadState.phase === 'preparing' ? 'Getting your gallery ready' : downloadState.phase === 'success' ? 'Your download is ready. Check your downloads folder.' : downloadState.total ? `${Math.min(100, Math.round(downloadState.loaded / downloadState.total * 100))}% · ${formatDriveSpace(Math.max(0, downloadState.total - downloadState.loaded))} remaining` : `${formatDriveSpace(downloadState.loaded)} downloaded`}</span>
        {downloadState.phase !== 'success' && downloadState.phase !== 'starting' && <div className="client-download-status__track" role="progressbar" aria-label="Photo download progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={downloadState.phase === 'downloading' && downloadState.total ? Math.min(100, Math.round(downloadState.loaded / downloadState.total * 100)) : undefined}><span className={downloadState.phase === 'preparing' || !downloadState.total ? 'is-indeterminate' : ''} style={downloadState.phase === 'downloading' && downloadState.total ? { width: `${Math.min(100, downloadState.loaded / downloadState.total * 100)}%` } : undefined} /></div>}
      </div>
    </div>}
    <section className="client-hero" style={{ backgroundImage: `linear-gradient(180deg,rgba(17,18,16,.12),rgba(17,18,16,.16) 38%,rgba(17,18,16,.62)),url("${data.cover_url || photos.find((photo) => photo.mime_type !== 'video/mp4')?.src || demoPhotos[0]}")` }}>
      <div className="client-hero-caption"><div className="eyebrow">A COLLECTION BY PARIVAAR Photography</div><h1>{data.title}</h1><p>{data.event_date ? new Date(`${data.event_date}T00:00:00`).toLocaleDateString('en', { month: 'long', day: 'numeric', year: 'numeric' }) : data.description || 'The little moments that become everything.'}</p><a href="#collection" className="hero-scroll">EXPLORE THE COLLECTION <ArrowDown size={14} /></a></div>
    </section>
    <section className="client-collection" id="collection">
      {error && <div className="client-feedback" role="status">{error}<button onClick={() => setError('')} aria-label="Dismiss"><X size={15} /></button></div>}
      {photos.length ? <div className="client-photo-grid">{photos.map((photo, index) => <button className={`client-photo tile-${index % 6}`} key={photo.id} onClick={() => { setZoomed(false); setLightbox(index) }}>{photo.mime_type === 'video/mp4' ? <video src={photo.src} preload="metadata" muted playsInline /> : <FadeImage src={photo.src} alt={`Gallery item ${index + 1}`} loading={index > 2 ? 'lazy' : 'eager'} />}{photo.mime_type === 'video/mp4' && <span className="video-badge">VIDEO</span>}{photo.demo && <span className="client-watermark" />}<span className="photo-open"><Eye size={16} /></span></button>)}</div> : <div className="upload-empty"><FileImage size={28} /><h3>Your collection is being prepared</h3><p>There aren't any photographs or videos in this gallery just yet.</p></div>}
    </section>
    <footer className="client-footer"><div className="client-footer-top">{data.visibility === 'public' ? <Brand /> : <Brand onClick={() => window.location.assign('/')} />}<span>Photographed with care. Delivered with love.</span><button className="back-to-top" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}>BACK TO TOP <ArrowUp size={13} /></button></div><p className="client-footer-notice">Previews are watermarked to protect the originals.<br />{data.downloads_enabled ? 'Unwatermarked downloads are available.' : 'Downloads are disabled for this collection.'}</p></footer>
    {activePhoto && lightbox !== null && <div className="lightbox" role="dialog" aria-modal="true" aria-label="Gallery media viewer"><button className="lightbox-close" onClick={() => setLightbox(null)} aria-label="Close preview"><X size={22} /></button><button className="lightbox-arrow previous" onClick={() => { setZoomed(false); setLightbox((lightbox - 1 + photos.length) % photos.length) }} aria-label="Previous item"><ChevronLeft size={25} /></button><div className="lightbox-image-wrap">{activePhoto.mime_type === 'video/mp4' ? <video key={activePhoto.id} className="media-viewer-video" src={activePhoto.full_src} controls autoPlay playsInline /> : <><FadeImage key={activePhoto.id} className={zoomed ? 'is-zoomed' : ''} src={activePhoto.full_src} alt={`Gallery photograph ${lightbox + 1}`} />{activePhoto.demo && <span className="lightbox-watermark" />}</>}</div><button className="lightbox-arrow next" onClick={() => { setZoomed(false); setLightbox((lightbox + 1) % photos.length) }} aria-label="Next item"><ChevronRight size={25} /></button><div className="lightbox-caption"><span>{String(lightbox + 1).padStart(2, '0')} / {String(photos.length).padStart(2, '0')}</span>{activePhoto.mime_type !== 'video/mp4' && <button className="zoom-toggle" onClick={() => setZoomed((current) => !current)} aria-label={zoomed ? 'Zoom out' : 'Zoom in'}>{zoomed ? <ZoomOut size={15} /> : <ZoomIn size={15} />} {zoomed ? 'Zoom out' : 'Zoom in'}</button>}{data.downloads_enabled && <button onClick={() => download(activePhoto.id)}><Download size={15} /> Download original</button>}</div></div>}
    {requireDownloadCode && <div className="modal-backdrop download-gate-backdrop"><div className="modal download-gate" role="dialog" aria-modal="true"><button className="modal-close" onClick={() => setRequireDownloadCode(false)} aria-label="Close"><X size={18} /></button><div className="modal-body"><div className="access-lock"><KeyRound size={21} /></div><div className="eyebrow">ORIGINAL DOWNLOADS</div><h2>{data.access_code_enabled ? 'Unlock your photographs' : 'Downloads are being prepared'}</h2><p>{data.access_code_enabled ? 'Enter your gallery code to unlock unwatermarked originals. Previews remain watermarked to protect the photographer’s work.' : 'The photographer has not set up a secure gallery code for original downloads yet. Please check back soon.'}</p>{data.access_code_enabled && <form onSubmit={unlock}><label className="form-field">Gallery access code<input autoFocus type="password" value={code} onChange={(event) => setCode(event.target.value)} placeholder="Your private code" /></label>{error && <div className="inline-error" role="alert">{error}</div>}<div className="modal-actions"><button type="button" className="button button-outline" onClick={() => setRequireDownloadCode(false)}>Not now</button><button className="button button-dark" disabled={submitting}>{submitting ? 'Checking…' : 'Unlock downloads'} <ArrowRight size={15} /></button></div></form>}{!data.access_code_enabled && <div className="modal-actions"><button className="button button-dark" onClick={() => setRequireDownloadCode(false)}>Got it</button></div>}</div></div></div>}
  </div>
}

function UploadsView({ galleries, onUpload }: { galleries: Gallery[]; onUpload: (id: string) => void }) {
  return <section className="page-content"><div className="eyebrow">YOUR WORKFLOW</div><h1 className="simple-page-title">Uploads</h1><p className="simple-page-intro">Choose a gallery to add photographs. Uploads are stored on your configured server volume.</p>{galleries.length ? <div className="workflow-list">{galleries.map((gallery) => <div className="workflow-row" key={gallery.id}><div className="workflow-thumbnail"><img src={gallery.cover_url ?? demoPhotos[1]} alt="" /></div><div className="workflow-copy"><strong>{gallery.title}</strong><span>{gallery.photo_count} photos · {gallery.client_name || 'No client assigned'}</span></div><button className="button button-outline" onClick={() => onUpload(gallery.id)}><Upload size={15} /> Add photos</button></div>)}</div> : <div className="empty-state"><h3>Create a gallery first</h3><p>Your uploads are organized inside a gallery.</p></div>}</section>
}

function ClientsView({ galleries, onOpen }: { galleries: Gallery[]; onOpen: (id: string) => void }) {
  const clients = Array.from(new Map(galleries.filter((gallery) => gallery.client_name).map((gallery) => [gallery.client_name!, gallery])).values())
  return <section className="page-content"><div className="eyebrow">THE PEOPLE IN YOUR STORIES</div><h1 className="simple-page-title">Clients</h1><p className="simple-page-intro">A simple view of the people and moments in your collections.</p>{clients.length ? <div className="client-list">{clients.map((gallery) => <button className="client-row" key={gallery.id} onClick={() => onOpen(gallery.id)}><div className="client-avatar">{gallery.client_name?.charAt(0)}</div><div><strong>{gallery.client_name}</strong><span>{galleries.filter((item) => item.client_name === gallery.client_name).length} collection(s)</span></div><ArrowRight size={16} /></button>)}</div> : <div className="empty-state"><div className="empty-icon"><Users size={24} /></div><h3>Your client stories will appear here</h3><p>Start by creating a gallery and adding a client name.</p></div>}</section>
}

function SettingsView({ username }: { username: string | null }) {
  return <section className="page-content"><div className="eyebrow">THE LITTLE DETAILS</div><h1 className="simple-page-title">Studio settings</h1><p className="simple-page-intro">Your account is managed securely by your server administrator.</p><div className="settings-card account-settings"><div className="settings-card-head"><div className="settings-icon"><ShieldCheck size={18} /></div><div><h3>Account & security</h3><p>Private studio access, configured on your server.</p></div></div><div className="account-row"><span>Studio username</span><strong>{username}</strong></div><div className="account-row"><span>Session security</span><strong>HttpOnly · SameSite · server-side</strong></div><div className="account-row"><span>Image storage</span><strong>Configured by your administrator</strong></div></div><div className="settings-card account-settings"><div className="settings-card-head"><div className="settings-icon"><SlidersHorizontal size={18} /></div><div><h3>Helpful to know</h3><p>ParivaarCloud keeps originals on your own server and never stores image binaries in the database.</p></div></div><div className="security-note"><ShieldCheck size={17} /><span>Encrypted passwords, expiring sessions, protected original downloads, and private storage paths.</span></div></div></section>
}

export default App
