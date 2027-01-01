#!/usr/bin/env bash
# Prepares a phone video for the Bird Hide: trims it, makes it a small H.264 file, dissolves the end into the start so it loops
# without a jump, and removes the sound and all hidden details (such as where it was filmed).
#
#     tools/add-bird-clip.sh <video> <start second> <end second> <name>      ->  videos/birds/<name>.mp4
#
# Then list the file in birds.json. Needs ffmpeg. KEEP_SOUND=1 keeps the sound (the loop then has a plain cut instead of a dissolve).
set -euo pipefail
in=$1; start=$2; end=$3; name=$4; out="$(cd "$(dirname "$0")/.." && pwd)/videos/birds/$name.mp4"; mkdir -p "$(dirname "$out")"
len=$(python3 -c "print(round($end - $start, 3))"); off=$(python3 -c "print(round($end - $start - 1.0, 3))")
# at most 1600 pixels on the long side, never made bigger
size="scale='if(gte(iw,ih),min(1600,iw),-2)':'if(gte(iw,ih),-2,min(1600,ih))',setsar=1,fps=30,format=yuv420p"
enc=(-map_metadata -1 -map_chapters -1 -c:v libx264 -pix_fmt yuv420p -preset medium -crf 26 -maxrate 5M -bufsize 10M -profile:v high -level 4.0 -movflags +faststart)
if [ "${KEEP_SOUND:-}" = 1 ]; then ffmpeg -y -loglevel error -ss "$start" -t "$len" -i "$in" -map 0:v:0 -map 0:a:0 -vf "$size" "${enc[@]}" -c:a aac -b:a 96k "$out"
else ffmpeg -y -loglevel error -ss "$start" -t "$len" -i "$in" -an -filter_complex "[0:v:0]$size,split[a][b];[a]trim=start=0.5,setpts=PTS-STARTPTS,settb=1/30,fps=30[m];[b]trim=end=0.5,setpts=PTS-STARTPTS,settb=1/30,fps=30[h];[m][h]xfade=transition=fade:duration=0.5:offset=$off[o]" -map "[o]" "${enc[@]}" "$out"; fi
ls -l "$out"
