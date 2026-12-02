import path from 'node:path';
import { availableEncoders, runFfmpeg } from '../../helpers/ffmpeg.js';

const encoders = availableEncoders();

export function createVideoFixture(directory) {
  const fixture = path.join(directory, 'fixture.mp4');
  const encoder = ['libx264', 'libopenh264', 'h264'].find((candidate) => encoders.includes(candidate));
  if (!encoder) throw new Error('No supported H.264 encoder is available for the E2E media fixture.');
  runFfmpeg(['-f', 'lavfi', '-i', 'testsrc=size=160x90:rate=12', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000', '-t', '3', '-c:v', encoder, '-pix_fmt', 'yuv420p', '-c:a', 'aac', fixture]);
  return fixture;
}
