#!/bin/bash
# Batch write demonstration: monitor writeback with iostat
OUTPUT_FILE="/tmp/batch_write_test.txt"
COUNT=1000000

echo "Writing $COUNT lines with 64KB buffer..."
for i in $(seq 1 $COUNT); do
    echo "Line $i with some data to fill the buffer" >> "$OUTPUT_FILE"
    if [ $((i % 10000)) -eq 0 ]; then
        echo "Wrote $i lines..."
    fi
done
echo "Done. Check dirty pages: cat /proc/meminfo | grep Dirty"
echo "Run: iostat -x 1"