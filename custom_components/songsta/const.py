"""Constants for Songsta's Home Assistant integration."""

from __future__ import annotations

DOMAIN = "songsta"
# Kept in step with manifest.json: the sync service shows it on Songsta's Home Assistant page.
VERSION = "1.0.0"

CONF_URL = "url"
CONF_KEY = "key"
CONF_CODE = "code"

DEFAULT_PORT = 8196
API_ROOT = "/v1/ha"

# A long poll for the service's words, and for what its rooms do: answered at once, or within this many seconds.
WAIT_SECONDS = 25

# What the media browser and search hand to play_media: songsta://mix/<id>, songsta://album/<jellyfin id>, …
SCHEME = "songsta://"

SERVICE_PLAY = "play"
SERVICE_PLAY_MIX = "play_mix"
ATTR_WHAT = "what"
ATTR_MIX = "mix"
ATTR_SHUFFLE = "shuffle"
