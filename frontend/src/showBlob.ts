// Show a fetched file: in `tab` when the caller opened one (it must be opened inside the
// click, or popup blockers stop it), otherwise download it under `filename`.
export function showBlob(blob: Blob, filename: string, tab: Window | null = null) {
  const url = URL.createObjectURL(blob)
  if (tab) {
    tab.location.href = url
  } else {
    const link = document.createElement('a')
    link.href = url
    link.download = filename
    document.body.appendChild(link)
    link.click()
    link.remove()
  }
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
