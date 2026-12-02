import { useEffect, useRef, useState } from 'react'

interface VoiceResult {
  isFinal: boolean
  0: { transcript: string }
}

interface LocalRecognition {
  lang: string
  continuous: boolean
  processLocally: boolean
  onstart: (() => void) | null
  onresult: ((event: { resultIndex: number; results: ArrayLike<VoiceResult> }) => void) | null
  onerror: ((event: { error: string }) => void) | null
  onend: (() => void) | null
  start(): void
  stop(): void
  abort(): void
}

type LanguageOptions = { langs: string[]; processLocally: true }
type Recognizer = {
  new (): LocalRecognition
  available?: (options: LanguageOptions) => Promise<string>
  install?: (options: LanguageOptions) => Promise<boolean>
}

type VoiceState = 'idle' | 'checking' | 'listening' | 'stopping' | 'install-ready' | 'installing'

export function useVoicePrompt(
  onTranscript: (text: string) => void,
  disabled: boolean,
  sessionId: string | null
) {
  const [state, setState] = useState<VoiceState>('idle')
  const [notice, setNotice] = useState('')
  const current = useRef<LocalRecognition | null>(null)

  useEffect(() => {
    setState('idle')
    setNotice('')
    return () => {
      const recognition = current.current
      current.current = null
      recognition?.abort()
    }
  }, [disabled, sessionId])

  async function toggle() {
    if (disabled || state === 'stopping' || state === 'checking' || state === 'installing') return
    if (state === 'listening' && current.current) {
      setState('stopping')
      setNotice('Finishing dictation…')
      current.current.stop()
      return
    }

    if (!window.isSecureContext) {
      setNotice('Microphone access requires HTTPS or localhost. You can also use your keyboard’s dictation.')
      return
    }

    const browser = window as Window & {
      SpeechRecognition?: Recognizer
      webkitSpeechRecognition?: Recognizer
    }
    const Recognition = browser.SpeechRecognition ?? browser.webkitSpeechRecognition
    if (!Recognition?.available) {
      setNotice('On-device voice prompting is unavailable in this browser. You can use your keyboard’s dictation.')
      return
    }

    const recognition = new Recognition()
    if (!('processLocally' in recognition)) {
      setNotice('On-device voice prompting is unavailable in this browser. You can use your keyboard’s dictation.')
      return
    }

    recognition.lang = navigator.language || 'en-US'
    recognition.processLocally = true
    recognition.continuous = true
    current.current = recognition
    const options: LanguageOptions = { langs: [recognition.lang], processLocally: true }
    const finish = (message: string, nextState: VoiceState = 'idle') => {
      if (current.current !== recognition) return
      current.current = null
      setState(nextState)
      setNotice(message)
    }

    try {
      if (state === 'install-ready' && Recognition.install) {
        setState('installing')
        setNotice('Downloading the browser’s dictation language pack…')
        const installed = await Recognition.install(options)
        finish(
          installed
            ? 'Language pack ready. Select the microphone again to dictate.'
            : 'The language pack couldn’t be installed.'
        )
        return
      }

      setState('checking')
      setNotice('Checking on-device dictation…')
      const availability = await Recognition.available(options)
      if (current.current !== recognition) return
      if (availability !== 'available') {
        if (availability === 'downloadable' && Recognition.install) {
          finish('Select the microphone again to download the dictation language pack.', 'install-ready')
        } else {
          finish(availability === 'downloading'
            ? 'The language pack is downloading. Try again when it finishes.'
            : 'On-device dictation is unavailable for your browser language.')
        }
        return
      }

      recognition.onstart = () => {
        if (current.current !== recognition) return
        setState('listening')
        setNotice('Listening… Select the microphone again to stop.')
      }
      recognition.onresult = (event) => {
        if (current.current !== recognition) return
        const parts: string[] = []
        for (let index = event.resultIndex; index < event.results.length; index++) {
          const result = event.results[index]
          if (result.isFinal) parts.push(result[0].transcript.trim())
        }
        const text = parts.filter(Boolean).join(' ')
        if (text) onTranscript(text)
      }
      recognition.onerror = ({ error }) => {
        if (error === 'not-allowed' || error === 'service-not-allowed') {
          finish('Microphone access was blocked. Check this site’s microphone permission.')
        } else if (error === 'audio-capture') {
          finish('The browser couldn’t access a microphone.')
        } else if (error === 'no-speech') {
          finish('No speech was detected. Try again when you’re ready.')
        } else {
          finish('On-device dictation couldn’t continue. Try again or type your prompt.')
        }
      }
      recognition.onend = () => finish('')
      recognition.start()
    } catch {
      finish('On-device dictation couldn’t start. Check your browser’s microphone permissions.')
    }
  }

  return {
    toggle,
    notice,
    listening: state === 'listening',
    installReady: state === 'install-ready',
    busy: state !== 'idle' && state !== 'install-ready',
  }
}
