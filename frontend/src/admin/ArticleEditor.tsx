import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, Bold, Heading2, Image as ImageIcon, Italic, Keyboard, Languages, Link2, List } from 'lucide-react'
import ArticleView from '../components/ArticleView'
import type { Locale } from '../i18n/translations'
import ConfirmDialog from './ConfirmDialog'
import { prepareImage } from './imageTools'
import { applyMarkdown, insertImage, insertWords, type MarkdownAction } from './markdownTools'
import PreviewFrame from './PreviewFrame'
import YamliPad from './YamliPad'
import {
  AdminAuthError, createArticle, errorMessage, getArticle, publishArticle, translateErrorMessage, translateText, unpublishArticle, updateArticle,
  uploadErrorMessage, uploadImage,
  type AdminArticle, type ArticleFields,
} from './adminApi'

const EMPTY: ArticleFields = { titleEn: '', titleAr: '', summaryEn: '', summaryAr: '', bodyEn: '', bodyAr: '' }

const fieldsOf = (a: AdminArticle): ArticleFields => ({
  titleEn: a.titleEn ?? '',
  titleAr: a.titleAr ?? '',
  summaryEn: a.summaryEn ?? '',
  summaryAr: a.summaryAr ?? '',
  bodyEn: a.bodyEn ?? '',
  bodyAr: a.bodyAr ?? '',
})

const REQUIRED: [keyof ArticleFields, string][] = [
  ['titleEn', 'English title'],
  ['summaryEn', 'English summary'],
  ['bodyEn', 'English body'],
  ['titleAr', 'Arabic title'],
  ['summaryAr', 'Arabic summary'],
  ['bodyAr', 'Arabic body'],
]

/** Names of the required fields that are still blank, e.g. "Arabic summary". */
export function missingFields(f: ArticleFields): string[] {
  return REQUIRED.filter(([key]) => f[key].trim() === '').map(([, label]) => label)
}

const sameFields = (a: ArticleFields, b: ArticleFields) => REQUIRED.every(([key]) => a[key] === b[key])

/** The form's field names per language. */
const FIELDS = {
  en: { title: 'titleEn', summary: 'summaryEn', body: 'bodyEn' },
  ar: { title: 'titleAr', summary: 'summaryAr', body: 'bodyAr' },
} as const
const PARTS = ['title', 'summary', 'body'] as const
const LANGUAGE_NAMES = { en: 'English', ar: 'Arabic' }
const otherLocale = (l: Locale): Locale => (l === 'en' ? 'ar' : 'en')

const isBlank = (s: string) => s.trim() === ''

/** A machine translation the owner has not reviewed yet. */
interface Review {
  quotations: number
  /** The fields as translated, and as they were before (for Undo). */
  translated: Partial<ArticleFields>
  before: Partial<ArticleFields>
}

const PHONE_WIDTH = 390
const COMPUTER_WIDTH = 1280

interface Meta {
  id: number | null
  status: 'DRAFT' | 'PUBLISHED'
  publishedAt: string | null
}

interface Props {
  adminKey: string
  /** null = a new article that has not been saved yet. */
  articleId: number | null
  /** Called with the server's copy after every successful save, publish or unpublish. */
  onSaved: (article: AdminArticle) => void
  onBack: () => void
  onAuthError: () => void
}

/** Screen 2: write an article, with both languages side by side or one language beside a live preview. */
export default function ArticleEditor({ adminKey, articleId, onSaved, onBack, onAuthError }: Props) {
  const [form, setForm] = useState<ArticleFields>(EMPTY)
  const [saved, setSaved] = useState<ArticleFields>(EMPTY)
  const [meta, setMeta] = useState<Meta>({ id: articleId, status: 'DRAFT', publishedAt: null })
  const [loading, setLoading] = useState(articleId !== null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [previewing, setPreviewing] = useState(false)
  const [previewLocale, setPreviewLocale] = useState<Locale>('en')
  const [previewWidth, setPreviewWidth] = useState(PHONE_WIDTH)
  const [comparing, setComparing] = useState(false)
  const [confirmLeave, setConfirmLeave] = useState(false)
  const [confirmTranslate, setConfirmTranslate] = useState<Locale | null>(null)
  const [translatingTo, setTranslatingTo] = useState<Locale | null>(null)
  const [reviews, setReviews] = useState<Partial<Record<Locale, Review>>>({})
  const [uploads, setUploads] = useState(0)
  const [loadTick, setLoadTick] = useState(0)

  useEffect(() => {
    if (articleId === null) return
    let cancelled = false
    setLoading(true)
    setLoadError(null)
    getArticle(adminKey, articleId)
      .then((a) => {
        if (cancelled) return
        setForm(fieldsOf(a))
        setSaved(fieldsOf(a))
        setMeta({ id: a.id, status: a.status, publishedAt: a.publishedAt })
      })
      .catch((err) => {
        if (cancelled) return
        if (err instanceof AdminAuthError) onAuthError()
        else setLoadError(errorMessage(err))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [adminKey, articleId, loadTick]) // eslint-disable-line react-hooks/exhaustive-deps

  const dirty = !sameFields(form, saved)
  const missing = missingFields(form)
  const published = meta.status === 'PUBLISHED'
  // A live article must stay complete: saving it with a blank field would put a gap in front of visitors.
  const saveBlocked = published && missing.length > 0
  const locked = busy || translatingTo !== null
  const nothingToSave = meta.id === null ? sameFields(form, EMPTY) : !dirty

  // Warn before the tab closes or reloads with unsaved changes.
  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  const change = useCallback((field: keyof ArticleFields, value: string) => {
    setForm((f) => ({ ...f, [field]: value }))
    setNotice(null)
  }, [])

  const applyResult = (a: AdminArticle) => {
    setSaved(fieldsOf(a))
    setMeta({ id: a.id, status: a.status, publishedAt: a.publishedAt })
    onSaved(a)
  }

  /** Runs one server action, handling the busy flag and errors. Returns false when it failed. */
  const run = async (action: () => Promise<void>): Promise<boolean> => {
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      await action()
      return true
    } catch (err) {
      if (err instanceof AdminAuthError) onAuthError()
      else setError(errorMessage(err))
      return false
    } finally {
      setBusy(false)
    }
  }

  /** Creates or updates the article from the form; resolves to its id. */
  const persist = async (): Promise<number> => {
    const result = meta.id === null ? await createArticle(adminKey, form) : await updateArticle(adminKey, meta.id, form)
    applyResult(result)
    return result.id
  }

  const save = () =>
    run(async () => {
      await persist()
      setNotice(published ? 'Changes saved and live.' : 'Draft saved.')
    })

  const publish = () =>
    run(async () => {
      // Save first (only when needed) so what is published is exactly what is on screen.
      const id = meta.id === null || dirty ? await persist() : meta.id
      applyResult(await publishArticle(adminKey, id))
      setNotice('Published. Its secret link is in the content list.')
    })

  const unpublish = () =>
    run(async () => {
      const result = await unpublishArticle(adminKey, meta.id as number)
      // Only the status changes; keep whatever is being typed.
      setMeta({ id: result.id, status: result.status, publishedAt: result.publishedAt })
      onSaved(result)
      setNotice('Unpublished. The article is a draft again; its link is kept.')
    })

  const setReview = (l: Locale, review?: Review) => setReviews((r) => ({ ...r, [l]: review }))

  /** Fills the other language with a translation of `from`. Saves nothing. */
  const translate = async (from: Locale) => {
    const to = otherLocale(from)
    setConfirmTranslate(null)
    setTranslatingTo(to)
    setError(null)
    setNotice(null)
    try {
      const source = FIELDS[from]
      const result = await translateText(adminKey, from, {
        title: form[source.title],
        summary: form[source.summary],
        body: form[source.body],
      })
      const translated: Partial<ArticleFields> = {}
      const before: Partial<ArticleFields> = {}
      for (const part of PARTS) {
        if (isBlank(form[source[part]])) continue // nothing was translated, so keep what is there
        translated[FIELDS[to][part]] = result[part]
        before[FIELDS[to][part]] = form[FIELDS[to][part]]
      }
      setForm((f) => ({ ...f, ...translated }))
      setReview(to, { quotations: result.quotations, translated, before })
      setPreviewLocale(to)
      setComparing(false)
    } catch (err) {
      if (err instanceof AdminAuthError) onAuthError()
      else setError(translateErrorMessage(err))
    } finally {
      setTranslatingTo(null)
    }
  }

  const askTranslate = (from: Locale) => {
    const to = otherLocale(from)
    const replacesText = PARTS.some((part) => !isBlank(form[FIELDS[from][part]]) && !isBlank(form[FIELDS[to][part]]))
    if (replacesText) setConfirmTranslate(from)
    else void translate(from)
  }

  const undoTranslation = (l: Locale, review: Review) => {
    setForm((f) => ({ ...f, ...review.before }))
    setReview(l)
  }

  const goBack = () => (dirty ? setConfirmLeave(true) : onBack())

  if (loading) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-8" role="status">
        Loading article…
      </div>
    )
  }

  if (loadError) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-8">
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-red-700">{loadError}</p>
        <div className="mt-4 flex gap-3">
          <button type="button" className="btn-primary py-2 px-4" onClick={() => setLoadTick((t) => t + 1)}>Retry</button>
          <button type="button" className="rounded-lg border border-gray-300 px-4 py-2" onClick={onBack}>Back to content</button>
        </div>
      </div>
    )
  }

  const shownLocale = comparing ? otherLocale(previewLocale) : previewLocale
  const focusRing = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1'

  return (
    <section aria-labelledby="editor-heading" className="mx-auto max-w-6xl px-4 py-8">
      <button
        type="button"
        onClick={goBack}
        className={`inline-flex items-center gap-1 rounded text-primary hover:text-primary-light ${focusRing}`}
      >
        <ArrowLeft size={18} aria-hidden="true" /> Back to content
      </button>

      <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 id="editor-heading" className="text-3xl font-semibold text-primary display-font">
            {meta.id === null ? 'New article' : 'Edit article'}
          </h1>
          <ul className="mt-3 flex flex-wrap gap-2" aria-label="Article status">
            <li className={`rounded-full px-3 py-1 text-sm font-medium ${published ? 'bg-green-100 text-green-800' : 'bg-gray-100 text-gray-700'}`}>
              {published ? 'Published' : 'Draft'}
            </li>
            {dirty && <li className="rounded-full bg-blue-100 px-3 py-1 text-sm font-medium text-blue-800">Unsaved changes</li>}
            {missing.map((label) => (
              <li key={label} className="rounded-full bg-amber-100 px-3 py-1 text-sm font-medium text-amber-800">
                {label} missing
              </li>
            ))}
            {(['en', 'ar'] as Locale[]).map((l) => reviews[l] && (
              <li key={l} className="rounded-full bg-amber-100 px-3 py-1 text-sm font-medium text-amber-800">
                {LANGUAGE_NAMES[l]} translation not reviewed
              </li>
            ))}
            {missing.length === 0 && (
              <li className="rounded-full bg-green-100 px-3 py-1 text-sm font-medium text-green-800">Ready to publish</li>
            )}
          </ul>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={save}
            disabled={locked || nothingToSave || saveBlocked}
            className={`rounded-lg border border-primary bg-white px-4 py-2 font-medium text-primary hover:bg-green-50 disabled:cursor-not-allowed disabled:opacity-50 ${focusRing}`}
          >
            {published ? 'Save changes' : 'Save draft'}
          </button>
          {published ? (
            <button
              type="button"
              onClick={unpublish}
              disabled={locked}
              className={`rounded-lg bg-amber-600 px-4 py-2 font-medium text-white hover:bg-amber-700 disabled:opacity-50 ${focusRing}`}
            >
              Unpublish
            </button>
          ) : (
            <button
              type="button"
              onClick={publish}
              disabled={locked || missing.length > 0}
              aria-describedby={missing.length > 0 ? 'publish-hint' : undefined}
              className={`rounded-lg bg-primary px-4 py-2 font-medium text-white hover:bg-primary-light disabled:cursor-not-allowed disabled:opacity-50 ${focusRing}`}
            >
              Publish
            </button>
          )}
        </div>
      </div>

      {missing.length > 0 && !published && (
        <p id="publish-hint" className="mt-2 text-sm text-gray-600">
          Publishing needs a title, summary and body in both languages.
        </p>
      )}
      {saveBlocked && (
        <p className="mt-2 text-sm text-amber-800">
          This article is live, so every field must stay filled in. Complete it, or unpublish to save a partial draft.
        </p>
      )}
      {published && !saveBlocked && (
        <p className="mt-2 text-sm text-gray-600">This article is live: saving changes updates it immediately.</p>
      )}
      <div aria-live="polite" role="status" className="mt-3 min-h-[1.5rem] text-sm text-green-800">{notice}</div>
      {error && (
        <p role="alert" className="mb-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-red-700">{error}</p>
      )}

      <div className="mt-2 mb-4 flex flex-wrap items-center gap-x-6 gap-y-3">
        <Choice
          label="View"
          value={previewing}
          options={[[false, 'Both languages'], [true, 'Live preview']]}
          onChange={setPreviewing}
        />
        {previewing && (
          <>
            <Choice label="Language" value={previewLocale} options={[['en', 'English'], ['ar', 'العربية']]} onChange={setPreviewLocale} />
            <Choice
              label="Preview size"
              value={previewWidth}
              options={[[PHONE_WIDTH, 'Phone'], [COMPUTER_WIDTH, 'Computer']]}
              onChange={setPreviewWidth}
            />
            <Choice
              label="Right side"
              value={comparing}
              options={[
                [false, 'Preview'],
                [true, `${reviews[previewLocale] ? 'Original' : 'Compare'} (${LANGUAGE_NAMES[otherLocale(previewLocale)]})`],
              ]}
              onChange={setComparing}
            />
          </>
        )}
      </div>

      {/* Both columns stay mounted, so switching views keeps cursors and running uploads. */}
      <div className="grid gap-6 md:grid-cols-2">
        {(['en', 'ar'] as Locale[]).map((l) => (
          <LanguageColumn
            key={l}
            lang={l}
            hidden={previewing && previewLocale !== l}
            form={form}
            onChange={change}
            adminKey={adminKey}
            onError={setError}
            onAuthError={onAuthError}
            locked={translatingTo !== null}
            onUploading={(started) => setUploads((n) => n + (started ? 1 : -1))}
            translating={translatingTo === otherLocale(l)}
            onTranslate={() => askTranslate(l)}
            canTranslate={!locked && uploads === 0 && PARTS.some((part) => !isBlank(form[FIELDS[l][part]]))}
            note={<ReviewNote
              translating={translatingTo === l}
              review={reviews[l]}
              original={LANGUAGE_NAMES[otherLocale(l)]}
              form={form}
              onReviewed={() => setReview(l)}
              onUndo={undoTranslation.bind(null, l)}
            />}
          />
        ))}
        {previewing && (
          <div className="self-start rounded-xl border border-gray-200 bg-gray-100 p-3 md:sticky md:top-4">
            <p className="mb-2 text-sm text-gray-600">
              {comparing
                ? `The ${LANGUAGE_NAMES[shownLocale]} text, to compare with.`
                : 'This is how visitors will see it. It updates as you type.'}
            </p>
            <PreviewFrame width={previewWidth} locale={shownLocale}>
              <ArticleView
                article={{
                  id: meta.id ?? 0,
                  ...form,
                  publishedAt: meta.publishedAt ?? new Date().toISOString(),
                }}
                locale={shownLocale}
              />
            </PreviewFrame>
          </div>
        )}
      </div>

      {confirmTranslate && (
        <ConfirmDialog
          title={`Replace the ${LANGUAGE_NAMES[otherLocale(confirmTranslate)]} text?`}
          message={`The translation replaces the ${LANGUAGE_NAMES[otherLocale(confirmTranslate)]} text you already have. You can undo it until you edit it.`}
          confirmLabel="Replace it"
          onConfirm={() => void translate(confirmTranslate)}
          onCancel={() => setConfirmTranslate(null)}
        />
      )}

      {confirmLeave && (
        <ConfirmDialog
          title="Leave without saving?"
          message="You have unsaved changes. If you leave now, they will be lost."
          confirmLabel="Leave and discard"
          danger
          onConfirm={onBack}
          onCancel={() => setConfirmLeave(false)}
        />
      )}
    </section>
  )
}

/** Says that a column holds a machine translation, until the owner has reviewed it. */
function ReviewNote({
  translating,
  review,
  original,
  form,
  onReviewed,
  onUndo,
}: {
  translating: boolean
  review: Review | undefined
  original: string
  form: ArticleFields
  onReviewed: () => void
  onUndo: (review: Review) => void
}) {
  const button =
    'rounded-lg border border-primary px-3 py-1 font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1'
  // Undo would throw away edits made since, so it is offered only while there are none.
  const unedited = review && (Object.keys(review.translated) as (keyof ArticleFields)[]).every((k) => form[k] === review.translated[k])
  return (
    <div lang="en" dir="ltr" role="status" className="clear-both text-sm">
      {translating && <p className="rounded-lg bg-amber-100 px-3 py-2 text-amber-900">Translating…</p>}
      {!translating && review && (
        <div className="rounded-lg bg-amber-100 px-3 py-2 text-amber-900">
          <p>
            Translated, not reviewed yet.
            {review.quotations > 0 &&
              ` ${review.quotations} ${review.quotations === 1 ? 'quotation was' : 'quotations were'} left in ${original}: replace with the established wording.`}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" onClick={onReviewed} className={`${button} bg-primary text-white hover:bg-primary-light`}>Mark as reviewed</button>
            {unedited && (
              <button type="button" onClick={() => onUndo(review)} className={`${button} bg-white text-primary hover:bg-green-50`}>Undo</button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

/** A row of buttons where exactly one is selected. */
function Choice<T extends string | number | boolean>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: [T, string][]
  onChange: (value: T) => void
}) {
  return (
    <div className="flex gap-2" role="group" aria-label={label}>
      {options.map(([option, text]) => (
        <button
          key={text}
          type="button"
          aria-pressed={value === option}
          onClick={() => onChange(option)}
          className={`rounded-full border px-4 py-1.5 text-sm font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 ${
            value === option ? 'border-primary bg-primary text-white' : 'border-gray-300 bg-white text-gray-700'
          }`}
        >
          {text}
        </button>
      ))}
    </div>
  )
}

const COPY = {
  en: {
    heading: 'English',
    title: 'Title',
    summary: 'Summary',
    body: 'Body (Markdown)',
    dir: 'ltr' as const,
    fields: FIELDS.en,
  },
  ar: {
    heading: 'العربية',
    title: 'العنوان',
    summary: 'الملخص',
    body: 'النص (Markdown)',
    dir: 'rtl' as const,
    fields: FIELDS.ar,
  },
}

const TOOLS: { action: MarkdownAction; label: string; Icon: typeof Bold }[] = [
  { action: 'bold', label: 'Bold', Icon: Bold },
  { action: 'italic', label: 'Italic', Icon: Italic },
  { action: 'h2', label: 'Heading', Icon: Heading2 },
  { action: 'list', label: 'Bulleted list', Icon: List },
  { action: 'link', label: 'Link', Icon: Link2 },
]

type Field = 'title' | 'summary' | 'body'

function LanguageColumn({
  lang,
  hidden,
  form,
  onChange,
  adminKey,
  onError,
  onAuthError,
  locked,
  onUploading,
  translating,
  onTranslate,
  canTranslate,
  note,
}: {
  lang: 'en' | 'ar'
  hidden: boolean
  form: ArticleFields
  onChange: (field: keyof ArticleFields, value: string) => void
  adminKey: string
  onError: (message: string | null) => void
  onAuthError: () => void
  /** No changes while a translation runs. */
  locked: boolean
  onUploading: (started: boolean) => void
  /** This column's text is being translated. */
  translating: boolean
  onTranslate: () => void
  canTranslate: boolean
  note: ReactNode
}) {
  const c = COPY[lang]
  const bodyRef = useRef<HTMLTextAreaElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const titleRef = useRef<HTMLInputElement>(null)
  const summaryRef = useRef<HTMLInputElement>(null)
  const elements = { title: titleRef, summary: summaryRef, body: bodyRef }
  /** The field the cursor was in last, which is where Yamli text goes. */
  const lastField = useRef<Field | null>(null)
  const pendingSelection = useRef<{ field: Field; start: number; end: number; focus: boolean } | null>(null)
  const [uploading, setUploading] = useState(false)
  const [latinTyping, setLatinTyping] = useState(false)

  // After a toolbar or Yamli edit re-renders the field, put the cursor where the edit left it.
  useLayoutEffect(() => {
    const sel = pendingSelection.current
    const el = sel && elements[sel.field].current
    if (sel && el) {
      if (sel.focus) el.focus()
      el.setSelectionRange(sel.start, sel.end)
      pendingSelection.current = null
    }
  })

  /** Inserts text from the Yamli panel; focus stays in the panel for the next word. */
  const insertArabic = (words: string) => {
    const field = lastField.current ?? 'body'
    const el = elements[field].current
    if (!el || uploading || locked) return
    const end = el.value.length
    const edit = insertWords(
      el.value,
      lastField.current ? el.selectionStart ?? end : end,
      lastField.current ? el.selectionEnd ?? end : end,
      words,
    )
    pendingSelection.current = { field, start: edit.selectionStart, end: edit.selectionEnd, focus: false }
    onChange(c.fields[field], edit.value)
  }

  const insert = (action: MarkdownAction) => {
    const ta = bodyRef.current
    if (!ta) return
    const edit = applyMarkdown(action, ta.value, ta.selectionStart, ta.selectionEnd)
    pendingSelection.current = { field: 'body', start: edit.selectionStart, end: edit.selectionEnd, focus: true }
    onChange(c.fields.body, edit.value)
  }

  /** Resizes and uploads the chosen photo, then inserts it where the cursor was. */
  const addPhoto = async (file: File) => {
    const ta = bodyRef.current
    if (!ta) return
    // The textarea is read-only while uploading, so this position is still valid afterwards.
    const { selectionStart, selectionEnd } = ta
    setUploading(true)
    onUploading(true)
    onError(null)
    try {
      const url = await uploadImage(adminKey, await prepareImage(file))
      const edit = insertImage(ta.value, selectionStart, selectionEnd, url)
      pendingSelection.current = { field: 'body', start: edit.selectionStart, end: edit.selectionEnd, focus: true }
      onChange(c.fields.body, edit.value)
    } catch (err) {
      if (err instanceof AdminAuthError) onAuthError()
      else onError(uploadErrorMessage(err))
    } finally {
      setUploading(false)
      onUploading(false)
    }
  }

  const input = 'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 focus:outline-none focus:ring-2 focus:ring-primary'
  const toolButton =
    'rounded p-2 text-gray-700 hover:bg-gray-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent'

  return (
    <fieldset aria-label={c.heading} disabled={locked} lang={lang} dir={c.dir} hidden={hidden} className="min-w-0 self-start rounded-xl bg-white p-4 shadow-card space-y-4">
      {/* Floating the legend keeps it inside the card instead of on its top border */}
      <legend className="float-start mb-3 w-full text-lg font-semibold text-primary">
        <span className="flex flex-wrap items-center justify-between gap-2">
          {c.heading}
          <button
            type="button"
            lang="en"
            dir="ltr"
            onClick={onTranslate}
            disabled={!canTranslate}
            className="inline-flex items-center gap-1.5 rounded-lg border border-primary bg-white px-3 py-1 text-sm font-medium text-primary hover:bg-green-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Languages size={16} aria-hidden="true" />
            {translating ? 'Translating…' : `Translate to ${LANGUAGE_NAMES[otherLocale(lang)]}`}
          </button>
        </span>
      </legend>

      {note}

      <div className="clear-both">
        <label htmlFor={`title-${lang}`} className="mb-1 block text-sm font-medium text-gray-700">{c.title}</label>
        <input
          id={`title-${lang}`}
          ref={titleRef}
          onFocus={() => (lastField.current = 'title')}
          type="text"
          maxLength={200}
          value={form[c.fields.title]}
          onChange={(e) => onChange(c.fields.title, e.target.value)}
          className={input}
        />
      </div>

      <div>
        <label htmlFor={`summary-${lang}`} className="mb-1 block text-sm font-medium text-gray-700">{c.summary}</label>
        <input
          id={`summary-${lang}`}
          ref={summaryRef}
          onFocus={() => (lastField.current = 'summary')}
          type="text"
          maxLength={500}
          value={form[c.fields.summary]}
          onChange={(e) => onChange(c.fields.summary, e.target.value)}
          className={input}
        />
      </div>

      <div>
        <label htmlFor={`body-${lang}`} className="mb-1 block text-sm font-medium text-gray-700">{c.body}</label>
        <div dir="ltr" className="mb-1 flex flex-wrap gap-1 rounded-lg border border-gray-200 bg-gray-50 p-1" role="toolbar" aria-label={`${c.heading} formatting`}>
          {TOOLS.map(({ action, label, Icon }) => (
            <button
              key={action}
              type="button"
              className={toolButton}
              aria-label={`${label} (${lang === 'en' ? 'English' : 'Arabic'} body)`}
              title={label}
              onClick={() => insert(action)}
            >
              <Icon size={16} aria-hidden="true" />
            </button>
          ))}
          <button
            type="button"
            className={toolButton}
            disabled={uploading}
            aria-label={`Insert photo (${lang === 'en' ? 'English' : 'Arabic'} body)`}
            title="Insert photo"
            onClick={() => fileRef.current?.click()}
          >
            <ImageIcon size={16} aria-hidden="true" />
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            hidden
            data-testid={`photo-input-${lang}`}
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = '' // allow choosing the same file again
              if (file) void addPhoto(file)
            }}
          />
          {lang === 'ar' && (
            <button
              type="button"
              aria-pressed={latinTyping}
              onClick={() => setLatinTyping((on) => !on)}
              className={`${toolButton} inline-flex items-center gap-1 text-sm ${latinTyping ? 'bg-green-100 text-primary' : ''}`}
            >
              <Keyboard size={16} aria-hidden="true" /> Type with Latin letters
            </button>
          )}
          {uploading && (
            <span role="status" className="self-center px-2 text-sm text-gray-600">Uploading…</span>
          )}
        </div>
        <textarea
          id={`body-${lang}`}
          ref={bodyRef}
          onFocus={() => (lastField.current = 'body')}
          rows={16}
          maxLength={100000}
          readOnly={uploading}
          value={form[c.fields.body]}
          onChange={(e) => onChange(c.fields.body, e.target.value)}
          className={`${input} min-h-[20rem] leading-relaxed`}
        />
        {latinTyping && <YamliPad onInsert={insertArabic} />}
      </div>
    </fieldset>
  )
}
