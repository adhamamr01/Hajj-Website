import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ArticleEditor, { missingFields } from '../ArticleEditor'

const api = vi.hoisted(() => ({
  getArticle: vi.fn(),
  createArticle: vi.fn(),
  updateArticle: vi.fn(),
  publishArticle: vi.fn(),
  unpublishArticle: vi.fn(),
  uploadImage: vi.fn(),
  translateText: vi.fn(),
}))

// jsdom has no canvas, so the resize step is replaced.
const prepareImage = vi.hoisted(() => vi.fn())
vi.mock('../imageTools', () => ({ prepareImage }))

vi.mock('../adminApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../adminApi')>()),
  ...api,
}))

const onSaved = vi.fn()
const onBack = vi.fn()
const onAuthError = vi.fn()

const server = (over = {}) => ({
  id: 5,
  titleEn: 'T', titleAr: 'ع', summaryEn: 'S', summaryAr: 'م', bodyEn: 'B', bodyAr: 'ن',
  status: 'DRAFT', createdAt: '', updatedAt: '', publishedAt: null, linkToken: null,
  ...over,
})

function open(articleId: number | null = null) {
  return render(
    <ArticleEditor adminKey="k" articleId={articleId} onSaved={onSaved} onBack={onBack} onAuthError={onAuthError} />,
  )
}

const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })

function fillEverything() {
  type('Title', 'English title')
  type('Summary', 'English summary')
  type('Body (Markdown)', 'English body')
  type('العنوان', 'عنوان')
  type('الملخص', 'ملخص')
  type('النص (Markdown)', 'نص')
}

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset())
  prepareImage.mockReset()
  onSaved.mockReset()
  onBack.mockReset()
  onAuthError.mockReset()
})
afterEach(cleanup)

describe('missingFields', () => {
  it('names every blank required field, English first', () => {
    expect(missingFields({ titleEn: 'x', titleAr: '', summaryEn: '  ', summaryAr: 'x', bodyEn: 'x', bodyAr: '' })).toEqual([
      'English summary',
      'Arabic title',
      'Arabic body',
    ])
  })
})

describe('publish readiness', () => {
  it('lists each missing field in amber and blocks Publish', () => {
    open()

    for (const label of ['English title', 'English summary', 'English body', 'Arabic title', 'Arabic summary', 'Arabic body']) {
      expect(screen.getByText(`${label} missing`)).toBeTruthy()
    }
    expect((screen.getByRole('button', { name: 'Publish' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('shows only what is still missing, and enables Publish once everything is filled in', () => {
    open()
    type('Title', 'English title')
    type('Summary', 'English summary')
    type('Body (Markdown)', 'English body')
    type('العنوان', 'عنوان')
    type('النص (Markdown)', 'نص')

    expect(screen.getByText('Arabic summary missing')).toBeTruthy()
    expect(screen.queryByText('English title missing')).toBeNull()
    expect((screen.getByRole('button', { name: 'Publish' }) as HTMLButtonElement).disabled).toBe(true)

    type('الملخص', 'ملخص')

    expect(screen.getByText('Ready to publish')).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Publish' }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('treats whitespace-only text as missing', () => {
    open()
    fillEverything()
    type('الملخص', '   ')
    expect(screen.getByText('Arabic summary missing')).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Publish' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('labels the Arabic fields in Arabic and sets them right-to-left', () => {
    open()
    const title = screen.getByLabelText('العنوان')
    expect(title.closest('fieldset')?.getAttribute('dir')).toBe('rtl')
    expect(screen.getByLabelText('Title').closest('fieldset')?.getAttribute('dir')).toBe('ltr')
  })

  it('has an enabled photo button that opens a picker limited to JPEG, PNG and WebP', () => {
    open()
    const photo = screen.getByRole('button', { name: 'Insert photo (English body)' }) as HTMLButtonElement
    expect(photo.disabled).toBe(false)
    expect(screen.getByTestId('photo-input-en').getAttribute('accept')).toBe('image/jpeg,image/png,image/webp')
  })
})

describe('saving and publishing', () => {
  it('Save draft creates the article with every field, once', async () => {
    api.createArticle.mockResolvedValue(server())
    open()
    type('Title', 'Only English')

    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }))

    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(api.createArticle).toHaveBeenCalledWith('k', {
      titleEn: 'Only English', titleAr: '', summaryEn: '', summaryAr: '', bodyEn: '', bodyAr: '',
    })
    expect(screen.getByText('Draft saved.')).toBeTruthy()
  })

  it('later saves update the same article', async () => {
    api.createArticle.mockResolvedValue(server({ titleEn: 'One' }))
    api.updateArticle.mockResolvedValue(server({ titleEn: 'Two' }))
    open()
    type('Title', 'One')
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }))
    await screen.findByText('Draft saved.')

    type('Title', 'Two')
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }))

    await waitFor(() => expect(api.updateArticle).toHaveBeenCalledWith('k', 5, expect.objectContaining({ titleEn: 'Two' })))
    expect(api.createArticle).toHaveBeenCalledTimes(1)
  })

  it('Publish saves first, then publishes, and then offers Unpublish', async () => {
    api.createArticle.mockResolvedValue(server())
    api.publishArticle.mockResolvedValue(server({ status: 'PUBLISHED', publishedAt: '2026-11-05T00:00:00Z', linkToken: 'tok' }))
    open()
    fillEverything()

    fireEvent.click(screen.getByRole('button', { name: 'Publish' }))

    expect(await screen.findByRole('button', { name: 'Unpublish' })).toBeTruthy()
    expect(api.createArticle).toHaveBeenCalledTimes(1)
    expect(api.publishArticle).toHaveBeenCalledWith('k', 5)
    expect(api.createArticle.mock.invocationCallOrder[0]).toBeLessThan(api.publishArticle.mock.invocationCallOrder[0])
    expect(onSaved).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'PUBLISHED' }))
  })

  it('shows the backend message when publishing is refused', async () => {
    api.createArticle.mockResolvedValue(server())
    api.publishArticle.mockRejectedValue({ response: { status: 400, data: { error: 'Cannot publish: missing Arabic body' } } })
    open()
    fillEverything()

    fireEvent.click(screen.getByRole('button', { name: 'Publish' }))

    expect((await screen.findByRole('alert')).textContent).toBe('Cannot publish: missing Arabic body')
  })

  it('Unpublish returns the article to draft', async () => {
    api.getArticle.mockResolvedValue(server({ status: 'PUBLISHED', publishedAt: '2026-11-05T00:00:00Z', linkToken: 'tok' }))
    api.unpublishArticle.mockResolvedValue(server({ status: 'DRAFT', linkToken: 'tok' }))
    open(5)

    fireEvent.click(await screen.findByRole('button', { name: 'Unpublish' }))

    expect(await screen.findByRole('button', { name: 'Publish' })).toBeTruthy()
    expect(api.unpublishArticle).toHaveBeenCalledWith('k', 5)
  })

  it('does not let a live article be saved with a blank field', async () => {
    api.getArticle.mockResolvedValue(server({ status: 'PUBLISHED', linkToken: 'tok' }))
    open(5)
    await screen.findByRole('button', { name: 'Unpublish' })

    type('الملخص', '')

    expect((screen.getByRole('button', { name: 'Save changes' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('hands a rejected key back to the app', async () => {
    const { AdminAuthError } = await import('../adminApi')
    api.createArticle.mockRejectedValue(new AdminAuthError())
    open()
    type('Title', 'x')

    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }))

    await waitFor(() => expect(onAuthError).toHaveBeenCalled())
  })
})

describe('unsaved changes', () => {
  it('goes straight back when nothing changed', () => {
    open()
    fireEvent.click(screen.getByRole('button', { name: /back to content/i }))
    expect(onBack).toHaveBeenCalled()
  })

  it('asks before leaving with unsaved changes, and can stay', () => {
    open()
    type('Title', 'draft text')

    fireEvent.click(screen.getByRole('button', { name: /back to content/i }))

    const dialog = screen.getByRole('dialog')
    expect(onBack).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: /back to content/i }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Leave and discard' }))
    expect(onBack).toHaveBeenCalled()
  })

  it('warns on tab close only while there are unsaved changes', () => {
    open()
    const closeEvent = () => {
      const e = new Event('beforeunload', { cancelable: true })
      window.dispatchEvent(e)
      return e.defaultPrevented
    }
    expect(closeEvent()).toBe(false)

    type('Title', 'x')

    expect(closeEvent()).toBe(true)
  })
})

describe('live preview', () => {
  const frame = () => screen.getByTitle('Article preview') as HTMLIFrameElement
  const shown = () => within(frame().contentDocument!.body)

  it('shows the article beside the text in its own frame, in the chosen language', () => {
    open()
    fillEverything()
    type('Body (Markdown)', 'Some **bold** words')
    type('النص (Markdown)', 'كلمات **غامقة**')

    fireEvent.click(screen.getByRole('button', { name: 'Live preview' }))

    expect(shown().getByRole('heading', { level: 1, name: 'English title' })).toBeTruthy()
    expect(shown().getByText('bold').tagName).toBe('STRONG')
    expect(frame().contentDocument!.documentElement.lang).toBe('en')

    fireEvent.click(screen.getByRole('button', { name: 'العربية' }))

    expect(shown().getByRole('heading', { level: 1, name: 'عنوان' })).toBeTruthy()
    expect(shown().getByText('غامقة')).toBeTruthy()
    expect(frame().contentDocument!.documentElement.dir).toBe('rtl')
  })

  it('updates as you type and shows only the language being written', () => {
    open()
    fireEvent.click(screen.getByRole('button', { name: 'Live preview' }))
    expect((screen.getByLabelText('العنوان').closest('fieldset') as HTMLElement).hidden).toBe(true)

    type('Title', 'Typed just now')

    expect(shown().getByRole('heading', { level: 1, name: 'Typed just now' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Both languages' }))
    expect(screen.queryByTitle('Article preview')).toBeNull()
    expect((screen.getByLabelText('العنوان').closest('fieldset') as HTMLElement).hidden).toBe(false)
  })

  it('switches between a phone and a computer width', () => {
    open()
    fireEvent.click(screen.getByRole('button', { name: 'Live preview' }))
    expect(frame().style.width).toBe('390px')

    fireEvent.click(screen.getByRole('button', { name: 'Computer' }))

    expect(frame().style.width).toBe('1280px')
  })
})

describe('typing Arabic with Latin letters', () => {
  const openPad = () => {
    fireEvent.click(screen.getByRole('button', { name: 'Type with Latin letters' }))
    return screen.getByTitle('Type Arabic with Latin letters') as HTMLIFrameElement
  }
  const send = (source: Window | null, data: unknown) =>
    fireEvent(window, new MessageEvent('message', { source, data }))

  it('keeps Yamli in a sandbox that cannot reach the admin page', () => {
    open()
    expect(openPad().getAttribute('sandbox')).toBe('allow-scripts')
  })

  it('inserts the text where the cursor last was, and only for messages from the panel', () => {
    open()
    const body = screen.getByLabelText('النص (Markdown)') as HTMLTextAreaElement
    type('النص (Markdown)', 'من إلى')
    fireEvent.focus(body)
    body.setSelectionRange(2, 2)
    const pad = openPad()

    send(window, { type: 'yamli-insert', text: 'غير موثوق' })
    expect(body.value).toBe('من إلى')

    send(pad.contentWindow, { type: 'yamli-insert', text: 'مكة' })
    expect(body.value).toBe('من مكة إلى')

    send(pad.contentWindow, { type: 'yamli-insert', text: 'المكرمة' })
    expect(body.value).toBe('من مكة المكرمة إلى')
  })

  it('can fill the title too, and goes to the end of the body when no field was used yet', () => {
    open()
    type('النص (Markdown)', 'نص')
    const pad = openPad()
    send(pad.contentWindow, { type: 'yamli-insert', text: 'الحج' })
    expect((screen.getByLabelText('النص (Markdown)') as HTMLTextAreaElement).value).toBe('نص الحج')

    fireEvent.focus(screen.getByLabelText('العنوان'))
    send(pad.contentWindow, { type: 'yamli-insert', text: 'الإحرام' })
    expect((screen.getByLabelText('العنوان') as HTMLInputElement).value).toBe('الإحرام')
  })
})

describe('toolbar', () => {
  it('inserts bold markers around the selected text of that body only', () => {
    open()
    const body = screen.getByLabelText('Body (Markdown)') as HTMLTextAreaElement
    fireEvent.change(body, { target: { value: 'make this bold' } })
    body.setSelectionRange(5, 9)

    fireEvent.click(screen.getByRole('button', { name: 'Bold (English body)' }))

    expect(body.value).toBe('make **this** bold')
    expect((screen.getByLabelText('النص (Markdown)') as HTMLTextAreaElement).value).toBe('')
  })
})

describe('photo upload', () => {
  const choose = (lang: 'en' | 'ar') =>
    fireEvent.change(screen.getByTestId(`photo-input-${lang}`), {
      target: { files: [new File(['x'], 'photo.jpg', { type: 'image/jpeg' })] },
    })

  it('resizes, uploads and inserts the image at the cursor with the cursor in the alt text', async () => {
    const resized = new Blob(['small'], { type: 'image/webp' })
    prepareImage.mockResolvedValue(resized)
    api.uploadImage.mockResolvedValue('https://bucket.example/o/articles/a.webp')
    open()
    const body = screen.getByLabelText('Body (Markdown)') as HTMLTextAreaElement
    fireEvent.change(body, { target: { value: 'before after' } })
    body.setSelectionRange(7, 7)

    choose('en')

    await waitFor(() => expect(body.value).toBe('before ![](https://bucket.example/o/articles/a.webp)after'))
    expect(api.uploadImage).toHaveBeenCalledWith('k', resized)
    expect(body.selectionStart).toBe(9)
    expect(body.selectionEnd).toBe(9)
    expect(screen.queryByText('Uploading…')).toBeNull()
    expect((screen.getByLabelText('النص (Markdown)') as HTMLTextAreaElement).value).toBe('')
  })

  it('shows Uploading… and locks the body while the upload runs', async () => {
    prepareImage.mockResolvedValue(new Blob(['x'], { type: 'image/webp' }))
    let finish: (url: string) => void = () => {}
    api.uploadImage.mockReturnValue(new Promise<string>((r) => (finish = r)))
    open()

    choose('en')

    expect(await screen.findByText('Uploading…')).toBeTruthy()
    expect((screen.getByLabelText('Body (Markdown)') as HTMLTextAreaElement).readOnly).toBe(true)
    expect((screen.getByRole('button', { name: 'Insert photo (English body)' }) as HTMLButtonElement).disabled).toBe(true)

    finish('https://bucket.example/o/articles/a.webp')
    await waitFor(() => expect(screen.queryByText('Uploading…')).toBeNull())
    expect((screen.getByLabelText('Body (Markdown)') as HTMLTextAreaElement).readOnly).toBe(false)
  })

  it('shows the server message when the upload fails, and leaves the text alone', async () => {
    prepareImage.mockResolvedValue(new Blob(['x'], { type: 'image/webp' }))
    api.uploadImage.mockRejectedValue({ response: { status: 413, data: { error: 'The image is larger than 5 MB' } } })
    open()
    type('Body (Markdown)', 'text')

    choose('en')

    expect((await screen.findByRole('alert')).textContent).toBe('The image is larger than 5 MB')
    expect((screen.getByLabelText('Body (Markdown)') as HTMLTextAreaElement).value).toBe('text')
  })

  it('explains when uploads are not set up on the server', async () => {
    prepareImage.mockResolvedValue(new Blob(['x'], { type: 'image/webp' }))
    api.uploadImage.mockRejectedValue({ response: { status: 503, data: { error: 'Image uploads are not configured' } } })
    open()

    choose('ar')

    expect((await screen.findByRole('alert')).textContent).toContain("Image uploads aren't set up on the server yet")
  })

  it('returns to the key screen when the key is rejected', async () => {
    prepareImage.mockResolvedValue(new Blob(['x'], { type: 'image/webp' }))
    const { AdminAuthError } = await import('../adminApi')
    api.uploadImage.mockRejectedValue(new AdminAuthError())
    open()

    choose('en')

    await waitFor(() => expect(onAuthError).toHaveBeenCalled())
  })

  it('reports a photo the browser cannot read', async () => {
    prepareImage.mockRejectedValue(new Error('bad image'))
    open()

    choose('en')

    expect((await screen.findByRole('alert')).textContent).toContain('Something went wrong')
    expect(api.uploadImage).not.toHaveBeenCalled()
  })
})

describe('translating', () => {
  const value = (label: string) => (screen.getByLabelText(label) as HTMLInputElement).value
  const toArabic = () => screen.getByRole('button', { name: 'Translate to Arabic' }) as HTMLButtonElement
  const result = { title: 'عنوان مترجم', summary: 'ملخص مترجم', body: 'نص مترجم', quotations: 1 }

  function writeEnglish() {
    type('Title', 'English title')
    type('Summary', 'English summary')
    type('Body (Markdown)', 'English body')
  }

  it('fills the other language, says it is not reviewed, and saves nothing', async () => {
    api.translateText.mockResolvedValue(result)
    open()
    expect(toArabic().disabled).toBe(true)
    writeEnglish()

    fireEvent.click(toArabic())

    expect(await screen.findByText('Arabic translation not reviewed')).toBeTruthy()
    expect(api.translateText).toHaveBeenCalledWith('k', 'en', { title: 'English title', summary: 'English summary', body: 'English body' })
    expect([value('العنوان'), value('الملخص'), value('النص (Markdown)')]).toEqual(['عنوان مترجم', 'ملخص مترجم', 'نص مترجم'])
    expect(value('Title')).toBe('English title')
    expect(screen.getByText(/1 quotation was left in English/)).toBeTruthy()
    expect(api.createArticle).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Mark as reviewed' }))
    expect(screen.queryByText('Arabic translation not reviewed')).toBeNull()
  })

  it('locks the editor while the translation runs', async () => {
    let finish!: (r: typeof result) => void
    api.translateText.mockReturnValue(new Promise((resolve) => (finish = resolve)))
    open()
    writeEnglish()
    fireEvent.click(toArabic())

    expect(screen.getByRole('button', { name: 'Translating…' })).toBeTruthy()
    expect((screen.getByLabelText('Title').closest('fieldset') as HTMLFieldSetElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: 'Save draft' }) as HTMLButtonElement).disabled).toBe(true)

    finish(result)
    await screen.findByText('Arabic translation not reviewed')
    expect((screen.getByLabelText('Title').closest('fieldset') as HTMLFieldSetElement).disabled).toBe(false)
  })

  it('asks before replacing text, and Undo brings it back until something is edited', async () => {
    api.translateText.mockResolvedValue(result)
    open()
    writeEnglish()
    type('العنوان', 'عنواني')

    fireEvent.click(toArabic())
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))
    expect(api.translateText).not.toHaveBeenCalled()

    fireEvent.click(toArabic())
    fireEvent.click(screen.getByRole('button', { name: 'Replace it' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }))
    expect(value('العنوان')).toBe('عنواني')
    expect(value('الملخص')).toBe('')
    expect(screen.queryByText('Arabic translation not reviewed')).toBeNull()

    fireEvent.click(toArabic())
    fireEvent.click(screen.getByRole('button', { name: 'Replace it' }))
    await screen.findByRole('button', { name: 'Undo' })
    type('العنوان', 'تعديل')
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
    expect(screen.getByText('Arabic translation not reviewed')).toBeTruthy()
  })

  it('keeps existing text where there was nothing to translate', async () => {
    api.translateText.mockResolvedValue({ ...result, summary: '', body: '' })
    open()
    type('Title', 'Only a title')
    type('الملخص', 'ملخصي')

    fireEvent.click(toArabic())

    await waitFor(() => expect(value('العنوان')).toBe('عنوان مترجم'))
    expect(value('الملخص')).toBe('ملخصي')
  })

  it('in live preview, moves to the translation and can show the original beside it', async () => {
    api.translateText.mockResolvedValue(result)
    open()
    writeEnglish()
    fireEvent.click(screen.getByRole('button', { name: 'Live preview' }))
    fireEvent.click(toArabic())

    const frameText = () => (screen.getByTitle('Article preview') as HTMLIFrameElement).contentDocument!.body.textContent
    const original = await screen.findByRole('button', { name: 'Original (English)' })
    expect(frameText()).toContain('عنوان مترجم')

    fireEvent.click(original)
    expect(frameText()).toContain('English title')
    expect(frameText()).not.toContain('عنوان مترجم')
    expect(value('العنوان')).toBe('عنوان مترجم')
  })

  it('shows the server message when it fails and leaves the text alone', async () => {
    api.translateText.mockRejectedValue({ response: { status: 429, data: { error: "Today's translation limit is reached." } } })
    open()
    writeEnglish()
    fireEvent.click(toArabic())

    expect((await screen.findByRole('alert')).textContent).toBe("Today's translation limit is reached.")
    expect(value('العنوان')).toBe('')
    expect(toArabic().disabled).toBe(false)
  })

  it('returns to the key screen when the key is rejected', async () => {
    const { AdminAuthError } = await import('../adminApi')
    api.translateText.mockRejectedValue(new AdminAuthError())
    open()
    writeEnglish()
    fireEvent.click(toArabic())
    await waitFor(() => expect(onAuthError).toHaveBeenCalled())
  })
})
