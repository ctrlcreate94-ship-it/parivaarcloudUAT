interface RequestOptions extends RequestInit {
  body?: BodyInit | null
}

export async function api<T = void>(url: string, options: RequestOptions = {}): Promise<T> {
  const headers = new Headers(options.headers)
  if (options.body && !(options.body instanceof FormData)) headers.set('Content-Type', 'application/json')
  if (options.method && options.method !== 'GET') headers.set('X-Requested-With', 'parivaarcloud')
  const response = await fetch(url, { ...options, headers, credentials: 'same-origin' })
  const payload = await response.json().catch(() => ({})) as { error?: string }
  if (!response.ok) throw new Error(payload.error || `Request failed (${response.status})`)
  return payload as T
}

export function uploadPhotos(
  galleryId: string,
  files: FileList,
  onProgress: (progress: number) => void,
): Promise<import('./types').Gallery> {
  const batchSize = 10
  const selected = Array.from(files)
  const totalBytes = selected.reduce((total, file) => total + file.size, 0)
  let uploadedBytes = 0
  let latestGallery: import('./types').Gallery | undefined

  const uploadBatch = (batch: File[]): Promise<import('./types').Gallery> => new Promise((resolve, reject) => {
    const form = new FormData()
    batch.forEach((file) => form.append('photos', file))
    const xhr = new XMLHttpRequest()
    xhr.open('POST', `/api/galleries/${encodeURIComponent(galleryId)}/photos`)
    xhr.withCredentials = true
    xhr.setRequestHeader('X-Requested-With', 'parivaarcloud')
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        const batchBytes = batch.reduce((total, file) => total + file.size, 0)
        const batchProgress = event.total ? event.loaded / event.total : 0
        onProgress(Math.round(((uploadedBytes + batchBytes * batchProgress) / totalBytes) * 100))
      }
    }
    xhr.onload = () => {
      let payload: { error?: string }
      try { payload = JSON.parse(xhr.responseText) as { error?: string } }
      catch { reject(new Error('The server returned an invalid upload response.')); return }
      if (xhr.status < 200 || xhr.status >= 300) reject(new Error(payload.error || `Upload failed (${xhr.status})`))
      else {
        uploadedBytes += batch.reduce((total, file) => total + file.size, 0)
        onProgress(Math.round((uploadedBytes / totalBytes) * 100))
        resolve(payload as import('./types').Gallery)
      }
    }
    xhr.onerror = () => reject(new Error('The upload connection failed. Check your connection and try again.'))
    xhr.onabort = () => reject(new Error('The upload was cancelled.'))
    xhr.send(form)
  })

  return (async () => {
    for (let index = 0; index < selected.length; index += batchSize) {
      latestGallery = await uploadBatch(selected.slice(index, index + batchSize))
    }
    if (!latestGallery) throw new Error('Choose at least one photo to upload.')
    return latestGallery
  })()
}
