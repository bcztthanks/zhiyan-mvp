interface Recognition {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult: (event: { results: SpeechRecognitionResultList }) => void
  onend: () => void
  onerror: () => void
  start(): void
  stop(): void
}

type Engine = new () => Recognition
const browser = window as Window & { SpeechRecognition?: Engine; webkitSpeechRecognition?: Engine }
const Speech = browser.SpeechRecognition ?? browser.webkitSpeechRecognition
export const canTranscribe = !!Speech

export function transcribe(update: (text: string) => void, end: () => void) {
  if (!Speech) return
  const recognition = new Speech()
  recognition.lang = 'zh-CN'
  recognition.continuous = true
  recognition.interimResults = true
  recognition.onresult = e => update(Array.from(e.results, result => result[0].transcript).join(''))
  recognition.onerror = recognition.onend = end
  recognition.start()
  return () => {
    recognition.onresult = () => {}
    recognition.stop()
  }
}
