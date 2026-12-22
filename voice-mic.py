#!/usr/bin/python3
"""Chrome native messaging helper for a temporary PipeWire virtual microphone."""
import base64
import ctypes
import signal
import hashlib
import json
import os
from pathlib import Path
import shutil
import struct
import subprocess
import sys
import time

HOST = 'local.voice_notes.microphone'
ROOT = Path(__file__).resolve().parent
# Chrome IDs for unpacked extensions without a manifest key depend on the path.
EXTENSION_ID = hashlib.sha256(os.fsencode(ROOT / 'extension')).hexdigest()[:32].translate(
    str.maketrans('0123456789abcdef', 'abcdefghijklmnop'))
ORIGIN = f'chrome-extension://{EXTENSION_ID}/'
MIC = 'voice_notes_mic'
SINK = 'voice_notes_sink'


BROWSERS = {'chrome': 'google-chrome', 'brave': 'BraveSoftware/Brave-Browser'}


def install(browser):
    for command in ('pw-loopback', 'pw-play', 'pw-dump', 'pw-metadata'):
        if not shutil.which(command):
            raise SystemExit(f'{command} is required. Install pipewire-bin first.')
    path = ROOT / 'voice-mic.py'
    path.chmod(path.stat().st_mode | 0o100)
    folder = Path(os.environ.get('XDG_CONFIG_HOME') or Path.home() / '.config') / BROWSERS[browser] / 'NativeMessagingHosts'
    folder.mkdir(mode=0o700, parents=True, exist_ok=True)
    manifest = folder / (HOST + '.json')
    data = dict(name=HOST, description='Voice Notes virtual microphone', path=str(path),
                type='stdio', allowed_origins=[ORIGIN])
    if manifest.exists():
        if json.loads(manifest.read_text()) != data:
            raise SystemExit(f'Existing registration differs. Check {manifest}.')
    else:
        with manifest.open('x') as f:
            json.dump(data, f, indent=2)
    print('Registered', manifest, 'for', EXTENSION_ID)


def send(status):
    payload = json.dumps({'status': status}).encode()
    sys.stdout.buffer.write(struct.pack('=I', len(payload)) + payload)
    sys.stdout.buffer.flush()


def read():
    header = sys.stdin.buffer.read(4)
    if not header:
        return None
    size, = struct.unpack('=I', header)
    if size > 8_000_000:
        raise ValueError('Oversized message')
    return json.loads(sys.stdin.buffer.read(size))


def graph():
    return json.loads(subprocess.check_output(['pw-dump'], timeout=3))


def inspect_route(objects):
    props = {o['id']: o['info']['props'] for o in objects if o['type'].endswith(':Node')}
    nodes = {p.get('node.name'): i for i, p in props.items()}
    if MIC not in nodes or SINK not in nodes:
        return 'offline', None

    def browser_input(node_id):
        app = props.get(node_id, {}).get('application.name', '').lower().removesuffix(' input')
        return app in ('google chrome', 'chrome', 'chromium', 'brave', 'brave browser')

    listeners, other_inputs = set(), set()
    for obj in objects:
        if not obj['type'].endswith(':Link') or obj['info']['state'] != 'active':
            continue
        link = obj['info']
        target = link['input-node-id']
        if link['output-node-id'] == nodes[MIC]:
            listeners.add(target)
        elif browser_input(target) and props[target].get('media.class') == 'Stream/Input/Audio':
            other_inputs.add(target)
    # Count recording streams, not the individual links of a stereo stream.
    if len(listeners) + len(other_inputs) > 1:
        return 'multiple', None
    if listeners:
        return ('ready' if browser_input(next(iter(listeners))) else 'other'), None
    if other_inputs:
        return 'wrongInput', next(iter(other_inputs))
    return 'idle', None


def routing(objects):
    return inspect_route(objects)[0]


def switch_input():
    # Only move the sole active browser capture. Never change the desktop default.
    state, stream = inspect_route(graph())
    if state != 'wrongInput':
        return state
    try:
        subprocess.run(['pw-metadata', '-n', 'default', str(stream), 'target.object',
                        MIC, 'Spa:String'], stdout=subprocess.DEVNULL, timeout=2, check=True)
    except (OSError, subprocess.SubprocessError):
        return 'switchFailed'
    for _ in range(15):
        time.sleep(.1)
        state = routing(graph())
        if state == 'ready':
            return state
    return 'switchFailed'


def stop_with_host():
    # Linux PR_SET_PDEATHSIG also stops the audio tools if Chrome kills this host.
    ctypes.CDLL(None).prctl(1, signal.SIGTERM, 0, 0, 0)


def serve():
    if any(o.get('info', {}).get('props', {}).get('node.name') in (MIC, SINK)
           for o in graph() if o.get('info')):
        return send('busy')
    loop = subprocess.Popen(['pw-loopback', '-c', '1', '-m', 'MONO',
        '-i', f'node.name={SINK} media.class=Audio/Sink node.description="Voice Notes Feed" priority.session=1 node.virtual=true',
        '-o', f'node.name={MIC} media.class=Audio/Source node.description="Voice Notes Mic" priority.session=1 node.virtual=true'],
        stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, preexec_fn=stop_with_host)
    try:
        for _ in range(30):
            time.sleep(.1)
            if loop.poll() is not None:
                return send('offline')
            if routing(graph()) != 'offline':
                break
        else:
            return send('offline')
        send('connected')
        while (request := read()) is not None:
            if request.get('action') == 'switch':
                send('switch:' + (switch_input() if loop.poll() is None else 'offline'))
                continue
            if request.get('action') == 'check':
                state = routing(graph()) if loop.poll() is None else 'offline'
                send('route:' + state)
                continue
            if request.get('action') != 'play':
                return
            pcm = base64.b64decode(request['pcm'], validate=True)
            if not pcm or len(pcm) % 2 or len(pcm) > 32000 * 180:
                return send('invalid')
            state = routing(graph()) if loop.poll() is None else 'offline'
            if state != 'ready':
                send(state)
                continue
            send('playing')
            subprocess.run(['pw-play', '--raw', '--channels', '1', '--rate', '16000',
                            '--format', 's16', '--target', SINK, '--properties',
                            'node.dont-reconnect=true node.dont-fallback=true', '-'],
                           input=pcm, preexec_fn=stop_with_host, stdout=subprocess.DEVNULL, timeout=len(pcm)/32000+5, check=True)
            send('done' if routing(graph()) == 'ready' else 'interrupted')
    finally:
        loop.terminate()
        loop.wait(timeout=3)


if __name__ == '__main__':
    if sys.argv[1:] == ['--install']:
        install('chrome')
    elif len(sys.argv) == 3 and sys.argv[1] == '--install' and sys.argv[2] in BROWSERS:
        install(sys.argv[2])
    elif sys.argv[1:2] == [ORIGIN]:
        try:
            serve()
        except (OSError, ValueError, subprocess.SubprocessError):
            send('offline')
    else:
        raise SystemExit('Run python3 voice-mic.py --install brave or --install chrome from the project directory.')
