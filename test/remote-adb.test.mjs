import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { remoteAdbAddress } from '../src/views/RemoteEmulator/AgentEndpoint.mjs';

const source = await readFile(new URL('../src/views/RemoteEmulator/AndroidRemote.vue', import.meta.url), 'utf8');
function declaration(name) {
  const start = source.indexOf(`const ${name} =`);
  const end = source.indexOf('\n};', start) + '\n};'.length;
  assert.ok(start >= 0 && end > start, `missing ${name}`);
  return source.slice(start, end);
}

function session() {
  const agent = { value: { host: '100.112.227.56', remoteUrl: 'wss://proxy.example.com' } };
  const address = { value: '' };
  const loading = { value: true };
  // Exercise the actual Vue message handler and teardown with no device or network side effects.
  return new Function('remoteAdbAddress', 'agent', 'remoteAdbUrl', 'remoteAdbLoading', `
    const endpoint = 'wss://proxy.example.com';
    const resetLatency = () => {};
    const receiveLatency = () => false;
    const libraryInstalling = { value: false };
    const controlReady = { value: false };
    let connectionGeneration = 0, connectionAbort = null, connectionTimer = null;
    let websocket = null, screenWebsocket = null, terminalWebsocket = null;
    let __Scrcpy = null, audioPlayer = null;
    ${declaration('websocketOnmessage')}
    ${declaration('stopConnections')}
    return {
      address: remoteAdbUrl, loading: remoteAdbLoading,
      receive: message => websocketOnmessage({ data: JSON.stringify(message) }),
      close: stopConnections,
    };
  `)(remoteAdbAddress, agent, address, loading);
}

test('SAS messages produce a copyable private TCP address while control uses WSS', () => {
  const view = session();
  view.receive({ msg: 'sas', isEnable: true, port: 39689 });
  assert.equal(view.address.value, '100.112.227.56:39689');
  assert.equal(view.loading.value, false);
  view.receive({ msg: 'sas', isEnable: true, port: 43153 });
  assert.equal(view.address.value, '100.112.227.56:43153');
});

test('failed sharing and disconnected sessions never retain an old ADB port', () => {
  const view = session();
  view.receive({ msg: 'sas', isEnable: true, port: 39689 });
  view.receive({ msg: 'sas', isEnable: true, port: 0 });
  assert.equal(view.address.value, '');
  view.receive({ msg: 'sas', isEnable: true, port: 43153 });
  view.receive({ msg: 'sas', isEnable: false, port: 43153 });
  assert.equal(view.address.value, '');
  view.receive({ msg: 'sas', isEnable: true, port: 39689 });
  view.close();
  assert.equal(view.address.value, '');
  assert.equal(view.loading.value, true);
});
