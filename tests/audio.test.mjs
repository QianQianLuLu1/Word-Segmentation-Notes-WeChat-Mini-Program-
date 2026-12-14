import assert from 'node:assert/strict';
import { readFileSync, statSync, existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { AUDIO_MANIFEST, AUDIO_VOICE } from '../miniprogram/data/audio-manifest.ts';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const MP = join(ROOT, 'miniprogram');
const selected = JSON.parse(readFileSync(join(ROOT, 'data-source', 'audio', 'selected-words.json'), 'utf8'));
const summary = JSON.parse(readFileSync(join(ROOT, 'data-source', 'audio', 'audio-summary.json'), 'utf8'));

let checks = 0;
function ok(name, fn) {
  fn();
  checks += 1;
  console.log(`  ok ${checks} - ${name}`);
}

console.log('audio.test');

ok('1,200 条、id 唯一、顺序与词频清单一致', () => {
  assert.equal(selected.length, 1200);
  const ids = Object.keys(AUDIO_MANIFEST);
  assert.equal(ids.length, 1200);
  assert.deepEqual(ids, selected.map((s) => s.id));
  assert.equal(new Set(ids).size, 1200);
  assert.equal(summary.count, 1200);
});

ok('CET-4 1,176 / CET-6 24，与清单一致', () => {
  const c4 = selected.filter((s) => s.level === 'CET4').length;
  assert.equal(c4, 1176);
  assert.equal(selected.length - c4, 24);
  assert.equal(summary.cet4, 1176);
  assert.equal(summary.cet6, 24);
});

ok('manifest 与文件一一对应（路径、字节、时长、MP3 头）', () => {
  for (const [id, entry] of Object.entries(AUDIO_MANIFEST)) {
    assert.ok(['pkg-audio-a', 'pkg-audio-b'].includes(entry.pkg), id);
    assert.ok(entry.path.startsWith('audio/') && entry.path.endsWith('.mp3'), id);
    const file = join(MP, entry.pkg, entry.path);
    assert.ok(existsSync(file), '缺文件 ' + file);
    assert.equal(statSync(file).size, entry.bytes, id + ' 字节不一致');
    assert.ok(entry.dur >= 100 && entry.dur <= 2000, id + ' 时长异常 ' + entry.dur);
    assert.ok(entry.bytes >= 400 && entry.bytes <= 20000, id + ' 体积异常 ' + entry.bytes);
    const head = readFileSync(file).subarray(0, 3);
    const isId3 = head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x33;
    const isFrame = head[0] === 0xff && (head[1] & 0xe0) === 0xe0;
    assert.ok(isId3 || isFrame, id + ' 不是 MP3');
  }
});

ok('两个分包各 600 条、各 ≤1.85MB、无重叠', () => {
  const stat = { 'pkg-audio-a': 0, 'pkg-audio-b': 0 };
  const count = { 'pkg-audio-a': 0, 'pkg-audio-b': 0 };
  const paths = new Set();
  for (const entry of Object.values(AUDIO_MANIFEST)) {
    stat[entry.pkg] += entry.bytes;
    count[entry.pkg] += 1;
    const key = entry.pkg + '/' + entry.path;
    assert.ok(!paths.has(key), '路径重复 ' + key);
    paths.add(key);
  }
  assert.equal(count['pkg-audio-a'], 600);
  assert.equal(count['pkg-audio-b'], 600);
  assert.ok(stat['pkg-audio-a'] <= 1.85 * 1024 * 1024, 'pkg-audio-a 超限');
  assert.ok(stat['pkg-audio-b'] <= 1.85 * 1024 * 1024, 'pkg-audio-b 超限');
  assert.equal(stat['pkg-audio-a'], summary.packageBytes['pkg-audio-a'].bytes);
  assert.equal(stat['pkg-audio-b'], summary.packageBytes['pkg-audio-b'].bytes);
});

ok('分包目录没有 manifest 之外的多余 mp3', () => {
  for (const pkg of ['pkg-audio-a', 'pkg-audio-b']) {
    const expected = new Set(
      Object.values(AUDIO_MANIFEST)
        .filter((e) => e.pkg === pkg)
        .map((e) => e.path.replace('audio/', '')),
    );
    const files = readdirSync(join(MP, pkg, 'audio')).filter((f) => f.endsWith('.mp3'));
    assert.equal(files.length, 600, pkg);
    for (const f of files) assert.ok(expected.has(f), '多余文件 ' + pkg + '/' + f);
  }
});

ok('voice 固定：模型/配置 sha256、speaker、采样率、码率', () => {
  assert.equal(AUDIO_VOICE.name, 'en_US-libritts_r-medium');
  assert.equal(AUDIO_VOICE.speaker, 0);
  assert.equal(AUDIO_VOICE.sampleRate, 22050);
  assert.equal(AUDIO_VOICE.bitrate, '24kbps');
  assert.equal(AUDIO_VOICE.license, 'CC BY 4.0 (LibriTTS-R)');
  assert.equal(AUDIO_VOICE.modelSha256.length, 64);
  assert.equal(AUDIO_VOICE.configSha256.length, 64);
});

ok('时长分布：500–900ms 占比与 summary 一致', () => {
  const durations = Object.values(AUDIO_MANIFEST).map((e) => e.dur);
  const inRange = durations.filter((d) => d >= 500 && d <= 900).length;
  assert.equal(inRange, summary.durationMs.in500to900);
  assert.ok(inRange / durations.length >= 0.5, '500–900ms 占比过低: ' + inRange);
});

ok('抽样 ffprobe：mp3 / 22050Hz / 单声道 / 可解码', () => {
  const ids = Object.keys(AUDIO_MANIFEST).filter((_, i) => i % 30 === 0).slice(0, 40);
  for (const id of ids) {
    const e = AUDIO_MANIFEST[id];
    const out = execFileSync('ffprobe', [
      '-v', 'error', '-select_streams', 'a:0',
      '-show_entries', 'stream=codec_name,sample_rate,channels',
      '-of', 'csv=p=0', join(MP, e.pkg, e.path),
    ]).toString().trim();
    assert.equal(out, 'mp3,22050,1', id + ' -> ' + out);
  }
});

console.log(`audio.test PASS (${checks} checks)`);
