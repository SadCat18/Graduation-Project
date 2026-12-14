import { ref } from 'vue'
import { api } from '../api'

export function voiceFile(samples) {
  const count = Math.min(samples.length, 960000)
  if (count < 16000) throw new Error('录音至少需要 1 秒')
  const bytes = new ArrayBuffer(44 + count * 2)
  const view = new DataView(bytes)
  const tag = (offset, text) => [...text].forEach((char, i) => view.setUint8(offset + i, char.charCodeAt(0)))
  tag(0, 'RIFF')
  view.setUint32(4, bytes.byteLength - 8, true)
  tag(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, 16000, true)
  view.setUint32(28, 32000, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  tag(36, 'data')
  view.setUint32(40, count * 2, true)
  for (let i = 0; i < count; i++) {
    view.setInt16(44 + i * 2, Math.max(-32768, Math.min(32767, Math.round(samples[i] * 32768))), true)
  }
  return new File([bytes], 'voice.wav', { type: 'audio/wav' })
}

export function unheard(item) {
  return item.mine === false && item.messageType === 'voice' && item.voiceListened === false
}

export function useMessageVoice(pendingFile, error, messages, sendVoice) {
  const cancelling = ref(false)
  const levels = ref([])
  const holding = ref(false)
  const audible = ref(null)
  const recording = ref('')
  const seconds = ref(0)
  const playing = ref(null)
  let session
  let player

  function stopAudio() {
    audible.value = null
    player?.request.abort()
    player?.audio.pause()
    if (player?.url) URL.revokeObjectURL(player.url)
    player = null
    playing.value = null
  }

  async function playVoice(item) {
    if (session) return
    const key = item.messageId || item.clientId || 'preview'
    if (player?.key === key && player.url) {
      if (playing.value === key) {
        audible.value = null
        player.audio.pause()
        playing.value = null
        return
      }
      playing.value = key
    } else {
      const same = player?.key === key
      stopAudio()
      if (same) return
      player = { key, audio: new Audio(), request: new AbortController() }
      playing.value = key
    }
    const current = player
    const { audio } = current
    error.value = ''
    try {
      if (!current.url) {
        const blob = item.messageId ? await api.privateAttachment(item, current.request.signal) : item.file || item
        if (current !== player) return
        current.url = URL.createObjectURL(blob)
        audio.src = current.url
        audio.onplaying = async () => {
          if (current !== player || playing.value !== key) return
          audible.value = key
          if (!unheard(item) || current.marking) return
          current.marking = true
          try {
            await api.listenPrivateVoice(item)
            item.voiceListened = true
          } catch {
            current.marking = false
          }
        }
        audio.onended = () => {
          if (current !== player || playing.value !== key) return
          const index = messages.value.findIndex(row => row.messageId === key)
          stopAudio()
          if (item.mine !== false || index < 0 || document.hidden) return
          const next = messages.value.slice(index + 1).find(unheard)
          if (next) playVoice(next)
        }
      }
      await audio.play()
    } catch (err) {
      if (current !== player) return
      if (err.name === 'NotAllowedError' && current.url) {
        playing.value = null
        error.value = '请再次点按播放语音'
        return
      }
      stopAudio()
      error.value = '语音播放失败，请重试'
    }
  }

  function release(s) {
    s.context?.close().catch(() => {})
    s.context = null
    clearTimeout(s.timeout)
    clearInterval(s.timer)
    s.stream?.getTracks().forEach(track => track.stop())
    s.stream = null
  }

  function cancelVoice() {
    stopAudio()
    const s = session
    session = null
    if (s) release(s)
    holding.value = cancelling.value = false
    recording.value = ''
  }

  function stopRecording() {
    const s = session
    if (!s || s.finishing) return
    if (recording.value !== '录音中' || cancelling.value || document.hidden || s.recorder.state !== 'recording') {
      cancelVoice()
      return
    }
    if (performance.now() - s.start < 1000) {
      cancelVoice()
      error.value = '录音至少需要 1 秒'
      return
    }
    s.finishing = true
    recording.value = '处理中'
    try {
      s.recorder.stop()
      release(s)
    } catch { cancelVoice() }
  }

  function moveHold(event) {
    if (!session || session.pointer !== event.pointerId || session.finishing) return
    cancelling.value = event.clientY < session.y - 56
  }

  function endHold(event) {
    if (!session || session.pointer !== event.pointerId) return
    moveHold(event)
    stopRecording()
  }

  function lostHold(event) {
    if (session && session.pointer === event.pointerId && !session.finishing) cancelVoice()
  }

  function beginHold(event) {
    if (!event.isPrimary || event.button !== 0 || session || pendingFile.value) return
    event.currentTarget.setPointerCapture(event.pointerId)
    startRecording(event.pointerId, event.clientY)
  }

  function measure(s) {
    const analyser = s.context.createAnalyser()
    analyser.fftSize = 512
    s.context.createMediaStreamSource(s.stream).connect(analyser)
    const samples = new Float32Array(analyser.fftSize)
    levels.value = Array(21).fill(3)
    return () => {
      analyser.getFloatTimeDomainData(samples)
      let peak = 0
      for (const sample of samples) peak = Math.max(peak, Math.abs(sample))
      levels.value = [...levels.value.slice(1), 3 + Math.round(36 * Math.sqrt(peak))]
    }
  }

  async function startRecording(pointer, y) {
    if (session || pendingFile.value) return
    stopAudio()
    error.value = ''
    const s = { pointer, y }
    session = s
    holding.value = pointer != null
    recording.value = '等待授权'
    const fail = reason => {
      if (s !== session) return
      cancelVoice()
      error.value = reason
    }
    try {
      if (holding.value) {
        s.context = new AudioContext()
        s.context.resume().catch(() => fail('无法启动录音'))
      }
      s.stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } })
      if (session !== s) return release(s)
      if (document.hidden) return cancelVoice()
      const recorder = new MediaRecorder(s.stream)
      s.recorder = recorder
      const chunks = []
      const update = holding.value ? measure(s) : null
      const interrupted = () => fail('录音中断，请重试')
      s.stream.getAudioTracks().forEach(track => {
        track.onended = interrupted
        track.onmute = interrupted
      })
      recorder.ondataavailable = event => chunks.push(event.data)
      recorder.onerror = interrupted
      recorder.onstop = async () => {
        if (session !== s) return
        if (!s.finishing) return interrupted()
        try {
          const context = new OfflineAudioContext(1, 1, 16000)
          const buffer = await context.decodeAudioData(await new Blob(chunks).arrayBuffer())
          if (session !== s) return
          if (document.hidden) return cancelVoice()
          const file = voiceFile(buffer.getChannelData(0))
          cancelVoice()
          if (pointer != null) sendVoice(file)
          else pendingFile.value = file
        } catch (err) {
          fail(err.message === '录音至少需要 1 秒' ? err.message : '录音无法处理，请重新录制')
        }
      }
      recorder.start()
      recording.value = '录音中'
      seconds.value = 0
      s.start = performance.now()
      s.timer = setInterval(() => {
        seconds.value = Math.min(60, Math.floor((performance.now() - s.start) / 1000))
        update?.()
      }, update ? 60 : 250)
      s.timeout = setTimeout(stopRecording, 60000)
    } catch (err) {
      fail(err.name === 'NotAllowedError' ? '请允许麦克风权限后重试' : '无法录音，请检查麦克风及浏览器支持')
    }
  }

  return { recording, seconds, playing, audible, startRecording, stopRecording, cancelVoice, playVoice, stopAudio,
    beginHold, moveHold, endHold, lostHold, cancelling, levels, holding }
}
