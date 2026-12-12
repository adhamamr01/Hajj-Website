import axios from 'axios'

// Admin calls are separate from the public client on purpose: they send the admin
// key, and nothing here is ever cached (every call goes to the network).
const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL ?? '/api',
})

export interface AdminArticleSummary {
  id: number
  titleEn: string | null
  titleAr: string | null
  status: 'DRAFT' | 'PUBLISHED'
  createdAt: string
  updatedAt: string
  publishedAt: string | null
  linkToken: string | null
}

export interface AdminArticle extends AdminArticleSummary {
  summaryEn: string | null
  summaryAr: string | null
  bodyEn: string | null
  bodyAr: string | null
}

export interface AdminLink {
  type: string
  key: string
  token: string
  createdAt: string
}

/** The editable text of an article; always strings (empty = not written yet). */
export interface ArticleFields {
  titleEn: string
  titleAr: string
  summaryEn: string
  summaryAr: string
  bodyEn: string
  bodyAr: string
}

/** A translated text; quotations = how many were left in the original language. */
export interface Translation {
  title: string
  summary: string
  body: string
  quotations: number
}

/** The backend refused the admin key (401/403). */
export class AdminAuthError extends Error {
  constructor() {
    super('Admin key not accepted')
  }
}

async function call<T>(
  key: string,
  method: 'get' | 'post' | 'put' | 'delete',
  url: string,
  data?: unknown,
  headers: Record<string, string> = {},
): Promise<T> {
  try {
    const res = await api.request<T>({ method, url, data, headers: { ...headers, 'X-Admin-Key': key } })
    return res.data
  } catch (err) {
    const status = (err as { response?: { status?: number } })?.response?.status
    if (status === 401 || status === 403) throw new AdminAuthError()
    throw err
  }
}

/** A readable message for a failed admin call (the backend's own message when it sent one). */
export function errorMessage(err: unknown): string {
  const res = (err as { response?: { status?: number; data?: { error?: string } } })?.response
  if (res?.status === 429) return 'Too many requests — wait a minute and try again.'
  if (res?.data?.error) return res.data.error
  return 'Something went wrong. Check the connection and try again.'
}

/** Like errorMessage, with a clearer message when the server has no image storage configured. */
export function uploadErrorMessage(err: unknown): string {
  const status = (err as { response?: { status?: number } })?.response?.status
  if (status === 503) return "Image uploads aren't set up on the server yet."
  return errorMessage(err)
}

/** Like errorMessage, but a 429 can also be the daily translation limit, which the server's own message explains. */
export function translateErrorMessage(err: unknown): string {
  const data = (err as { response?: { data?: { error?: string } } })?.response?.data
  return data?.error ?? errorMessage(err)
}

/** Translates a text into the other language. Nothing is saved. */
export const translateText = (key: string, from: 'en' | 'ar', text: { title: string; summary: string; body: string }) =>
  call<Translation>(key, 'post', '/admin/translate', { from, ...text })

/** Uploads an image (already resized) and resolves to its public address. */
export const uploadImage = async (key: string, image: Blob): Promise<string> =>
  (await call<{ url: string }>(key, 'post', '/admin/images', image, { 'Content-Type': image.type })).url

export const listArticles = (key: string) => call<AdminArticleSummary[]>(key, 'get', '/admin/articles')
export const getArticle = (key: string, id: number) => call<AdminArticle>(key, 'get', `/admin/articles/${id}`)
export const createArticle = (key: string, fields: ArticleFields) => call<AdminArticle>(key, 'post', '/admin/articles', fields)
export const updateArticle = (key: string, id: number, fields: ArticleFields) =>
  call<AdminArticle>(key, 'put', `/admin/articles/${id}`, fields)
export const deleteArticle = (key: string, id: number) => call<void>(key, 'delete', `/admin/articles/${id}`)
export const publishArticle = (key: string, id: number) => call<AdminArticle>(key, 'post', `/admin/articles/${id}/publish`)
export const unpublishArticle = (key: string, id: number) => call<AdminArticle>(key, 'post', `/admin/articles/${id}/unpublish`)
export const listLinks = (key: string) => call<AdminLink[]>(key, 'get', '/admin/links')
export const resetLink = (key: string, type: 'PAGE' | 'ARTICLE', target: string | number) =>
  call<AdminLink>(key, 'post', `/admin/links/${type}/${target}/reset`)
