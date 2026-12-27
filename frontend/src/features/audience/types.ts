import type { Preset } from '../../lib/types'

export type ReactionType = 'idle' | 'nod' | 'distracted' | 'whisper' | 'smile'

export type CameraViewMode = 'podium' | 'front_row' | 'wide'

export interface AudioFeatureSnapshot {
  rms: number
  pauseMs: number
  speakingRatio: number
  speechRateCpm: number
  energyVariance: number
  isSpeaking: boolean
  source: 'mic' | 'sim'
  timestampMs: number
}

export interface SeatSpec {
  seatId: string
  label: string
  row: 0 | 1
  col: 0 | 1 | 2 | 3
  partnerDir: -1 | 1
  phaseBias: number
}

export interface SeatReaction {
  seatId: string
  label: string
  row: 0 | 1
  col: 0 | 1 | 2 | 3
  reaction: ReactionType
  intensity: number
  partnerDir: -1 | 1
  reason: string
}

export interface RuleEvaluation {
  dominantReaction: ReactionType
  dominantLabel: string
  triggerReason: string
  latencyMs: number
  seatReactions: SeatReaction[]
  activePreset: Preset
  reactionCounts: Record<ReactionType, number>
}

export interface AudienceManifestCharacter {
  id: string
  label: string
  gltfUrl: string | null
  license?: string
  source?: string
  animations?: Partial<Record<ReactionType, string>>
}

export interface AudienceManifest {
  version: string
  mode: 'procedural_default' | 'gltf_with_fallback'
  note?: string
  characters: AudienceManifestCharacter[]
}

export interface AudienceAssetStatus {
  mode: 'procedural' | 'gltf_partial' | 'gltf_full'
  loadedGltfCount: number
  totalSeats: number
  note: string
}
