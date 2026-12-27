import assert from 'node:assert/strict'
import test from 'node:test'
import { recordingExtension } from './audio.ts'
import { HeadDownTracker, markHeadDown } from './headPose.ts'

test('录制文件扩展名与浏览器实际格式一致', () => {
  for (const [mime, suffix] of [
    ['video/webm;codecs=vp9,opus', 'webm'], ['audio/webm;codecs=opus', 'webm'],
    ['video/mp4; codecs=avc1', 'mp4'], ['audio/mp4;codecs=mp4a.40.2', 'm4a'],
    ['audio/ogg;codecs=opus', 'ogg'], ['audio/wav', 'wav'],
  ]) assert.equal(recordingExtension(mime), suffix)
  assert.throws(() => recordingExtension('audio/unknown'))
})

test('相对抬头基线持续低头 900 毫秒只记录一次，抬头后更新时长', () => {
  const tracker = new HeadDownTracker()
  for (let t = 0; t <= 1500; t += 100) assert.equal(tracker.sample(t, 12), undefined)
  for (let t = 1600; t <= 2600; t += 100) assert.equal(tracker.sample(t, 25), undefined)
  for (let t = 2700; t < 3600; t += 100) assert.equal(tracker.sample(t, 35), undefined)
  assert.deepEqual(tracker.sample(3600, 35), { start_sec: 2.7, end_sec: 3.6, duration_sec: 0.9, source: 'auto' })
  assert.equal(tracker.sample(3700, 35), undefined)
  assert.deepEqual(tracker.sample(3800, 10), { start_sec: 2.7, end_sec: 3.8, duration_sec: 1.1, source: 'auto' })
  assert.equal(tracker.sample(3900, 10), undefined)
})

test('人脸缺失、采样中断和短暂点头不累计，手动标记仍可用', () => {
  const tracker = new HeadDownTracker()
  for (let t = 0; t <= 1500; t += 100) tracker.sample(t, 0)
  for (let t = 1600; t <= 3200; t += 100) assert.equal(tracker.sample(t, t === 2400 ? null : 30), undefined)
  assert.equal(tracker.sample(5000, 30), undefined)
  assert.equal(tracker.sample(5100, 0), undefined)
  assert.deepEqual(markHeadDown([], 0.5), [{ start_sec: 0, end_sec: 0.5, duration_sec: 0.5 }])
})
