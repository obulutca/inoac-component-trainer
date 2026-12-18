/**
 * Hands a finished file to the user. On phones and in the home-screen app this is the share sheet
 * ("Save to Files", Mail…), because a plain download does nothing there; elsewhere a normal download.
 * Returns false when the file was not handed over (e.g. iPhone blocked the share because the tap was
 * too long ago): keep the file and call this again from a fresh tap. Never await before share/open.
 */
export async function deliverFile(file: File): Promise<boolean> {
  const standalone = matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  // Only iPhone/iPad Safari has navigator.standalone; there a home-screen app cannot download.
  const ios = 'standalone' in navigator
  let canShare = false
  try {
    canShare = (standalone || matchMedia('(pointer: coarse)').matches) &&
      !!navigator.share && !!navigator.canShare?.({ files: [file] })
  } catch {
    // Some browsers expose the API but reject file sharing.
  }
  if (canShare) {
    try {
      await navigator.share({ files: [file], title: file.name.replace(/\.[^.]+$/, '') })
      return true
    } catch {
      return false
    }
  }
  const url = URL.createObjectURL(file)
  window.setTimeout(() => URL.revokeObjectURL(url), 60000)
  // The system viewer can save the file from there.
  if (standalone && ios) return !!window.open(url, '_blank')
  const link = document.createElement('a')
  link.href = url
  link.download = file.name
  document.body.append(link)
  link.click()
  link.remove()
  return true
}
