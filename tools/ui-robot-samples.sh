#!/bin/sh
# Makes the small sample files the click-everything robot loads (a picture, a sound, a short video). Needs FFmpeg.
# Use: sh tools/ui-robot-samples.sh /some/folder   then   ROBOT_SAMPLES=/some/folder node tools/ui-robot.cjs ...
d=${1:-ui-robot-samples}; mkdir -p "$d"; cd "$d" || exit 1
ffmpeg -loglevel error -y -f lavfi -i testsrc2=s=800x600:d=1 -frames:v 1 sample.png
ffmpeg -loglevel error -y -i sample.png sample.jpg
ffmpeg -loglevel error -y -f lavfi -i "sine=f=440:d=2" -ac 2 sample.wav
ffmpeg -loglevel error -y -f lavfi -i testsrc2=s=640x480:r=25:d=2 -f lavfi -i "sine=f=330:d=2" -c:v libvpx -b:v 1M -c:a libopus -shortest sample.webm
