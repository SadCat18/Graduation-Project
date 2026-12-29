<template>
  <div v-if="visible" class="annotate-backdrop" role="dialog" aria-modal="true" :aria-label="title" @click.self="emit('close')">
    <div class="annotate-shell">
      <header class="annotate-head">
        <h3>{{ title }}</h3>
        <div class="tool-bar">
          <button type="button" :class="{ active: tool === 'red' }" @click="tool = 'red'">红笔圈出</button>
          <button type="button" :class="{ active: tool === 'green' }" @click="tool = 'green'">绿笔标注</button>
          <button type="button" :class="{ active: tool === 'arrow' }" @click="tool = 'arrow'">箭头</button>
          <button type="button" :class="{ active: tool === 'mosaic' }" @click="tool = 'mosaic'">马赛克</button>
          <button type="button" :disabled="!history.length" @click="undo">撤销</button>
          <button type="button" @click="resetCanvas">重置</button>
        </div>
        <button type="button" class="close-x" aria-label="关闭标注" @click="emit('close')">×</button>
      </header>
      <div class="canvas-stage">
        <canvas
          ref="canvasRef"
          @pointerdown="startDraw"
          @pointermove="moveDraw"
          @pointerup="endDraw"
          @pointerleave="endDraw"
        ></canvas>
      </div>
      <footer class="annotate-foot">
        <small>支持红/绿画笔圈出动作要点、箭头指示或马赛克打码隐私</small>
        <div class="foot-btns">
          <button type="button" class="btn-soft" @click="emit('close')">取消</button>
          <button type="button" class="btn-primary" :disabled="exporting" @click="confirm">
            {{ exporting ? '生成中…' : confirmText }}
          </button>
        </div>
      </footer>
    </div>
  </div>
</template>

<script setup>
import { nextTick, ref, watch } from 'vue'

const props = defineProps({
  visible: Boolean,
  imageUrl: String,
  title: { type: String, default: '图片批注 / 打码' },
  confirmText: { type: String, default: '使用此图' }
})
const emit = defineEmits(['close', 'confirm'])

const canvasRef = ref(null)
const tool = ref('red')
const history = ref([])
const exporting = ref(false)
let baseImg = null
let drawing = false
let startPt = null
let snapshotBeforeArrow = null

watch(() => [props.visible, props.imageUrl], async ([vis, url]) => {
  if (!vis || !url) return
  await nextTick()
  loadImage(url)
})

function loadImage(url) {
  const img = new Image()
  img.crossOrigin = 'anonymous'
  img.onload = () => {
    baseImg = img
    const canvas = canvasRef.value
    if (!canvas) return
    const maxW = 960
    const maxH = 640
    const scale = Math.min(1, maxW / img.naturalWidth, maxH / img.naturalHeight)
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale))
    const ctx = canvas.getContext('2d')
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    history.value = []
  }
  img.src = url
}

function resetCanvas() {
  const canvas = canvasRef.value
  if (!canvas || !baseImg) return
  const ctx = canvas.getContext('2d')
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(baseImg, 0, 0, canvas.width, canvas.height)
  history.value = []
}

function getPt(e) {
  const canvas = canvasRef.value
  const rect = canvas.getBoundingClientRect()
  return {
    x: ((e.clientX - rect.left) / rect.width) * canvas.width,
    y: ((e.clientY - rect.top) / rect.height) * canvas.height
  }
}

function pushUndo() {
  const canvas = canvasRef.value
  if (!canvas) return
  const ctx = canvas.getContext('2d')
  history.value.push(ctx.getImageData(0, 0, canvas.width, canvas.height))
  if (history.value.length > 20) history.value.shift()
}

function undo() {
  const canvas = canvasRef.value
  if (!canvas || !history.value.length) return
  const ctx = canvas.getContext('2d')
  const prev = history.value.pop()
  ctx.putImageData(prev, 0, 0)
}

function startDraw(e) {
  const canvas = canvasRef.value
  if (!canvas) return
  pushUndo()
  drawing = true
  startPt = getPt(e)
  const ctx = canvas.getContext('2d')
  if (tool.value === 'arrow') {
    snapshotBeforeArrow = ctx.getImageData(0, 0, canvas.width, canvas.height)
  } else if (tool.value === 'mosaic') {
    paintMosaic(ctx, startPt.x, startPt.y)
  } else {
    ctx.beginPath()
    ctx.moveTo(startPt.x, startPt.y)
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.lineWidth = 4
    ctx.strokeStyle = tool.value === 'green' ? '#16a34a' : '#ef4444'
  }
}

function moveDraw(e) {
  if (!drawing) return
  const canvas = canvasRef.value
  const ctx = canvas.getContext('2d')
  const pt = getPt(e)
  if (tool.value === 'mosaic') {
    paintMosaic(ctx, pt.x, pt.y)
  } else if (tool.value === 'arrow' && snapshotBeforeArrow) {
    ctx.putImageData(snapshotBeforeArrow, 0, 0)
    drawArrow(ctx, startPt.x, startPt.y, pt.x, pt.y)
  } else {
    ctx.lineTo(pt.x, pt.y)
    ctx.stroke()
  }
}

function endDraw() {
  drawing = false
  snapshotBeforeArrow = null
}

function paintMosaic(ctx, x, y) {
  const block = 14
  const bx = Math.floor(x / block) * block
  const by = Math.floor(y / block) * block
  const data = ctx.getImageData(bx, by, 1, 1).data
  ctx.fillStyle = `rgb(${data[0]},${data[1]},${data[2]})`
  ctx.fillRect(bx, by, block, block)
}

function drawArrow(ctx, x1, y1, x2, y2) {
  const angle = Math.atan2(y2 - y1, x2 - x1)
  const head = 16
  ctx.strokeStyle = '#ef4444'
  ctx.fillStyle = '#ef4444'
  ctx.lineWidth = 4
  ctx.beginPath()
  ctx.moveTo(x1, y1)
  ctx.lineTo(x2, y2)
  ctx.stroke()
  ctx.beginPath()
  ctx.moveTo(x2, y2)
  ctx.lineTo(x2 - head * Math.cos(angle - Math.PI / 6), y2 - head * Math.sin(angle - Math.PI / 6))
  ctx.lineTo(x2 - head * Math.cos(angle + Math.PI / 6), y2 - head * Math.sin(angle + Math.PI / 6))
  ctx.closePath()
  ctx.fill()
}

function confirm() {
  const canvas = canvasRef.value
  if (!canvas || exporting.value) return
  exporting.value = true
  canvas.toBlob(blob => {
    exporting.value = false
    if (blob) {
      emit('confirm', new File([blob], `annotated-${Date.now()}.png`, { type: 'image/png' }))
    }
  }, 'image/png')
}
</script>

<style scoped>
.annotate-backdrop {
  position: fixed;
  inset: 0;
  z-index: 90;
  background: rgba(15, 23, 42, 0.72);
  display: grid;
  place-items: center;
  padding: 16px;
}
.annotate-shell {
  width: min(860px, 96vw);
  max-height: 92dvh;
  display: flex;
  flex-direction: column;
  background: var(--night-surface, #fff);
  color: var(--text, #18181b);
  border-radius: 16px;
  overflow: hidden;
  box-shadow: 0 20px 50px rgba(0, 0, 0, 0.35);
}
.annotate-head {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--line, #e2e8f0);
  flex-wrap: wrap;
}
.annotate-head h3 { margin: 0; font-size: 15px; margin-right: auto; }
.tool-bar { display: flex; gap: 6px; flex-wrap: wrap; }
.tool-bar button {
  padding: 5px 10px;
  border-radius: 8px;
  border: 1px solid var(--line, #cbd5e1);
  background: transparent;
  color: inherit;
  font-size: 12px;
  cursor: pointer;
}
.tool-bar button.active { background: #0f766e; color: #fff; border-color: #0f766e; }
.close-x { border: 0; background: transparent; font-size: 20px; cursor: pointer; color: inherit; }
.canvas-stage {
  flex: 1;
  min-height: 260px;
  overflow: auto;
  display: grid;
  place-items: center;
  padding: 12px;
  background: #0f172a;
}
.canvas-stage canvas {
  max-width: 100%;
  max-height: 62dvh;
  cursor: crosshair;
  touch-action: none;
  border-radius: 6px;
}
.annotate-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 16px;
  border-top: 1px solid var(--line, #e2e8f0);
}
.annotate-foot small { color: var(--text-muted, #64748b); }
.foot-btns { display: flex; gap: 8px; }
</style>
