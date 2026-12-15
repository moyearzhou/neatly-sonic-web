#!/usr/bin/env python3
"""Register the ADB identity of this computer or executor with MST."""
import argparse
import getpass
import json
import os
from pathlib import Path
import socket
import subprocess
import tempfile
import urllib.error
import urllib.parse
import urllib.request


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def adb_home():
    override = os.environ.get('ANDROID_USER_HOME')
    if override:
        return Path(override)
    return Path(os.environ.get('ANDROID_SDK_HOME') or Path.home()) / '.android'


def ensure_adb_key(directory):
    directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    key = directory / 'adbkey'
    public = directory / 'adbkey.pub'
    if not key.exists():
        subprocess.run(['adb', 'keygen', str(key)], check=True, stdout=subprocess.DEVNULL)
    if not public.is_file():
        raise RuntimeError('找不到 adbkey.pub，请先在当前系统账号下启动 adb。')
    return public.read_text(encoding='ascii').split()[0]


def safe_save(path, data):
    with tempfile.NamedTemporaryFile(mode='w', dir=path.parent, delete=False, encoding='utf-8') as tmp:
        try:
            json.dump(data, tmp)
            tmp.close()
            os.replace(tmp.name, path)
        finally:
            Path(tmp.name).unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--server', default='https://mst.zotpaper.cn')
    parser.add_argument('--name', default=socket.gethostname()[:96])
    parser.add_argument('--code-stdin', action='store_true', help='Read the one-time code from standard input')
    args = parser.parse_args()
    server = args.server.rstrip('/')
    url = urllib.parse.urlsplit(server)
    if not url.hostname or url.username or url.password or url.query or url.fragment or url.path:
        parser.error('--server 须为 MST 站点地址')
    if url.scheme != 'https' and not (url.scheme == 'http' and url.hostname in ('localhost', '127.0.0.1', '::1')):
        parser.error('--server 须使用 HTTPS')
    directory = adb_home()
    command = urllib.request.Request(server + '/server/api/controller/remote-sessions/adb-pair',
                                     headers={'Content-Type': 'application/json'}, method='POST')
    try:
        public_key = ensure_adb_key(directory)
        code = (input() if args.code_stdin else getpass.getpass('MST 一次性登记码：')).strip()
        command.data = json.dumps({'code': code, 'name': args.name, 'publicKey': public_key}).encode()
        with urllib.request.build_opener(NoRedirect()).open(command, timeout=15) as response:
            result = json.load(response)
        if result.get('code') != 2000:
            raise RuntimeError(result.get('message') or 'MST 登记失败')
        registration = result['data']['registrationId']
        safe_save(directory / 'mst-adb-registration.json', {'server': server, 'registrationId': registration})
        print('ADB 客户端登记成功。以后可以直接使用 MST 提供的 adb connect 命令。')
    except (OSError, subprocess.CalledProcessError, ValueError, RuntimeError, KeyError, EOFError) as error:
        parser.exit(1, f'登记失败：{error}\n')


if __name__ == '__main__':
    main()
