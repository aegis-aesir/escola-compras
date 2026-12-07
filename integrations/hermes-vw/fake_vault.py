"""Cofre fictício para testes: um `bw` falso e uma cópia do check apontando para uma pasta temporária.

Nada aqui fala com o Vaultwarden real. Os itens (com a senha fictícia gerada no teste) ficam num
arquivo 0600 da pasta temporária e só o `bw` falso os lê, como o cliente real faria após o sync.
"""
import json
import os
import secrets
import stat
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent

FAKE_BW = r'''#!{python} -I
import json, os, pathlib, sys
argv = sys.argv[1:]
log = os.environ.get("FAKE_BW_LOG")
if log:
    with open(log, "a") as out:
        out.write(json.dumps(argv) + "\n")
profile = pathlib.Path(os.environ["BITWARDENCLI_APPDATA_DIR"])
if argv[:1] == ["config"]:
    (profile / "data.json").write_text("{{}}")
elif argv[:1] == ["login"]:
    sys.stdin.readline()
    if not os.environ.get("VW_UNLOCK"):
        sys.exit(1)
    print("sessao-ficticia")
elif argv[:1] in (["sync"], ["logout"]):
    print("ok")
elif argv[:2] == ["list", "items"]:
    print(pathlib.Path(os.environ["FAKE_BW_ITEMS"]).read_text())
elif argv[:2] == ["get", "item"]:
    items = json.loads(pathlib.Path(os.environ["FAKE_BW_ITEMS"]).read_text())
    found = [i for i in items if i["id"] == argv[2]]
    if not found:
        sys.exit(1)
    print(json.dumps(found[0]))
else:
    sys.exit(2)
'''


def store_item(domain, username, password, name=None, uri=None, organization="org-hermes", item_type=1, item_id=None):
    return {"id": item_id or "00000000-0000-4000-8000-" + secrets.token_hex(6), "organizationId": organization,
            "type": item_type, "name": name or "Loja · " + domain,
            "login": {"username": username, "password": password, "uris": [{"uri": uri or "https://" + domain}]}}


def make_vault(root, items):
    """Cria o cofre fictício em `root`; devolve (caminho do check, ambiente para executá-lo)."""
    root = Path(root)
    base = root / "hermes-vw"
    bin_dir = base / "client/node_modules/.bin"
    bin_dir.mkdir(parents=True, exist_ok=True)
    bw = bin_dir / "bw"
    bw.write_text(FAKE_BW.format(python=sys.executable))
    bw.chmod(0o700)
    items_file = root / "itens.json"
    items_file.touch(mode=0o600)
    items_file.chmod(0o600)
    items_file.write_text(json.dumps(items))
    auth = root / "hermes.json"
    auth.touch(mode=0o600)
    auth.write_text(json.dumps({"deviceId": "dispositivo-teste", "email": "hermes@teste.invalid",
                                "password": secrets.token_urlsafe(12)}))
    source = (HERE / "check").read_text()
    source = source.replace('pathlib.Path("/opt/hermes-vw")', repr_path(base))
    source = source.replace('pathlib.Path("/etc/vaultwarden-agents/hermes.json")', repr_path(auth))
    source = source.replace("#!/usr/bin/python3", "#!" + sys.executable + " -I", 1)
    check = root / "check"
    check.write_text(source)
    check.chmod(stat.S_IRWXU)
    env = {k: v for k, v in os.environ.items() if not k.startswith(("BW_", "VW_"))}
    env.update(HERMES_VW_PROXY="http://127.0.0.1:9", FAKE_BW_ITEMS=str(items_file), FAKE_BW_LOG=str(root / "bw.log"))
    return check, env


def repr_path(path):
    return "pathlib.Path(" + json.dumps(str(path)) + ")"
