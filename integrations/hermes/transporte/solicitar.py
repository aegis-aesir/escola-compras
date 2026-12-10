#!/usr/bin/python3 -I
import json
import os
import socket
import sys

def main():
    original = os.environ.get("SSH_ORIGINAL_COMMAND", "")
    remote = sys.argv[1:] == ["--pesquisador"]
    if remote and original == "pesquisa-publica":
        address = "/run/ceea-pesquisador.sock"
    elif not sys.argv[1:] and original in ("", "pesquisa-publica"):
        address = "/run/ceea-pesquisa.sock"
    else:
        return 64
    data = sys.stdin.buffer.read(65537)
    if not 0 < len(data) <= 65536:
        return 65
    with socket.socket(socket.AF_UNIX) as client:
        client.settimeout(550)
        client.connect(address)
        client.sendall(data)
        client.shutdown(socket.SHUT_WR)
        with client.makefile("rb") as stream:
            response = stream.read(524289)
    if not response or len(response) > 524288:
        return 70
    result = json.loads(response)
    sys.stdout.buffer.write(response)
    return int("error" in result or (remote and result.get("retryableFailure") is True))

if __name__ == "__main__":
    sys.exit(main())
