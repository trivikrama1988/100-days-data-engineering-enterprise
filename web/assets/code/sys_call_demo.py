#!/usr/bin/env python3
"""Compare buffered vs direct I/O with alignment."""
import os
import time
import tempfile

def buffered_write(data: bytes, filename: str):
    with open(filename, 'wb') as f:
        f.write(data)

def direct_write(data: bytes, filename: str):
    fd = os.open(filename, os.O_WRONLY | os.O_CREAT | os.O_DIRECT, 0o644)
    # Align buffer to 4096 bytes
    aligned = bytearray(data)
    pad = (4096 - (len(aligned) % 4096)) % 4096
    aligned.extend(b'\x00' * pad)
    os.write(fd, aligned)
    os.close(fd)

def main():
    data = b'x' * 4096 * 100  # 400KB
    with tempfile.NamedTemporaryFile(delete=False) as tmp:
        tmp_name = tmp.name

    start = time.perf_counter()
    buffered_write(data, tmp_name)
    buffered_duration = time.perf_counter() - start

    start = time.perf_counter()
    direct_write(data, tmp_name + '_direct')
    direct_duration = time.perf_counter() - start

    print(f"Buffered write: {buffered_duration*1000:.2f} ms")
    print(f"Direct write:   {direct_duration*1000:.2f} ms")
    os.unlink(tmp_name)
    os.unlink(tmp_name + '_direct')

if __name__ == '__main__':
    main()
