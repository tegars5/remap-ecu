#!/bin/sh
# Jalankan test dan build bersamaan; gagal jika salah satunya gagal.
npm run test & t=$!
npm run build & b=$!
wait $t; tr=$?
wait $b; br=$?
echo "test=$tr build=$br"
[ $tr -eq 0 ] && [ $br -eq 0 ]
