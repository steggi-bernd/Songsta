"""Songsta's Home Assistant integration, tested in a real Home Assistant against the real sync service.

Run with a Python that has pytest-homeassistant-custom-component (and hassil, home-assistant-intents):
    python -m pytest tests/ha_integration -q
"""

from __future__ import annotations

import pathlib
import sys

import pytest

ROOT = pathlib.Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

# Imported now, before Home Assistant's test config mounts its own custom_components package: whichever is
# imported first is the one Home Assistant looks into for custom integrations.
import custom_components.songsta  # noqa: E402

assert any(pathlib.Path(p).resolve() == ROOT / "custom_components" for p in custom_components.__path__)


@pytest.fixture(autouse=True)
def auto_enable_custom_integrations(enable_custom_integrations):
    """custom_components/songsta from this repository."""
    yield


if sys.platform == "win32":
    # Windows' event loop wakes itself through a local socket pair, which Home Assistant's test plugin forbids by
    # forbidding sockets altogether. Here they may be made, and still only connect to this machine
    # (the plugin's socket_allow_hosts(["127.0.0.1"]) stays).
    import pytest_socket

    pytest_socket.disable_socket = lambda allow_unix_socket=False: None
