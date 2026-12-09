import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import ffmpegStatic from "ffmpeg-static";

const exec = promisify(execFile);
export const NOR_QURAN_REEL_SECONDS = 10;

export async function renderNorQuranReel(image: Buffer) {
  const ffmpeg = process.env.PODVERDICT_FFMPEG?.trim() ||
    (typeof ffmpegStatic === "string" ? ffmpegStatic : "ffmpeg");
  const directory = await mkdtemp(join(tmpdir(), "nor-quran-reel-"));
  const source = join(directory, "card.jpg");
  const output = join(directory, "reel.mp4");
  try {
    await writeFile(source, image);
    await exec(ffmpeg, [
      "-hide_banner", "-loglevel", "error", "-nostdin",
      "-f", "image2", "-pattern_type", "none", "-max_pixels", "8294400",
      "-loop", "1", "-framerate", "30", "-i", source,
      "-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo",
      "-t", String(NOR_QURAN_REEL_SECONDS),
      "-vf", "scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2,setsar=1",
      "-c:v", "libx264", "-threads", "4", "-preset", "veryfast", "-tune", "stillimage", "-crf", "19",
      "-pix_fmt", "yuv420p", "-bf", "0", "-c:a", "aac", "-b:a", "128k", "-use_editlist", "0", "-movflags", "+faststart",
      output,
    ], { timeout: 45_000, killSignal: "SIGKILL" });
    return await readFile(output);
  } finally {
    await rm(directory, { recursive: true, force: true }).catch(() => undefined);
  }
}
