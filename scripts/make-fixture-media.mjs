#!/usr/bin/env node
// Regenerates the tiny committed media that fixtures/sample-snapshot.json names (each under 50 KB):
// kajian-subuh.mp3, tahsin-pekan-3.m4a (3 s of silence) and sample.mp4 / sample-phone.mp4 (2 s test
// patterns, 640x360 and 426x240). Needs ffmpeg with libmp3lame, aac and libx264. Only run it to
// change the fixtures; the outputs are committed.
import { execFileSync } from 'node:child_process';
import { statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const out = fileURLToPath(new URL('../fixtures/media/', import.meta.url));
const silence = ['-f', 'lavfi', '-i', 'anullsrc=r=22050:cl=mono', '-t', '3'];
const video = (size, kbps) => ['-f', 'lavfi', '-i', `testsrc2=size=${size}:rate=15:duration=2`, '-c:v', 'libx264', '-preset', 'veryfast', '-b:v', `${kbps}k`, '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an'];
const files = {
  'kajian-subuh.mp3': [...silence, '-c:a', 'libmp3lame', '-b:a', '16k'],
  'tahsin-pekan-3.m4a': [...silence, '-c:a', 'aac', '-b:a', '16k'],
  'sample.mp4': video('640x360', 100),
  'sample-phone.mp4': video('426x240', 60),
};
for (const [name, args] of Object.entries(files)) {
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args, `${out}${name}`], { stdio: 'inherit' });
  console.log(`wrote ${name} (${statSync(`${out}${name}`).size} bytes)`);
}
