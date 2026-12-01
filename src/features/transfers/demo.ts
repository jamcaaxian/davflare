/**
 * Development-only sample transfers (`?transfers-demo`, or `?transfers-demo=conflict` for the
 * conflict question). Loaded lazily from <TransfersHost/> behind `import.meta.env.DEV`, so it never
 * ships in production builds.
 */
import { computeSummary, EMPTY_SUMMARY } from "./engine/store"
import type {
  TransferErrorInfo,
  TransferStatus,
  TransferView,
} from "./engine/types"
import { registerPreviewFile, transfersStore } from "./transfers"

const MB = 1024 * 1024
const FOLDER = "Photos/2026 京都"

interface Spec {
  id: string
  name: string
  status: TransferStatus
  total: number
  done?: number
  speed?: number
  hues?: [number, number]
  contentType?: string
  kind?: TransferView["kind"]
  mode?: TransferView["mode"]
  error?: TransferErrorInfo
  finishedAgo?: number
  folder?: string
}

const SPECS: Spec[] = [
  {
    id: "demo-1",
    name: "金阁寺 · 晨光.jpg",
    status: "running",
    total: 8.4 * MB,
    done: 5.2 * MB,
    speed: 6.1 * MB,
    hues: [38, 8],
  },
  {
    id: "demo-2",
    name: "岚山竹林.jpg",
    status: "running",
    total: 6.9 * MB,
    done: 1.4 * MB,
    speed: 4.3 * MB,
    hues: [105, 160],
  },
  {
    id: "demo-3",
    name: "伏见稻荷.mov",
    status: "running",
    total: 182 * MB,
    done: 61 * MB,
    speed: 9.6 * MB,
    contentType: "video/quicktime",
    mode: "multipart",
  },
  {
    id: "demo-4",
    name: "祇园夜灯.jpg",
    status: "queued",
    total: 7.7 * MB,
    hues: [262, 320],
  },
  {
    id: "demo-5",
    name: "茶室.jpg",
    status: "queued",
    total: 5.1 * MB,
    hues: [28, 92],
  },
  {
    id: "demo-6",
    name: "锦市场.jpg",
    status: "paused",
    total: 9.2 * MB,
    done: 3.6 * MB,
    hues: [198, 232],
  },
  {
    id: "demo-7",
    name: "哲学之道.jpg",
    status: "failed",
    total: 6.3 * MB,
    hues: [338, 18],
    error: { code: "network", message: "Network error", status: 0 },
  },
  {
    id: "demo-8",
    name: "清水寺.jpg",
    status: "completed",
    total: 7.1 * MB,
    done: 7.1 * MB,
    hues: [16, 205],
    finishedAgo: 8_000,
  },
  {
    id: "demo-9",
    name: "行程.pdf",
    status: "completed",
    total: 1.2 * MB,
    done: 1.2 * MB,
    contentType: "application/pdf",
    finishedAgo: 40_000,
  },
  {
    id: "demo-10",
    name: "京都 2026.zip",
    status: "completed",
    total: 0,
    kind: "download",
    mode: "browser",
    contentType: "application/zip",
    finishedAgo: 90_000,
    folder: "Photos",
  },
]

async function sampleImage(
  [from, to]: [number, number],
  name: string
): Promise<File> {
  const size = 120
  const canvas = document.createElement("canvas")
  canvas.width = size
  canvas.height = size
  const context = canvas.getContext("2d")!
  const sky = context.createLinearGradient(0, 0, size, size)
  sky.addColorStop(0, `hsl(${from} 72% 64%)`)
  sky.addColorStop(1, `hsl(${to} 62% 36%)`)
  context.fillStyle = sky
  context.fillRect(0, 0, size, size)
  context.fillStyle = "rgba(255,255,255,0.6)"
  context.beginPath()
  context.arc(size * 0.7, size * 0.3, size * 0.12, 0, Math.PI * 2)
  context.fill()
  context.fillStyle = "rgba(0,0,0,0.24)"
  context.beginPath()
  context.moveTo(0, size)
  context.quadraticCurveTo(size * 0.3, size * 0.5, size * 0.62, size * 0.8)
  context.quadraticCurveTo(size * 0.82, size * 0.62, size, size * 0.72)
  context.lineTo(size, size)
  context.fill()
  const blob = await new Promise<Blob>((resolve) =>
    canvas.toBlob((value) => resolve(value!), "image/jpeg", 0.9)
  )
  return new File([blob], name, { type: "image/jpeg" })
}

export async function startTransfersDemo(): Promise<() => void> {
  const mode = new URLSearchParams(window.location.search).get("transfers-demo")
  const now = Date.now()
  const cleanups: Array<() => void> = []

  const tasks: Record<string, TransferView> = {}
  for (const [index, spec] of SPECS.entries()) {
    if (spec.hues)
      cleanups.push(
        registerPreviewFile(spec.id, await sampleImage(spec.hues, spec.name))
      )
    const done = spec.done ?? 0
    const speed = spec.speed ?? 0
    tasks[spec.id] = {
      id: spec.id,
      kind: spec.kind ?? "upload",
      mode: spec.mode ?? "single",
      name: spec.name,
      key: `${spec.folder ?? FOLDER}/${spec.name}`,
      folder: spec.folder ?? FOLDER,
      status: spec.status,
      bytesTotal: spec.total,
      bytesDone: done,
      speed,
      eta: speed > 0 ? Math.ceil((spec.total - done) / speed) : null,
      error: spec.error,
      contentType: spec.contentType ?? "image/jpeg",
      hasLocalFile: Boolean(spec.hues),
      retries: 0,
      batchId: spec.kind === "download" ? spec.id : "demo",
      createdAt: now - (SPECS.length - index) * 1000,
      finishedAt: spec.finishedAgo ? now - spec.finishedAgo : undefined,
    }
  }
  const order = SPECS.map((spec) => spec.id)
  const publish = () =>
    transfersStore.setState({
      tasks: { ...tasks },
      order,
      summary: computeSummary(order, tasks),
    })
  publish()

  if (mode === "conflict") {
    transfersStore.setState({
      panelOpen: false,
      conflict: {
        conflict: {
          name: "金阁寺 · 晨光.jpg",
          incoming: "file",
          existing: "file",
          files: 1,
        },
        remaining: 3,
        folder: FOLDER,
        resolve: () => undefined,
      },
    })
  } else {
    transfersStore.setState({ panelOpen: true, collapsed: false })
  }

  const timer = setInterval(() => {
    for (const id of order) {
      const task = tasks[id]
      if (task.status !== "running" || task.speed === 0) continue
      const jitter = 0.85 + Math.random() * 0.3
      let done = task.bytesDone + task.speed * 0.4 * jitter
      if (done >= task.bytesTotal) done = task.bytesTotal * 0.12
      tasks[id] = {
        ...task,
        bytesDone: done,
        eta: Math.ceil((task.bytesTotal - done) / task.speed),
      }
    }
    publish()
  }, 400)

  return () => {
    clearInterval(timer)
    for (const cleanup of cleanups) cleanup()
    transfersStore.setState({
      order: [],
      tasks: {},
      summary: EMPTY_SUMMARY,
      panelOpen: false,
      conflict: null,
    })
  }
}
