#!/bin/sh
# Rend les scènes de algorithme.py en 1080p et les assemble en une vidéo.
# Usage, depuis docs/video : sh video.sh [dossier de sortie]
set -eu
sortie="${1:-$PWD/rendu}"
mkdir -p "$sortie"
docker run --rm -v "$PWD:/manim" -v "$sortie:/out" --user "$(id -u):$(id -g)" \
  -e HOME=/tmp manimcommunity/manim:stable \
  manim -r 1920,1080 --frame_rate 30 --media_dir /out --disable_caching algorithme.py -a
dossier="$sortie/videos/algorithme/1080p30"
ls "$dossier"/S*.mp4 | sort | sed "s|^|file '|; s|$|'|" > "$sortie/liste.txt"
ffmpeg -loglevel error -y -f concat -safe 0 -i "$sortie/liste.txt" -c copy \
  "$sortie/planificateur-algorithme.mp4"
echo "$sortie/planificateur-algorithme.mp4"
