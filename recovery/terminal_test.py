"""POSIX pseudo-terminal tests. Uses only public data created by vector.mjs."""
import sys
import pathlib
import tempfile

import pexpect


def invoke(args, prompts, status=0):
    child = pexpect.spawn('target/release/pqw-recovery', [str(x) for x in args],
                          encoding='utf-8', timeout=20)
    transcript = ''
    for prompt, answer in prompts:
        child.expect_exact(prompt)
        transcript += child.before
        child.sendline(answer)
    child.expect(pexpect.EOF)
    transcript += child.before
    child.close()
    assert child.exitstatus == status, (status, child.exitstatus)
    assert 'abandon abandon' not in transcript and 'backup-密码' not in transcript
    return transcript


if __name__ == '__main__':
    if sys.argv[1:] == ['--roundtrip']:
        with tempfile.TemporaryDirectory() as tmp:
            src, dst = pathlib.Path(tmp) / 'test.json', pathlib.Path(tmp) / 'test.pqwbackup'
            src.write_bytes(sys.stdin.buffer.read())
            pw = 'offline-rekey-98765'
            invoke(['migrate', src, dst], [('原密码: ', 'new-local-12345'), ('[yes]', 'yes'),
                    ('(12–256): ', pw), ('确认: ', pw), ('秘密: ', '')])
            sys.stdout.buffer.write(dst.read_bytes())
        sys.exit(0)
    vector = pathlib.Path('target/public-vector.pqwbackup')
    password = 'backup-密码-123456'
    source = [('原密码: ', password)]
    save = [('[yes]', 'yes'), ('(12–256): ', 'another-pw-6789'),
            ('确认: ', 'another-pw-6789'), ('秘密: ', '柜子')]
    with tempfile.TemporaryDirectory() as tmp:
        output = pathlib.Path(tmp) / 'fresh.pqwbackup'
        assert 'keys-only' in invoke(['verify', vector], source)
        invoke(['verify', vector], [('原密码: ', 'invalid')], 3)
        invoke(['recover', vector, output], source + [('[yes]', 'no')], 6)
        assert not output.exists()
        for hint in [password, 'another-pw-6789']:
            assert 'HINT' in invoke(['recover', vector, output], source + save[:-1] + [('秘密: ', 'note ' + hint)], 3)
            assert not output.exists()
        invoke(['recover', vector, output], source + save)
        assert output.stat().st_mode & 0o077 == 0
        previous = output.read_bytes()
        invoke(['recover', vector, output], source + save, 5)
        assert previous == output.read_bytes()
        invoke(['verify', output], [('原密码: ', 'another-pw-6789')])
        link = pathlib.Path(tmp) / 'link'
        link.symlink_to(output)
        invoke(['verify', link], [], 5)
        invoke(['encrypt', '-', link], [('助记词: ', 'abandon ' * 11 + 'about')] + save, 5)
        assert previous == output.read_bytes()
        assert len(list(pathlib.Path(tmp).iterdir())) == 2
        print('Terminal prompts, WASM → native, cancellation, rekey, private mode, no overwrite and symlink checks passed')
