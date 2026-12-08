export interface GallerySizeStats {
  originalBytes: number
  previewBytes: number
  totalBytes: number
}

export interface StorageStats {
  totalBytes: number
  usedBytes: number
  availableBytes: number
}

export interface GalleryPhoto {
  id: string
  original_name: string
  preview_url: string
  mime_type: string
  width: number
  height: number
  created_at?: string
  demo?: boolean
}

export interface Gallery {
  id: string
  slug: string
  title: string
  client_name: string | null
  description: string | null
  event_date: string | null
  status: 'draft' | 'published' | 'archived'
  visibility: 'private' | 'public'
  photo_count: number
  cover_url: string | null
  cover_photo_id: string | null
  access_code_enabled: boolean
  downloads_enabled: boolean
  expires_at: string | null
  watermark_text: string
  watermark_position: 'bottom-left'
  watermark_opacity: number
  watermark_size: 'small' | 'medium' | 'large'
  watermark_logo_enabled: boolean
  created_at: string
  updated_at: string
  is_demo?: boolean
  photos?: GalleryPhoto[]
}

export interface PublicGallery {
  slug: string
  title: string
  client_name: string | null
  description: string | null
  event_date: string | null
  cover_url: string | null
  watermark_text: string
  visibility?: 'private' | 'public'
  downloads_enabled: boolean
  downloads_locked: boolean
  access_code_enabled: boolean
  preview_mode?: boolean
  photos: Array<{
    id: string
    src?: string
    preview_url?: string
    full_url?: string
    width: number
    height: number
    demo?: boolean
    mime_type?: string
  }>
}

export interface PublicGalleryCard {
  slug: string
  title: string
  description: string | null
  event_date: string | null
  cover_url: string | null
}
