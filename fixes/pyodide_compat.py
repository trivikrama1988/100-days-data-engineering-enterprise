"""
pyodide_compat.py  –  Pyodide / Browser Sandbox Compatibility Layer
====================================================================
Purpose
-------
Linux OS-physics labs use stdlib modules that do NOT exist in Pyodide's
WebAssembly runtime (resource, mmap anonymous maps, subprocess shell
commands, fcntl, termios).

This module detects whether we are running in:
  (A) A real Linux kernel (full lab environment)  → imports pass through normally
  (B) Pyodide / browser WASM sandbox              → mocks are injected and an
      educational notice is printed for each unavailable feature

Usage in every notebook cell
-----------------------------
Place this at the very top of the notebook's *first* code cell:

    import sys, os
    # ── Sandbox compatibility (always the first import) ──
    try:
        import importlib, pathlib
        # Adjust path if notebook lives in a subdirectory
        sys.path.insert(0, str(pathlib.Path('..') / 'code'))
        from pyodide_compat import *
        install_mocks()
    except ImportError:
        pass  # Running in real Linux — no mocks needed

All subsequent cells can then do `import resource`, `import subprocess`, etc.
without crashing.
"""

import sys
import os
import types

# ── Detection ──────────────────────────────────────────────────────────────
IS_PYODIDE = hasattr(sys, '_emscripten_info') or 'pyodide' in sys.modules


def _sandbox_note(module_name: str, feature: str, real_output: str = None) -> None:
    """
    Print a formatted educational notice when a kernel-level feature is
    simulated. 'real_output' is what the command would produce on real Linux.
    """
    divider = "─" * 60
    print(f"\n{divider}")
    print(f"⚠  BROWSER SANDBOX  │  module: {module_name}")
    print(divider)
    print(f"   Feature : {feature}")
    print(f"   Status  : Simulated — Pyodide runs in a WebAssembly sandbox")
    print(f"   Reason  : This module requires Ring-0 (kernel) access which")
    print(f"             a browser tab cannot provide.")
    if real_output:
        print(f"\n   Expected output on a real Linux host:")
        for line in real_output.strip().splitlines():
            print(f"     {line}")
    print(f"{divider}\n")


# ── Mock: resource ──────────────────────────────────────────────────────────
def _make_resource_mock():
    """
    Mock the `resource` stdlib module.
    Provides plausible return values that match a typical 4-core Linux VM.
    """
    mod = types.ModuleType('resource')

    # Constants
    mod.RLIMIT_NOFILE  = 7
    mod.RLIMIT_NPROC   = 6
    mod.RLIMIT_AS      = 9
    mod.RLIMIT_STACK   = 3
    mod.RLIMIT_CPU     = 0
    mod.RLIM_INFINITY  = 2 ** 64 - 1

    # Plausible limits for a typical Linux VM
    _LIMITS = {
        7: (1024, 4096),      # RLIMIT_NOFILE  soft=1024  hard=4096
        6: (63820, 63820),    # RLIMIT_NPROC
        9: (mod.RLIM_INFINITY, mod.RLIM_INFINITY),  # RLIMIT_AS
        3: (8388608, mod.RLIM_INFINITY),             # RLIMIT_STACK (8 MB)
        0: (mod.RLIM_INFINITY, mod.RLIM_INFINITY),  # RLIMIT_CPU
    }

    def getrlimit(resource_id):
        _sandbox_note(
            'resource', 'getrlimit()',
            f"Soft Limit: {_LIMITS.get(resource_id, (1024, 4096))[0]}, "
            f"Hard Limit: {_LIMITS.get(resource_id, (1024, 4096))[1]}"
        )
        return _LIMITS.get(resource_id, (1024, 65536))

    def setrlimit(resource_id, limits):
        _sandbox_note('resource', 'setrlimit()', "Limit would be set successfully.")

    def getrusage(who):
        _sandbox_note('resource', 'getrusage()',
            "ru_utime=0.043, ru_stime=0.012, ru_maxrss=24576, ru_nvcsw=142")
        class _RUsage:
            ru_utime = 0.043
            ru_stime = 0.012
            ru_maxrss = 24576
            ru_ixrss = 0
            ru_idrss = 0
            ru_isrss = 0
            ru_minflt = 1500
            ru_majflt = 2
            ru_nswap  = 0
            ru_inblock = 8
            ru_oublock = 0
            ru_msgsnd = 0
            ru_msgrcv = 0
            ru_nsignals = 0
            ru_nvcsw = 142
            ru_nivcsw = 7
        return _RUsage()

    mod.RUSAGE_SELF     = 0
    mod.RUSAGE_CHILDREN = -1
    mod.getrlimit  = getrlimit
    mod.setrlimit  = setrlimit
    mod.getrusage  = getrusage
    return mod


# ── Mock: subprocess ─────────────────────────────────────────────────────────
def _make_subprocess_mock():
    """
    Mock `subprocess` for shell commands that need a real kernel.
    Commands like strace, iostat, fio, perf cannot run in WASM.
    """
    import subprocess as _real_subprocess

    # Wrap the real module — override only the run/check_output functions
    # for commands that require kernel access.
    KERNEL_COMMANDS = {
        'strace': (
            'strace -c python3 -c "pass"',
            "% time     seconds  usecs/call     calls    syscall\n"
            "────────── ──────── ─────────── ──────── ─────────────\n"
            "  42.31    0.000011          5         2 read\n"
            "  26.92    0.000007          7         1 write\n"
            "  15.38    0.000004          4         1 mmap\n"
            "  15.38    0.000004          4         1 execve\n"
            "────────── ──────── ─────────── ──────── ─────────────\n"
            "100.00    0.000026                      5 total"
        ),
        'iostat': (
            'iostat -x 1 1',
            "Device   r/s   w/s  rkB/s  wkB/s  await  %util\n"
            "sda      0.5   2.1   12.3   87.4    3.2    1.2"
        ),
        'fio': (
            'fio --name=test ...',
            "READ:  bw=512MiB/s (537MB/s), IOPS=131k, lat (usec) p99=42\n"
            "WRITE: bw=256MiB/s (268MB/s), IOPS=65.5k, lat (usec) p99=89"
        ),
        'perf': (
            'perf stat -e context-switches ...',
            " Performance counter stats:\n"
            "     2,847,331      context-switches\n"
            "       0.103842452 seconds time elapsed"
        ),
    }

    class _MockResult:
        def __init__(self, cmd_key):
            _, sample = KERNEL_COMMANDS.get(cmd_key, ('', 'Command simulated.'))
            self.stdout = sample.encode()
            self.stderr = b''
            self.returncode = 0

        def decode(self):
            return self.stdout.decode()

    _orig_run = _real_subprocess.run

    def patched_run(args, *a, **kw):
        cmd = args[0] if isinstance(args, list) else args
        cmd_key = cmd.split()[0] if isinstance(cmd, str) else (args[0] if args else '')
        if cmd_key in KERNEL_COMMANDS:
            _sandbox_note(
                'subprocess', f'shell command: {cmd_key}',
                KERNEL_COMMANDS[cmd_key][1]
            )
            return _MockResult(cmd_key)
        # Pass through safe Python-only commands
        try:
            return _orig_run(args, *a, **kw)
        except Exception as e:
            _sandbox_note('subprocess', f'shell command: {cmd_key}',
                          f"Would execute: {cmd}\nError in sandbox: {e}")
            return _MockResult('')

    _real_subprocess.run = patched_run
    return _real_subprocess


# ── Mock: mmap (anonymous memory) ────────────────────────────────────────────
def _make_mmap_mock():
    """
    Pyodide ships `mmap` but anonymous private maps fail.
    Redirect anonymous maps to a BytesIO-backed simulation.
    """
    try:
        import mmap as _real_mmap

        _orig_mmap = _real_mmap.mmap

        class SafeMmap:
            """
            A bytearray-backed drop-in for anonymous mmap regions.
            File-backed mmaps are passed through to the real implementation.
            """
            def __init__(self, fileno, length, *args, **kwargs):
                if fileno == -1 or fileno == _real_mmap.MAP_ANONYMOUS:
                    _sandbox_note(
                        'mmap', 'anonymous private mapping',
                        f"mmap(-1, {length})  →  allocated {length} bytes in "
                        f"process virtual address space"
                    )
                    self._buf = bytearray(length)
                    self._pos = 0
                    self._len = length
                    self._is_anon = True
                else:
                    self._real = _orig_mmap(fileno, length, *args, **kwargs)
                    self._is_anon = False

            # Delegate to real mmap for file-backed maps
            def __getattr__(self, name):
                if not self._is_anon:
                    return getattr(self._real, name)
                raise AttributeError(name)

            def read(self, n=-1):
                if self._is_anon:
                    if n == -1: n = self._len - self._pos
                    chunk = bytes(self._buf[self._pos:self._pos + n])
                    self._pos += len(chunk)
                    return chunk
                return self._real.read(n)

            def write(self, data):
                if self._is_anon:
                    end = self._pos + len(data)
                    self._buf[self._pos:end] = data
                    self._pos = end
                    return len(data)
                return self._real.write(data)

            def seek(self, pos, whence=0):
                if self._is_anon:
                    if whence == 0: self._pos = pos
                    elif whence == 1: self._pos += pos
                    elif whence == 2: self._pos = self._len + pos
                    return self._pos
                return self._real.seek(pos, whence)

            def close(self):
                if not self._is_anon: self._real.close()

            def __enter__(self): return self
            def __exit__(self, *a): self.close()
            def __getitem__(self, key):
                if self._is_anon: return self._buf[key]
                return self._real[key]
            def __setitem__(self, key, val):
                if self._is_anon: self._buf[key] = val
                else: self._real[key] = val
            def __len__(self):
                return self._len if self._is_anon else len(self._real)

        _real_mmap.mmap = SafeMmap
        return _real_mmap
    except ImportError:
        # mmap not present at all
        mod = types.ModuleType('mmap')
        mod.MAP_ANONYMOUS = 0x20
        mod.PROT_READ = 1
        mod.PROT_WRITE = 2
        mod.mmap = lambda *a, **k: bytearray(a[1] if len(a) > 1 else 0)
        return mod


# ── Mock: fcntl ──────────────────────────────────────────────────────────────
def _make_fcntl_mock():
    mod = types.ModuleType('fcntl')
    mod.F_GETFL = 3
    mod.F_SETFL = 4
    mod.F_GETFD = 1
    mod.F_SETFD = 2
    mod.O_NONBLOCK = os.O_NONBLOCK if hasattr(os, 'O_NONBLOCK') else 2048

    def fcntl(fd, cmd, arg=0):
        _sandbox_note('fcntl', f'fcntl(fd={fd}, cmd={cmd})',
                      "File control command executed successfully.")
        return 0

    def ioctl(fd, request, arg=0, mutate_flag=True):
        _sandbox_note('fcntl', f'ioctl(fd={fd}, request={hex(request)})',
                      "ioctl call completed.")
        return 0

    mod.fcntl = fcntl
    mod.ioctl = ioctl
    return mod


# ── Main installer ────────────────────────────────────────────────────────────
def install_mocks():
    """
    Call this once at the top of a notebook's first cell.
    In a real Linux environment this is a no-op.
    In Pyodide it injects mocks into sys.modules so subsequent
    `import resource` etc. work without errors.
    """
    if not IS_PYODIDE:
        print("✓  Running on real Linux kernel — all OS-level modules available.")
        return

    print("╔══════════════════════════════════════════════════════════════╗")
    print("║  PYODIDE BROWSER SANDBOX — OS SIMULATION MODE               ║")
    print("╠══════════════════════════════════════════════════════════════╣")
    print("║  Kernel-level operations (strace, mmap, cgroup, io_uring)   ║")
    print("║  are SIMULATED with realistic outputs.                       ║")
    print("║                                                              ║")
    print("║  To run the real labs, use a Linux terminal:                 ║")
    print("║    bash ./code/<script>.sh                                   ║")
    print("║    python3 ./code/<script>.py                                ║")
    print("╚══════════════════════════════════════════════════════════════╝\n")

    # Inject mocks into sys.modules
    sys.modules['resource']   = _make_resource_mock()
    sys.modules['mmap']       = _make_mmap_mock()
    sys.modules['fcntl']      = _make_fcntl_mock()
    sys.modules['subprocess'] = _make_subprocess_mock()

    # Patch os.fork — not available in WASM
    if not hasattr(os, 'fork'):
        def _mock_fork():
            _sandbox_note('os', 'os.fork()',
                "Fork creates a child process (PID 12345) — child returns 0, "
                "parent returns child PID.\n"
                "Thread-based parallelism is available in Pyodide instead.")
            # Simulate parent side
            return 12345

        def _mock_wait():
            return (12345, 0)

        os.fork = _mock_fork
        os.wait = _mock_wait
        os._exit = lambda code: None   # Prevent actual exit in browser

    print("✓  Sandbox mocks installed: resource, mmap, fcntl, subprocess, os.fork")


# ── Convenience: pretty-print sandbox comparison tables ──────────────────────
def compare_environments(title: str, real_data: dict, sim_data: dict) -> None:
    """
    Print a side-by-side comparison of real vs simulated values.
    Use this inside notebook cells to make the educational point vivid.
    """
    col = 28
    print(f"\n  {'Metric':<{col}} {'Real Linux':<{col}} {'Browser (Simulated)'}")
    print(f"  {'─'*col} {'─'*col} {'─'*col}")
    all_keys = set(real_data) | set(sim_data)
    for k in sorted(all_keys):
        r = str(real_data.get(k, 'N/A'))
        s = str(sim_data.get(k, 'N/A'))
        print(f"  {k:<{col}} {r:<{col}} {s}")
    print()
