import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { AudienceAssetStatus, AudienceManifest, ReactionType } from './types'

export interface LoadedGltfSeat {
  seatId: string
  scene: THREE.Group
  mixer: THREE.AnimationMixer
  actions: Partial<Record<ReactionType, THREE.AnimationAction>>
}

const DEFAULT_MANIFEST: AudienceManifest = {
  version: '1.0',
  mode: 'procedural_default',
  note: '内置程序化低多边形观众（默认离线可用）',
  characters: [],
}

export async function loadAudienceManifest(url = './assets/audience-manifest.json'): Promise<AudienceManifest> {
  try {
    const res = await fetch(url)
    if (!res.ok) return DEFAULT_MANIFEST
    const parsed = (await res.json()) as Partial<AudienceManifest>
    return {
      version: parsed.version ?? '1.0',
      mode: parsed.mode === 'gltf_with_fallback' ? 'gltf_with_fallback' : 'procedural_default',
      note: parsed.note,
      characters: Array.isArray(parsed.characters) ? parsed.characters : [],
    }
  } catch {
    return DEFAULT_MANIFEST
  }
}

export async function loadOptionalGltfSeats(
  totalSeats: number,
  manifestUrl = './assets/audience-manifest.json',
): Promise<{ seats: Map<string, LoadedGltfSeat>; status: AudienceAssetStatus }> {
  const manifest = await loadAudienceManifest(manifestUrl)
  const seats = new Map<string, LoadedGltfSeat>()

  if (manifest.mode !== 'gltf_with_fallback') {
    return {
      seats,
      status: {
        mode: 'procedural',
        loadedGltfCount: 0,
        totalSeats,
        note: '程序化默认观众（零版权风险 · 离线可用 · 预留 .glb 清单槽位）',
      },
    }
  }

  const loader = new GLTFLoader()
  await Promise.all(
    manifest.characters.map(async (entry) => {
      if (!entry.gltfUrl) return
      try {
        const gltf = await loader.loadAsync(entry.gltfUrl)
        const mixer = new THREE.AnimationMixer(gltf.scene)
        const actions: Partial<Record<ReactionType, THREE.AnimationAction>> = {}
        const clipMap = new Map(gltf.animations.map((c) => [c.name.toLowerCase(), c]))
        if (entry.animations) {
          for (const [key, clipName] of Object.entries(entry.animations)) {
            if (!clipName) continue
            const clip = clipMap.get(clipName.toLowerCase())
            if (clip) {
              actions[key as ReactionType] = mixer.clipAction(clip)
            }
          }
        }
        seats.set(entry.id, { seatId: entry.id, scene: gltf.scene, mixer, actions })
      } catch {
        // 单个 glTF 加载失败时静默回退该座位的程序化角色
      }
    }),
  )

  const count = seats.size
  if (count === 0) {
    return {
      seats,
      status: {
        mode: 'procedural',
        loadedGltfCount: 0,
        totalSeats,
        note: '未检测到有效 .glb 文件，已自动回退程序化默认观众',
      },
    }
  }

  return {
    seats,
    status: {
      mode: count >= totalSeats ? 'gltf_full' : 'gltf_partial',
      loadedGltfCount: count,
      totalSeats,
      note: `已加载 ${count}/${totalSeats} 位外部 glTF 角色，其余座位由程序化角色补全`,
    },
  }
}
