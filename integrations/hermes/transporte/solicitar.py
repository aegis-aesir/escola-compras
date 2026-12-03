#!/usr/bin/python3 -I
import os
import socket
import sys

def main():
    if os.environ.get("SSH_ORIGINAL_COMMAND", "") not in ("", "pesquisa-publica"):
        return 64
    data = sys.stdin.buffer.read(65537)
    if not 0 < len(data) <= 65536:
        return 65
    with socket.socket(socket.AF_UNIX) as client:
        client.settimeout(550)
        client.connect("/run/ceea-pesquisa.sock")
        client.sendall(data)
        client.shutdown(socket.SHUT_WR)
        with client.makefile("rb") as stream:
            response = stream.read(524289)
    if not response or len(response) > 524288:
        return 70
    sys.stdout.buffer.write(response)
    import json
    return int("error" in json.loads(response))

if __name__ == "__main__":
    sys.exit(main())
