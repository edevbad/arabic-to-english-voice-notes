import runpy
from pathlib import Path
import unittest
import tempfile
import json
from unittest.mock import patch

helper = runpy.run_path(str(Path(__file__).resolve().parents[1] / 'voice-mic.py'))
routing = helper['routing']


def node(number, name, app=''):
    return {'id': number, 'type': 'PipeWire:Interface:Node',
            'info': {'props': {'node.name': name, 'application.name': app}}}


def link(number):
    return {'type': 'PipeWire:Interface:Link', 'info': {
        'output-node-id': 1, 'input-node-id': number, 'state': 'active'}}


class RoutingTest(unittest.TestCase):
    def test_brave_registration(self):
        with tempfile.TemporaryDirectory() as config, patch.dict('os.environ', {'XDG_CONFIG_HOME': config}):
            helper['install']('brave')
            path = Path(config) / 'BraveSoftware/Brave-Browser/NativeMessagingHosts/local.voice_notes.microphone.json'
            self.assertEqual(json.loads(path.read_text())['allowed_origins'], [helper['ORIGIN']])
            self.assertFalse((Path(config) / 'google-chrome').exists())

    def test_wrong_microphone_and_concurrent_recording(self):
        browser = node(3, 'Brave input', 'Brave input')
        browser['info']['props']['media.class'] = 'Stream/Input/Audio'
        graph = [node(1, 'voice_notes_mic'), node(2, 'voice_notes_sink'), browser,
                 node(4, 'built-in'), node(5, 'other', 'Other')]
        physical = link(3)
        physical['info']['output-node-id'] = 4
        self.assertEqual(routing(graph + [physical]), 'wrongInput')
        self.assertEqual(routing(graph + [physical, link(3)]), 'multiple')
        physical['info']['state'] = 'paused'
        self.assertEqual(routing(graph + [physical]), 'idle')
        self.assertEqual(routing(graph + [link(3), link(3)]), 'ready')

    def test_switch_only_moves_a_single_browser_capture(self):
        switch = helper['switch_input']
        browser = node(3, 'Brave input', 'Brave input')
        browser['info']['props']['media.class'] = 'Stream/Input/Audio'
        graph = [node(1, 'voice_notes_mic'), node(2, 'voice_notes_sink'), browser, node(4, 'other')]
        wrong = link(3)
        wrong['info']['output-node-id'] = 4
        with patch.dict(switch.__globals__, graph=lambda: graph), patch('subprocess.run') as run:
            self.assertEqual(switch(), 'idle')
            graph.extend([wrong, link(4)])
            self.assertEqual(switch(), 'multiple')
            run.assert_not_called()
            graph.pop()
            def move(*args, **kwargs):
                wrong['info']['output-node-id'] = 1
            run.side_effect = move
            self.assertEqual(switch(), 'ready')
            self.assertEqual(run.call_args.args[0], ['pw-metadata', '-n', 'default', '3',
                                                    'target.object', 'voice_notes_mic', 'Spa:String'])

    def test_only_one_browser_listener(self):
        graph = [node(1, 'voice_notes_mic'), node(2, 'voice_notes_sink'),
                 node(3, 'browser', 'Google Chrome input'), node(4, 'recorder', 'Other')]
        self.assertEqual(routing([]), 'offline')
        self.assertEqual(routing(graph), 'idle')
        self.assertEqual(routing(graph + [link(4)]), 'other')
        self.assertEqual(routing(graph + [link(3), link(4)]), 'multiple')
        for app in ('Google Chrome input', 'Brave input', 'Brave Browser', 'Chromium input'):
            graph[2] = node(3, 'browser', app)
            self.assertEqual(routing(graph + [link(3)]), 'ready')
