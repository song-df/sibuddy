"""Validate HTTPS base URLs accepted for syncing an account's model."""
import re
from urllib.parse import urlsplit


def model_url(value):
    if not isinstance(value, str) or not 1 <= len(value) <= 512:
        return None
    if not re.fullmatch(r'https://[A-Za-z0-9.-]+(?::443)?(?:/[A-Za-z0-9_./~-]*)?', value):
        return None
    parsed = urlsplit(value.rstrip('/'))
    if not re.fullmatch(r'(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,62}', parsed.hostname):
        return None
    return parsed
