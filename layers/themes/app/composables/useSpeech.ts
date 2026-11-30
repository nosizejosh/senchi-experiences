/**
 * The talk orb's speech-to-text (D37): the browser's own Web Speech API,
 * started only when the guest taps the mic. Returns what was heard as it
 * comes in, and calls onDone with the final text. Nothing is sent anywhere
 * by us; the browser's speech service does the listening (privacy notice).
 */
interface SpeechResultEvent { results: ArrayLike<ArrayLike<{ transcript: string }>> }
interface SpeechRec { lang: string, interimResults: boolean, onresult: ((e: SpeechResultEvent) => void) | null, onend: (() => void) | null, onerror: (() => void) | null, start: () => void, stop: () => void }
type SpeechRecCtor = new () => SpeechRec

export function useSpeech(onDone: (text: string) => void) {
  const supported = ref(false)
  const listening = ref(false)
  const heard = ref('')
  let rec: SpeechRec | null = null
  const ctor = () => {
    const w = window as unknown as { SpeechRecognition?: SpeechRecCtor, webkitSpeechRecognition?: SpeechRecCtor }
    return w.SpeechRecognition || w.webkitSpeechRecognition
  }
  onMounted(() => { supported.value = !!ctor() })
  onBeforeUnmount(() => rec?.stop())

  function toggle() {
    if (listening.value) {
      rec?.stop()
      return
    }
    const C = ctor()
    if (!C) return
    rec = new C()
    rec.lang = 'en-GB'
    rec.interimResults = true
    heard.value = ''
    rec.onresult = (e) => { heard.value = Array.from(e.results).map(r => r[0]?.transcript ?? '').join(' ').trim() }
    rec.onerror = () => { listening.value = false }
    rec.onend = () => {
      listening.value = false
      if (heard.value) onDone(heard.value)
    }
    listening.value = true
    rec.start()
  }
  return { supported, listening, heard, toggle }
}
