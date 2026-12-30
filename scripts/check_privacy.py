"""Run from the repository root before publishing. Uses only Python 3 and Git."""
import re
import subprocess
import sys
import zipfile
from pathlib import Path


def git(*args):
    return subprocess.check_output(["git", *args])


def require(condition, reason):
    if not condition:
        raise SystemExit("AuraVR privacy check failed - " + reason)


identity = re.compile(rb"^[^<>]*<[\w.+-]+@users\.noreply\.github\.com> ", re.I)
email = re.compile(rb"[\w.+-]{1,64}@(?!users\.noreply\.github\.com\b)[\w.-]{1,64}\.[a-z]{2,12}\b", re.I)
private = re.compile(rb"(?i)[A-Z]:[\\/]+Users[\\/]+|/Users[/]|-----BEGIN [\w ]*PRIVATE KEY-----|"
                     rb"github_pat_[a-z0-9_]{32}|gh[pousr]_[a-z0-9]{32}|AKIA[A-Z0-9]{16}|"
                     rb"[?&#](?:token|password|secret|key)=[\w-]{16}")
blocked = re.compile(rb"(?i)(?:^|/)(?:\.env(?:\..*)?|local\.properties)$|"
                     rb"\.(?:pdb|pfx|p12|pem|key|keystore|jks|log|csv|mp4|mkv|mov|zip|apk|bundle|aab|bag)$|"
                     rb"(?:kalibr_.*chain|camchain.*)\.ya?ml$")


def inspect(name, data, binary=False):
    require(not blocked.search(name), "private file type or nested archive")
    content = name + b"\n" + data.replace(b"\0", b"")
    require(not private.search(content), "local path or credential")
    # Third-party compiled dependencies contain vendor email addresses.
    if not binary:
        for match in re.finditer(b"@", content):
            offset = match.start()
            require(not email.search(content[max(0, offset-64):offset+80]), "email outside GitHub noreply")


def check_package(path):
    if path.is_dir():
        for file in path.rglob("*"):
            if file.is_file():
                binary = file.suffix in (".wasm", ".task") or (
                    file.suffix == ".dll" and "auravr" not in file.name.lower())
                inspect(file.relative_to(path).as_posix().encode(), file.read_bytes(), binary)
        return
    require(path.is_file(), "missing release file")
    with zipfile.ZipFile(path) as archive:
        for item in archive.infolist():
            binary = item.filename.endswith((".wasm", ".so", ".dex", ".task")) or (
                item.filename.endswith(".dll") and "auravr" not in Path(item.filename).name.lower())
            inspect(item.filename.encode(), archive.read(item), binary)


def check_diff(*args):
    # Read exact blobs, including partially staged files.
    fields = git("diff", "--raw", "--no-abbrev", "--no-renames",
                 "--diff-filter=ACMT", "-z", *args).split(b"\0")
    for header, name in zip(fields[::2], fields[1::2]):
        oid = header.split()[3].decode()
        if name.lower().endswith((b".jpg", b".jpeg", b".png", b".webp", b".gif")):
            reviewed = subprocess.run(["git", "config", "--local", "--get-all", "auravr.reviewedImage"],
                                      stdout=subprocess.PIPE).stdout.splitlines()
            require(oid.encode() in reviewed, "review image before allowing its blob " + oid)
        inspect(name, git("cat-file", "blob", oid))


def check_push(tip, base):
    for oid in (tip, base):
        require(re.fullmatch("[a-f0-9]{40,64}", oid), "invalid Git object")
    if not int(tip, 16):
        return
    if git("cat-file", "-t", tip).strip() == b"tag":
        tag = git("cat-file", "tag", tip)
        inspect(b"tag", tag)
        require(b"\ntype commit\n" in tag, "expected a commit tag")
    tip = git("rev-parse", "--verify", tip + "^{commit}").strip().decode()
    rev = base + ".." + tip if int(base, 16) else tip
    for sha in git("rev-list", rev).decode().splitlines():
        commit = git("cat-file", "commit", sha)
        headers = commit.split(b"\n\n", 1)[0]
        for role in (b"author ", b"committer "):
            require(identity.match(headers.split(b"\n" + role, 1)[1]), "use a GitHub noreply address")
        inspect(b"commit", commit)
        parents = git("rev-list", "--parents", "-n1", sha).decode().split()[1:]
        if parents:
            check_diff(parents[0], sha)
        else:
            for row in git("ls-tree", "-r", "-z", sha).split(b"\0"):
                if row:
                    meta, name = row.split(b"\t", 1)
                    inspect(name, git("cat-file", "blob", meta.split()[2].decode()))


if __name__ == "__main__":
    mode = sys.argv[1]
    if mode == "staged":
        for role in ("GIT_AUTHOR_IDENT", "GIT_COMMITTER_IDENT"):
            require(identity.match(git("var", role)), "use a GitHub noreply address")
        check_diff("--cached")
    elif mode == "push":
        for line in sys.stdin:
            local, tip, remote, base = line.split()
            inspect(b"branch", remote.encode())
            check_push(tip, base)
    elif mode == "package":
        require(len(sys.argv) > 2, "specify a ZIP or APK")
        for file in sys.argv[2:]:
            check_package(Path(file))
    else:
        raise SystemExit("Use staged, push or package")
