#!/usr/bin/python3 -I
"""Transporte fixo do CT 104 para o pesquisador da VM 100."""
import os
import sys


if len(sys.argv) != 1:
    sys.exit(64)

key_dir = "/etc/ceea-pesquisador-ct104"
args = [
    "/usr/bin/ssh", "-F", "/dev/null", "-T", "-p", "2224",
    "-i", key_dir + "/id_ed25519", "-o", "IdentitiesOnly=yes", "-o", "IdentityAgent=none",
    "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=yes", "-o", "HostKeyAlgorithms=ssh-ed25519",
    "-o", "GlobalKnownHostsFile=/dev/null", "-o", "UserKnownHostsFile=" + key_dir + "/known_hosts",
    "-o", "ClearAllForwardings=yes", "-o", "ConnectTimeout=5", "-o", "LogLevel=ERROR",
    "ceea-pesquisa@10.0.2.119", "pesquisa-publica",
]
os.execve(args[0], args, {"PATH": "/usr/bin:/bin"})
