#!/bin/bash
cd /data/workspace/vinly-shelf
rm -f out/seg*.mp4
for i in $(seq 0 11); do
  start=$(python3 -c "print($i*460/30)")
  intro=0; [ $i -eq 0 ] && intro=1
  INTRO=$intro START_SEC=$start FRAMES=460 OUT=out/seg$i.mp4 node render-seg.mjs > out/seg$i.log 2>&1
  echo "seg$i done $(date +%H:%M:%S)"
done
echo ALL_SEGMENTS_DONE
ls -la out/seg*.mp4
