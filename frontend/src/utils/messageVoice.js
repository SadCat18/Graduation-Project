import { ref } from 'vue'
import { api } from '../api'

export function voiceFile(samples) {
  const count = Math.min(samples.length, 960000)
  if (count < 8000) throw new Error('录音至少需要 0.5 秒')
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

export function useMessageVoice(pendingFile, error) {
  const recording = ref('')
  const seconds = ref(0)
  const playing = ref(null)
  let session
  let player

  function stopAudio() {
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
        audio.onended = () => { if (current === player) stopAudio() }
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
    clearTimeout(s.timeout)
    clearInterval(s.timer)
    s.stream?.getTracks().forEach(track => track.stop())
    s.stream = null
  }

  function cancelVoice() {
    stopAudio()
    if (session) {
      release(session)
      session = null
    }
    recording.value = ''
  }

  function stopRecording() {
    if (recording.value !== '录音中') return
    recording.value = '处理中'
    const s = session
    if (s.recorder.state !== 'inactive') s.recorder.stop()
    release(s)
  }

  async function startRecording() {
    if (session || pendingFile.value) return
    stopAudio()
    error.value = ''
    const s = {}
    session = s
    recording.value = '等待授权'
    const fail = reason => {
      if (s !== session) return
      cancelVoice()
      error.value = reason
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } })
      s.stream = stream
      if (session !== s) return release(s)
      const recorder = new MediaRecorder(stream)
      s.recorder = recorder
      const chunks = []
      recorder.ondataavailable = event => chunks.push(event.data)
      recorder.onerror = () => fail('录音失败，请重试')
      recorder.onstop = async () => {
        if (session !== s) return
        release(s)
        recording.value = '处理中'
        try {
          const context = new OfflineAudioContext(1, 1, 16000)
          const buffer = await context.decodeAudioData(await new Blob(chunks).arrayBuffer())
          if (session !== s) return
          pendingFile.value = voiceFile(buffer.getChannelData(0))
          cancelVoice()
        } catch (err) {
          fail(err.message === '录音至少需要 0.5 秒' ? err.message : '录音无法处理，请重新录制')
        }
      }
      recorder.start()
      recording.value = '录音中'
      seconds.value = 0
      const start = performance.now()
      s.timer = setInterval(() => { seconds.value = Math.floor((performance.now() - start) / 1000) }, 250)
      s.timeout = setTimeout(stopRecording, 60000)
    } catch (err) {
      fail(err.name === 'NotAllowedError' ? '请允许麦克风权限后重试' : '无法录音，请检查麦克风及浏览器支持')
    }
  }

  return { recording, seconds, playing, startRecording, stopRecording, cancelVoice, playVoice, stopAudio }
}
